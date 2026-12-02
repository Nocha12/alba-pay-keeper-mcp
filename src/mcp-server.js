#!/usr/bin/env node
// 알바 급여 지킴이 MCP 서버. 계산은 전부 pay.js가 하고, 여기서는 도구 설명·입력 점검·전송만 맡는다.
// 전송: 기본은 stdio(한 줄에 JSON-RPC 메시지 하나), `--http`를 주면 HTTP(POST /mcp, 상태 없음).
// 빌더 사양(12/4 공개)에 맞춰 전송만 바꾸면 되도록 handle()을 따로 뺐다.
import { createInterface } from 'node:readline';
import { createServer } from 'node:http';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { weeklyHolidayPay, checkMinimumWage, severancePay, payNotice } from './pay.js';

const n = (description) => ({ type: 'number', description });
const s = (description) => ({ type: 'string', description });
const b = (description) => ({ type: 'boolean', description });
const obj = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });

const ATTEND = '그 주 정해진 근무일을 모두 나왔는지(지각·조퇴는 결근이 아님). 안 주면 true';

export const TOOLS = [
  { name: 'weekly_holiday_pay', fn: weeklyHolidayPay,
    basis: '근로기준법 제55조제1항·제18조제3항, 같은 법 시행령 제30조(주 15시간 이상, 그 주 개근)',
    title: '주휴수당 계산',
    description: 'Calculates the Korean weekly holiday allowance with Alba Pay Keeper(알바 급여 지킴이). 주휴수당을 계산합니다. 주 15시간 이상 일하기로 하고 그 주 근무일을 모두 나온 직원이 대상입니다. 5인 미만 사업장에도 적용됩니다.',
    inputSchema: obj({ weeklyHours: n('약속한 주 근무시간(시간)'), hourlyWage: n('시급(원)'), perfectAttendance: b(ATTEND) },
      ['weeklyHours', 'hourlyWage']) },
  { name: 'check_minimum_wage', fn: checkMinimumWage,
    basis: '최저임금법 제5조·제6조, 같은 법 시행령 제3조(수습 감액), 최저임금위원회 연도별 결정 현황(2026년 10,320원, 2027년 10,700원)',
    title: '최저임금 확인',
    description: 'Checks an hourly or monthly wage against the Korean minimum wage with Alba Pay Keeper(알바 급여 지킴이). 시급 또는 월급이 그 해 최저임금 이상인지 확인합니다. 시급이면 hourlyWage만, 월급이면 monthlyWage와 weeklyHours를 줍니다(둘 중 하나만).',
    inputSchema: obj({ year: n('적용 연도(2026 또는 2027)'), hourlyWage: n('시급(원)'), monthlyWage: n('월급(원, 세전)'),
      weeklyHours: n('약속한 주 근무시간(월급일 때 필요)'), probation: b('1년 이상 계약의 수습 3개월 이내인지'),
      simpleLabor: b('단순노무 직종인지(수습이어도 감액 불가)') }, ['year']) },
  { name: 'severance_pay', fn: severancePay,
    basis: '근로자퇴직급여 보장법 제4조·제8조, 근로기준법 제2조제1항제6호·제2항(평균임금이 통상임금보다 적으면 통상임금)',
    title: '퇴직금 계산',
    description: 'Calculates Korean statutory severance pay with Alba Pay Keeper(알바 급여 지킴이). 퇴직금을 계산합니다. 1년 이상, 주 15시간 이상 일한 직원이 대상입니다. 시급(hourlyWage)을 함께 주면 통상임금 하한까지 확인합니다.',
    inputSchema: obj({ startDate: s('입사일 YYYY-MM-DD'), endDate: s('퇴직일(마지막 근무일 다음 날) YYYY-MM-DD'),
      last3MonthsWages: n('퇴직 전 3개월 임금 총액(원, 세전. 주휴수당 포함)'), weeklyHours: n('약속한 주 근무시간'),
      annualBonus: n('퇴직 전 1년 동안 받은 상여금 총액(원). 없으면 생략'),
      annualLeavePay: n('퇴직 전 1년 안에 받은 연차수당(원). 없으면 생략'),
      hourlyWage: n('시급(원). 주면 1일 통상임금과 견줍니다'),
      dailyHours: n('1일 근무시간(8 이하). 안 주면 주 근무시간 ÷ 5로 가정하고 결과에 그 사실을 적습니다. 주 5일 근무가 아니면 꼭 넣으세요') },
      ['startDate', 'endDate', 'last3MonthsWages', 'weeklyHours']) },
  { name: 'pay_notice', fn: (args) => ({ notice: payNotice(args) }),
    basis: '근로기준법 제55조제1항(주휴), 최저임금법 제6조',
    title: '주급 안내문',
    description: 'Writes a weekly pay notice for a part-time worker with Alba Pay Keeper(알바 급여 지킴이). 직원에게 보낼 주급 안내문을 만듭니다(근무·주휴수당·합계, 최저임금 미달 시 경고). notice 값을 그대로 전달하세요.',
    inputSchema: obj({ name: s('직원 이름'), year: n('적용 연도(2026 또는 2027)'), weeklyHours: n('약속한 주 근무시간'),
      hourlyWage: n('시급(원)'), perfectAttendance: b(ATTEND),
      workedHours: n('그 주에 실제 일한 시간. 안 주면 약속한 시간을 다 일한 것으로 봅니다. 결근한 주에는 꼭 필요합니다') },
      ['name', 'year', 'weeklyHours', 'hourlyWage']) },
];

const DISCLAIMER = '참고용 계산입니다. 금액은 도구 결과를 그대로 쓰고 다시 계산하지 마세요. 개별 사정은 고용노동부 상담(1350)으로 확인하세요.';
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
// 모든 도구는 계산만 한다: 바깥을 바꾸지 않고, 같은 입력이면 같은 결과, 외부 접속 없음.
const HINTS = Object.freeze({ readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true });

const won = (v) => `${Number(v).toLocaleString('en-US')}원`;
/** 도구 결과를 사람이 읽는 짧은 글로 정리한다. 숫자는 structuredContent와 같은 값만 쓴다. */
export function summarize(name, r) {
  const lines = [];
  if (name === 'weekly_holiday_pay') {
    lines.push(r.eligible ? `주휴수당: ${won(r.amount)} (${r.paidHours}시간분)` : '주휴수당: 대상 아님 (0원)', `- 판단: ${r.reason}`);
  } else if (name === 'check_minimum_wage') {
    if (r.minimumMonthly !== undefined) {
      lines.push(r.ok ? `최저임금 충족 (${r.year}년)` : `최저임금 미달 (${r.year}년): 월 ${won(r.shortPerMonth)} 모자람`,
        `- ${r.year}년 최저 월급: ${won(r.minimumMonthly)} (월 ${r.monthlyHours}시간 기준)`);
    } else {
      lines.push(r.ok ? `최저임금 충족 (${r.year}년)` : `최저임금 미달 (${r.year}년): 시간당 ${won(r.shortPerHour)} 모자람`);
    }
    lines.push(`- ${r.year}년 최저 시급: ${won(r.minimumHourly)}${r.reduced ? ' (수습 감액 적용)' : ''}`);
  } else if (name === 'severance_pay') {
    lines.push(r.eligible ? `퇴직금: ${won(r.amount)}` : '퇴직금: 대상 아님 (0원)', `- 판단: ${r.reason}`);
    if (r.eligible) {
      lines.push(`- 재직일수: ${r.serviceDays}일`, `- 1일 평균임금: ${won(r.averageDailyWage)}`);
      if (typeof r.ordinaryDailyWage === 'number') lines.push(`- 1일 통상임금: ${won(r.ordinaryDailyWage)}`);
      lines.push(`- 적용 기준: ${r.appliedWage === 'ordinary' ? '통상임금(평균임금보다 많아 이것으로 계산)' : '평균임금'}`);
      if (!r.ordinaryWageChecked) lines.push('- 시급(hourlyWage)을 받지 않아 통상임금 하한은 확인하지 않았습니다. 시급을 주면 퇴직금이 더 커지는지 확인합니다.');
    }
  } else if (name === 'pay_notice') {
    lines.push(r.notice);
  }
  if (r.note) lines.push(`- 참고: ${r.note}`);
  lines.push(`- 근거: ${r.basis}`);
  return lines.join('\n');
}

const PKG = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const SERVER_INFO = { name: 'alba-pay-keeper', version: PKG.version };

/** 스키마에 없는 이름과 맞지 않는 형을 계산 전에 걸러 낸다. 문제없으면 null. */
function checkArgs(tool, args) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return 'arguments: 객체여야 합니다';
  const { properties, required } = tool.inputSchema;
  for (const key of Object.keys(args)) {
    const spec = Object.hasOwn(properties, key) ? properties[key] : null;
    if (!spec) return `${key}: 이 도구에 없는 입력입니다(쓸 수 있는 입력: ${Object.keys(properties).join(', ')})`;
    if (typeof args[key] !== spec.type) return `${key}: ${spec.type} 형이어야 합니다`;
  }
  const missing = required.filter((key) => !Object.hasOwn(args, key));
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
  if (method === 'tools/list') {
    return ok({ tools: TOOLS.map(({ fn, basis, title, ...t }) => ({ ...t, annotations: { title, ...HINTS } })) });
  }
  if (method === 'tools/call') {
    if (typeof params.name !== 'string') return err(-32602, 'params.name: 도구 이름(문자열)이 필요합니다');
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) return err(-32602, `Unknown tool: ${params.name.slice(0, 80)}`);
    const fail = (message) => ok({ content: [{ type: 'text', text: `입력을 확인해 주세요. ${message}` }], isError: true });
    const args = params.arguments ?? {};
    const problem = checkArgs(tool, args);
    if (problem) return fail(problem);
    try {
      const structuredContent = { ...tool.fn(args), basis: tool.basis };
      return ok({ content: [{ type: 'text', text: summarize(tool.name, structuredContent) }, { type: 'text', text: DISCLAIMER }],
        structuredContent, isError: false });
    } catch (e) {
      if (e instanceof RangeError) return fail(e.message);
      return err(-32603, 'Internal error');
    }
  }
  return err(-32601, `Method not found: ${method}`);
}

/** handle()이 뜻밖에 던져도 전송 계층이 죽지 않게 감싼다. */
export function safeHandle(msg) {
  try { return handle(msg); }
  catch { return { jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Internal error' } }; }
}

const MAX_BODY = 64 * 1024;
const MAX_BATCH = 20;
const rpcError = (code, message) => ({ jsonrpc: '2.0', id: null, error: { code, message } });

/** 브라우저가 보낸 요청이면 출처를 본다. 로컬 출처와 ALLOWED_ORIGINS(쉼표 구분)만 받는다. 출처가 없으면(서버 간 호출) 받는다. */
function originAllowed(origin) {
  if (!origin) return true;
  const extra = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((v) => v.trim()).filter(Boolean);
  if (extra.includes(origin)) return true;
  try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname); } catch { return false; }
}

/** HTTP 전송(상태 없음). POST /mcp 에 JSON-RPC 메시지 하나(또는 묶음)를 받는다. GET /healthz 는 상태 확인용이다. */
export function createHttpServer() {
  return createServer((req, res) => {
    const send = (status, body, headers = {}) => {
      if (res.headersSent) return;
      const text = body === undefined ? '' : JSON.stringify(body);
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
      res.end(text);
    };
    const path = (req.url ?? '').split('?')[0];
    if (path === '/healthz' && req.method === 'GET') return send(200, { ok: true, ...SERVER_INFO });
    if (path !== '/mcp') return send(404, { error: 'not found' });
    if (req.method !== 'POST') return send(405, { error: 'POST만 받습니다' }, { allow: 'POST' });
    if (!originAllowed(req.headers.origin)) return send(403, rpcError(-32600, 'Origin not allowed'));
    const version = req.headers['mcp-protocol-version'];
    if (version !== undefined && !VERSIONS.includes(version)) return send(400, rpcError(-32600, 'Unsupported MCP-Protocol-Version'));
    // 너무 큰 본문은 읽지 않고 413으로 답한다. 응답이 닿도록 남은 본문은 버리면서 받되, 끝없이 받지는 않는다.
    let size = 0;
    let tooBig = Number(req.headers['content-length']) > MAX_BODY;
    const reject = () => send(413, rpcError(-32600, 'Request too large'), { connection: 'close' });
    if (tooBig) reject();
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (!tooBig && size > MAX_BODY) { tooBig = true; chunks.length = 0; reject(); }
      if (tooBig) { if (size > 16 * MAX_BODY) req.destroy(); } else chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooBig) return;
      let msg;
      try { msg = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { return send(400, rpcError(-32700, 'Parse error')); }
      if (Array.isArray(msg)) {
        if (msg.length === 0 || msg.length > MAX_BATCH) return send(400, rpcError(-32600, `Batch must have 1 to ${MAX_BATCH} messages`));
        const outs = msg.map(safeHandle).filter(Boolean);
        return outs.length ? send(200, outs) : send(202);
      }
      const out = safeHandle(msg);
      return out ? send(200, out) : send(202);
    });
    req.on('error', () => {});
  });
}

function isMain() {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
}

if (isMain()) {
  if (process.argv.includes('--http')) {
    const port = Number(process.env.PORT ?? 8787);
    const host = process.env.HOST ?? '127.0.0.1';
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      process.stderr.write('PORT: 0~65535 사이 정수여야 합니다\n');
      process.exit(2);
    }
    const server = createHttpServer();
    server.on('error', (e) => { process.stderr.write(`서버를 띄우지 못했습니다: ${e.code ?? e.message}\n`); process.exit(1); });
    server.listen(port, host, () => process.stderr.write(`alba-pay-keeper MCP: http://${host}:${port}/mcp\n`));
  } else {
    createInterface({ input: process.stdin }).on('line', (line) => {
      if (!line.trim()) return;
      let msg;
      try { msg = JSON.parse(line); }
      catch { process.stdout.write(JSON.stringify(rpcError(-32700, 'Parse error')) + '\n'); return; }
      const res = safeHandle(msg);
      if (res) process.stdout.write(JSON.stringify(res) + '\n');
    });
  }
}
