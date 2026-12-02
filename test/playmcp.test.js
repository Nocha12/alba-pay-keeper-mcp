// 12/2 카카오 PlayMCP 서버 개발가이드(원문 '26.6.12, 공개 정리본 2곳으로 확인) 규칙 점검.
// 대회 빌더가 PlayMCP와 같은 규칙을 쓰는지는 12/4 공개 전이라 [추정]이다. 맞춰 두어도 손해는 없다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/mcp-server.js';

const tools = () => handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }).result.tools;
const call = (name, args) => handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } }).result;

test('도구마다 annotations 다섯 값(title·readOnlyHint·destructiveHint·openWorldHint·idempotentHint)을 모두 준다', () => {
  for (const t of tools()) {
    const a = t.annotations;
    assert.ok(a, `${t.name}: annotations 없음`);
    assert.equal(typeof a.title, 'string');
    for (const k of ['readOnlyHint', 'destructiveHint', 'openWorldHint', 'idempotentHint']) assert.equal(typeof a[k], 'boolean', `${t.name}.${k}`);
    assert.equal(a.readOnlyHint, true); assert.equal(a.destructiveHint, false);
    assert.equal(a.openWorldHint, false); assert.equal(a.idempotentHint, true);
  }
});
test('도구 설명에 서비스 이름을 영문·국문으로 함께 적고, 1,024자 이내다', () => {
  for (const t of tools()) {
    assert.match(t.description, /Alba Pay Keeper\(알바 급여 지킴이\)/, t.name);
    assert.ok(t.description.length <= 1024, `${t.name}: ${t.description.length}자`);
  }
});
test('도구 이름·서버 이름에 kakao가 없고, 이름은 영문·숫자·_·-만 쓴다', () => {
  for (const t of tools()) { assert.doesNotMatch(t.name, /kakao/i); assert.match(t.name, /^[A-Za-z0-9_-]{1,128}$/); }
  const info = handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } }).result.serverInfo;
  assert.doesNotMatch(info.name, /kakao/i);
});
test('프로토콜 2025-11-25도 그대로 받는다', () => {
  const v = handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } }).result.protocolVersion;
  assert.equal(v, '2025-11-25');
});
test('결과 글은 JSON 원문이 아니라 사람이 읽는 정리 글이고, 구조화 값은 그대로 준다', () => {
  const r = call('weekly_holiday_pay', { weeklyHours: 20, hourlyWage: 10700 });
  const text = r.content[0].text;
  assert.throws(() => JSON.parse(text));
  assert.match(text, /42,800원/);
  assert.match(text, /근로기준법 제55조/);
  assert.equal(r.structuredContent.amount, 42800);
  const m = call('check_minimum_wage', { year: 2027, monthlyWage: 2200000, weeklyHours: 40 });
  assert.match(m.content[0].text, /36,300원/);
  assert.match(m.content[0].text, /2,236,300원/);
  const s = call('severance_pay', { startDate: '2026-01-01', endDate: '2027-01-01', last3MonthsWages: 6470640, weeklyHours: 40, hourlyWage: 10320, dailyHours: 8 });
  assert.match(s.content[0].text, /2,476,800원/);
  const n = call('pay_notice', { name: '김알바', year: 2027, weeklyHours: 20, hourlyWage: 10700 });
  assert.match(n.content[0].text, /합계\(세전\): 256,800원/);
});
test('퇴직금 정리 글은 시급을 안 줬을 때 통상임금 하한을 확인하지 않았다고 밝힌다(12/2 독립 리뷰)', () => {
  const plain = call('severance_pay', { startDate: '2026-01-01', endDate: '2027-01-01', last3MonthsWages: 6470640, weeklyHours: 40 });
  assert.equal(plain.structuredContent.ordinaryWageChecked, false);
  assert.match(plain.content[0].text, /통상임금 하한은 확인하지 않았습니다/);
  const checked = call('severance_pay', { startDate: '2026-01-01', endDate: '2027-01-01', last3MonthsWages: 6470640,
    weeklyHours: 40, hourlyWage: 10320, dailyHours: 8 });
  assert.doesNotMatch(checked.content[0].text, /확인하지 않았습니다/);
});
