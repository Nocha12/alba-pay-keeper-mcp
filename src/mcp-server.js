#!/usr/bin/env node
// 알바 급여 지킴이 MCP 서버. 계산은 전부 pay.js가 하고, 여기서는 도구 설명·입력 점검·전송만 맡는다.
// 전송: 기본은 stdio(한 줄에 JSON-RPC 메시지 하나), `--http`를 주면 HTTP(POST /mcp, 상태 없음).
// 빌더 사양(12/4 공개)에 맞춰 전송만 바꾸면 되도록 handle()을 따로 뺐다.
import { createInterface } from 'node:readline';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { weeklyHolidayPay, checkMinimumWage, severancePay, payNotice } from './pay.js';

const n = (description) => ({ type: 'number', description });
const s = (description) => ({ type: 'string', description });
const b = (description) => ({ type: 'boolean', description });
const obj = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });

const ATTEND = '그 주 정해진 근무일을 모두 나왔는지(지각·조퇴는 결근이 아님). 안 주면 true';

export const TOOLS = [
  { name: 'weekly_holiday_pay', fn: weeklyHolidayPay,
    basis: '근로기준법 제55조제1항·제18조제3항, 같은 법 시행령 제30조(주 15시간 이상, 그 주 개근)',
    description: '주휴수당을 계산합니다. 주 15시간 이상 일하기로 하고 그 주 근무일을 모두 나온 직원이 대상입니다. 5인 미만 사업장에도 적용됩니다.',
    inputSchema: obj({ weeklyHours: n('약속한 주 근무시간(시간)'), hourlyWage: n('시급(원)'), perfectAttendance: b(ATTEND) },
      ['weeklyHours', 'hourlyWage']) },
  { name: 'check_minimum_wage', fn: checkMinimumWage,
    basis: '최저임금법 제5조·제6조, 같은 법 시행령 제3조(수습 감액), 최저임금위원회 연도별 결정 현황(2026년 10,320원, 2027년 10,700원)',
    description: '시급 또는 월급이 그 해 최저임금 이상인지 확인합니다. 시급이면 hourlyWage만, 월급이면 monthlyWage와 weeklyHours를 줍니다(둘 중 하나만).',
    inputSchema: obj({ year: n('적용 연도(2026 또는 2027)'), hourlyWage: n('시급(원)'), monthlyWage: n('월급(원, 세전)'),
      weeklyHours: n('약속한 주 근무시간(월급일 때 필요)'), probation: b('1년 이상 계약의 수습 3개월 이내인지'),
      simpleLabor: b('단순노무 직종인지(수습이어도 감액 불가)') }, ['year']) },
  { name: 'severance_pay', fn: severancePay,
    basis: '근로자퇴직급여 보장법 제4조·제8조, 근로기준법 제2조제1항제6호·제2항(평균임금이 통상임금보다 적으면 통상임금)',
    description: '퇴직금을 계산합니다. 1년 이상, 주 15시간 이상 일한 직원이 대상입니다. 시급(hourlyWage)을 함께 주면 통상임금 하한까지 확인합니다.',
    inputSchema: obj({ startDate: s('입사일 YYYY-MM-DD'), endDate: s('퇴직일(마지막 근무일 다음 날) YYYY-MM-DD'),
      last3MonthsWages: n('퇴직 전 3개월 임금 총액(원, 세전. 주휴수당 포함)'), weeklyHours: n('약속한 주 근무시간'),
      annualBonus: n('퇴직 전 1년 동안 받은 상여금 총액(원). 없으면 생략'),
      annualLeavePay: n('퇴직 전 1년 안에 받은 연차수당(원). 없으면 생략'),
      hourlyWage: n('시급(원). 주면 1일 통상임금과 견줍니다'),
      dailyHours: n('1일 근무시간(8 이하). 안 주면 주 근무시간 ÷ 5') },
      ['startDate', 'endDate', 'last3MonthsWages', 'weeklyHours']) },
  { name: 'pay_notice', fn: (args) => ({ notice: payNotice(args) }),
    basis: '근로기준법 제55조제1항(주휴), 최저임금법 제6조',
    description: '직원에게 보낼 주급 안내문을 만듭니다(근무·주휴수당·합계, 최저임금 미달 시 경고). notice 값을 그대로 전달하세요.',
    inputSchema: obj({ name: s('직원 이름'), year: n('적용 연도(2026 또는 2027)'), weeklyHours: n('약속한 주 근무시간'),
      hourlyWage: n('시급(원)'), perfectAttendance: b(ATTEND) }, ['name', 'year', 'weeklyHours', 'hourlyWage']) },
];

const DISCLAIMER = '참고용 계산입니다. 금액은 도구 결과를 그대로 쓰고 다시 계산하지 마세요. 개별 사정은 고용노동부 상담(1350)으로 확인하세요.';
const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'alba-pay-keeper', version: '0.2.0' };

/** 스키마에 없는 이름과 맞지 않는 형을 계산 전에 걸러 낸다. 문제없으면 null. */
function checkArgs(tool, args) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return 'arguments: 객체여야 합니다';
  const { properties, required } = tool.inputSchema;
  for (const key of Object.keys(args)) {
    const spec = properties[key];
    if (!spec) return `${key}: 이 도구에 없는 입력입니다(쓸 수 있는 입력: ${Object.keys(properties).join(', ')})`;
    if (typeof args[key] !== spec.type) return `${key}: ${spec.type} 형이어야 합니다`;
  }
  const missing = required.filter((key) => !(key in args));
  return missing.length ? `${missing.join(', ')}: 꼭 필요한 입력입니다` : null;
}

/** 요청 하나를 받아 응답 객체(알림이면 null)를 돌려준다. */
export function handle(msg) {
  const isObject = msg !== null && typeof msg === 'object' && !Array.isArray(msg);
  const { id, method } = isObject ? msg : {};
  const params = isObject && msg.params !== null && typeof msg.params === 'object' ? msg.params : {};
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const err = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  if (typeof method !== 'string') return err(-32600, 'Invalid Request');
  if (id === undefined) return null; // 알림에는 답하지 않는다
  if (method === 'initialize') {
    const protocolVersion = VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0];
    return ok({ protocolVersion, capabilities: { tools: {} }, serverInfo: SERVER_INFO,
      instructions: '소상공인 사장님의 알바 급여 계산을 돕습니다. 금액은 반드시 도구로 계산하고, 도구가 준 숫자를 바꾸지 마세요.' });
  }
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: TOOLS.map(({ fn, basis, ...t }) => t) });
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) return err(-32602, `Unknown tool: ${params.name}`);
    const fail = (message) => ok({ content: [{ type: 'text', text: `입력을 확인해 주세요. ${message}` }], isError: true });
    const args = params.arguments ?? {};
    const problem = checkArgs(tool, args);
    if (problem) return fail(problem);
    try {
      const structuredContent = { ...tool.fn(args), basis: tool.basis };
      return ok({ content: [{ type: 'text', text: JSON.stringify(structuredContent) }, { type: 'text', text: DISCLAIMER }],
        structuredContent, isError: false });
    } catch (e) {
      if (e instanceof RangeError) return fail(e.message);
      return err(-32603, 'Internal error');
    }
  }
  return err(-32601, `Method not found: ${method}`);
}

const MAX_BODY = 64 * 1024;

/** HTTP 전송(상태 없음). POST /mcp 에 JSON-RPC 메시지 하나를 받는다. GET /healthz 는 상태 확인용이다. */
export function createHttpServer() {
  return createServer((req, res) => {
    const send = (status, body, headers = {}) => {
      const text = body === undefined ? '' : JSON.stringify(body);
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
      res.end(text);
    };
    const path = (req.url ?? '').split('?')[0];
    if (path === '/healthz' && req.method === 'GET') return send(200, { ok: true, ...SERVER_INFO });
    if (path !== '/mcp') return send(404, { error: 'not found' });
    if (req.method !== 'POST') return send(405, { error: 'POST만 받습니다' }, { allow: 'POST' });
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        send(413, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } }, { connection: 'close' });
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on('end', () => {
      if (res.writableEnded) return;
      let msg;
      try { msg = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
      if (Array.isArray(msg)) return send(400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Batch not supported' } });
      const out = handle(msg);
      return out ? send(200, out) : send(202);
    });
    req.on('error', () => {});
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--http')) {
    const port = Number(process.env.PORT ?? 8787);
    const host = process.env.HOST ?? '127.0.0.1';
    createHttpServer().listen(port, host, () => process.stderr.write(`alba-pay-keeper MCP: http://${host}:${port}/mcp\n`));
  } else {
    createInterface({ input: process.stdin }).on('line', (line) => {
      if (!line.trim()) return;
      let res;
      try { res = handle(JSON.parse(line)); }
      catch { res = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }; }
      if (res) process.stdout.write(JSON.stringify(res) + '\n');
    });
  }
}
