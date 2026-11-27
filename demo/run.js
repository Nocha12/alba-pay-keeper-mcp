#!/usr/bin/env node
// 로컬 시연: MCP 서버를 stdio와 HTTP 두 방식으로 띄워 시나리오를 두 번씩 돌리고 기대값과 맞는지 본다.
// 실행: node demo/run.js   (하나라도 다르면 종료 코드 1)
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createHttpServer } from '../src/mcp-server.js';
import { SCENARIOS } from './scenarios.js';

const serverPath = fileURLToPath(new URL('../src/mcp-server.js', import.meta.url));

function stdioClient() {
  const child = spawn(process.execPath, [serverPath], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  createInterface({ input: child.stdout }).on('line', (line) => {
    const msg = JSON.parse(line);
    waiting.get(msg.id)?.(msg);
    waiting.delete(msg.id);
  });
  let next = 1;
  return {
    name: 'stdio',
    request(method, params) {
      const id = next++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`stdio 응답 없음: ${method}`)), 5000);
        waiting.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });
    },
    notify(method) { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n'); },
    close() { child.stdin.end(); },
  };
}

async function httpClient() {
  const server = createHttpServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/mcp`;
  let next = 1;
  const send = (body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return {
    name: 'http',
    async request(method, params) { return (await send({ jsonrpc: '2.0', id: next++, method, params })).json(); },
    async notify(method) { await send({ jsonrpc: '2.0', method }); },
    close() { server.close(); },
  };
}

async function run(client) {
  let failed = 0;
  const init = await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'demo', version: '1' } });
  await client.notify('notifications/initialized');
  const tools = (await client.request('tools/list')).result.tools.map((t) => t.name);
  console.log(`\n[${client.name}] 서버 ${init.result.serverInfo.name} ${init.result.serverInfo.version}, 도구 ${tools.length}개: ${tools.join(', ')}`);
  for (const sc of SCENARIOS) {
    const call = () => client.request('tools/call', { name: sc.tool, arguments: sc.args });
    const first = await call();
    const second = await call();
    const got = first.result?.structuredContent ?? {};
    const wrong = Object.entries(sc.expect).filter(([k, v]) => got[k] !== v).map(([k, v]) => `${k}: 기대 ${JSON.stringify(v)}, 실제 ${JSON.stringify(got[k])}`);
    const same = JSON.stringify(first.result) === JSON.stringify(second.result);
    if (!same) wrong.push('두 번 실행한 결과가 다름');
    if (wrong.length) failed += 1;
    console.log(`${wrong.length ? '✗' : '✓'} ${sc.title}`);
    console.log(`    ${sc.tool}(${JSON.stringify(sc.args)})`);
    console.log(wrong.length ? `    ${wrong.join(' / ')}` : `    → ${Object.keys(sc.expect).map((k) => `${k}=${JSON.stringify(got[k])}`).join(', ')}`);
  }
  client.close();
  return failed;
}

const failed = (await run(stdioClient())) + (await run(await httpClient()));
console.log(failed ? `\n실패 ${failed}건` : `\n시나리오 ${SCENARIOS.length}개 × 전송 2종 × 2회 실행 모두 기대값과 같음`);
process.exit(failed ? 1 : 0);
