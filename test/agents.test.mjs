import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createSecure } from 'node:https';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const home = mkdtempSync(join(tmpdir(), 'pair-base-'));
const env = { ...process.env, PAIR_LANG: 'en', PAIR_HOME: home, ...(process.env.CI && { PAIR_ARGS: '--no-sandbox' }) };
const instances = () => readdirSync(tmpdir()).filter((n) => n.startsWith('pair-agent-'));
const before0 = instances();
const mine = () => instances().filter((n) => !before0.includes(n));
let web;
let base;
let tls;
let secure;
let a;
let b;

async function agent() {
  const c = new Client({ name: 'test', version: '1' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src/mcp/server.mjs'), '--isolated'], env, stderr: 'inherit' }));
  const call = async (name, args = {}) => {
    const r = await c.callTool({ name, arguments: args }, undefined, { timeout: 60_000 });
    return { error: !!r.isError, text: r.content[0].text, json: () => JSON.parse(r.content[0].text.split('\n')[0]) };
  };
  return { call, close: () => c.close(), read: async (id) => (await call('evaluate', { script: `document.getElementById('${id}').textContent` })).json().value };
}
if (!process.env.CI) process.env.PAIR_HIDDEN = 'away';
const windowed = process.env.CI || process.env.PAIR_WINDOW ? false : 'opens a window: runs in CI, or with PAIR_WINDOW=1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn) => {
  for (const end = Date.now() + 10_000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await fn()) return;
  throw new Error(`waited 10 s for ${what}`);
};

before(async () => {
  web = createServer((q, r) => {
    if (q.url === '/api/items') return r.writeHead(200, { 'content-type': 'application/json' }).end('["real"]');
    if (q.url === '/who') return r.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Who</title><p id="who">${q.headers.cookie ?? 'nobody'}</p>`);
    if (q.url === '/audit') return r.writeHead(200, { 'content-type': 'text/html' }).end(readFileSync(new URL('./fixtures/audit.html', import.meta.url)));
    r.writeHead(200, { 'content-type': 'text/html' }).end(readFileSync(new URL('./fixtures/tools.html', import.meta.url)));
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${web.address().port}`;
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', join(home, 'k.pem'), '-out', join(home, 'c.pem')], { stdio: 'ignore' });
    tls = createSecure({ key: readFileSync(join(home, 'k.pem')), cert: readFileSync(join(home, 'c.pem')) }, (_q, r) => r.end('secure'));
    await new Promise((r) => tls.listen(0, '127.0.0.1', r));
    secure = `https://127.0.0.1:${tls.address().port}/`;
  } catch {}
  writeFileSync(join(home, 'launch.json'), JSON.stringify({ command: createRequire(import.meta.url)('electron'), args: [ROOT] }));
  writeFileSync(join(home, 'one.txt'), 'hello');
  mkdirSync(join(home, '.ssh'));
  writeFileSync(join(home, '.ssh', 'key'), 'secret');
  [a, b] = [await agent(), await agent()];
});
after(async () => {
  await a?.close();
  await b?.close();
  web?.close();
  tls?.close();
  await until('private browsers to be deleted', () => !mine().length);
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
});

test('each isolated agent has its own browser and cookies', async () => {
  const [x, y] = await Promise.all([a.call('open', { url: base }), b.call('open', { url: base })]);
  assert.ok(!x.error && !y.error, x.text + y.text);
  assert.equal(mine().length, 2);
  await a.call('evaluate', { script: `document.cookie = 'who=a'` });
  assert.equal((await b.call('evaluate', { script: 'document.cookie' })).json().value, '');
});

test('screenshots work in a hidden browser, and an empty tab says so at once', async () => {
  const shot = await b.call('screenshot', { widths: [1200, 390], path: join(home, 'shot.png') });
  assert.ok(!shot.error, shot.text);
  const [wide, narrow] = shot.json().files.map((f) => readFileSync(f).readUInt32BE(16));
  assert.ok(wide > narrow * 2.5, `${wide} ${narrow}`);
  await b.call('open', { url: 'http://127.0.0.1:9/', new_tab: true });
  assert.match((await b.call('screenshot')).text, /open a page first/);
  assert.match((await b.call('measure')).text, /open a page first/);
});

test('files reach a file input, a chooser button and a drop zone', async () => {
  const files = [join(home, 'one.txt')];
  for (const [step, want] of [[{ do: 'upload', target: '#plain', files }, 'input: one.txt 5'], [{ do: 'upload', target: '#chooser', files }, 'chooser: one.txt 5'], [{ do: 'drop', target: '#zone', files }, 'zone: one.txt 5']]) {
    const r = await a.call('act', { steps: [step] });
    assert.ok(r.json().ok, r.text);
    assert.equal(await a.read('files'), want);
  }
  assert.match((await a.call('act', { steps: [{ do: 'upload', target: '#plain', files: [join(home, '.ssh', 'key')] }] })).text, /hidden files/);
  assert.match((await a.call('act', { steps: [{ do: 'upload', target: '#plain', files: [join(ROOT, 'package.json')] }] })).text, /must be in/);
});

test('drag works for HTML drag and drop and for pointer events', async () => {
  const r = await a.call('act', { steps: [{ do: 'drag', target: '#card', to: '#column' }, { do: 'drag', target: '#handle', to: '#zone' }] });
  assert.ok(r.json().ok, r.text);
  assert.equal(await a.read('column'), 'Got card-1');
  assert.equal(await a.read('handle'), 'Moved');
});

test('confirm boxes are dismissed unless the step accepts', async () => {
  const no = await a.call('act', { steps: [{ do: 'click', target: '#ask' }] });
  assert.deepEqual(no.json().dialogs, [{ type: 'confirm', message: 'Delete this?', answer: 'dismissed' }]);
  assert.equal(await a.read('said'), 'kept');
  await a.call('act', { steps: [{ do: 'click', target: '#ask', dialog: 'accept' }] });
  assert.equal(await a.read('said'), 'deleted');
});

test('a hidden browser shows nothing for a confirm box or full screen', { skip: process.platform !== 'darwin' && 'asks macOS which windows are on screen' }, async () => {
  const look = `ObjC.import('CoreGraphics'); ObjC.import('Foundation'); let n = 0; const seen = []; const end = Date.now() + ${process.env.CI ? 15000 : 4000};
    while (Date.now() < end) { n++; for (const w of ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1, 0)))) if (w.kCGWindowOwnerName === 'Electron' && w.kCGWindowAlpha > 0) seen.push(w.kCGWindowBounds.Width + 'x' + w.kCGWindowBounds.Height); delay(0.01); }
    JSON.stringify({ n, seen: [...new Set(seen)] })`;
  const looking = promisify(execFile)('osascript', ['-l', 'JavaScript', '-e', look]);
  await sleep(700);
  await a.call('evaluate', { script: `document.body.insertAdjacentHTML('beforeend', '<button id="wide" onclick="document.documentElement.requestFullscreen().then(() => (this.textContent = String(!!document.fullscreenElement)))">Wide</button>')` });
  await a.call('act', { steps: [{ do: 'click', target: '#ask' }] });
  const r = await a.call('act', { steps: [{ do: 'click', target: '#wide' }] });
  assert.ok(r.json().ok, r.text);
  await sleep(500);
  assert.equal(await a.read('wide'), 'true');
  await a.call('evaluate', { script: 'document.exitFullscreen()' });
  const { n, seen } = JSON.parse((await looking).stdout);
  assert.ok(n > 20, `looked ${n} times`);
  assert.deepEqual(seen, []);
});

test('REST mocks, offline and measuring', async () => {
  const load = async () => {
    await a.call('act', { steps: [{ do: 'click', target: '#rest' }] });
    return a.read('items');
  };
  assert.equal(await load(), '200 ["real"]');
  assert.equal((await a.call('requests', { all: true, body: true })).json().requests.at(-1).body, '["real"]');
  await a.call('mock_response', { mocks: [{ path: '/api/items', mode: 'data', data: ['fake'] }] });
  assert.equal(await load(), '200 ["fake"]');
  await a.call('mock_response', { mocks: [{ path: '/api/items', mode: 'error', status: 403, message: 'No' }] });
  assert.equal(await load(), '403 {"message":"No"}');
  await a.call('mock_response', { mocks: [] });
  await a.call('emulate', { network: 'offline' });
  assert.equal(await load(), 'no network');
  await a.call('emulate', { network: 'normal', cpu: 4, timezone: 'Asia/Tokyo' });
  assert.equal((await a.call('evaluate', { script: 'Intl.DateTimeFormat().resolvedOptions().timeZone' })).json().value, 'Asia/Tokyo');
  assert.equal((await a.call('evaluate', { script: 'Promise.resolve(7)' })).json().value, 7);
  assert.equal((await a.call('evaluate', { script: 'const n = await Promise.resolve(8); n' })).json().value, 8);
  const m = (await a.call('measure')).json();
  assert.ok(m.dom_nodes > 10 && m.js_heap_mb > 0 && m.first_paint_ms > 0, JSON.stringify(m));
});

test('Playwright scripts keep their time zone, permissions, popups and offline mode', async () => {
  process.env.PAIR_HOME = home;
  if (process.env.CI) process.env.PAIR_ARGS = '--no-sandbox';
  const { launch } = await import('../src/playwright.mjs');
  const browser = await launch(chromium);
  try {
    await assert.rejects(browser.newContext({ recordVideo: { dir: home } }), /recordVideo/);
    const context = await browser.newContext({ timezoneId: 'America/Chicago', locale: 'vi-VN', deviceScaleFactor: 2, permissions: ['clipboard-read', 'clipboard-write'], ignoreHTTPSErrors: true, baseURL: base });
    await context.addInitScript(() => (window.ready = 'yes'));
    await context.addCookies([{ name: 'who', value: 'me', url: base }]);
    const page = await context.newPage();
    await page.goto('/');
    assert.deepEqual(await page.evaluate(() => [Intl.DateTimeFormat().resolvedOptions().timeZone, devicePixelRatio, window.ready, (1.5).toLocaleString()]), ['America/Chicago', 2, 'yes', '1,5']);
    assert.equal(await page.evaluate(() => navigator.permissions.query({ name: 'clipboard-read' }).then((p) => p.state)), 'granted');
    assert.equal(page.context(), context);
    assert.match(await (await page.request.get('/who')).text(), /who=me/);
    await page.setContent('<a href="/who" target="_blank">more</a>');
    const [fromContext, fromPage] = await Promise.all([context.waitForEvent('page'), page.waitForEvent('popup'), page.getByText('more').click()]);
    assert.equal(fromContext, fromPage);
    assert.equal(await fromContext.locator('#who').innerText(), 'who=me');
    assert.equal(await fromContext.evaluate('window.ready'), 'yes');
    assert.equal(context.pages().length, 2);
    await fromContext.close();
    await page.goto('/');
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Load' }).click();
    await page.getByText('no network').waitFor();
    await context.setOffline(false);
    await page.getByRole('button', { name: 'Load' }).click();
    await page.getByText('200').waitFor();
    if (secure) {
      await page.goto(secure);
      assert.equal(await page.locator('body').innerText(), 'secure');
      const strict = await (await browser.newContext()).newPage();
      await assert.rejects(strict.goto(secure), /CERT/);
    }
    const [chooser] = await Promise.all([page.goto(base).then(() => page.waitForEvent('filechooser')), page.waitForURL(base + '/').then(() => page.getByRole('button', { name: 'Attach' }).click())]);
    await chooser.setFiles(join(home, 'one.txt'));
    await page.getByText('chooser: one.txt 5').waitFor();
    const lost = new Promise((r) => browser.on('disconnected', r));
    await browser.close();
    await lost;
  } finally {
    await browser.close();
  }
});

test('watching a script does not move its clicks or change its page size', { skip: windowed }, async () => {
  process.env.PAIR_HOME = home;
  if (process.env.CI) process.env.PAIR_ARGS = '--no-sandbox';
  const { launch } = await import('../src/playwright.mjs');
  const browser = await launch(chromium, { headless: false });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pages = [await context.newPage(), await context.newPage()];
    for (const page of pages) {
      await page.goto(base);
      await page.evaluate(() => addEventListener('mousedown', (e) => (window.hit = [e.clientX, e.clientY])));
      await until('the page to take clicks', async () => {
        await page.mouse.click(5, 5);
        return page.evaluate(() => !!window.hit);
      });
    }
    for (const round of [1, 2]) {
      for (const page of pages) {
        await page.mouse.click(1200, 700);
        assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight, ...window.hit]), [1440, 900, 1200, 700], `round ${round}`);
        const shot = await page.screenshot();
        assert.deepEqual([shot.readUInt32BE(16), shot.readUInt32BE(20)], [1440, 900]);
      }
    }
  } finally {
    await browser.close();
  }
});

test('the window never enlarges the page of a script', { skip: windowed }, async () => {
  process.env.PAIR_HOME = home;
  const args = process.env.PAIR_ARGS;
  const port = 9387;
  process.env.PAIR_ARGS = [process.env.CI && '--no-sandbox', `--inspect=${port}`].filter(Boolean).join(' ');
  const { launch } = await import('../src/playwright.mjs');
  const browser = await launch(chromium, { headless: false });
  let ws;
  try {
    ws = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json`)).json())[0].webSocketDebuggerUrl);
    await new Promise((r, no) => ((ws.onopen = r), (ws.onerror = no)));
    const waiting = new Map();
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      waiting.get(d.id)?.(d.result);
    };
    const main = async (code) => {
      const expression = `(async () => { const { BaseWindow } = process.getBuiltinModule('module').createRequire(${JSON.stringify(join(ROOT, 'package.json'))})('electron'); const win = BaseWindow.getAllWindows()[0]; const ui = win.contentView.children.find((v) => v.webContents.getURL().includes('ui/index.html')); return ${code}; })()`;
      const r = await new Promise((done) => {
        const id = waiting.size + 1;
        waiting.set(id, done);
        ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
      });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
      return r.result.value;
    };
    const ui = (code) => main(`await ui.webContents.executeJavaScript(${JSON.stringify(code)})`);
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await page.goto(base);
    await page.evaluate(() => addEventListener('mousedown', (e) => (window.hit = [e.clientX, e.clientY])));
    const look = async (what, width, height) => {
      let seen;
      await until(`${what}: the picture to be ${width} wide`, async () => {
        seen = await ui(`[...document.querySelectorAll('.cell .view img.live')].filter((i) => i.naturalWidth && i.clientWidth).map((i) => ({ shown: i.getBoundingClientRect().width, tall: i.getBoundingClientRect().height, file: i.naturalWidth / devicePixelRatio, reach: i.parentElement.scrollHeight }))`);
        return seen.length === 1 && Math.abs(seen[0].file - width) < 1 && Math.abs(seen[0].shown - width) < 1;
      }).catch((e) => assert.fail(`${e.message}: ${JSON.stringify(seen)}`));
      assert.ok(Math.abs(seen[0].tall - height) < 1 && seen[0].reach >= height - 1, `${what}: ${JSON.stringify(seen)}`);
      await page.mouse.click(width - 40, height - 40);
      assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight, ...window.hit]), [width, height, width - 40, height - 40], what);
      const shot = await page.screenshot();
      assert.deepEqual([shot.readUInt32BE(16), shot.readUInt32BE(20)], [width, height], what);
    };
    await main('(win.setContentSize(1700, 940), 0)');
    await look('large window', 1440, 900);
    await page.setViewportSize({ width: 390, height: 844 });
    await look('phone size', 390, 844);
    await page.setViewportSize({ width: 1440, height: 900 });
    await look('back to a computer size', 1440, 900);
    await main('(win.setContentSize(1680, 1000), 0)');
    if (await ui('!state.single')) await ui(`pair.cmd('grid').then(() => pair.cmd('activate', { id: state.tabs[0].id }))`);
    await sleep(500);
    await ui(`(window.flips = 0, new MutationObserver(() => window.flips++).observe(document.body, { attributeFilter: ['class'] }), 0)`);
    await sleep(1500);
    assert.ok((await ui('window.flips')) < 3, 'the window switches back and forth');
    await main('(win.setContentSize(1000, 700), 0)');
    await look('small window', 1440, 900);
    if (await ui('!state.single')) await ui(`pair.cmd('grid').then(() => pair.cmd('activate', { id: state.tabs[0].id }))`);
    await look('opened in a small window', 1440, 900);
    const second = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await second.goto(base);
    for (const id of await ui('state.tabs.map((t) => t.id)')) {
      await ui(`pair.cmd('activate', { id: '${id}' })`);
      await look(`switched to ${id}`, 1440, 900);
    }
    if (await ui('state.single')) await ui(`pair.cmd('grid')`);
    await until('both pages side by side', async () => (await ui('state.grid?.length')) === 2);
    await until('both to shrink into their cells', async () => {
      const all = await ui(`[...document.querySelectorAll('.cell .view img.live')].map((i) => [i.naturalWidth && i.getBoundingClientRect().width / 1440, i.getBoundingClientRect().right <= i.parentElement.getBoundingClientRect().right + 1])`);
      return all.length === 2 && all.every(([k, inside]) => k > 0 && k < 1 && inside);
    });
  } finally {
    ws?.close();
    await browser.close();
    if (args === undefined) delete process.env.PAIR_ARGS;
    else process.env.PAIR_ARGS = args;
  }
});

test('scripts see true colours and answer the leave-page question', async () => {
  process.env.PAIR_HOME = home;
  if (process.env.CI) process.env.PAIR_ARGS = '--no-sandbox';
  const { launch } = await import('../src/playwright.mjs');
  const browser = await launch(chromium);
  try {
    const page = await (await browser.newContext()).newPage();
    const ready = async () => {
      await page.goto(base);
      await page.evaluate(() => {
        document.body.innerHTML = '<a href="/who">go</a>';
        document.body.style.cssText = 'margin:0;height:600px;background:#1677ff';
        addEventListener('mousedown', () => (window.hit = true));
      });
      await until('the page to take clicks', async () => {
        await page.mouse.click(300, 300);
        return page.evaluate(() => !!window.hit);
      });
      await page.evaluate(() => {
        onbeforeunload = (e) => e.preventDefault();
      });
    };
    await ready();
    const shot = (await page.screenshot({ clip: { x: 200, y: 200, width: 4, height: 4 } })).toString('base64');
    const colour = await page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const c = document.createElement('canvas').getContext('2d');
      c.drawImage(img, 0, 0);
      return [...c.getImageData(1, 1, 1, 1).data];
    }, shot);
    assert.deepEqual(colour, [22, 119, 255, 255]);
    assert.equal(await page.evaluate(() => {
      document.body.style.height = '5000px';
      return innerWidth - document.documentElement.clientWidth;
    }), 0);
    assert.equal(await page.evaluate(() => confirm('nobody listens')), false);
    await page.goto(`${base}/who`);
    assert.equal(new URL(page.url()).pathname, '/who');
    for (const leave of [true, false]) {
      await ready();
      const seen = [];
      page.once('dialog', (d) => {
        seen.push(d.type());
        return leave ? d.accept() : d.dismiss();
      });
      await page.click('a', { timeout: 5000 });
      if (leave) await page.waitForURL('**/who');
      assert.deepEqual([seen, new URL(page.url()).pathname], [['beforeunload'], leave ? '/who' : '/']);
    }
  } finally {
    await browser.close();
  }
});

test('a missing element names the closest ones, and REST requests are found by address', async () => {
  await a.call('open', { url: base });
  const miss = async (target) => (await a.call('act', { steps: [{ do: 'click', target }], timeout: 600 })).text;
  assert.match(await miss({ role: 'button', name: 'Delete it' }), /element not found\. Closest on the page: \[e\d+\] button \\*"Delete/);
  assert.doesNotMatch(await miss({ text: 'zzqqxx' }), /Closest/);
  assert.match((await a.call('act', { steps: [{ do: 'click', target: '#rest' }] })).text, /"requests":\["GET \/api\/items 200"/);
  assert.match((await a.call('requests', { operation: '/api/items' })).text, /GET http[^"]*\/api\/items/);
  assert.doesNotMatch((await a.call('requests', { operation: '/api/nothing' })).text, /\/api\/items/);
});

test('act waits for something slow and reads it in the same call', async () => {
  await a.call('open', { url: `${base}/audit` });
  const r = (await a.call('act', { steps: [{ do: 'click', target: '#later' }, { do: 'wait', value: 'Total 42' }, { do: 'read', target: '#late' }, { do: 'read', target: 'td' }] })).json();
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(r.reads.map((x) => x.step), [3, 4]);
  assert.match(r.reads[0].text, /Total 42/);
  assert.equal(r.reads[1].text, '2 elements:\nOne\nTwo');
  const late = (await a.call('act', { steps: [{ do: 'wait', value: 'never comes' }], timeout: 500 })).json();
  assert.match(late.failed.error, /not seen after 500 ms/);
});

test('audit finds what a person would miss, in both themes, and leaves the page as it was', async () => {
  await a.call('open', { url: `${base}/audit` });
  const r = await a.call('audit', { themes: ['light', 'dark'], keyboard: true });
  assert.ok(!r.error, r.text);
  const [light, dark] = r.json().results;
  const examples = (x) => x.low_contrast.map((c) => c.example).join('\n');
  assert.match(examples(light), /Too pale/);
  assert.doesNotMatch(examples(light), /Large grey|On glass|Always dark|On a picture|Off/);
  assert.match(examples(dark), /Always dark text/);
  assert.deepEqual([light.background, dark.background], ['#ffffff', '#141414']);
  assert.equal(light.text_not_judged, 1);
  assert.equal(light.no_name.length, 1);
  assert.match(light.no_name[0], /id="icon"/);
  assert.equal(light.cut_text.length, 1);
  assert.ok(light.sideways_scroll.px > 100);
  assert.equal(light.sideways_scroll.caused_by.length, 1);
  assert.match(light.keyboard.no_visible_focus.join('\n'), /Bare/);
  assert.doesNotMatch(light.keyboard.no_visible_focus.join('\n'), /Ringed/);
  assert.match(light.keyboard.focus_on_unseen.join('\n'), /Hidden/);
  assert.doesNotMatch(JSON.stringify(light.keyboard), /Fancy/);
  assert.equal((await a.call('evaluate', { script: `localStorage.getItem('theme')` })).json().value, null);
});

test('Playwright scripts run in it with separate contexts', async () => {
  process.env.PAIR_HOME = home;
  if (process.env.CI) process.env.PAIR_ARGS = '--no-sandbox';
  const { launch } = await import('../src/playwright.mjs');
  const browser = await launch(chromium);
  try {
    const [one, two] = [await browser.newContext({ viewport: { width: 900, height: 700 } }), await browser.newContext()];
    await one.addCookies([{ name: 'who', value: 'one', url: base }]);
    const [p, q] = [await one.newPage(), await two.newPage()];
    await p.goto(`${base}/who`);
    await q.goto(`${base}/who`);
    assert.equal(await p.locator('#who').innerText(), 'who=one');
    assert.equal(await q.locator('#who').innerText(), 'nobody');
    assert.equal(await p.evaluate('innerWidth'), 900);
    assert.ok((await one.cookies()).some((c) => c.name === 'who'));
    await one.route('**/api/items', (r) => r.fulfill({ body: 'routed' }));
    await p.goto(base);
    await p.getByRole('button', { name: 'Load' }).click();
    await p.getByText('200 routed').waitFor();
    await p.locator('#plain').setInputFiles(join(home, 'one.txt'));
    assert.equal(await p.locator('#files').innerText(), 'input: one.txt 5');
    assert.ok((await p.screenshot()).length > 1000);
    await one.close();
    assert.equal(p.isClosed(), true);
    assert.equal(browser.contexts().length, 1);
  } finally {
    await browser.close();
  }
  assert.ok(existsSync(join(home, 'launch.json')));
});
