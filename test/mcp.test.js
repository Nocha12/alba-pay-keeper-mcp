import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { handle } from '../src/mcp-server.js';

test('도구 목록에 네 가지 도구가 있고 내부 함수는 노출되지 않는다', () => {
  const r = handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.deepEqual(r.result.tools.map((t) => t.name),
    ['weekly_holiday_pay', 'check_minimum_wage', 'severance_pay', 'pay_notice']);
  assert.ok(r.result.tools.every((t) => !('fn' in t) && t.inputSchema.type === 'object'));
});
test('주휴수당 도구 호출 결과는 42,800원', () => {
  const r = handle({ jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'weekly_holiday_pay', arguments: { weeklyHours: 20, hourlyWage: 10700 } } });
  assert.equal(r.result.isError, false);
  assert.equal(JSON.parse(r.result.content[0].text).amount, 42800);
});
test('잘못된 입력은 isError로, 없는 도구·메서드는 오류 코드로 답한다', () => {
  const bad = handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'weekly_holiday_pay', arguments: {} } });
  assert.equal(bad.result.isError, true);
  assert.equal(handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope' } }).error.code, -32602);
  assert.equal(handle({ jsonrpc: '2.0', id: 5, method: 'x/y' }).error.code, -32601);
});
test('알림에는 답하지 않는다', () => {
  assert.equal(handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});
test('stdio로 실제 실행해도 초기화와 호출이 된다', () => {
  const input = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'pay_notice', arguments: { name: '김알바', year: 2027, weeklyHours: 20, hourlyWage: 10700 } } },
  ].map((m) => JSON.stringify(m)).join('\n') + '\nnot json\n';
  const p = spawnSync(process.execPath, [new URL('../src/mcp-server.js', import.meta.url).pathname], { input, encoding: 'utf8' });
  const out = p.stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(out.length, 3);
  assert.equal(out[0].result.serverInfo.name, 'alba-pay-keeper');
  assert.match(out[1].result.content[0].text, /256,800원/);
  assert.equal(out[2].error.code, -32700);
});
