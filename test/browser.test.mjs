import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const home = mkdtempSync(join(tmpdir(), 'pair-test-'));
const env = { ...process.env, PAIR_LANG: 'en', PAIR_HOME: home, PAIR_HIDDEN: '1' };
const TOKEN = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJ0ZXN0In0.c2ln';
let server, origin, app, a, b;

async function client() {
  const c = new Client({ name: 'test', version: '1' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src/mcp/server.mjs')], env, stderr: 'inherit' }));
  const call = async (name, args = {}) => {
    const r = await c.callTool({ name, arguments: args }, undefined, { timeout: 60_000 });
    return { error: !!r.isError, text: r.content[0].text, json: () => JSON.parse(r.content[0].text.split('\n')[0]) };
  };
  return { call, close: () => c.close() };
}

const ready = () => existsSync(join(home, process.platform === 'win32' ? 'pipe-name' : 'bridge.sock'));

before(async () => {
  writeFileSync(join(home, 'adblock.json'), '{"on":false}');
  server = createServer((req, res) => {
    if (req.url === '/graphql') {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        const { variables } = JSON.parse(body);
        const products = ['Tea', 'Coffee', 'Cake'].filter((p) => p.toLowerCase().includes((variables.name ?? '').toLowerCase()));
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ data: { products, total: products.length, token: TOKEN } }));
      });
      return;
    }
    if (req.url === '/away') return res.writeHead(302, { location: `http://other.localhost:${server.address().port}/` }).end();
    res.setHeader('content-type', 'text/html');
    res.end(readFileSync(new URL('./fixtures/page.html', import.meta.url)));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  writeFileSync(join(home, 'config.mjs'), `export default { blockedHosts: ['blocked.test'], agentHosts: ['localhost', '127.0.0.1', 'blocked.test', 'blocked.test.'], defaultBase: '${origin}', shotsDir: ${JSON.stringify(join(home, 'shots'))},
    async login({ account, base, url, open, cookies }) { await cookies.set({ url: base, name: 'who', value: account }); await open(url); return { reused: false }; } };`);
  app = spawn(createRequire(import.meta.url)('electron'), [ROOT, ...(process.env.CI ? ['--no-sandbox'] : [])], { env, stdio: ['ignore', 'inherit', 'inherit'] });
  for (let i = 0; i < 100 && !ready(); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(ready(), 'the app did not start');
  [a, b] = [await client(), await client()];
});

after(async () => {
  await a?.close();
  await b?.close();
  app?.kill();
  await new Promise((r) => (app && app.exitCode === null ? app.once('exit', r) : r()));
  server?.close();
  const crashes = existsSync(join(home, 'errors.log')) ? readFileSync(join(home, 'errors.log'), 'utf8') : '';
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  assert.equal(crashes, '');
});

test('socket is private to the user', { skip: process.platform === 'win32' }, () => assert.equal(statSync(join(home, 'bridge.sock')).mode & 0o777, 0o600));

test('open returns page content and requests', async () => {
  const r = await a.call('open', { url: origin });
  assert.ok(!r.error, r.text);
  assert.match(r.text, /# Products/);
  assert.match(r.text, /textbox "Group name" = ""/);
  assert.match(r.text, /Products 200/);
  assert.match(r.text, /Tea/);
});

test('open waits for an app that draws late', async () => {
  assert.match((await a.call('open', { url: `${origin}/?slow=1` })).text, /# Drawn late/);
  await a.call('open', { url: origin });
});

test('act runs several steps and reports what changed', async () => {
  const r = await a.call('act', { steps: [{ do: 'fill', target: { label: 'Group name' }, value: 'tea' }, { do: 'select', target: '#kind', value: 'Food' }, { do: 'click', target: { role: 'button', name: 'Search' } }] });
  assert.equal(r.json().ok, true, r.text);
  assert.match(r.text, /- Coffee|- .*Coffee/);
  const q = await a.call('requests', { since: r.json().mark });
  assert.deepEqual(q.json().requests.map((x) => x.variables), [{ name: 'tea' }]);
});

test('fill with an empty string clears the field', async () => {
  const r = await a.call('act', { steps: [{ do: 'fill', target: '#name', value: '' }, { do: 'press', target: '#name', value: 'x' }] });
  assert.match(r.text, /textbox "Group name" = "x"/);
});

test('act stops at the first failing step and says why', async () => {
  const covered = (await a.call('act', { steps: [{ do: 'click', target: '#covered' }, { do: 'click', target: '#boom' }] })).json();
  assert.equal(covered.ok, false);
  assert.equal(covered.done, 0);
  assert.match(covered.failed.error, /covered by/);
  assert.match((await a.call('act', { steps: [{ do: 'click', target: { role: 'button', name: 'Locked' } }] })).text, /disabled/);
  assert.match((await a.call('act', { steps: [{ do: 'click', target: 'button' }] })).text, /elements match/);
});

test('page exceptions are reported', async () => {
  const r = await a.call('act', { steps: [{ do: 'click', target: '#boom' }] });
  assert.match(r.text, /boom happened/);
  assert.match((await a.call('console_errors')).text, /boom happened/);
});

test('tokens never reach the agent', async () => {
  const r = await a.call('requests', { body: true });
  assert.ok(!r.text.includes(TOKEN));
  assert.match(r.text, /\[token\]|\[hidden\]/);
});

test('mocks: error, empty, then removed', async () => {
  const run = async (mocks) => {
    await a.call('mock_response', { mocks });
    return (await a.call('open', { url: origin })).text;
  };
  assert.match(await run([{ operation: 'Products', mode: 'error', message: 'nope' }]), /Failed: nope/);
  assert.match(await run([{ operation: 'Products', mode: 'empty' }]), /No products/);
  assert.match(await run([]), /Tea/);
});

test('blocked and unknown hosts are refused', async () => {
  assert.ok((await a.call('open', { url: 'http://blocked.test/' })).error);
  assert.ok((await a.call('open', { url: 'https://example.com/' })).error);
  assert.equal((await a.call('act', { steps: [{ do: 'click', target: { text: 'Out' } }] })).json().ok, true);
  assert.match((await a.call('snapshot')).text, /# Products/);
});

test('redirects, trailing dots and odd account names do not get past the host rules', async () => {
  const away = await a.call('open', { url: `${origin}/away` });
  assert.ok(away.error, away.text);
  assert.doesNotMatch(away.text, /# Products/);
  const dotted = await a.call('open', { url: `http://blocked.test.:${new URL(origin).port}/` });
  assert.match(dotted.text, /not in agentHosts/);
  const odd = await a.call('login_as', { account: '../../../escape' });
  assert.match(odd.text, /account may only hold/);
  await a.call('open', { url: origin });
});

test('accounts do not share cookies and cannot be used twice', async () => {
  const one = await a.call('login_as', { account: 'one' });
  const two = await b.call('login_as', { account: 'two' });
  assert.match(one.text, /cookie:who=one/);
  assert.match(two.text, /cookie:who=two/);
  assert.match((await b.call('login_as', { account: 'one' })).text, /in use by another session/);
  assert.ok((await b.call('snapshot', { tab: one.json().tab })).error);
});

test('screenshots, sizes and compare', async () => {
  const { files } = (await a.call('screenshot', { widths: [1280, 375] })).json();
  const width = (f) => readFileSync(f).readUInt32BE(16);
  const ratio = width(files[0]) / 1280;
  assert.ok(ratio >= 1, `ratio ${ratio}`);
  assert.equal(width(files[1]), 375 * ratio);
  const [first] = (await a.call('screenshot')).json().files;
  assert.equal((await a.call('compare', { before: first, after: first })).json().changedPercent, 0);
  await a.call('act', { steps: [{ do: 'fill', target: '#name', value: 'changed' }] });
  const [second] = (await a.call('screenshot')).json().files;
  assert.ok((await a.call('compare', { before: first, after: second })).json().changedPercent > 0);
  assert.ok((await a.call('screenshot', { path: '/etc/x.png' })).error);
});

test('clicks land in a viewport larger than the window', async () => {
  await a.call('viewport', { width: 2200, height: 1400 });
  assert.match((await a.call('act', { steps: [{ do: 'click', target: '#far' }] })).text, /far clicked/);
  await a.call('viewport');
});

test('the agent cursor never blocks clicks or shows in snapshots and screenshots', async () => {
  const [before] = (await a.call('screenshot')).json().files;
  assert.equal((await a.call('act', { steps: [{ do: 'hover', target: '#who' }] })).json().ok, true);
  const [after] = (await a.call('screenshot')).json().files;
  const diff = (await a.call('compare', { before, after })).json();
  assert.equal(diff.changedPercent, 0, JSON.stringify(diff));
  assert.ok(!(await a.call('snapshot')).text.split('\n').includes('test'));
  assert.equal((await a.call('act', { steps: [{ do: 'click', target: '#search' }, { do: 'click', target: '#search' }] })).json().ok, true);
});

test('tabs close when their session ends', async () => {
  await b.close();
  await new Promise((r) => setTimeout(r, 500));
  const c = await client();
  const r = await c.call('login_as', { account: 'two' });
  await c.close();
  assert.ok(!r.error, r.text);
});
