import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const skip = process.platform !== 'darwin' || process.env.CI ? 'needs the screen of a Mac' : false;
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TIMES = +(process.env.PAIR_TIMES ?? 3);
const PORT = +(process.env.PAIR_TEST_PORT ?? 9377);
const home = mkdtempSync(join(tmpdir(), 'pair-window-'));
const shots = process.env.PAIR_SHOTS ?? join(home, 'shots');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sockets = [];
let app, web, base, ui, main;

async function wire(url) {
  const ws = new WebSocket(url);
  await new Promise((r, no) => ((ws.onopen = r), (ws.onerror = no)));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    waiting.get(d.id)?.(d.result);
  };
  sockets.push(ws);
  return async (expression) => {
    const r = await new Promise((done) => {
      waiting.set(++n, done);
      ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
    return r.result?.value;
  };
}
const list = (port) => fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => []);
const onWindow = (code) => main(`(() => { const { BaseWindow } = process.getBuiltinModule('module').createRequire(${JSON.stringify(join(ROOT, 'package.json'))})('electron'); const win = BaseWindow.getAllWindows()[0]; return ${code}; })()`);
const cmd = (name, args = {}) => ui(`pair.cmd(${JSON.stringify(name)}, ${JSON.stringify(args)})`);

async function picture(name) {
  assert.deepEqual(await ui(`(() => { const out = []; const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (walk.nextNode()) if (/^(false|true|null|undefined|NaN|\\[object .*)$/.test(walk.currentNode.data.trim()) && walk.currentNode.parentElement.checkVisibility()) out.push(walk.currentNode.data); return out; })()`), [], 'code leaked into the text of the UI');
  const id = (await onWindow('win.getMediaSourceId()')).split(':')[1];
  const png = join(shots, `${name}.png`);
  const bmp = join(home, 'now.bmp');
  execFileSync('screencapture', ['-x', '-o', '-l', id, png]);
  execFileSync('sips', ['-s', 'format', 'bmp', png, '--out', bmp], { stdio: 'ignore' });
  const b = readFileSync(bmp);
  const [start, width, high, size] = [b.readUInt32LE(10), b.readInt32LE(18), b.readInt32LE(22), b.readUInt16LE(28) / 8];
  const row = Math.ceil((width * size) / 4) * 4;
  const k = width / (await ui('innerWidth'));
  return (x, y) => {
    const line = Math.round(y * k);
    const at = start + (high > 0 ? high - 1 - line : line) * row + Math.round(x * k) * size;
    return [b[at + 2], b[at + 1], b[at]];
  };
}
const isPage = ([r, g, b]) => (b > 150 && r < 110) || (g > 100 && r < 80);
async function painted(name, selector) {
  const boxes = await ui(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })`);
  const at = await picture(name);
  return boxes.map(([x, y, w, h]) => {
    let hit = 0;
    for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) hit += isPage(at(x + (w * i) / 20, y + (h * j) / 20));
    return Math.round((hit / 361) * 100);
  });
}
const whole = (parts, n) => assert.ok(parts.length === n && parts.every((p) => p > 90), `painted percent of each page: ${parts.join(', ')}`);

before(async () => {
  if (skip) return;
  mkdirSync(shots, { recursive: true });
  web = createServer((q, r) => r.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Page ${q.url}</title><style>body{margin:0;min-height:100vh;background:repeating-linear-gradient(45deg,#2f6fed 0 60px,#0f8a5f 60px 120px)}</style>`));
  await new Promise((r) => web.listen(0, r));
  base = `http://site.localhost:${web.address().port}`;
  writeFileSync(join(home, 'profiles.json'), JSON.stringify(['a', 'b', 'c'].map((id) => ({ id, label: `Person ${id}`, color: '#2f6fed', isPrivate: false }))));
  const tab = (path, partition, label) => ({ title: path, url: base + path, partition, label, isPrivate: false, pinned: false });
  writeFileSync(join(home, 'session.json'), JSON.stringify({ tabs: [tab('/one', 'persist:user', 'Default'), tab('/two', 'persist:p-a', 'Person a'), tab('/three', 'persist:p-b', 'Person b'), tab('/four', 'persist:p-c', 'Person c')], active: 0 }));
  app = spawn(createRequire(import.meta.url)('electron'), [`--inspect=${PORT + 1}`, ROOT, `--remote-debugging-port=${PORT}`, '--use-mock-keychain', '--disable-backgrounding-occluded-windows'], { env: { ...process.env, PAIR_HOME: home, PAIR_CONFIG: join(home, 'none.mjs'), PAIR_HIDDEN: 'away' }, stdio: 'ignore' });
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    await wait(150);
    page = (await list(PORT)).find((x) => x.url.endsWith('ui/index.html'));
  }
  ui = await wire(page.webSocketDebuggerUrl);
  main = await wire((await list(PORT + 1))[0].webSocketDebuggerUrl);
  await wait(1500);
});
after(async () => {
  for (const ws of sockets) ws.close();
  web?.closeAllConnections();
  web?.close();
  if (app) {
    app.kill();
    await new Promise((r) => (app.exitCode === null && app.signalCode === null ? app.once('exit', r) : r()));
  }
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
});

test('every page of the grid is really painted, also after sleep and a new window size', { skip }, async () => {
  await cmd('grid', { by: 'profiles' });
  await wait(2000);
  whole(await painted('grid', '.cell .view'), 4);
  for (const [width, height] of [[1300, 800], [1800, 1000]]) {
    await onWindow(`win.setSize(${width}, ${height})`);
    await wait(700);
    whole(await painted(`grid-${width}`, '.cell .view'), 4);
    for (let i = 0; i < TIMES; i++) {
      await cmd('grid');
      await cmd('sleepNow');
      await wait(500);
      assert.ok(await ui('state.tabs.filter((t) => t.asleep).length >= 2'), 'tabs did not go to sleep');
      await cmd('grid', { by: 'profiles' });
      await wait(1400);
      whole(await painted(`grid-${width}-woken`, '.cell .view'), 4);
    }
  }
});

test('panels float over the page and leave it in place', { skip }, async () => {
  for (const [name, open] of [['settings', "showSettings('General')"], ['agents', "showSettings('Agents')"], ['menu', 'showMenu()'], ['profiles', 'showProfiles(false)'], ['history', 'showHistory()']]) {
    for (const grid of [true, false]) {
      if ((await ui('!!state.grid')) !== grid) await cmd('grid', grid ? { by: 'profiles' } : {});
      await wait(600);
      await ui(`Promise.resolve(${open}).then(() => 0)`);
      await wait(500);
      const box = await ui(`(() => { const b = $('drop').getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
      const at = await picture(`${name}${grid ? '-grid' : ''}`);
      assert.ok(!isPage(at(box[0] + 9, box[1] + 9)), `${name} is under the page`);
      const [w, h] = await ui('[innerWidth, innerHeight]');
      const low = at(Math.round(w * 0.3), h - 40);
      assert.ok(low[2] > low[0] + 25 || low[1] > low[0] + 25, `the page is not behind ${name}: ${low}`);
      await ui(`$('veil').dispatchEvent(new PointerEvent('pointerdown')); 0`);
      await wait(400);
      assert.equal(await ui('mode'), null);
      whole(await painted(`${name}-closed`, grid ? '.cell .view' : '#stage'), grid ? 4 : 1);
    }
  }
});

test('a new tab opens inside the cell of its profile', { skip }, async () => {
  if (!(await ui('!!state.grid'))) await cmd('grid', { by: 'profiles' });
  await wait(600);
  await cmd('new', { profile: 'b' });
  await wait(900);
  assert.equal(await ui('state.grid?.length'), 4);
  assert.equal(await ui("document.activeElement.closest('.cell')?.querySelector('header b').textContent"), 'Person b');
  await picture('new-tab');
  await ui(`(() => { const i = document.activeElement; i.value = ${JSON.stringify(`${base}/five`)}; i.form.requestSubmit(); })()`);
  await wait(1200);
  assert.ok(await ui("state.tabs.some((t) => t.url.endsWith('/five') && t.profile === 'b' && state.grid.includes(t.id))"));
  whole(await painted('new-tab-open', '.cell .view'), 4);
  await cmd('setting', { name: 'theme', value: 'dark' });
  await ui("showSettings('General').then(() => 0)");
  await wait(600);
  await picture('dark');
});
