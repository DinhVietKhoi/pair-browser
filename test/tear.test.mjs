import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fitBounds, placeAt, targetAt } from '../src/app/tear.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PORT = +(process.env.PAIR_TEAR_PORT ?? 9401);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hits = {};
const sockets = [];
let web, base, home, app, main, gone;
const env = () => ({ ...process.env, PAIR_LANG: 'en', PAIR_HOME: home, PAIR_HIDDEN: '1' });

async function until(what, fn, ms = 10_000) {
  let v;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if ((v = await Promise.resolve().then(fn).catch(() => null))) return v;
  assert.fail(`timed out: ${what}`);
}
const targets = (port) => fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => []);
async function wire(url) {
  const ws = new WebSocket(url);
  await new Promise((r, no) => ((ws.onopen = r), (ws.onerror = no)));
  sockets.push(ws);
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    waiting.get(d.id)?.(d);
  };
  const send = (method, params) =>
    new Promise((resolve, reject) => {
      const late = setTimeout(() => reject(new Error(`no answer: ${method} ${JSON.stringify(params).slice(0, 160)}`)), 20_000);
      waiting.set(++n, (d) => (clearTimeout(late), d.error ? reject(new Error(d.error.message)) : resolve(d.result)));
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const run = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  return Object.assign(run, { send });
}

const shells = new Map();
async function windowsNow() {
  const found = [];
  for (const t of (await targets(PORT)).filter((x) => x.url.includes('ui/index.html'))) {
    if (!shells.has(t.id)) shells.set(t.id, await wire(t.webSocketDebuggerUrl));
    const ui = shells.get(t.id);
    const state = await ui("typeof state !== 'undefined' && state ? state : null").catch(() => null);
    if (state) found.push({ id: state.self, ui, state, cmd: (name, args = {}) => ui(`pair.cmd(${JSON.stringify(name)}, ${JSON.stringify(args)})`) });
  }
  return found;
}
const windowsAre = (n) => until(`${n} windows`, async () => {
  const all = await windowsNow();
  return all.length === n && (await inMain('BaseWindow.getAllWindows().length')) === n && all;
});
const windowOf = async (id) => (await windowsNow()).find((w) => w.id === id);
const holding = (path) => until(`window with ${path}`, async () => (await windowsNow()).find((w) => w.state.tabs.some((t) => t.url.endsWith(path))));
const tabOf = (w, path) => w.state.tabs.find((t) => t.url.endsWith(path));
const paths = (w) => w.state.tabs.filter((t) => !t.agent).map((t) => new URL(t.url || 'http://x/new').pathname);
const inMain = (code) => main(`(async () => { const { BaseWindow, screen, dialog } = process.getBuiltinModule('module').createRequire(${JSON.stringify(join(ROOT, 'package.json'))})('electron'); return ${code}; })()`);
const WIN = (id) => `(await (async () => { for (const w of BaseWindow.getAllWindows()) for (const v of w.contentView.children) if (v.webContents?.getURL().includes('ui/index.html') && (await v.webContents.executeJavaScript('state?.self')) === ${JSON.stringify(id)}) return w; })())`;
const setBounds = (id, b) => inMain(`${WIN(id)}.setBounds(${JSON.stringify(b)})`);
const boundsOf = (id) => inMain(`${WIN(id)}.getBounds()`);
const closeWindow = (id) => inMain(`${WIN(id)}.close()`);
const cursor = (p) => inMain(`((screen.getCursorScreenPoint = () => (${JSON.stringify(p)})), 0)`);
const page = async (path) => {
  await until(`${path} has loaded`, async () => (await windowsNow()).some((w) => w.state.tabs.some((t) => t.url.endsWith(path) && t.title === `Page ${path}` && !t.loading && !t.asleep)));
  const t = await until(`page ${path}`, async () => (await targets(PORT)).find((x) => x.type === 'page' && x.url.endsWith(path)));
  const run = await wire(t.webSocketDebuggerUrl);
  await until(`${path} is drawn`, () => run("document.readyState === 'complete' && !!document.getElementById('name')"));
  return run;
};
const tabIn = (id, path) => until(`${path} in ${id}`, async () => tabOf(await windowOf(id), path));
const pathsAre = (id, expected) => until(`${id} holds ${expected}`, async () => paths(await windowOf(id)).join() === expected);
async function quitByClosing(id) {
  await inMain(`(async () => { const win = ${WIN(id)}; setTimeout(() => win.close(), 200); })()`);
  for (const ws of sockets.splice(0)) ws.close();
  await until('gone', () => app.exitCode !== null || app.signalCode !== null);
}
const open = async (w, path, args = {}) => {
  await w.cmd('new', args);
  await w.cmd('go', { url: `${base}${path}` });
  return until(path, async () => (await windowOf(w.id)).state.tabs.find((t) => t.url.endsWith(path) && t.title === `Page ${path}`));
};
const session = () => JSON.parse(readFileSync(join(home, 'session.json'), 'utf8'));

async function start({ extra = {}, saved, ready = true } = {}) {
  if (saved !== undefined) writeFileSync(join(home, 'session.json'), JSON.stringify(saved));
  shells.clear();
  app = spawn(createRequire(import.meta.url)('electron'), [`--inspect=${PORT + 1}`, ROOT, `--remote-debugging-port=${PORT}`, '--use-mock-keychain', '--allow-pre-commit-input', ...(process.env.CI ? ['--no-sandbox'] : [])], { env: { ...env(), ...extra }, stdio: 'ignore' });
  gone = new Promise((r) => app.once('exit', r));
  if (!ready) return;
  const inspector = await until('inspector', async () => (await targets(PORT + 1))[0], 20_000);
  main = await wire(inspector.webSocketDebuggerUrl);
  await until('first window', async () => (await windowsNow()).length, 20_000);
}
async function stop() {
  for (const ws of sockets.splice(0)) ws.close();
  if (app && app.exitCode === null && app.signalCode === null) {
    app.kill();
    await gone;
  }
}
async function fresh(tabs = [], options = {}) {
  await stop();
  rmSync(join(home, 'session.json'), { force: true });
  writeProfiles();
  await start({ ...options, saved: { tabs: tabs.map(([path, who]) => ({ title: `Page ${path}`, url: base + path, partition: who ? `persist:p-${who}` : 'persist:user', label: who ? `Person ${who}` : 'Default', isPrivate: false, pinned: false })), active: 0 } });
  const [w] = await windowsAre(1);
  if (tabs.length) await until('restored', async () => (await windowOf(w.id)).state.tabs.length);
  return w;
}
async function split(w, path) {
  const before = (await windowsNow()).length;
  await w.cmd('moveTo', { id: (await tabIn(w.id, path)).id });
  await windowsAre(before + 1);
  return holding(path);
}
async function mouse(w, type, x, y) {
  await w.ui.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
}
const tabCentre = (w, path) => w.ui(`(() => { const id = state.tabs.find((t) => t.url.endsWith(${JSON.stringify(path)})).id; const b = document.querySelector('#tabs .tab[data-id="' + id + '"]').getBoundingClientRect(); return [Math.round(b.x + 30), Math.round(b.y + b.height / 2)]; })()`);
const escape = async (w) => {
  for (const type of ['keyDown', 'keyUp']) await w.ui.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
};
const stripPoint = async (w, x) => {
  const b = await boundsOf(w.id);
  return { x: b.x + x, y: b.y + 20 };
};
async function sideBySide(a, b) {
  await setBounds(b.id, { x: 0, y: 40, width: 900, height: 600 });
  await setBounds(a.id, { x: 40, y: 140, width: 900, height: 600 });
}

const writeProfiles = () => writeFileSync(join(home, 'profiles.json'), JSON.stringify([{ id: 'b', label: 'Boss', color: '#2f6fed', isPrivate: false }]));

before(async () => {
  web = createServer((q, r) => {
    hits[q.url] = (hits[q.url] ?? 0) + 1;
    r.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Page ${q.url}</title><h1>needle ${q.url}</h1><input id="name" aria-label="Name"><button onclick="setTimeout(() => document.body.append(Object.assign(document.createElement('p'), { textContent: 'arrived late' })), 2500)">Later</button>`);
  });
  await new Promise((r) => web.listen(0, r));
  base = `http://site.localhost:${web.address().port}`;
  home = mkdtempSync(join(tmpdir(), 'pair-tear-'));
  writeFileSync(join(home, 'config.mjs'), `export default { agentHosts: ['localhost', 'site.localhost'], shotsDir: ${JSON.stringify(join(home, 'shots'))} }`);
  writeFileSync(join(home, 'adblock.json'), '{"on":false}');
  writeProfiles();
});
after(async () => {
  await stop();
  web.closeAllConnections();
  web.close();
  const crashes = existsSync(join(home, 'errors.log')) ? readFileSync(join(home, 'errors.log'), 'utf8') : '';
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  assert.equal(crashes, '');
});

test('the window under the pointer that was used last takes a tab, only on its tab strip', () => {
  const box = (id, x, used, more) => ({ id, used, bounds: { x, y: 0, width: 500, height: 400 }, content: { x, y: 0 }, ...more });
  assert.equal(targetAt({ x: 450, y: 10 }, [box('a', 0, 1), box('b', 400, 2)]).id, 'b');
  assert.equal(targetAt({ x: 450, y: 10 }, [box('a', 0, 3), box('b', 400, 2)]).id, 'a');
  assert.equal(targetAt({ x: 450, y: 200 }, [box('a', 0, 3), box('b', 400, 2)]), null);
  assert.equal(targetAt({ x: 450, y: 10 }, [box('a', 0, 1), box('b', 400, 2, { minimized: true })]).id, 'a');
});

test('a window of a screen that is gone comes back to a screen that is there', () => {
  const screens = [{ x: 0, y: 0, width: 1440, height: 900 }];
  const here = { x: 100, y: 50, width: 900, height: 600 };
  assert.deepEqual(fitBounds(here, screens), here);
  assert.deepEqual(fitBounds({ x: 2000, y: 100, width: 1680, height: 1000 }, screens), { x: 0, y: 0, width: 1440, height: 900 });
  assert.deepEqual(placeAt({ x: 1400, y: 20 }, { x: 100, y: 20 }, { width: 900, height: 600 }, screens), { x: 1300, y: 0, width: 900, height: 600 });
});

test('a tab moves to a new window without loading again, and the new window stays hidden', async () => {
  const a = await fresh([['/one'], ['/two']]);
  await a.cmd('activate', { id: (await tabIn(a.id, '/two')).id });
  const two = await page('/two');
  await two("window.mark = 41; document.getElementById('name').value = 'half typed'");
  const loads = hits['/two'];
  const id = (await tabIn(a.id, '/two')).id;
  const b = await split(a, '/two');
  assert.notEqual(b.id, a.id);
  assert.deepEqual(paths(await windowOf(a.id)), ['/one']);
  assert.equal(b.state.active, id);
  assert.equal(await two("window.mark + document.getElementById('name').value"), '41half typed');
  assert.equal(hits['/two'], loads);
  if (process.platform === 'darwin') assert.equal(await inMain('BaseWindow.getAllWindows().some((w) => w.isVisible())'), false);
  await b.cmd('moveTo', { id });
  await sleep(300);
  assert.equal((await windowsNow()).length, 2, 'the only tab of a window has nowhere new to go');
});

test('an agent sees the tab of the window the user used last', async (t) => {
  const [a, b] = (await windowsNow()).sort((x) => (paths(x).includes('/one') ? -1 : 1));
  const client = new Client({ name: 'claude-code', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src/mcp/server.mjs')], env: env() }));
  t.after(() => client.close().catch(() => {}));
  const seen = async () => (await client.callTool({ name: 'snapshot', arguments: { tab: 'active' } })).content[0].text;
  await b.cmd('activate', { id: (await tabIn(b.id, '/two')).id });
  assert.match(await seen(), /needle \/two/);
  await a.cmd('activate', { id: (await tabIn(a.id, '/one')).id });
  assert.match(await seen(), /needle \/one/);
});

test('merging takes the tab to the other window and closes the window left without tabs', async () => {
  const b = await holding('/two');
  const a = await holding('/one');
  await a.cmd('moveTo', { id: tabOf(b, '/two').id, window: a.id });
  await windowsAre(1);
  await pathsAre(a.id, '/one,/two');
});

test('pulling a tab off the strip with the mouse makes a window where it is let go', async () => {
  const a = await fresh([['/one'], ['/two'], ['/three']]);
  const loads = hits['/one'];
  const [x, y] = await tabCentre(await windowOf(a.id), '/one');
  await cursor({ x: 300, y: 500 });
  await mouse(a, 'mousePressed', x, y);
  await mouse(a, 'mouseMoved', x, y + 120);
  await mouse(a, 'mouseMoved', x, y + 200);
  await until('the shadow of the tab', async () => (await inMain('BaseWindow.getAllWindows().length')) === 2);
  if (process.platform === 'darwin') assert.equal(await inMain('BaseWindow.getAllWindows().some((w) => w.isVisible())'), false);
  await mouse(a, 'mouseReleased', x, y + 200);
  const [, two] = await windowsAre(2);
  assert.ok(two);
  const b = await holding('/one');
  assert.notEqual(b.id, a.id);
  assert.deepEqual(paths(await windowOf(a.id)), ['/two', '/three']);
  assert.equal(hits['/one'], loads);
  const at = await boundsOf(b.id);
  assert.ok(Math.abs(at.y - 478) < 40, JSON.stringify(at));
});

test('dropping on another tab strip merges at that place, and Escape changes nothing', async () => {
  const a = await holding('/two');
  const b = await holding('/one');
  await sideBySide(a, b);
  const first = await tabCentre(await windowOf(b.id), '/one');
  const [x, y] = await tabCentre(await windowOf(a.id), '/three');
  await cursor(await stripPoint(b, first[0] - 20));
  await mouse(a, 'mousePressed', x, y);
  await mouse(a, 'mouseMoved', x, y + 150);
  await mouse(a, 'mouseMoved', x, y + 160);
  await until('the mark in the other window', async () => (await windowOf(b.id)).ui("!document.getElementById('dropmark').hidden"));
  await escape(a);
  await mouse(a, 'mouseReleased', x, y + 160);
  await until('no mark', async () => (await windowOf(b.id)).ui("document.getElementById('dropmark').hidden"));
  await windowsAre(2);
  assert.deepEqual(paths(await windowOf(a.id)), ['/two', '/three']);

  await mouse(a, 'mousePressed', x, y);
  await mouse(a, 'mouseMoved', x, y + 150);
  await mouse(a, 'mouseMoved', x, y + 160);
  await mouse(a, 'mouseReleased', x, y + 160);
  await until('merged', async () => paths(await windowOf(b.id)).join() === '/three,/one');
  assert.deepEqual(paths(await windowOf(a.id)), ['/two']);
});

test('dragging the only tab of a window moves the window, and onto a strip it merges', async () => {
  const a = await holding('/two');
  const b = await holding('/one');
  await sideBySide(a, b);
  const was = await boundsOf(a.id);
  const [x, y] = await tabCentre(await windowOf(a.id), '/two');
  const from = { x: was.x + x, y: was.y + y };
  await cursor(from);
  await mouse(a, 'mousePressed', x, y);
  await mouse(a, 'mouseMoved', x + 20, y);
  await sleep(200);
  await cursor({ x: from.x + 60, y: from.y + 80 });
  await mouse(a, 'mouseMoved', x + 30, y);
  await until('the window follows', async () => (await boundsOf(a.id)).y === was.y + 80);
  await escape(a);
  await mouse(a, 'mouseReleased', x + 30, y);
  await until('back where it was', async () => (await boundsOf(a.id)).y === was.y);
  assert.equal(await inMain('BaseWindow.getAllWindows().length'), 2);

  await cursor(from);
  await mouse(a, 'mousePressed', x, y);
  await mouse(a, 'mouseMoved', x + 20, y);
  await sleep(200);
  await cursor(await stripPoint(b, 800));
  await mouse(a, 'mouseMoved', x + 30, y);
  mouse(a, 'mouseReleased', x + 30, y).catch(() => {});
  await windowsAre(1);
  await pathsAre(b.id, '/three,/one,/two');
});

test('a tab of another profile joins its own group, and the window shows that group', async () => {
  const a = await fresh([['/one'], ['/two', 'b'], ['/three', 'b']]);
  await a.cmd('showProfile', { id: 'b' });
  const b = await split(a, '/three');
  await a.cmd('showProfile', { id: 'default' });
  await a.cmd('moveTo', { id: (await tabIn(b.id, '/three')).id, window: a.id });
  await windowsAre(1);
  await until('the group of the tab is open', async () => {
    const s = (await windowOf(a.id)).state;
    return s.profile === 'b' && s.tabs.map((t) => new URL(t.url).pathname).join() === '/two,/three';
  });
});

test('a closed window comes back whole, also its sleeping tabs, without the private tab', async () => {
  const a = await fresh([['/one'], ['/two'], ['/three']]);
  const b = await split(a, '/two');
  await a.cmd('moveTo', { id: (await tabIn(a.id, '/three')).id, window: b.id });
  await b.cmd('privateTab');
  await b.cmd('go', { url: `${base}/secret` });
  await until('private tab', async () => (await tabIn(b.id, '/secret')));
  await b.cmd('showProfile', { id: 'default' });
  await b.cmd('activate', { id: (await tabIn(b.id, '/two')).id });
  await b.cmd('sleepNow');
  await closeWindow(b.id);
  await windowsAre(1);
  await a.cmd('reopen');
  const all = await windowsAre(2);
  const back = all.find((w) => w.id === b.id);
  assert.ok(back, 'the window keeps its id');
  assert.deepEqual(paths(await windowOf(back.id)), ['/two', '/three']);
  await a.cmd('reopen');
  await sleep(500);
  assert.deepEqual(all.map((w) => w.id).length, 2);
  assert.deepEqual(paths(await windowOf(a.id)), ['/one']);
});

test('closing the last tab of a window closes it, and the tab comes back in the window that is there', async () => {
  const a = await fresh([['/one'], ['/two']]);
  const b = await split(a, '/two');
  b.ui(`void pair.cmd('close', { id: ${JSON.stringify((await tabIn(b.id, '/two')).id)} })`).catch(() => {});
  await windowsAre(1);
  await pathsAre(a.id, '/one');
  await a.cmd('reopen');
  await tabIn(a.id, '/two');
});

test('closing the window that holds the tabs of an agent keeps the agent working', async (t) => {
  const a = await fresh([['/one'], ['/two']]);
  const b = await split(a, '/two');
  const client = new Client({ name: 'claude-code', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src/mcp/server.mjs')], env: env() }));
  t.after(() => client.close().catch(() => {}));
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 30_000 });
    assert.ok(!r.isError, r.content[0].text);
    return r.content[0].text;
  };
  const tab = JSON.parse((await call('open', { url: `${base.replace('site.localhost', 'localhost')}/agent`, new_tab: true })).split('\n')[0]).tab;
  await call('evaluate', { tab, script: 'window.mark = 7' });
  const loads = hits['/agent'];
  const working = call('act', { tab, steps: [{ do: 'click', target: 'Later' }, { do: 'wait', text: 'arrived late' }] });
  await sleep(700);
  await closeWindow(a.id);
  await windowsAre(1);
  await working;
  assert.match(await call('evaluate', { tab, script: 'window.mark' }), /"value":7/);
  assert.equal(hits['/agent'], loads);
  assert.match(await call('screenshot', { tab }), /\.png/);
  await call('act', { tab, steps: [{ do: 'fill', target: 'Name', value: 'still here' }] });
  await until('the agent tab is in the window that stayed', async () => (await windowOf(b.id)).state.tabs.some((t) => t.id === tab));
  await until('saved as the window that stays', () => existsSync(join(home, 'session.json')) && session().windows.length === 1 && session().windows[0].id === b.id && session().windows[0].main);
  await b.cmd('reopen');
  const all = await windowsAre(2);
  const back = all.find((w) => w.id === a.id);
  assert.deepEqual(paths(await windowOf(back.id)), ['/one']);
  await back.cmd('moveTo', { id: (await tabIn(b.id, '/two')).id, window: back.id });
  await windowsAre(1);
  assert.match(await call('evaluate', { tab, script: 'window.mark' }), /"value":7/);
  await until('the agent tab moved on', async () => (await windowOf(back.id)).state.tabs.some((t) => t.id === tab));
});

test('closing the only window quits', async () => {
  const a = await fresh([['/one']]);
  await quitByClosing(a.id);
});

test('the windows, their tabs and places come back after a restart', async () => {
  const a = await fresh([['/one'], ['/two'], ['/three']]);
  const b = await split(a, '/two');
  await setBounds(b.id, { x: 60, y: 90, width: 1000, height: 700 });
  await until('saved', () => session().windows.length === 2 && session().windows.some((w) => w.id === b.id && w.bounds.width === 1000));
  const before = session();
  await stop();
  await start();
  await windowsAre(2);
  await until('tabs back', async () => paths(await windowOf(b.id)).join() === '/two' && paths(await windowOf(a.id)).join() === '/one,/three');
  assert.deepEqual(await boundsOf(b.id), before.windows.find((w) => w.id === b.id).bounds);
  await stop();
  assert.equal(session().windows.length, 2, 'quitting keeps every window');
});

test('a session saved by an older version opens in one window', async () => {
  const a = await fresh([['/one'], ['/two']]);
  await until('both', async () => paths(await windowOf(a.id)).join() === '/one,/two');
});

test('deleting a profile also takes its tabs out of closed windows', async () => {
  const a = await fresh([['/one'], ['/two', 'b'], ['/three']]);
  await a.cmd('showProfile', { id: 'b' });
  const b = await split(a, '/two');
  await b.cmd('moveTo', { id: (await tabIn(a.id, '/one')).id, window: b.id });
  await until('both in one window', async () => tabOf(await windowOf(b.id), '/one') && !tabOf(await windowOf(a.id), '/one'));
  await closeWindow(b.id);
  await windowsAre(1);
  await inMain('((dialog.showMessageBox = async () => ({ response: 0 })), 0)');
  await a.cmd('dropProfile', { id: 'b' });
  await a.cmd('reopen');
  await windowsAre(2);
  await pathsAre(b.id, '/one');
});

const chip = (w, group) => w.ui(`(() => { const b = document.querySelector('#tabs > .bunch[data-group="${group}"]').getBoundingClientRect(); return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)]; })()`);
const shownIn = async (id) => (await windowOf(id)).state.tabs.map((t) => [new URL(t.url).pathname, !!t.asleep]);

test('dragging the chip of a profile takes its whole group, in order, without loading or waking', async () => {
  const a = await fresh([['/one'], ['/two', 'b'], ['/three', 'b'], ['/four']]);
  await a.cmd('showProfile', { id: 'b' });
  await a.cmd('activate', { id: (await tabIn(a.id, '/two')).id });
  const two = await page('/two');
  await two("document.getElementById('name').value = 'half typed'");
  const loads = hits['/two'];
  await a.cmd('showProfile', { id: 'default' });
  await until('default', async () => (await windowOf(a.id)).state.profile === 'default');
  const [x, y] = await chip(await windowOf(a.id), 'b');

  await cursor({ x: 300, y: 500 });
  await mouse(a, 'mousePressed', x, y);
  await mouse(a, 'mouseMoved', x, y + 150);
  await mouse(a, 'mouseMoved', x, y + 160);
  await until('the shadow', async () => (await inMain('BaseWindow.getAllWindows().length')) === 2);
  await escape(a);
  await mouse(a, 'mouseReleased', x, y + 160);
  await until('no shadow', async () => (await inMain('BaseWindow.getAllWindows().length')) === 1);
  assert.equal((await windowOf(a.id)).state.profile, 'default');

  await mouse(a, 'mousePressed', x, y);
  await mouse(a, 'mouseMoved', x, y + 150);
  await mouse(a, 'mouseMoved', x, y + 160);
  await mouse(a, 'mouseReleased', x, y + 160);
  await windowsAre(2);
  const b = await holding('/two');
  assert.notEqual(b.id, a.id);
  await until('the group, the viewed tab awake and the other asleep', async () => JSON.stringify(await shownIn(b.id)) === JSON.stringify([['/two', false], ['/three', true]]));
  await pathsAre(a.id, '/one,/four');
  assert.equal(await two("document.getElementById('name').value"), 'half typed');
  assert.equal(hits['/two'], loads);
});

test('a group merges into a window with and without that profile', async () => {
  const b = await holding('/two');
  const a = await holding('/one');
  await a.cmd('moveTo', { id: (await tabIn(a.id, '/four')).id });
  const [, , c] = await windowsAre(3);
  assert.ok(c);
  const four = await holding('/four');
  await four.cmd('moveGroup', { id: 'default', window: b.id }).catch(() => {});
  await windowsAre(2);
  await until('the other group is added', async () => (await windowOf(b.id)).state.profile === 'default' && paths(await windowOf(b.id)).join() === '/four');

  await a.cmd('new', { profile: 'b' });
  await a.cmd('go', { url: `${base}/five` });
  await tabIn(a.id, '/five');
  await sideBySide(a, b);
  await a.cmd('showProfile', { id: 'default' });
  await until('chips', async () => (await windowOf(a.id)).ui(`!!document.querySelector('#tabs > .bunch[data-group="b"]')`));
  const [x, y] = await chip(await windowOf(a.id), 'b');
  await cursor(await stripPoint(b, 800));
  await mouse(a, 'mousePressed', x, y);
  await mouse(a, 'mouseMoved', x, y + 150);
  await mouse(a, 'mouseMoved', x, y + 160);
  await mouse(a, 'mouseReleased', x, y + 160);
  await until('the group went to the end of its group there', async () => {
    const s = (await windowOf(b.id)).state;
    return s.profile === 'b' && paths(await windowOf(b.id)).join() === '/two,/three,/five';
  });
  await pathsAre(a.id, '/one');
});

test('a pinned tab keeps its pin in another window', async () => {
  const a = await fresh([['/one'], ['/two']]);
  await a.cmd('pin', { id: (await tabIn(a.id, '/two')).id });
  const b = await split(a, '/two');
  assert.equal((await tabIn(b.id, '/two')).pinned, true);
  await a.cmd('moveTo', { id: (await tabIn(b.id, '/two')).id, window: a.id });
  await windowsAre(1);
  await pathsAre(a.id, '/two,/one');
  assert.equal((await tabIn(a.id, '/two')).pinned, true);
});

test('the tab of an agent cannot be moved, and check goes on while its window closes', async (t) => {
  const a = await fresh([['/one'], ['/two']]);
  const b = await split(a, '/two');
  const client = new Client({ name: 'claude-code', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src/mcp/server.mjs')], env: env() }));
  t.after(() => client.close().catch(() => {}));
  const call = async (name, args) => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 });
    assert.ok(!r.isError, r.content[0].text);
    return r.content[0].text;
  };
  const tab = JSON.parse((await call('open', { url: `${base.replace('site.localhost', 'localhost')}/agent`, new_tab: true })).split('\n')[0]).tab;
  await a.cmd('moveTo', { id: tab });
  await a.cmd('moveTo', { id: tab, window: b.id });
  await sleep(500);
  await windowsAre(2);
  assert.ok((await windowOf(a.id)).state.tabs.some((t) => t.id === tab));
  const checking = call('check', { tab });
  await sleep(500);
  await closeWindow(a.id);
  await windowsAre(1);
  await checking;
  assert.match(await call('snapshot', { tab }), /needle \/agent/);
  await b.cmd('setting', { name: 'theme', value: 'dark' });
  await b.cmd('setting', { name: 'theme', value: 'light' });
  await b.cmd('setting', { name: 'theme', value: 'system' });
});

test('after the first window was closed, a restart brings the others back with one of them in its role', async () => {
  const a = await fresh([['/one'], ['/two'], ['/three']]);
  const b = await split(a, '/two');
  const c = await split(a, '/three');
  await closeWindow(a.id);
  await windowsAre(2);
  await until('saved', () => session().windows.length === 2 && session().windows.filter((w) => w.main).length === 1);
  await stop();
  await start();
  await windowsAre(2);
  await pathsAre(b.id, '/two');
  await pathsAre(c.id, '/three');
});

test('deleting the only profile in use leaves a window', async () => {
  const a = await fresh([['/one', 'b'], ['/two', 'b']]);
  await split(a, '/two');
  await inMain('((dialog.showMessageBox = async () => ({ response: 0 })), 0)');
  await a.ui("void pair.cmd('dropProfile', { id: 'b' })").catch(() => {});
  await until('no tab of it, and a window', async () => {
    const all = await windowsNow();
    return all.length === 1 && (await inMain('BaseWindow.getAllWindows().length')) === 1 && all[0].state.tabs.every((t) => t.profile !== 'b');
  });
  const [left] = await windowsNow();
  await open(left, '/after');
});

test('the shadow goes when the window being dragged from is closed', async () => {
  const a = await fresh([['/one'], ['/two'], ['/three']]);
  const b = await split(a, '/two');
  await a.cmd('moveTo', { id: (await tabIn(a.id, '/three')).id, window: b.id });
  await pathsAre(b.id, '/two,/three');
  await cursor({ x: 300, y: 500 });
  await b.cmd('drag', { phase: 'start', id: (await tabIn(b.id, '/two')).id });
  await b.cmd('drag', { phase: 'move' });
  await until('the shadow', async () => (await inMain('BaseWindow.getAllWindows().length')) === 3);
  await closeWindow(b.id).catch(() => {});
  await until('one window and no shadow', async () => (await inMain('BaseWindow.getAllWindows().length')) === 1, 5000);
});

test('a tab that is kept running is running again when its window comes back', async () => {
  const a = await fresh([['/one'], ['/two'], ['/three']]);
  const b = await split(a, '/two');
  await a.cmd('moveTo', { id: (await tabIn(a.id, '/three')).id, window: b.id });
  await pathsAre(b.id, '/two,/three');
  await b.cmd('keep', { id: (await tabIn(b.id, '/three')).id });
  await b.cmd('activate', { id: (await tabIn(b.id, '/two')).id });
  await closeWindow(b.id);
  await windowsAre(1);
  await a.cmd('reopen');
  await windowsAre(2);
  await until('awake', async () => !(await tabIn(b.id, '/three')).asleep, 5000);
});

test('what a window does by itself does not make it the one the user used last', async (t) => {
  const a = await fresh([['/one'], ['/two']]);
  const b = await split(a, '/two');
  const client = new Client({ name: 'claude-code', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src/mcp/server.mjs')], env: env() }));
  t.after(() => client.close().catch(() => {}));
  const seen = async () => /needle \/\w+/.exec((await client.callTool({ name: 'snapshot', arguments: { tab: 'active' } })).content[0].text)?.[0];
  await b.cmd('setting', { name: 'side', value: false });
  await a.cmd('activate', { id: (await tabIn(a.id, '/one')).id });
  const one = await page('/one');
  await a.cmd('record');
  await sleep(800);
  await one("document.getElementById('name').focus()");
  await one.send('Input.insertText', { text: 'typed by a person' });
  for (const type of ['keyDown', 'keyUp']) await one.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(500);
  await a.cmd('record');
  await until('the steps are listed, with the side panel open', async () => (await windowOf(a.id)).state.picks.length && (await windowOf(a.id)).state.side);
  await sleep(800);
  assert.equal(await seen(), 'needle /one');
  await b.cmd('storage');
  assert.equal(await seen(), 'needle /one');
  await a.cmd('setting', { name: 'side', value: false });
});

test('a window with unsaved text asks once, and staying keeps every tab', async () => {
  const a = await fresh([['/one'], ['/two'], ['/three']], { extra: { PAIR_HIDDEN: 'away' } });
  const b = await split(a, '/two');
  await a.cmd('moveTo', { id: (await tabIn(a.id, '/three')).id, window: b.id });
  const two = await page('/two');
  await two("document.getElementById('name').focus()");
  await two.send('Input.insertText', { text: 'not saved' });
  await inMain('((globalThis.asked = 0), (dialog.showMessageBox = async () => (globalThis.asked++, { response: 1 })), 0)');
  await closeWindow(b.id);
  await until('asked', async () => (await inMain('globalThis.asked')) === 1);
  await sleep(300);
  await windowsAre(2);
  assert.deepEqual(paths(await windowOf(b.id)), ['/two', '/three']);
  await inMain('((dialog.showMessageBox = async () => ({ response: 0 })), 0)');
  await closeWindow(b.id);
  await windowsAre(1);
});

test('the browser of a Playwright run keeps one window and quits when it is closed', async () => {
  const a = await fresh([], { extra: { PAIR_ISOLATED: '1', PAIR_PARENT: String(process.pid) } });
  await open(a, '/one');
  await open(a, '/two');
  await a.cmd('moveTo', { id: (await tabIn(a.id, '/two')).id });
  await a.cmd('moveGroup', { id: 'default' });
  await sleep(500);
  await windowsAre(1);
  await quitByClosing(a.id);
});
