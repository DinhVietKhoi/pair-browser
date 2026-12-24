import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LINUX = process.platform === 'linux';
export const onScreen = process.env.PAIR_SCREEN === '1' && (LINUX || (process.platform === 'darwin' && !process.env.CI));
export const skip = onScreen ? false : 'opens a real window: PAIR_SCREEN=1 on a Mac or in xvfb';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function openWindow({ port, profiles, tabs, settings = {}, body = '' }) {
  const home = mkdtempSync(join(tmpdir(), 'pair-window-'));
  const shots = process.env.PAIR_SHOTS ?? join(home, 'shots');
  let app, web, base, ui, main;
  const sockets = [];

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
    const png = join(shots, `${name}.png`);
    const bmp = join(home, 'now.bmp');
    if (LINUX) {
      const at = await onWindow('win.getContentBounds()');
      execFileSync('import', ['-window', 'root', '-crop', `${at.width}x${at.height}+${at.x}+${at.y}`, '+repage', png]);
      execFileSync('convert', [png, '-type', 'TrueColor', `bmp3:${bmp}`]);
    } else {
      execFileSync('screencapture', ['-x', '-o', '-l', (await onWindow('win.getMediaSourceId()')).split(':')[1], png]);
      execFileSync('sips', ['-s', 'format', 'bmp', png, '--out', bmp], { stdio: 'ignore' });
    }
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
  const wholeScreen = (name) => LINUX && execFileSync('import', ['-window', 'root', join(shots, `${name}.png`)]);
  const isPage = ([r, g, b]) => (b > 150 && r < 110) || (g > 100 && r < 80);
  async function painted(name, selector) {
    let parts = await paintedNow(name, selector);
    for (const end = Date.now() + 8000; LINUX && parts.some((p) => p <= 90) && Date.now() < end; parts = await paintedNow(name, selector)) await wait(400);
    return parts;
  }
  async function paintedNow(name, selector) {
    const boxes = await ui(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })`);
    const at = await picture(name);
    return boxes.map(([x, y, w, h]) => {
      let hit = 0;
      for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) hit += isPage(at(x + (w * i) / 20, y + (h * j) / 20));
      return Math.round((hit / 361) * 100);
    });
  }
  mkdirSync(shots, { recursive: true });
  web = createServer((q, r) => r.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Page ${q.url}</title><style>body{margin:0;min-height:100vh;background:repeating-linear-gradient(45deg,#2f6fed 0 60px,#0f8a5f 60px 120px)}</style>${body}`));
  await new Promise((r) => web.listen(0, r));
  base = `http://site.localhost:${web.address().port}`;
  writeFileSync(join(home, 'profiles.json'), JSON.stringify(profiles.map((id) => ({ id, label: `Person ${id}`, color: '#2f6fed', isPrivate: false }))));
  writeFileSync(join(home, 'settings.json'), JSON.stringify(settings));
  writeFileSync(join(home, 'session.json'), JSON.stringify({ tabs: tabs.map(([path, who]) => ({ title: path, url: base + path, partition: who ? `persist:p-${who}` : 'persist:user', label: who ? `Person ${who}` : 'Default', isPrivate: false, pinned: false })), active: 0 }));
  app = spawn(createRequire(import.meta.url)('electron'), [`--inspect=${port + 1}`, ROOT, `--remote-debugging-port=${port}`, '--use-mock-keychain', '--disable-backgrounding-occluded-windows', ...(process.env.CI ? ['--no-sandbox'] : [])], { env: { ...process.env, PAIR_LANG: 'en', PAIR_HOME: home, PAIR_CONFIG: join(home, 'none.mjs'), PAIR_HIDDEN: onScreen && !LINUX ? 'away' : '1' }, stdio: 'ignore' });
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    await wait(150);
    page = (await list(port)).find((x) => x.url.includes('ui/index.html'));
  }
  ui = await wire(page.webSocketDebuggerUrl);
  main = await wire((await list(port + 1))[0].webSocketDebuggerUrl);
  if (LINUX) await onWindow('win.setPosition(0, 0)');
  for (let i = 0; i < 60 && !(await ui("typeof sendArea === 'function' && !!sendArea.last")); i++) await wait(100);
  assert.ok(await ui("typeof sendArea === 'function' && !!sendArea.last"), 'the window never said where pages go');
  await wait(1500);
  const stop = async () => {
    for (const ws of sockets) ws.close();
    web?.closeAllConnections();
    web?.close();
    if (app) {
      app.kill();
      await new Promise((r) => (app.exitCode === null && app.signalCode === null ? app.once('exit', r) : r()));
    }
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  };
  return { ui, main, cmd, onWindow, picture, painted, isPage, wholeScreen, base, home, stop, pid: app.pid };
}
export const whole = (parts, n) => assert.ok(parts.length === n && parts.every((p) => p > 90), `painted percent of each page: ${parts.join(', ')}`);
