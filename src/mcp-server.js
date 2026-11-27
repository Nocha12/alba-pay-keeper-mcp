#!/usr/bin/env node
// 얇은 MCP 껍데기(stdio, JSON-RPC 2.0, 한 줄에 한 메시지). 계산은 전부 pay.js가 한다.
// 빌더 사양(12/4 공개)에 맞춰 전송 방식만 바꾸면 되도록 handle()을 따로 뺐다.
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { weeklyHolidayPay, checkMinimumWage, severancePay, payNotice } from './pay.js';

const n = (description) => ({ type: 'number', description });
const s = (description) => ({ type: 'string', description });
const b = (description) => ({ type: 'boolean', description });
const obj = (properties, required) => ({ type: 'object', properties, required });

export const TOOLS = [
  { name: 'weekly_holiday_pay', fn: weeklyHolidayPay,
    description: '주휴수당을 계산합니다. 주 15시간 이상 일하는 직원이 대상입니다.',
    inputSchema: obj({ weeklyHours: n('주 근무시간'), hourlyWage: n('시급(원)') }, ['weeklyHours', 'hourlyWage']) },
  { name: 'check_minimum_wage', fn: checkMinimumWage,
    description: '시급 또는 월급이 그 해 최저임금 이상인지 확인합니다. 월급이면 monthlyWage와 weeklyHours를 함께 줍니다.',
    inputSchema: obj({ year: n('연도(2026 또는 2027)'), hourlyWage: n('시급(원)'), monthlyWage: n('월급(원)'),
      weeklyHours: n('주 근무시간'), probation: b('1년 이상 계약의 수습 3개월 이내인지'), simpleLabor: b('단순노무 직종인지(수습 감액 불가)') }, ['year']) },
  { name: 'severance_pay', fn: severancePay,
    description: '퇴직금을 계산합니다. 1년 이상, 주 15시간 이상 일한 직원이 대상입니다.',
    inputSchema: obj({ startDate: s('입사일 YYYY-MM-DD'), endDate: s('퇴직일(마지막 근무일 다음 날) YYYY-MM-DD'),
      last3MonthsWages: n('퇴직 전 3개월 임금 총액(원)'), weeklyHours: n('주 근무시간') },
      ['startDate', 'endDate', 'last3MonthsWages', 'weeklyHours']) },
  { name: 'pay_notice', fn: payNotice,
    description: '직원에게 보낼 주급 안내문을 만듭니다(근무·주휴수당·합계, 최저임금 미달 시 경고).',
    inputSchema: obj({ name: s('직원 이름'), year: n('연도'), weeklyHours: n('주 근무시간'), hourlyWage: n('시급(원)') },
      ['name', 'year', 'weeklyHours', 'hourlyWage']) },
];

const DISCLAIMER = '참고용 계산입니다. 5인 미만 사업장 예외·통상임금 등 개별 사정은 고용노동부 상담(1350)으로 확인하세요.';

/** 요청 하나를 받아 응답 객체(알림이면 null)를 돌려준다. */
export function handle(msg) {
  const { id, method, params = {} } = msg ?? {};
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const err = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  if (typeof method !== 'string') return err(-32600, 'Invalid Request');
  if (id === undefined) return null; // 알림에는 답하지 않는다
  if (method === 'initialize') {
    return ok({ protocolVersion: params.protocolVersion ?? '2025-06-18', capabilities: { tools: {} },
      serverInfo: { name: 'alba-pay-keeper', version: '0.1.0' } });
  }
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: TOOLS.map(({ fn, ...t }) => t) });
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) return err(-32602, `Unknown tool: ${params.name}`);
    try {
      const out = tool.fn(params.arguments ?? {});
      const text = typeof out === 'string' ? out : JSON.stringify(out);
      return ok({ content: [{ type: 'text', text }, { type: 'text', text: DISCLAIMER }], isError: false });
    } catch (e) {
      return ok({ content: [{ type: 'text', text: `입력을 확인해 주세요. ${e.message}` }], isError: true });
    }
  }
  return err(-32601, `Method not found: ${method}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createInterface({ input: process.stdin }).on('line', (line) => {
    if (!line.trim()) return;
    let res;
    try { res = handle(JSON.parse(line)); }
    catch { res = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }; }
    if (res) process.stdout.write(JSON.stringify(res) + '\n');
  });
}
