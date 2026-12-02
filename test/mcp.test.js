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
  assert.equal(r.result.structuredContent.amount, 42800);
  assert.match(r.result.content[0].text, /42,800원/);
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

// ── 11/28 보완
const call = (name, args, id = 9) => handle({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });

test('도구 결과는 구조화된 값(structuredContent)과 근거 조문을 함께 준다', () => {
  const r = call('weekly_holiday_pay', { weeklyHours: 20, hourlyWage: 10700 }).result;
  assert.equal(r.structuredContent.amount, 42800);
  assert.match(r.structuredContent.basis, /근로기준법 제55조/);
  assert.match(r.content[0].text, /근로기준법 제55조/); // 글은 정리본(12/2 PlayMCP 규칙), 값은 structuredContent
});
test('퇴직금 도구는 시급을 받으면 통상임금 하한을 적용한다(2,476,800원)', () => {
  const r = call('severance_pay', { startDate: '2026-01-01', endDate: '2027-01-01', last3MonthsWages: 6470640,
    weeklyHours: 40, hourlyWage: 10320, dailyHours: 8 }).result;
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.amount, 2476800);
  assert.equal(r.structuredContent.appliedWage, 'ordinary');
});
test('스키마에 없는 입력이나 객체가 아닌 arguments는 계산하지 않고 isError로 답한다', () => {
  const extra = call('weekly_holiday_pay', { weeklyHours: 20, hourlyWage: 10700, bonus: 1 }).result;
  assert.equal(extra.isError, true);
  assert.match(extra.content[0].text, /bonus/);
  assert.equal(call('weekly_holiday_pay', [20, 10700]).result.isError, true);
  assert.equal(call('weekly_holiday_pay', { weeklyHours: '20', hourlyWage: 10700 }).result.isError, true);
});
test('모든 도구 스키마는 정의하지 않은 입력을 막고, 주휴·안내문은 개근 여부를 받는다', () => {
  const tools = handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }).result.tools;
  assert.ok(tools.every((t) => t.inputSchema.additionalProperties === false));
  const props = (n) => Object.keys(tools.find((t) => t.name === n).inputSchema.properties);
  assert.ok(props('weekly_holiday_pay').includes('perfectAttendance'));
  assert.ok(props('pay_notice').includes('perfectAttendance'));
  assert.deepEqual(props('severance_pay').slice(4), ['annualBonus', 'annualLeavePay', 'hourlyWage', 'dailyHours']);
});
test('초기화: 지원하는 프로토콜 버전은 그대로, 모르는 버전은 최신 지원 버전으로 답한다', () => {
  const v = (p) => handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: p } }).result.protocolVersion;
  assert.equal(v('2025-03-26'), '2025-03-26');
  assert.equal(v('2099-01-01'), '2025-11-25');
  assert.equal(v(undefined), '2025-11-25');
});

// ── HTTP 전송
import { createHttpServer } from '../src/mcp-server.js';
async function withServer(fn) {
  const server = createHttpServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { await new Promise((r) => server.close(r)); }
}
const post = (base, body, raw = false) => fetch(`${base}/mcp`, { method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
  body: raw ? body : JSON.stringify(body) });

test('HTTP: POST /mcp 로 초기화·목록·호출이 되고 같은 요청은 같은 답을 준다', async () => {
  await withServer(async (base) => {
    const init = await (await post(base, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })).json();
    assert.equal(init.result.serverInfo.name, 'alba-pay-keeper');
    const list = await (await post(base, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json();
    assert.equal(list.result.tools.length, 4);
    const req = { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'check_minimum_wage', arguments: { year: 2027, monthlyWage: 2200000, weeklyHours: 40 } } };
    const a = await (await post(base, req)).text();
    const b = await (await post(base, req)).text();
    assert.equal(a, b);
    assert.equal(JSON.parse(a).result.structuredContent.shortPerMonth, 36300);
  });
});
test('HTTP: 알림은 202, 깨진 JSON은 400, 너무 큰 본문은 413', async () => {
  await withServer(async (base) => {
    assert.equal((await post(base, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
    const bad = await post(base, 'not json', true);
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error.code, -32700);
    const big = await post(base, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(70000) } }), true);
    assert.equal(big.status, 413);
    assert.equal((await (await fetch(`${base}/healthz`)).json()).ok, true);
  });
});
test('HTTP: /mcp 는 POST만, 상태 확인은 /healthz, 그 밖은 404', async () => {
  await withServer(async (base) => {
    assert.equal((await fetch(`${base}/mcp`)).status, 405);
    assert.equal((await (await fetch(`${base}/healthz`)).json()).ok, true);
    assert.equal((await fetch(`${base}/x`)).status, 404);
  });
});

test('도구 이름이 문자열이 아니면 -32602로 답하고 죽지 않는다', () => {
  const r = handle(JSON.parse('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":{"toString":null}}}'));
  assert.equal(r.error.code, -32602);
});
test('HTTP: 도구 이름에 이상한 객체가 와도 서버가 살아 있다', async () => {
  await withServer(async (base) => {
    const r = await post(base, '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":{"toString":null}}}', true);
    assert.equal((await r.json()).error.code, -32602);
    assert.equal((await (await fetch(`${base}/healthz`)).json()).ok, true);
  });
});
test('__proto__ 같은 키는 없는 입력이라고 답한다', () => {
  const r = handle(JSON.parse('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"weekly_holiday_pay","arguments":{"weeklyHours":20,"hourlyWage":10700,"__proto__":{"x":1}}}}'));
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /__proto__: 이 도구에 없는 입력/);
});
test('HTTP: 묶음 요청은 답을 묶어서 주고(알림은 빼고), 빈 묶음은 400', async () => {
  await withServer(async (base) => {
    const r = await post(base, [{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 2, method: 'tools/list' }]);
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.deepEqual(body.map((m) => m.id), [1, 2]);
    assert.equal((await post(base, [])).status, 400);
  });
});
test('HTTP: 모르는 출처(Origin)는 403, 로컬 출처와 출처 없는 요청은 받는다', async () => {
  await withServer(async (base) => {
    const call = (origin) => fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) });
    assert.equal((await call('http://evil.example')).status, 403);
    assert.equal((await call('http://localhost:3000')).status, 200);
    assert.equal((await call()).status, 200);
  });
});
test('HTTP: 지원하지 않는 MCP-Protocol-Version 머리말은 400', async () => {
  await withServer(async (base) => {
    const call = (v) => fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', 'mcp-protocol-version': v },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) });
    assert.equal((await call('1999-01-01')).status, 400);
    assert.equal((await call('2025-06-18')).status, 200);
  });
});
test('서버 버전은 package.json과 같다', async () => {
  const { readFileSync } = await import('node:fs');
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const init = handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.version, pkg.version);
});
