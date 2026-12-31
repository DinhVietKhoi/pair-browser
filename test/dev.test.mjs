import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { setups } from '../src/agents.mjs';
import { homeFor } from '../src/shared-paths.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('only a run from source keeps its data apart', () => {
  assert.equal(basename(homeFor({}, true)), 'pair-browser-dev');
  assert.equal(basename(homeFor({}, false)), 'pair-browser');
  assert.equal(basename(homeFor({ PAIR_ISOLATED: '1' }, true)), 'pair-browser');
  assert.equal(homeFor({ PAIR_HOME: '/somewhere' }, true), '/somewhere');
});

test('the commands that connect an agent to a run from source do not take the name of the installed app', () => {
  const dev = setups('/bin/electron', '/src/server.mjs', false, '/data/Application Support/pair-browser-dev');
  assert.match(dev.claude, /^claude mcp add pair-browser-dev -s user -e ELECTRON_RUN_AS_NODE=1 -e PAIR_HOME='\/data\/Application Support\/pair-browser-dev' -- /);
  assert.deepEqual(Object.keys(JSON.parse(dev.json).mcpServers), ['pair-browser-dev']);
  assert.match(setups('/bin/app', '/data/mcp.mjs', false).claude, /^claude mcp add pair-browser -s user -e ELECTRON_RUN_AS_NODE=1 -- /);
});

test('a run from source opens beside the installed app and leaves its data alone', { timeout: 60_000 }, async () => {
  const user = mkdtempSync(join(tmpdir(), 'pair-dev-'));
  const env = { ...process.env, HOME: user, APPDATA: join(user, 'AppData'), XDG_CONFIG_HOME: join(user, '.config'), PAIR_HIDDEN: '1' };
  for (const name of ['PAIR_HOME', 'PAIR_CONFIG', 'PAIR_ISOLATED', 'ELECTRON_RUN_AS_NODE']) delete env[name];
  const data = { darwin: join(user, 'Library', 'Application Support'), win32: env.APPDATA }[process.platform] ?? env.XDG_CONFIG_HOME;
  const installed = join(data, 'pair-browser');
  const dev = join(data, 'pair-browser-dev');
  mkdirSync(installed, { recursive: true });
  writeFileSync(join(installed, 'config.mjs'), 'export default { checkUpdates: false };');
  writeFileSync(join(installed, 'launch.json'), 'installed');
  const run = () => spawn(createRequire(import.meta.url)('electron'), [ROOT, '--use-mock-keychain', ...(process.env.CI ? ['--no-sandbox'] : [])], { env, stdio: ['ignore', 'pipe', 'ignore'] });
  const first = run();
  let second;
  try {
    for (const end = Date.now() + 20_000; !existsSync(join(dev, 'launch.json')) && Date.now() < end; ) await sleep(100);
    assert.equal(JSON.parse(readFileSync(join(dev, 'launch.json'), 'utf8')).args.length, 1);
    second = run();
    let said = '';
    second.stdout.on('data', (d) => (said += d));
    await new Promise((r) => second.once('close', r));
    assert.match(said, /already running/);
    assert.equal(first.exitCode, null);
    assert.deepEqual(readdirSync(installed).sort(), ['config.mjs', 'launch.json']);
    assert.equal(readFileSync(join(installed, 'launch.json'), 'utf8'), 'installed');
  } finally {
    second?.kill();
    if (first.exitCode === null && first.signalCode === null) {
      const gone = new Promise((r) => first.once('exit', r));
      first.kill();
      await gone;
    }
    rmSync(user, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});

test('a private browser started for a run from source takes the config of the installed app until it has its own', { timeout: 60_000 }, async () => {
  const user = mkdtempSync(join(tmpdir(), 'pair-dev-iso-'));
  const env = { ...process.env, HOME: user, APPDATA: join(user, 'AppData'), XDG_CONFIG_HOME: join(user, '.config') };
  for (const name of ['PAIR_HOME', 'PAIR_CONFIG', 'PAIR_ISOLATED', 'ELECTRON_RUN_AS_NODE', 'PAIR_ARGS']) delete env[name];
  const data = { darwin: join(user, 'Library', 'Application Support'), win32: env.APPDATA }[process.platform] ?? env.XDG_CONFIG_HOME;
  const dev = join(data, 'pair-browser-dev');
  const got = join(user, 'got');
  mkdirSync(dev, { recursive: true });
  writeFileSync(join(dev, 'launch.json'), JSON.stringify({ command: process.execPath, args: ['-e', `require('fs').writeFileSync(${JSON.stringify(got)}, JSON.stringify([process.env.PAIR_CONFIG, process.env.PAIR_FLOWS ?? '']))`, '--'] }));
  const start = async () => {
    rmSync(got, { force: true });
    const run = spawn(process.execPath, ['-e', `import(${JSON.stringify(new URL('../src/isolated.mjs', import.meta.url).href)}).then(async ({ startIsolated }) => { const app = startIsolated({ args: [] }); await new Promise((r) => app.child.once('exit', r)); await app.stop(); })`], { env: { ...env, PAIR_HOME: dev }, stdio: 'inherit' });
    await new Promise((r) => run.once('exit', r));
    return JSON.parse(readFileSync(got, 'utf8'));
  };
  try {
    assert.deepEqual(await start(), [join(data, 'pair-browser', 'config.mjs'), join(dev, 'flows')]);
    writeFileSync(join(dev, 'config.mjs'), 'export default {};');
    assert.deepEqual(await start(), [join(dev, 'config.mjs'), '']);
  } finally {
    rmSync(user, { recursive: true, force: true });
  }
});

test('a run from source reads the installed config, and keeps its flows with its own data', { timeout: 60_000 }, async () => {
  const user = mkdtempSync(join(process.platform === 'win32' ? tmpdir() : '/tmp', 'pd-'));
  const env = { ...process.env, HOME: user, APPDATA: join(user, 'AppData'), XDG_CONFIG_HOME: join(user, '.config'), PAIR_HIDDEN: '1' };
  for (const name of ['PAIR_HOME', 'PAIR_CONFIG', 'PAIR_ISOLATED', 'ELECTRON_RUN_AS_NODE']) delete env[name];
  const data = { darwin: join(user, 'Library', 'Application Support'), win32: env.APPDATA }[process.platform] ?? env.XDG_CONFIG_HOME;
  const installed = join(data, 'pair-browser');
  const dev = join(data, 'pair-browser-dev');
  mkdirSync(installed, { recursive: true });
  writeFileSync(join(installed, 'config.mjs'), "export default { checkUpdates: false, profiles: [{ id: 'fromInstalled', label: 'From installed' }] };");
  const web = createServer((q, r) => r.writeHead(200, { 'content-type': 'text/html' }).end('<title>Page</title><h1>ready</h1>'));
  await new Promise((r) => web.listen(0, r));
  const run = spawn(createRequire(import.meta.url)('electron'), [ROOT, '--remote-debugging-port=9441', '--use-mock-keychain', ...(process.env.CI ? ['--no-sandbox'] : [])], { env, stdio: 'ignore' });
  const client = new Client({ name: 'claude-code', version: '1' });
  let ws;
  try {
    let ui;
    for (const end = Date.now() + 20_000; !(ui && existsSync(join(dev, 'launch.json'))) && Date.now() < end; await sleep(200)) ui = (await fetch('http://127.0.0.1:9441/json/list').then((r) => r.json()).catch(() => [])).find((t) => t.url.includes('ui/index.html'));
    ws = new WebSocket(ui.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    const reply = new Promise((r) => (ws.onmessage = (m) => r(JSON.parse(m.data).result.result.value)));
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { returnByValue: true, awaitPromise: true, expression: `new Promise((done) => { const look = setInterval(() => { if (typeof state === 'undefined' || !state?.profiles) return; clearInterval(look); done(state.profiles.map((p) => p.id)); }, 50); })` } }));
    assert.ok((await reply).includes('fromInstalled'));
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src/mcp/server.mjs')], env: { ...env, PAIR_HOME: dev } }));
    const url = `http://localhost:${web.address().port}/`;
    const opened = await client.callTool({ name: 'open', arguments: { url, new_tab: true } });
    const { tab } = JSON.parse(opened.content[0].text.split('\n')[0]);
    const saved = await client.callTool({ name: 'save_flow', arguments: { tab, name: 'mine', start: url, steps: [{ do: 'wait', text: 'ready' }] } });
    assert.ok(!saved.isError, saved.content[0].text);
    assert.ok(readdirSync(join(dev, 'flows'), { recursive: true }).some((f) => f.endsWith('mine.json')), saved.content[0].text);
    assert.ok(!existsSync(join(installed, 'flows')));
  } finally {
    await client.close().catch(() => {});
    ws?.close();
    web.close();
    if (run.exitCode === null && run.signalCode === null) {
      const gone = new Promise((r) => run.once('exit', r));
      run.kill();
      await gone;
    }
    rmSync(user, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});
