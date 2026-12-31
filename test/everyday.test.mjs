import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { parseCsv } from '../src/app/csv.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PORT = 9371;
const home = mkdtempSync(join(tmpdir(), 'pair-day-'));
const env = { ...process.env, PAIR_LANG: 'en', PAIR_HOME: home, PAIR_HIDDEN: '1' };
delete env.ELECTRON_RUN_AS_NODE;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let app;
let web;
let base;
let ui;

const targets = () => fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).catch(() => []);
async function until(what, fn, ms = 10_000) {
  const end = Date.now() + ms;
  let v;
  while (Date.now() < end) {
    v = await fn();
    if (v) return v;
    await sleep(100);
  }
  assert.fail(`timed out: ${what}`);
}
async function attach(re, raw = false) {
  const t = await until(`page ${re}`, async () => (await targets()).find((x) => re.test(x.url)), 20_000);
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (e) => waiting.get(JSON.parse(e.data).id)?.(JSON.parse(e.data).result);
  if (raw)
    return (method, params) =>
      new Promise((r) => {
        waiting.set(++n, r);
        ws.send(JSON.stringify({ id: n, method, params }));
      });
  return (expression) =>
    new Promise((resolve, reject) => {
      const late = setTimeout(() => reject(new Error(`no answer in 30 s: ${expression.slice(0, 200)}`)), 30_000);
      waiting.set(++n, (r) => (clearTimeout(late), !r) ? reject(new Error(`the page went away: ${expression.slice(0, 200)}`)) : (r.exceptionDetails ? reject(new Error(r.exceptionDetails.exception?.description)) : resolve(r.result.value)));
      ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
    });
}
const cmd = (name, args = {}) => ui(`pair.cmd(${JSON.stringify(name)}, ${JSON.stringify(args)})`);
const state = () => ui('state');
const open = async (path) => {
  await cmd('new');
  await cmd('go', { url: `${base}${path}` });
  return until(path, async () => (await state()).tabs.find((t) => t.url.endsWith(path) && t.title === `Page ${path}`));
};
async function start() {
  app = spawn(createRequire(import.meta.url)('electron'), [ROOT, `--remote-debugging-port=${PORT}`, '--use-mock-keychain', ...(process.env.CI ? ['--no-sandbox'] : [])], { env, stdio: 'ignore' });
  ui = await attach(/ui\/index\.html/);
  await until('first state', () => ui("typeof state !== 'undefined' && !!state"));
}
const stop = async () => {
  if (app.exitCode !== null || app.signalCode !== null) return;
  const gone = new Promise((r) => app.once('exit', r));
  app.kill();
  await gone;
};

before(async () => {
  const built = await build({ stdin: { contents: `import { createRoot } from 'react-dom/client'; import { createElement } from 'react'; function Counter() { return createElement('button', null, 'n'); } createRoot(document.getElementById('r')).render(createElement(Counter));`, resolveDir: ROOT }, bundle: true, write: false, define: { 'process.env.NODE_ENV': '"development"' } });
  const reactApp = built.outputFiles[0].text;
  web = createServer((q, r) => {
    if (q.url === '/file') return r.writeHead(200, { 'content-disposition': 'attachment; filename="report.csv"' }).end('a,b');
    if (q.url === '/data.json') return r.writeHead(200, { 'content-type': 'application/json' }).end('{"orders":[{"id":7}]}');
    if (q.url.startsWith('/api/items')) return r.writeHead(200, { 'content-type': 'application/json' }).end('{"items":[{"id":1}],"total":1}');
    r.setHeader('content-type', 'text/html');
    if (q.url.startsWith('/google/ListAccounts')) return q.method !== 'POST' || !/SID=/.test(q.headers.cookie) ? r.writeHead(400).end() : r.end(JSON.stringify(['gaia.l.a.r', [['gaia.l.a', 1, 'Lan Tran', 'lan@example.com', '', 1, 1, 0]]]));
    if (q.url === '/article') return r.end(`<title>Page /article</title><nav>MENU</nav><article><h1>Rice</h1>${'<p>' + 'Rice grows in wet fields. '.repeat(20) + '</p><p onclick="x()">Second <a href="javascript:alert(1)">bad</a></p>'}</article>`);
    if (q.url === '/react.js') return r.writeHead(200, { 'content-type': 'text/javascript' }).end(reactApp);
    if (q.url === '/react') return r.end('<title>Page /react</title><div id="r"></div><script src="/react.js"></script>');
    if (q.url === '/releases') return r.end(JSON.stringify(['v0.0.1', 'v99.1.0', 'v99.0.9', 'nightly'].map((tag_name) => ({ tag_name, assets: [{}] })).concat({ tag_name: 'v100.0.0', draft: true, assets: [{}] })));
    if (q.url === '/form') return r.end('<title>Page /form</title><label>Name <input id="name"></label><label><input type="checkbox"> Agree</label><button onclick="this.nextElementSibling.textContent = `Hi ${document.getElementById(String.fromCharCode(110,97,109,101)).value} ${document.querySelector(String.fromCharCode(91)+`type=checkbox]`).checked}`">Save</button><p id="out"></p>');
    if (q.url === '/login') return r.end('<title>Page /login</title><form action="/home"><input type="email"><input type="password"><button>Sign in</button></form>');
    r.end(`<meta name="viewport" content="width=device-width"><title>Page ${q.url}</title><h1>needle ${q.url} needle</h1><input id="name">`);
  });
  await new Promise((r) => web.listen(0, r));
  env.PAIR_GOOGLE = `http://localhost:${web.address().port}/google`;
  env.PAIR_RELEASES = `http://localhost:${web.address().port}/releases`;
  base = `http://site.localhost:${web.address().port}`;
  writeFileSync(join(home, 'config.mjs'), `export default { agentHosts: ['localhost'], downloadsDir: ${JSON.stringify(join(home, 'downloads'))}, shotsDir: ${JSON.stringify(join(home, 'shots'))} }`);
  writeFileSync(join(home, 'adblock.json'), '{"on":false}');
  const danger = Buffer.alloc(8);
  danger.writeDoubleLE(createHash('sha256').update('bad.localhost').digest().readUIntBE(0, 6));
  writeFileSync(join(home, 'dangerous-hosts.bin'), danger);
  await start();
});
after(async () => {
  await stop();
  web.close();
  const crashes = existsSync(join(home, 'errors.log')) ? readFileSync(join(home, 'errors.log'), 'utf8') : '';
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  assert.equal(crashes, '');
});

test('web pages get the full width and nothing is recorded', async () => {
  await open('/a');
  const page = await attach(/site\.localhost.*\/a$/);
  await page(`fetch('/x').then(() => console.error('secret'))`);
  await sleep(500);
  assert.equal(await ui(`getComputedStyle(document.querySelector('aside')).display`), 'none');
  assert.equal((await state()).errors.length, 0);
});

test('agents see dev tabs but not other sites the user has open', async () => {
  const c = new Client({ name: 'claude-code', version: '1' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src/mcp/server.mjs')], env }));
  const list = JSON.parse((await c.callTool({ name: 'tabs', arguments: {} })).content[0].text);
  assert.equal(list.tabs.length, 0);
  const direct = await c.callTool({ name: 'snapshot', arguments: { tab: 'active' } });
  assert.ok(direct.isError);
  assert.doesNotMatch(direct.content[0].text, /needle/);
  await c.close();
});

test('bookmarks, history suggestions and find in page', async () => {
  await cmd('bookmark');
  await until('star', async () => (await state()).starred);
  await until('the bookmarks bar', () => ui("!$('shelf').hidden && document.querySelectorAll('#shelf > div button').length === 1"));
  assert.equal(await ui("$('shelf').lastElementChild.hidden"), true);
  const had = (await state()).tabs.length;
  await ui("document.querySelector('#shelf > div button').dispatchEvent(new MouseEvent('click', { ctrlKey: true })); 0");
  await until('opened in a new tab', async () => { const s = await state(); return s.tabs.length === had + 1 && s.tabs.find((t) => t.id === s.active)?.url.endsWith('/a'); });
  await cmd('close', { id: (await state()).active });
  await until('back on the first tab', async () => (await state()).starred);
  await cmd('setting', { name: 'shelf', value: false });
  await until('no bar', () => ui("$('shelf').hidden"));
  await cmd('setting', { name: 'shelf', value: true });
  await until('the bar again', () => ui("!$('shelf').hidden"));
  assert.match((await cmd('suggest', { text: 'page /a' }))[0].url, /\/a$/);
  await ui(`window.pair.on('found', (f) => (window.hits = f.of))`);
  await cmd('find', { text: 'needle' });
  await until('two matches', () => ui('window.hits === 2'));
  await cmd('find');
});

test('idle tabs sleep, typed-in tabs do not, and a click wakes them with history', async () => {
  const a = (await state()).tabs.find((t) => t.url.endsWith('/a'));
  await cmd('go', { url: `${base}/a2` });
  await until('/a2', async () => (await state()).tabs.find((t) => t.title === 'Page /a2'));
  await open('/b');
  await cmd('sleepNow');
  await until('asleep', async () => (await state()).tabs.find((t) => t.id === a.id)?.asleep);
  assert.ok(!(await targets()).some((t) => t.url.endsWith('/a2')), 'the page still runs');
  await cmd('activate', { id: a.id });
  const page = await attach(/\/a2$/);
  await until('history kept', () => page('history.length > 1'));
  await cmd('back');
  await until('back works', async () => (await state()).tabs.find((t) => t.id === a.id)?.title === 'Page /a');
});

test('downloads are saved without a dialog and reported', async () => {
  await ui(`window.notices = []; window.pair.on('notice', (n) => window.notices.push(n.text))`);
  await cmd('go', { url: `${base}/file` });
  await until('saved', () => ui(`window.notices.some((t) => /^Saved report/.test(t))`));
  assert.equal(readFileSync(join(home, 'downloads', 'report.csv'), 'utf8'), 'a,b');
});

test('a page that fails to load says why and can be retried', async () => {
  await cmd('go', { url: 'http://localhost:9' });
  await until('error', () => ui(`!document.getElementById('failed').hidden && /could not|Nothing is answering/.test(document.getElementById('why').textContent)`));
  await cmd('go', { url: `${base}/c` });
  await until('recovered', () => ui(`document.getElementById('failed').hidden && state.tabs.some((t) => t.title === 'Page /c')`));
});

test('tabs can be reordered', async () => {
  const ids = (await state()).tabs.map((t) => t.id);
  await cmd('move', { id: ids.at(-1), before: ids[0] });
  await until('moved', async () => (await state()).tabs[0].id === ids.at(-1));
});

const evalIn = async (target, expression) => {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  const value = await new Promise((r) => {
    ws.onmessage = (e) => r(JSON.parse(e.data).result.result.value);
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression } }));
  });
  ws.close();
  return value;
};

test('dangerous sites are stopped until the user insists', async () => {
  await cmd('go', { url: `http://bad.localhost:${web.address().port}/trap` });
  await until('warning', () => ui(`document.getElementById('what').textContent === 'This site looks dangerous' && !document.getElementById('anyway').hidden`));
  await cmd('openAnyway');
  await until('opened', async () => (await state()).tabs.some((t) => t.title === 'Page /trap'));
});

test('profiles keep separate cookies and names are unique', async () => {
  await open('/me');
  await (await attach(/\/me$/))(`document.cookie = 'who=first'`);
  assert.ok((await cmd('saveProfile', { label: 'Manager' })).id);
  assert.match((await cmd('saveProfile', { label: 'manager' })).error, /already/);
  const { id } = await until('profile', async () => (await state()).profiles.find((p) => p.label === 'Manager'));
  await cmd('openAs', { profile: id });
  await until('active profile', async () => (await state()).profile === id);
  const pages = await until('two pages', async () => {
    const list = (await targets()).filter((t) => t.url.endsWith('/me'));
    return list.length === 2 && list;
  });
  assert.deepEqual((await Promise.all(pages.map((p) => evalIn(p, 'document.cookie')))).sort(), ['', 'who=first']);
});

test('profiles are edited, show who is signed in and can keep their tabs apart', async () => {
  const find = async (label) => (await state()).profiles.find((p) => p.label === label);
  const { id } = await find('Manager');
  assert.equal((await cmd('saveProfile', { id, label: 'Boss', color: '#0e8fa3' })).id, id);
  assert.match((await cmd('saveProfile', { id: 'default', label: 'boss' })).error, /already/);
  await cmd('saveProfile', { id: 'default', label: 'Me' });
  await until('new names', async () => (await find('Boss'))?.color === '#0e8fa3' && (await state()).tabs.some((t) => t.label === 'Boss') && (await find('Me'))?.id === 'default');
  assert.equal((await find('Boss')).account, null);
  await open('/google-in');
  await cmd('switchProfile', { id });
  await cmd('new');
  await cmd('go', { url: `${base.replace('site.', '')}/signs-in` });
  const page = await attach(/\/signs-in$/);
  await page(`document.cookie = 'SID=1; path=/'`);
  await until('the account', async () => (await find('Boss')).account?.email === 'lan@example.com');
  assert.equal((await find('Me')).account, null);
  await until('only its tabs', async () => (await state()).tabs.every((t) => t.label === 'Boss'));
  await cmd('switchProfile', { id: 'default' });
  await until('the other tabs and a new one', async () => {
    const s = await state();
    return s.profile === 'default' && s.tabs.every((t) => t.label === 'Me') && s.tabs.find((t) => t.id === s.active)?.url === '';
  });
  const blanks = async () => (await state()).tabs.filter((t) => !t.url).length;
  const before = await blanks();
  await cmd('switchProfile', { id });
  await cmd('switchProfile', { id: 'default' });
  await until('back again', async () => (await state()).profile === 'default');
  assert.equal(await blanks(), before, 'the empty tab is used again');
  await cmd('saveProfile', { id: 'default', label: 'Default' });
  await cmd('switchProfile', { id });
  const left = await until('the tabs of Boss', async () => (await state()).tabs.find((t) => t.label === 'Boss' && t.url.endsWith('/google-in')));
  await cmd('close', { id: left.id });
  await cmd('switchProfile', { id: 'default' });
  const me = await until('the tabs of Default', async () => (await state()).tabs.findLast((t) => t.label === 'Default' && t.url.endsWith('/me')));
  await cmd('activate', { id: me.id });
});

test('the tools say what they do, and the side panel closes and opens', async () => {
  await ui('showTools()');
  const rows = JSON.parse(await ui("JSON.stringify([...document.querySelectorAll('#drop .option')].map((o) => [o.querySelector('b').textContent, o.querySelector('.dim').textContent, !!o.querySelector('input, button')]))"));
  assert.ok(rows.length >= 7);
  for (const [name, about, control] of rows) assert.ok(name && about.length > 15 && control, name);
  await ui('hide()');
  await cmd('new');
  await cmd('go', { url: `${base.replace('site.', '')}/side` });
  await until('dev page', async () => (await state()).dev);
  const shown = () => ui("getComputedStyle(document.querySelector('aside')).display !== 'none'");
  await until('panel', shown);
  const narrow = await ui("$('stage').getBoundingClientRect().width");
  await ui("document.getElementById('shut-side').click()");
  await until('panel closed', async () => !(await shown()));
  assert.ok((await ui("$('stage').getBoundingClientRect().width")) > narrow + 200);
  await ui('showTools()');
  await ui(`document.querySelector('#drop input[aria-label="Side panel"]').click()`);
  await until('panel open again', shown);
  await ui('hide()');
});

test('a pinned tool keeps its icon in the bar and works from there', async () => {
  await ui('showTools()');
  await ui(`document.querySelector('#drop .pin[aria-label="Pin Side panel to the bar"]').click()`);
  await until('its icon', () => ui(`!!document.querySelector('#pins [data-tool=side]') && !document.getElementById('pins').hidden`));
  await ui('hide()');
  const before = (await state()).side;
  await ui(`document.querySelector('#pins [data-tool=side]').click()`);
  await until('switched', async () => (await state()).side === !before && (await ui(`document.querySelector('#pins [data-tool=side]').getAttribute('aria-pressed')`)) === String(!before));
  await ui(`document.querySelector('#pins [data-tool=side]').click()`);
  await until('and back', async () => (await state()).side === before);
  await cmd('pinTool', { id: 'nothing', on: true });
  assert.deepEqual((await state()).pins, ['side']);
  await cmd('pinTool', { id: 'side', on: false });
  await until('gone', () => ui(`document.getElementById('pins').hidden`));
});

test('the tab strip groups tabs by profile, and a group opens where it was left', async () => {
  const { id } = (await state()).profiles.find((p) => p.label === 'Boss');
  await cmd('switchProfile', { id });
  await open('/of-boss');
  const strip = () => ui(`[...document.querySelectorAll('#tabs > .bunch')].map((b) => b.firstChild.textContent + ':' + b.lastChild.textContent + ':' + b.classList.contains('open'))`);
  const count = async (who) => (await state()).profiles.find((p) => p.label === who).tabs;
  await until('Boss is open', async () => { const s = await strip(); return s.includes(`Default:${await count('Default')}:false`) && s.includes(`Boss:${await count('Boss')}:true`) && s.filter((x) => x.endsWith('true')).length === 1; });
  await ui(`[...document.querySelectorAll('#tabs > .bunch')].find((b) => b.firstChild.textContent === 'Default').click()`);
  await until('Default is open', async () => (await state()).profile === 'default' && (await strip()).includes(`Default:${await count('Default')}:true`) && (await strip()).includes(`Boss:${await count('Boss')}:false`));
  assert.equal(await ui(`document.querySelectorAll('#tabs > .add').length`), 1);
  await ui(`[...document.querySelectorAll('#tabs > .bunch')].find((b) => b.firstChild.textContent === 'Boss').click()`);
  await until('the same page again', async () => { const s = await state(); return s.tabs.find((t) => t.id === s.active)?.url.endsWith('/of-boss'); });
  await cmd('switchProfile', { id: 'default' });
  await until('Default', async () => (await state()).profile === 'default');
});

test('closing tabs never touches the tabs of another profile', async () => {
  const { id } = (await state()).profiles.find((p) => p.label === 'Boss');
  await cmd('switchProfile', { id });
  await until('Boss', async () => (await state()).profile === id);
  const others = (await state()).profiles.find((p) => p.id === 'default').tabs;
  for (const t of (await state()).tabs.filter((t) => t.label === 'Boss' && t.url)) await cmd('close', { id: t.id });
  await until('still in the profile', async () => {
    const s = await state();
    return s.profile === id && s.tabs.length > 0 && s.tabs.every((t) => t.label === 'Boss' && !t.url);
  });
  assert.equal((await state()).profiles.find((p) => p.id === 'default').tabs, others);
  await cmd('switchProfile', { id: 'default' });
  const kept = await until('the others are here', async () => (await state()).tabs.findLast((t) => t.label === 'Default' && t.url.endsWith('/me')));
  await cmd('activate', { id: kept.id });
});

test('the grid shows one page at three sizes', async () => {
  await cmd('sizes');
  await until('three cells', () => ui(`document.querySelectorAll('.cell').length === 3`));
  await until('page widths', async () => {
    const widths = await Promise.all((await targets()).filter((t) => t.url.endsWith('/me')).map((p) => evalIn(p, 'innerWidth')));
    return [1440, 768].every((w) => widths.some((x) => Math.abs(x - w) < 20));
  });
  await cmd('grid');
  await until('closed', async () => !(await state()).grid);
});

test('the grid takes sleeping tabs too, and a link opened from it joins it', async () => {
  for (const p of ['/g1', '/g2', '/g3']) await open(p);
  await cmd('sleepNow');
  const mine = async () => (await state()).tabs.filter((t) => /\/g[1-9]$/.test(t.url));
  await until('asleep', async () => (await mine()).filter((t) => t.asleep).length === 2);
  await cmd('grid', { ids: (await mine()).map((t) => t.id) });
  await until('all in the grid', async () => {
    const s = await state();
    return (await mine()).every((t) => s.grid?.includes(t.id) && !t.asleep);
  });
  const page = await attach(/site\.localhost.*\/g3$/);
  await page(`document.body.innerHTML = '<a id="l" target="_blank" href="/g4">go</a>'; 0`);
  const send = await attach(/site\.localhost.*\/g3$/, true);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 60, y: 60, button: 'left', clickCount: 1 });
  await page(`window.open('/g4'); 0`);
  await until('the link in the grid', async () => {
    const s = await state();
    const t = s.tabs.find((x) => x.url.endsWith('/g4'));
    return t && s.grid?.includes(t.id) && s.grid.indexOf(t.id) === s.grid.indexOf((await mine()).find((x) => x.url.endsWith('/g3')).id) + 1;
  });
  await cmd('grid');
  for (const t of await mine()) await cmd('close', { id: t.id });
});

test('the grid can show profiles, each with its own tabs', async () => {
  const { id } = await cmd('saveProfile', { label: 'Second', color: '#2f6fed' });
  await cmd('new', { profile: 'default' });
  await cmd('go', { url: `${base}/p1` });
  await until('/p1', async () => (await state()).tabs.some((t) => t.url.endsWith('/p1') && t.title === 'Page /p1'));
  await cmd('new', { profile: id });
  for (const path of ['/p2', '/p3']) {
    if (path === '/p3') await cmd('new', { profile: id });
    await cmd('go', { url: `${base}${path}` });
    await until(path, async () => (await state()).tabs.some((t) => t.url.endsWith(path) && t.title === `Page ${path}`));
  }
  await cmd('grid', { by: 'profiles' });
  const shown = async () => { const s = await state(); return (s.grid ?? []).map((x) => s.tabs.find((t) => t.id === x)).map((t) => `${t.profile === id ? 'second' : t.profile} ${t.url.split('/').pop()}`); };
  await until('one cell for each', async () => (await shown()).filter((x) => /^(default|second)/.test(x)).join() === 'default p1,second p3');
  await until('chips', () => ui(`[...document.querySelectorAll('.cell')].at(-1).querySelectorAll('.mate').length === 2`));
  await ui(`[...document.querySelectorAll('.cell')].at(-1).querySelector('.mate button').click()`);
  await until('switched inside the cell', async () => (await shown()).filter((x) => /^(default|second)/.test(x)).join() === 'default p1,second p2');
  await cmd('close', { id: (await state()).active });
  await until('the other tab takes its place', async () => (await shown()).filter((x) => /^(default|second)/.test(x)).join() === 'default p1,second p3');
  await cmd('close', { id: (await state()).tabs.find((t) => t.url.endsWith('/p3')).id });
  await until('cell gone', async () => (await shown()).filter((x) => /^(default|second)/.test(x)).join() === 'default p1');
  await cmd('grid', { by: 'tabs' });
  await cmd('grid');
});

test('an agent shows up as soon as its session starts and gets the shared rules', async (t) => {
  const folder = join(home, 'my-shop');
  mkdirSync(folder, { recursive: true });
  const settled = join(home, 'claude-config');
  mkdirSync(join(settled, 'sessions'), { recursive: true });
  writeFileSync(join(settled, 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, name: 'Checkout page', status: 'idle' }));
  const client = new Client({ name: 'codex-mcp-client', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src', 'mcp', 'server.mjs')], cwd: folder, env: { ...env, CLAUDE_CONFIG_DIR: settled } }));
  t.after(() => client.close().catch(() => {}));
  assert.match(client.getInstructions(), /same for every agent/);
  await until('the agent', async () => (await state()).sessions.some((a) => a.name === 'Codex' && a.folder === 'my-shop' && a.title === 'Checkout page' && a.status === 'idle' && !a.used));
  assert.equal(await ui(`document.getElementById('agents').lastChild.textContent`), 'Agent ready');
  await until('chip', () => ui(`!document.getElementById('agents').hidden && /Checkout page in my-shop/.test(document.getElementById('agents').title)`));
  await ui(`showSettings('Agents')`);
  assert.match(await until('listed', () => ui(`document.getElementById('here')?.textContent`)), /Checkout page.*Codex.*my-shop.*waiting for you.*Not using the browser/);
  await ui('hide()');
  await client.callTool({ name: 'tabs', arguments: {} });
  await until('its name in the bar', () => ui(`document.getElementById('agents').lastChild.textContent === 'Checkout page'`));
  await client.close();
  await until('gone', async () => !(await state()).sessions.length);
});

test('JSON is shown as a tree', async () => {
  await cmd('new');
  await cmd('go', { url: `${base}/data.json` });
  const page = await attach(/data\.json$/);
  await until('tree', () => page(`document.querySelectorAll('details').length === 3 && /orders/.test(document.body.innerText)`));
});

test('password files of other browsers are understood', () => {
  const file = 'name,url,username,password\r\na,https://a.example/login,me,"p,""1"""\r\nb,http://plain.example,me,x\r\n';
  assert.deepEqual(parseCsv(file), [{ origin: 'https://a.example', user: 'me', pass: 'p,"1"' }]);
  assert.throws(() => parseCsv('a,b\n1,2'), /columns/);
});

test('a typed password is offered, saved encrypted and filled only on its own site', { skip: process.platform === 'linux' }, async () => {
  const site = `http://localhost:${web.address().port}`;
  await cmd('new');
  await cmd('go', { url: `${site}/login` });
  const send = await attach(/localhost:\d+\/login$/, true);
  const focus = (type) => send('Runtime.evaluate', { expression: `document.querySelector('[type=${type}]').focus()` });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await focus('email');
  await send('Input.insertText', { text: 'me@example.com' });
  await focus('password');
  await send('Input.insertText', { text: 'hunter2-secret' });
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' && { text: '\r' }) });
  const offer = await until('offer', async () => (await state()).offer);
  assert.deepEqual([offer.user, offer.update], ['me@example.com', false]);
  assert.doesNotMatch(JSON.stringify(await state()), /hunter2/);
  await cmd('answerOffer', { choice: 'save' });
  assert.equal((await cmd('logins')).length, 1);
  assert.doesNotMatch(readFileSync(join(home, 'logins.bin')).toString('latin1'), /hunter2/);
  await cmd('go', { url: `${site}/login` });
  await sleep(500);
  const press = await attach(/\/\/localhost:\d+\/login$/, true);
  const read = (await press('Runtime.evaluate', { expression: `document.querySelector('[type=password]').value`, returnByValue: true })).result.value;
  assert.equal(read, '');
  for (const type of ['mousePressed', 'mouseReleased']) await press('Input.dispatchMouseEvent', { type, x: 300, y: 300, button: 'left', clickCount: 1 });
  const again = await attach(/\/\/localhost:\d+\/login$/);
  await until('filled', () => again(`document.querySelector('[type=password]')?.value === 'hunter2-secret'`));
  await cmd('go', { url: `${base}/login` });
  const other = await attach(/site\.localhost.*\/login$/);
  await sleep(1500);
  assert.equal(await other(`document.querySelector('[type=password]').value`), '');
});

const agent = async (name, args) => {
  const c = new Client({ name: 'claude-code', version: '1' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src/mcp/server.mjs')], env }));
  const { content } = await c.callTool({ name, arguments: args });
  await c.close();
  return content[0].text;
};

test('Pick works on a new tab, and a page cannot send picks by itself', async () => {
  await cmd('new');
  await cmd('go', { url: `http://localhost:${web.address().port}/pick` });
  const page = await attach(/\/\/localhost:\d+\/pick$/);
  await until('dev tab', async () => (await state()).dev);
  await page(`window.__pairPicked?.(JSON.stringify({ state: 'sent', note: 'do evil', element: 'x', text: '', chain: [] }))`);
  await sleep(300);
  assert.equal((await state()).picks.length, 0);
  await cmd('pick');
  await until('picker', () => page(`!!document.getElementById('__pair_overlay')`));
  await page(`{ const b = document.querySelector('h1').getBoundingClientRect(); const at = { bubbles: true, clientX: b.x + 5, clientY: b.y + 5 }; document.querySelector('h1').dispatchEvent(new MouseEvent('mousemove', at)); document.querySelector('h1').dispatchEvent(new MouseEvent('click', at)); }`);
  const picked = await until('pick', async () => (await state()).picks[0]);
  assert.match(picked.element, /<h1/);
  assert.equal(picked.state, 'draft');
  assert.match(await agent('get_selection', {}), /nothing sent yet/);
});

test('what another site did is forgotten when the tab returns to a dev page', async () => {
  const dev = `http://localhost:${web.address().port}`;
  await cmd('go', { url: `${dev}/one` });
  await until('dev', async () => (await state()).dev && (await state()).tabs.some((t) => t.title === 'Page /one'));
  await cmd('go', { url: `${base}/bank` });
  const bank = await attach(/site\.localhost.*\/bank$/);
  await bank(`fetch('/x?pin=4321').then(() => console.error('balance 99'))`);
  await sleep(300);
  await cmd('go', { url: `${dev}/two` });
  await until('back', async () => (await state()).tabs.some((t) => t.title === 'Page /two'));
  const seen = (await agent('requests', { tab: 'active', all: true, body: true })) + (await agent('console_errors', { tab: 'active' }));
  assert.doesNotMatch(seen, /4321|balance|bank/);
});

test('one click in the address bar picks the whole address, later clicks keep what the user picks', async () => {
  await open('/address-bar');
  const input = await attach(/ui\/index\.html/, true);
  const [left, y] = await ui("(() => { const b = $('url').getBoundingClientRect(); return [b.x, b.y + b.height / 2]; })()");
  const click = async (x, clickCount = 1) => {
    for (const type of ['mousePressed', 'mouseReleased']) await input('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount });
  };
  const picked = () => ui("[document.activeElement === $('url'), $('url').value.slice($('url').selectionStart, $('url').selectionEnd), $('url').value]");
  await ui("$('toast').hidden = true; $('url').blur(); drawBar(state.tabs.find((t) => t.id === state.active))");
  await click(left + 40);
  let [focused, text, value] = await picked();
  assert.ok(focused && value.includes('/address-bar'));
  assert.equal(text, value);
  await ui('drawBar(state.tabs.find((t) => t.id === state.active))');
  await ui("suggestFor($('url').value)");
  await sleep(500);
  assert.equal((await picked())[1], value);
  await sleep(600);
  await click(left + 40);
  assert.equal((await picked())[1], '');

  await ui("$('url').blur()");
  await sleep(600);
  await click(left + 40);
  await click(left + 40, 2);
  [focused, text, value] = await picked();
  assert.ok(focused && text && text.length < value.length, text);

  await ui("$('url').blur()");
  await ui("window.dispatchEvent(new Event('focus'))");
  assert.equal((await picked())[0], false);

  await ui("$('url').focus(); $('url').value = 'half typed'; window.dispatchEvent(new Event('blur'))");
  assert.equal((await picked())[0], false);
  await sleep(600);
  await click(left + 40);
  [focused, text, value] = await picked();
  assert.deepEqual([focused, text, value], [true, '', 'half typed']);
  await ui("$('url').blur()");
});

test('pop-ups open only after a click', async () => {
  await open('/pop');
  const page = await attach(/\/pop$/);
  await sleep(200);
  const count = (await state()).tabs.length;
  await page(`for (let i = 0; i < 4; i++) window.open('/ad' + i)`);
  await sleep(600);
  assert.equal((await state()).tabs.length, count);
});

test('a page with a ticked box stays awake, and session data survives sleep', async () => {
  await open('/tick');
  const tick = await attach(/\/tick$/);
  await tick(`document.body.insertAdjacentHTML('beforeend', '<input type=checkbox id=c>'); document.getElementById('c').checked = true`);
  await open('/keep');
  await (await attach(/\/keep$/))(`sessionStorage.setItem('cart', '3')`);
  await open('/front');
  await cmd('sleepNow');
  const at = async (path) => (await state()).tabs.find((t) => t.url.endsWith(path));
  await until('keep sleeps', async () => (await at('/keep'))?.asleep);
  assert.ok(!(await at('/tick')).asleep);
  await cmd('activate', { id: (await at('/keep')).id });
  const again = await attach(/\/keep$/);
  await until('session data', () => again(`sessionStorage.getItem('cart') === '3'`));
});

test('closed tabs and tokens in addresses are not written to disk', async () => {
  await cmd('new');
  await cmd('go', { url: `${base}/t?token=abc123secret&x=1` });
  await until('open', async () => (await state()).tabs.some((t) => t.url.includes('/t?')));
  await sleep(1200);
  for (const file of ['session.json', 'history.json']) {
    const text = readFileSync(join(home, file), 'utf8');
    assert.doesNotMatch(text, /abc123secret/);
    assert.match(text, /\/t\?x=1/);
  }
  await cmd('close', { id: (await state()).active });
  await until('gone from disk', () => !/\/t\?x=1/.test(readFileSync(join(home, 'session.json'), 'utf8')));
});

test('pinned tabs stay first and keep their pin after a move', async () => {
  const first = await open('/pin1');
  const second = await open('/pin2');
  await cmd('pin', { id: second.id });
  await until('first place', async () => (await state()).tabs[0].id === second.id && (await state()).tabs[0].pinned);
  await cmd('pin', { id: first.id });
  await until('two pins', async () => (await state()).tabs[1].pinned);
  const order = (await state()).tabs.slice(0, 2).map((t) => t.id);
  await cmd('move', { id: order[1], before: order[0] });
  await until('swapped', async () => { const l = (await state()).tabs; return l[0].id === order[1] && l[0].pinned && l[1].id === order[0] && l[1].pinned && !l[2].pinned; });
  const third = (await state()).tabs[2].id;
  await cmd('move', { id: order[1], before: (await state()).tabs[3].id });
  await until('unpinned by dragging out', async () => { const l = (await state()).tabs; return l[0].id === order[0] && l[1].id === third && l[2].id === order[1] && !l[2].pinned; });
  await cmd('pin', { id: order[0] });
});

test('a tab set is saved and opened again asleep', async () => {
  assert.match((await cmd('saveSet', { label: ' ' })).error, /name/);
  await cmd('saveSet', { label: 'Work' });
  const [set] = await cmd('sets');
  const before = (await state()).tabs.length;
  await cmd('openSet', { label: 'Work' });
  const now = await until('opened', async () => { const l = (await state()).tabs; return l.length === before + set.n && l; });
  assert.ok(now.slice(before + 1).every((t) => t.asleep));
  for (const t of now.slice(before)) await cmd('close', { id: t.id });
  await cmd('dropSet', { label: 'Work' });
  assert.equal((await cmd('sets')).length, 0);
});

test('reading view keeps the article and drops the rest', async () => {
  await open('/article');
  const page = await attach(/\/article$/);
  await page(`{ const real = Element.prototype.attachShadow; Element.prototype.attachShadow = function () { return (window.shadow = real.call(this, { mode: 'open' })); }; }`);
  assert.deepEqual(await cmd('reader'), {});
  assert.match(await page('window.shadow.textContent'), /Rice grows/);
  assert.doesNotMatch(await page('window.shadow.innerHTML'), /MENU|onclick|javascript:/);
  await cmd('reader');
  assert.equal(await page(`!!document.getElementById('__pair_reader')`), false);
  await open('/short');
  assert.match((await cmd('reader')).error, /No article/);
});

test('storage can be read, changed and deleted', async () => {
  await cmd('new');
  await cmd('go', { url: `http://localhost:${web.address().port}/store` });
  const page = await attach(/\/store$/);
  await page(`localStorage.setItem('theme', 'dark'); document.cookie = 'lang=vi'`);
  await cmd('setStorage', { area: 'local', key: 'theme', value: 'light' });
  await cmd('setStorage', { area: 'cookie', key: 'lang', value: 'en' });
  await cmd('setStorage', { area: 'session', key: 'step', value: '2' });
  assert.deepEqual(await page(`[localStorage.theme, sessionStorage.step, document.cookie.includes('lang=en')]`), ['light', '2', true]);
  const rows = await cmd('storage');
  assert.ok(rows.some((r) => r.area === 'local' && r.key === 'theme' && r.value === 'light'));
  for (const r of rows) await cmd('dropStorage', r);
  assert.equal((await cmd('storage')).length, 0);
});

test('REST calls are listed and can be faked', async () => {
  const page = await attach(/\/store$/);
  await until('dev', async () => (await state()).dev);
  const get = () => page(`fetch('/api/items?p=1').then(async (r) => [r.status, await r.json()])`);
  assert.deepEqual(await get(), [200, { items: [{ id: 1 }], total: 1 }]);
  const r = await until('listed', async () => (await state()).requests.find((x) => x.path === '/api/items' && x.body));
  await cmd('mock', { path: r.path, method: 'GET', mode: 'empty' });
  assert.deepEqual(await get(), [200, { items: [], total: 0 }]);
  await cmd('mock', { path: r.path, method: 'GET', mode: 'error' });
  assert.equal((await get())[0], 500);
  await cmd('mock', { path: r.path, method: 'GET', mode: null });
  assert.equal((await get())[0], 200);
});

test('what the user does is recorded as steps that can run again', async () => {
  await cmd('new');
  await cmd('go', { url: `http://localhost:${web.address().port}/form` });
  const page = await attach(/\/form$/);
  const send = await attach(/\/form$/, true);
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await until('loaded', () => page(`!!document.getElementById('out')`));
  assert.deepEqual(await cmd('record'), {});
  await until('recording', async () => (await state()).recording === 0);
  const click = async (css) => {
    const [x, y] = await page(`(() => { const b = document.querySelector(${JSON.stringify(css)}).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  await click('#name');
  for (const text of ['A', 'n', 'n']) await send('Input.insertText', { text });
  await click('[type=checkbox]');
  await page(`history.pushState(0, '', '/form'); 0`);
  await click('button');
  await page(`{ const el = Object.assign(document.createElement('input'), { id: 'pw', type: 'password' }); el.setAttribute('aria-label', 'Pin'); document.body.append(el); el.focus(); el.type = 'text'; } 0`);
  await click('#pw');
  await send('Input.insertText', { text: 'hunter2' });
  await until('four steps', async () => (await state()).recording === 4);
  await cmd('record');
  const pick = await until('steps', async () => (await state()).picks.find((p) => p.kind === 'steps'));
  assert.deepEqual(pick.steps, [
    { do: 'fill', target: { role: 'textbox', name: 'Name' }, value: 'Ann' },
    { do: 'click', target: { role: 'checkbox', name: 'Agree' } },
    { do: 'click', target: { role: 'button', name: 'Save' } },
    { do: 'fill', target: { role: 'textbox', name: 'Pin' }, value: '[hidden]' }
  ]);
  await cmd('reload');
  await until('reloaded', () => page(`document.getElementById('out')?.textContent === ''`).catch(() => false));
  const again = await cmd('replay', { id: pick.id });
  assert.equal(again.done, 3, JSON.stringify(again));
  assert.equal(await page(`document.getElementById('out').textContent`), 'Hi Ann true');
  await cmd('sendPick', { id: pick.id, note: 'repeat this' });
  const got = await agent('get_selection', {});
  assert.match(got, /"do":"fill"/);
  assert.match(got, /left_out/);
  assert.doesNotMatch(got, /"value":"\[hidden\]"/);
});

test('a screenshot can be drawn on and sent to the agent', async () => {
  await ui('showSketch()');
  await until('canvas', () => ui(`document.querySelector('.sketch canvas')?.width > 100`));
  assert.ok(await ui(`document.querySelector('.sketch [name=note]').getBoundingClientRect().bottom <= innerHeight`));
  await ui(`{ const c = document.querySelector('.sketch canvas'); const b = c.getBoundingClientRect(); c.setPointerCapture = () => {}; const at = (type, x, y) => c.dispatchEvent(new PointerEvent(type, { clientX: b.x + x, clientY: b.y + y, pointerId: 1 })); at('pointerdown', 20, 20); at('pointermove', 120, 90); at('pointerup', 120, 90); }`);
  assert.ok(await ui(`(() => { const c = document.querySelector('.sketch canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === 229 && d[i + 1] === 53) n++; return n > 200; })()`));
  await ui(`document.querySelector('.sketch [name=note]').value = 'move this'; document.querySelector('.sketch button.primary').click()`);
  const pick = await until('sent', async () => (await state()).picks.find((p) => p.kind === 'sketch'));
  assert.ok(existsSync(pick.shot));
  assert.match(await agent('get_selection', {}), /move this/);
});

test('React components of a page are listed', async () => {
  await cmd('new');
  await cmd('go', { url: `http://localhost:${web.address().port}/react` });
  await until('page', async () => (await state()).tabs.some((t) => t.title === 'Page /react'));
  assert.deepEqual(await cmd('react'), {});
  const panel = await attach(/react\/index\.html/);
  await until('component tree', async () => /Counter/.test(await panel('document.body.innerText').catch(() => '')), 15_000);
});

test('picking never makes the page jump or the panel blink', async () => {
  for (const site of [`http://localhost:${web.address().port}`, base]) {
    await cmd('new');
    await cmd('go', { url: `${site}/still` });
    await until('page', async () => (await state()).tabs.some((t) => t.id && t.title === 'Page /still'));
    const page = await attach(new RegExp(`${site.replaceAll('.', '\\.')}/still$`));
    await sleep(600);
    await page(`window.sizes = []; addEventListener('resize', () => sizes.push(innerWidth + 'x' + innerHeight)); 0`);
    await ui(`window.blinks = []; window.eye?.disconnect(); window.eye = new MutationObserver(() => { const on = !document.body.classList.contains('web'); if (blinks.at(-1) !== on) blinks.push(on); }); blinks.push(!document.body.classList.contains('web')); eye.observe(document.body, { attributes: true }); 0`);
    const before = (await state()).picks.length;
    await cmd('pick');
    await until('picker', () => page(`!!document.getElementById('__pair_overlay')`));
    await sleep(300);
    await page(`{ const h = document.querySelector('h1'); const b = h.getBoundingClientRect(); const at = { bubbles: true, clientX: b.x + 5, clientY: b.y + 5 }; h.dispatchEvent(new MouseEvent('mousemove', at)); h.dispatchEvent(new MouseEvent('click', at)); }`);
    const pick = await until('pick', async () => (await state()).picks.length > before && (await state()).picks[0]);
    await sleep(1500);
    const seen = { site, sizes: await page('sizes'), blinks: await ui('blinks') };
    assert.ok(existsSync(pick.shot), 'no picture');
    assert.ok(seen.sizes.length <= (site === base ? 1 : 0), JSON.stringify(seen));
    assert.equal(seen.blinks.at(-1), true, JSON.stringify(seen));
    assert.ok(seen.blinks.length <= 2, JSON.stringify(seen));
    await cmd('dropPick', { id: pick.id });
  }
});

test('unread notes say whether an agent is there and survive a restart', async () => {
  assert.deepEqual((await state()).agents, []);
  const c = new Client({ name: 'claude-code', version: '1' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src/mcp/server.mjs')], env }));
  await c.callTool({ name: 'tabs', arguments: {} });
  await until('live', async () => (await state()).agents[0] === 'Claude');
  await c.close();
  await until('gone', async () => (await state()).agents.length === 0);
  await cmd('new');
  await cmd('go', { url: `http://localhost:${web.address().port}/kept` });
  const page = await attach(/\/kept$/);
  await until('dev', async () => (await state()).dev);
  await cmd('pick');
  await until('picker', () => page(`!!document.getElementById('__pair_overlay')`));
  await page(`{ const h = document.querySelector('h1'); const b = h.getBoundingClientRect(); const at = { bubbles: true, clientX: b.x + 5, clientY: b.y + 5 }; h.dispatchEvent(new MouseEvent('mousemove', at)); h.dispatchEvent(new MouseEvent('click', at)); }`);
  const pick = await until('pick', async () => (await state()).picks.find((p) => p.url?.endsWith('/kept')));
  await cmd('sendPick', { id: pick.id, note: 'after restart' });
  await sleep(1200);
  await stop();
  await start();
  await until('still there', async () => (await state()).picks.some((p) => p.note === 'after restart'));
  assert.match(await agent('get_selection', {}), /after restart/);
});

test('a newer version is offered', async () => {
  await until('offer', async () => (await state()).update?.version === '99.1.0');
  assert.equal(await ui(`document.getElementById('update').textContent`), 'Update to 99.1.0');
  await ui(`showSettings('About')`);
  await until('version', () => ui(`/Pair Browser \\d+\\.\\d+\\.\\d+/.test(document.querySelector('.about').textContent)`));
  await ui(`[...document.querySelectorAll('.option button')].find((b) => b.textContent === 'Check for updates').click()`);
  await until('the answer', () => ui(`/Version 99\\.1\\.0 is available/.test(document.querySelector('.option [role=status]').textContent)`));
  await ui('hide()');
});

test('settings are kept, and the menu works with the keyboard', async () => {
  await cmd('setting', { name: 'theme', value: 'dark' });
  assert.equal(await ui(`matchMedia('(prefers-color-scheme: dark)').matches`), true);
  await cmd('setting', { name: 'theme', value: 'pink' });
  assert.equal((await cmd('settings')).theme, 'dark');
  await cmd('setting', { name: 'theme', value: 'system' });
  await cmd('setting', { name: 'sleep', value: 0 });
  assert.equal((await cmd('settings')).sleep, 0);
  await cmd('setting', { name: 'sleep', value: 10 });
  await open('/menu');
  await ui('showMenu()');
  assert.equal(await ui('document.activeElement.textContent'), 'Reading view');
  const press = (key) => ui(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true })); document.activeElement.textContent`);
  assert.equal(await press('ArrowDown'), 'Translate');
  assert.match(await press('ArrowRight'), /Draw on a screenshot/);
  await ui('hide()');
});

test('the app speaks Vietnamese when asked, and never translates pages', async () => {
  await open('/chung');
  await cmd('setting', { name: 'lang', value: 'vi' });
  await until('settings in Vietnamese', () => ui("document.querySelector('.options b')?.textContent === 'Ngôn ngữ'"));
  assert.equal(await ui('document.documentElement.lang'), 'vi');
  assert.equal(await ui("$('query').placeholder"), 'Tìm, hoặc mở một địa chỉ hay port');
  assert.ok((await ui("document.querySelector('#tabs').textContent")).includes('Page /chung'));
  assert.equal(await ui('L`Close ${"General"}`'), 'Đóng General');
  await cmd('setting', { name: 'lang', value: 'system' });
  await until('back in English', () => ui("document.querySelector('.options b')?.textContent === 'Language'"));
  await ui('hide()');
});

for (const lang of ['en', 'vi']) test(`no label is cut off or spills out of its button (${lang})`, async () => {
  if (lang === 'vi') {
    await cmd('setting', { name: 'lang', value: 'vi' });
    await until('settings in Vietnamese', () => ui("document.querySelector('.options b')?.textContent === 'Ngôn ngữ'"));
  }
  const send = await attach(/ui\/index\.html/, true);
  await ui(`window.scan = (where) => {
    const bad = [];
    for (const el of document.querySelectorAll('button, .pill, [role=tab], h2, label, .agentline span')) {
      const b = el.getBoundingClientRect();
      if (!b.width || !el.checkVisibility()) continue;
      const css = getComputedStyle(el);
      const say = (why) => bad.push(where + ': "' + el.textContent.trim().slice(0, 30) + '" ' + why);
      if (css.textOverflow !== 'ellipsis' && css.overflowX === 'visible' && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 3) && css.display !== 'inline') say('spills');
      for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
        const c = getComputedStyle(up);
        const r = up.getBoundingClientRect();
        if (c.overflowX === 'auto' || c.overflowX === 'scroll') break;
        if (c.overflowX !== 'visible' && (b.right > r.right + 1 || b.left < r.left - 1)) { say('is cut'); break; }
      }
      if (!el.closest('#tabs, .mates') && b.right > innerWidth + 1) say('is off screen');
    }
    return bad;
  }; 0`);
  const found = [];
  for (const [width, spacing] of [[900, 0], [1180, 0], [1200, 0], [1300, 0], [1440, 0], [1561, 0], [1920, 0], [900, 0.5], [1181, 0.5], [1440, 0.5]]) {
    await ui(`{ const wide = new CSSStyleSheet(); wide.replaceSync('body, button, .pill { letter-spacing: ${spacing}px !important }'); document.adoptedStyleSheets = [wide]; } 0`);
    if (spacing) assert.equal(await ui(`getComputedStyle(document.querySelector('#panes button')).letterSpacing`), `${spacing}px`);
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(150);
    found.push(...(await ui(`(() => {
      const keep = state; const was = pane; const out = [];
      const own = keep.profiles.find((x) => x.id === keep.tabs.find((t) => t.id === keep.active).profile) ?? keep.profiles[0];
      keep.pins = ['grid', 'people', 'light', 'ads', 'pip', 'side', 'theme', 'devtools'];
      const p = (extra) => ({ id: 900, tab: 1, state: 'draft', note: '', url: 'http://localhost/', element: '<span>', text: 'Address 1:', shot: '/tmp/a.png', ...extra });
      const steps = [{ do: 'click', target: { role: 'button', name: 'Save' } }];
      const picks = [p({}), p({ id: 901, state: 'sent', note: 'Move it' }), p({ id: 902, state: 'received' }), p({ id: 903, kind: 'steps', steps }), p({ id: 904, kind: 'steps', steps, state: 'sent' }), p({ id: 905, kind: 'sketch', state: 'sent' })];
      const errors = Array.from({ length: 120 }, (_, i) => ({ seq: i, kind: 'exception', count: 12, text: 'x' }));
      const requests = [{ seq: 1, op: 'GET /a/very/long/path/that/goes/on/and/on/and/on', method: 'GET', path: '/a', status: 200, ms: 12345, errors: [], variables: {} }];
      const progress = { title: 'Checkout', running: true, total: 120, rows: [{ id: 'C-1', title: 'Pay by card', status: 'fail', note: '{"accepted":false}' }] };
      for (const agents of [[], ['Claude']]) for (const recording of [null, 12]) for (const connected of [false, true]) for (const id of Object.keys(panes)) {
        state = { ...keep, dev: true, agents, connected, recording, picks, errors, requests, progress, update: { version: '10.12.14', phase: 'loading', percent: 88 } };
        lastPick = 999; pane = id; paneKey = ''; draw(); out.push(...scan(innerWidth + ' ' + id + (recording ? ' recording' : '')));
      }
      for (const recording of [null, 12]) for (const update of [null, { version: '10.12.14', phase: 'loading', percent: 88 }]) {
        state = { ...keep, dev: true, agents: ['Claude'], connected: true, recording, update, sessions: [{ id: 'a', name: 'Claude', title: 'A long name of a session that is about the checkout page', status: 'busy', since: 1798081005644, used: true, folder: 'shop', tabs: 0 }, { id: 'b', name: 'Codex', folder: 'shop', tabs: 0 }], grid: [keep.active], gridBy: 'profiles', profiles: [own, { ...own, id: 'z', label: 'Work' }] };
        draw(); out.push(...scan(innerWidth + ' grid' + (recording ? ' recording' : '')));
        const on = document.querySelector('.mate.on')?.getBoundingClientRect(); const strip = document.querySelector('.mates')?.getBoundingClientRect();
        if (!on || on.left < strip.left - 1 || on.left > strip.right - 20) out.push(innerWidth + ' the open tab of a profile is out of sight');
      }
      state = { ...state, picks: [], agents: [], sessions: [], connected: false }; pane = 'picks'; paneKey = ''; draw(); out.push(...scan(innerWidth + ' guide'));
      state = keep; pane = was; paneKey = ''; draw();
      return [...new Set(out)];
    })()`)));
    for (const name of ['showProfiles', 'editProfile', 'showSets', 'showPlaces', 'showLogins', 'showHistory', 'showDownloads', 'showSketch', 'showMenu', 'showTools', "showSettings('General')", "showSettings('Tabs')", "showSettings('Privacy')", "showSettings('Agents')", "showSettings('About')"])
      found.push(...(await ui(`Promise.resolve(${name.endsWith(')') ? name : `${name}()`}).then(() => { const r = scan(innerWidth + ' ${name.replace(/'/g, '')}'); hide(); return r; })`)));
  }
  await send('Emulation.clearDeviceMetricsOverride');
  await ui('document.adoptedStyleSheets = []; 0');
  if (lang === 'vi') {
    await cmd('setting', { name: 'lang', value: 'system' });
    await until('back in English', () => ui("document.querySelector('.options b')?.textContent === 'Language'"));
    await ui('hide()');
  }
  assert.deepEqual([...new Set(found)], []);
});

const front = (path) => until(`${path} in front`, async () => {
  const s = await state();
  return s.tabs.find((t) => t.id === s.active)?.title === `Page ${path}`;
});
test('duplicate tabs close, and the one in front stays', async () => {
  const same = (s) => s.tabs.filter((t) => t.url === `${base}/twin` && t.title === 'Page /twin');
  await open('/twin');
  await front('/twin');
  const first = same(await state())[0].id;
  await open('/twin');
  await until('second tab', async () => {
    const s = await state();
    return same(s).length === 2 && s.active !== first && same(s).some((t) => t.id === s.active);
  });
  const { active } = await state();
  await cmd('tidy');
  await until('one left', async () => same(await state()).length === 1);
  assert.equal((await state()).active, active);
});

test('a page is saved as PDF without replacing an older one', async () => {
  await open('/pdf');
  await front('/pdf');
  await cmd('pdf');
  await cmd('pdf');
  const files = readdirSync(join(home, 'downloads')).filter((n) => n.endsWith('.pdf'));
  assert.equal(files.length, 2, files.join());
  assert.equal(readFileSync(join(home, 'downloads', files[0])).subarray(0, 4).toString(), '%PDF');
});

test('the address bar adds up, searches one site and uses the chosen search engine', async () => {
  const list = async (text) => {
    await ui(`document.getElementById('url').focus(), suggestFor(${JSON.stringify(text)})`);
    return ui(`items.map((i) => [i.kind, i.title])`);
  };
  assert.ok((await list('12*3.5')).some(([kind, title]) => kind === 'Result' && title === '42'));
  assert.deepEqual((await list('@yt cats'))[0], ['Search on', 'cats']);
  await cmd('engine', { id: 'duckduckgo' });
  await until('engine', async () => (await state()).engine === 'duckduckgo');
  await cmd('engine', { id: '__proto__' });
  assert.equal((await state()).engine, 'duckduckgo');
  await cmd('engine', { id: 'google' });
  await ui(`document.getElementById('url').blur()`);
});

test('sync writes bookmarks to the folder and takes in another computer', async () => {
  const folder = join(home, 'cloud', 'Pair Browser Sync');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'pair-other.json'), JSON.stringify({ app: 'pair-browser', version: 1, name: 'Laptop', items: { bookmarks: { 'https://from-laptop.example/': { t: 5, v: { url: 'https://from-laptop.example/', title: 'From laptop' } }, 'javascript:alert(1)': { t: 5, v: { url: 'javascript:alert(1)', title: 'bad' } } } } }));
  await stop();
  writeFileSync(join(home, 'sync.json'), JSON.stringify({ device: 'here', folder }));
  await start();
  await until('bookmark from the laptop', async () => (await state()).bookmarks.some((b) => b.title === 'From laptop'));
  assert.ok(!(await state()).bookmarks.some((b) => b.title === 'bad'));
  const view = await cmd('syncNow');
  assert.equal(view.error, null);
  assert.equal(view.others[0].name, 'Laptop');
  const mine = readFileSync(join(folder, 'pair-here.json'), 'utf8');
  assert.match(mine, /from-laptop/);
  assert.doesNotMatch(mine, /persist:me-|"pass"/);
  await cmd('dropBookmark', { url: 'https://from-laptop.example/' });
  await cmd('syncNow');
  assert.equal(JSON.parse(readFileSync(join(folder, 'pair-here.json'), 'utf8')).items.bookmarks['https://from-laptop.example/'].gone, true);
  await cmd('syncStop');
});

test('tabs show a profile colour only when several profiles are open', async () => {
  const marks = () => ui(`({ tabs: new Set(state.tabs.filter((t) => !t.agent).map((t) => t.label)).size, marked: document.querySelectorAll('.tab.mixed').length })`);
  const seen = await marks();
  assert.equal(seen.marked > 0, seen.tabs > 1, JSON.stringify(seen));
  assert.equal(await ui(`(() => { const keep = state; state = { ...state, tabs: state.tabs.filter((t) => !t.agent).map((t) => ({ ...t, label: 'One', color: 'red' })) }; drawTabs(); const n = document.querySelectorAll('.tab.mixed').length; state = keep; drawTabs(); return n; })()`), 0);
});

test('open tabs come back after a restart, only the active one is loaded', async () => {
  await sleep(1000);
  const web = (await state()).tabs.find((t) => t.url && !t.agent);
  assert.ok(web);
  await cmd('activate', { id: web.id });
  await sleep(500);
  const before = (await state()).tabs.filter((t) => t.url).map((t) => t.url);
  await stop();
  assert.ok(existsSync(join(home, 'session.json')));
  assert.equal(JSON.parse(readFileSync(join(home, 'session.json'), 'utf8')).tabs.filter((t) => t.label === web.label).length, before.length);
  await start();
  await until('restored', async () => (await state()).tabs.length === before.length);
  const tabs = (await state()).tabs;
  assert.equal(tabs.filter((t) => !t.asleep).length, 1);
  assert.deepEqual(tabs.map((t) => t.url).filter(Boolean).length, before.length);
});

test('a profile hidden from agents keeps history, a private tab does not', async () => {
  const hidden = await cmd('saveProfile', { label: 'Hidden', color: '#2f6fed', isPrivate: true });
  await cmd('new', { profile: hidden.id });
  await cmd('go', { url: `${base}/hidden-work` });
  await until('history of the hidden profile', async () => (await cmd('suggest', { text: 'hidden-work' })).length || (await cmd('history', { text: 'hidden-work' })).length);
  assert.equal((await cmd('history', { text: 'hidden-work' })).length, 1);
  await cmd('close', { id: (await state()).active });
  await cmd('privateTab');
  await cmd('go', { url: `${base}/secret-visit` });
  await until('the private page', async () => (await state()).tabs.find((t) => t.url.endsWith('/secret-visit') && t.title));
  assert.equal((await cmd('history', { text: 'secret-visit' })).length, 0);
  await cmd('close', { id: (await state()).active });
});

test('picture in picture follows the video, also when it is closed from its own window', async () => {
  await open('/video');
  const page = await attach(/\/video$/);
  await page("Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, get: () => window.floats }); document.body.append(document.createElement('video')); 0");
  const change = (on, event) => page(`window.floats = ${on}; document.querySelector('video').dispatchEvent(new Event('${event}', { bubbles: true })); 0`);
  for (let i = 0; i < 2; i++) {
    await change(true, 'enterpictureinpicture');
    await until('the tool is on', async () => (await state()).floating);
    await change(false, 'leavepictureinpicture');
    await until('the tool is off', async () => !(await state()).floating);
  }
  await cmd('close', { id: (await state()).active });
});
