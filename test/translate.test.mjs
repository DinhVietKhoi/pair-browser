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
import { iconAt, translate, withoutText, worthTranslating } from '../src/app/translate.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PORT = +(process.env.PAIR_TRANSLATE_PORT ?? 9421);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sent = [];
const sockets = [];
let web, base, home, app, ui, main, broken = false;

async function until(what, fn, ms = 10_000) {
  let v;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if ((v = await Promise.resolve().then(fn).catch(() => null))) return v;
  assert.fail(`timed out: ${what}`);
}
const targets = (port = PORT) => fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => []);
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
      const late = setTimeout(() => reject(new Error(`no answer: ${method}`)), 20_000);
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
const attach = async (match) => wire((await until(match.toString(), async () => (await targets()).find((t) => match.test(t.url)))).webSocketDebuggerUrl);
const icons = async () => (await targets()).filter((t) => t.url.endsWith('ui/selection.html')).length;
const cmd = (name, args = {}) => ui(`pair.cmd(${JSON.stringify(name)}, ${JSON.stringify(args)})`);
const open = async (path) => {
  await cmd('new');
  await cmd('go', { url: `${base}${path}` });
  await until(path, async () => (await ui('state')).tabs.find((t) => t.url.endsWith(path) && t.title === `Page ${path}` && !t.loading), 30_000).catch(async (e) => {
    throw new Error(`${e.message} ${JSON.stringify((await ui('state')).tabs)}`);
  });
  const page = await attach(new RegExp(`site\\.localhost.*${path}$`));
  await until('drawn', () => page("!!document.getElementById('words')"));
  return page;
};
const click = async (target, x, y, clickCount = 1) => {
  for (const type of ['mousePressed', 'mouseReleased']) await target.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount });
};
const pick = async (page, id) => {
  const [x, y] = await page(`(() => { const b = document.getElementById('${id}').getBoundingClientRect(); return [b.x + 15, b.y + b.height / 2]; })()`);
  await click(page, x, y);
  await click(page, x, y, 2);
};
const said = () => ui("document.querySelector('.translation .said')?.textContent");
const offered = () => until('the icon', async () => (await icons()) === 1);
const gone = () => until('no icon', async () => (await icons()) === 0);
const press = async () => {
  const icon = await attach(/ui\/selection\.html/);
  await until('labelled', () => icon("document.querySelector('button').title === 'Translate' && document.querySelector('button').ariaLabel === 'Translate'"));
  await click(icon, 14, 14).catch(() => {});
};

const env = () => ({ ...process.env, PAIR_LANG: 'en', PAIR_HOME: home, PAIR_HIDDEN: 'away', PAIR_TRANSLATE: `http://localhost:${web.address().port}/translate` });
async function launch(extra = {}) {
  app = spawn(createRequire(import.meta.url)('electron'), [`--inspect=${PORT + 1}`, ROOT, `--remote-debugging-port=${PORT}`, '--use-mock-keychain', '--disable-backgrounding-occluded-windows', '--allow-pre-commit-input', ...(process.env.CI ? ['--no-sandbox'] : [])], { env: { ...env(), ...extra }, stdio: 'ignore' });
  ui = await attach(/ui\/index\.html/);
  await until('state', () => ui("typeof state !== 'undefined' && !!state"), 20_000);
}
async function quit() {
  for (const ws of sockets.splice(0)) ws.close();
  if (app && app.exitCode === null && app.signalCode === null) {
    const exit = new Promise((r) => app.once('exit', r));
    app.kill();
    await exit;
  }
}
async function inMain(code) {
  main ??= await wire((await until('inspector', async () => (await targets(PORT + 1))[0])).webSocketDebuggerUrl);
  return main(`(async () => { const { BaseWindow, Menu, session, webContents } = process.getBuiltinModule('module').createRequire(${JSON.stringify(join(ROOT, 'package.json'))})('electron'); return ${code}; })()`);
}
const menuFor = (path, params) => inMain(`(() => { const build = Menu.buildFromTemplate; let items; Menu.buildFromTemplate = (list) => ((items = list), { popup() {} }); const wc = webContents.getAllWebContents().find((w) => w.getURL().endsWith(${JSON.stringify(path)})); wc.emit('context-menu', {}, { x: 60, y: 60, linkURL: '', mediaType: 'none', isEditable: false, selectionText: '', formControlType: 'none', misspelledWord: '', dictionarySuggestions: [], editFlags: {}, ...${JSON.stringify(params)} }); Menu.buildFromTemplate = build; const item = items.find((i) => i.label === 'Translate with Google'); item?.click(); return !!item; })()`);
const onDisk = (name) => (existsSync(join(home, `${name}.json`)) ? readFileSync(join(home, `${name}.json`), 'utf8') : '');

before(async () => {
  web = createServer((q, r) => {
    if (q.url.startsWith('/translate')) {
      let body = '';
      q.on('data', (d) => (body += d));
      return q.on('end', () => {
        const text = new URLSearchParams(body).get('q');
        const target = new URL(q.url, 'http://x').searchParams.get('tl');
        sent.push({ url: q.url, text, target, cookie: q.headers.cookie, referer: q.headers.referer });
        if (broken) return r.writeHead(503).end();
        r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ sentences: [{ trans: `<b>${target}</b> ${text}` }], src: /^xin/.test(text) ? 'vi' : /^plain/.test(text) ? 'en' : /^oddsource/.test(text) ? 'x_y!' : /^nosource/.test(text) ? '' : 'fr' }));
      });
    }
    r.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'sid=secret', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" }).end(`<title>Page ${q.url}</title><style>p,input,div{font:20px monospace;margin:40px}</style><p id="words">plainwords here</p><p id="number">123456</p><input id="field" value="secretvalue"><div id="editor" contenteditable>editable words</div><input id="secret" type="password" value="hunter2words">`);
  });
  await new Promise((r) => web.listen(0, r));
  base = `http://site.localhost:${web.address().port}`;
  home = mkdtempSync(join(tmpdir(), 'pair-translate-'));
  writeFileSync(join(home, 'config.mjs'), `export default { agentHosts: ['localhost'] }`);
  writeFileSync(join(home, 'adblock.json'), '{"on":false}');
  await launch();
});
after(async () => {
  await quit();
  web.closeAllConnections();
  web.close();
  const crashes = existsSync(join(home, 'errors.log')) ? readFileSync(join(home, 'errors.log'), 'utf8') : '';
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  assert.equal(crashes, '');
});

test('the icon sits after the last line, above the first one at the bottom edge, and stays inside', () => {
  const view = { x: 10, y: 84, width: 400, height: 300 };
  const line = (left, top, right) => ({ left, top, right, bottom: top + 20 });
  assert.deepEqual(iconAt({ first: line(5, 40, 100), last: line(5, 40, 100) }, view, 28), { x: 112, y: 148, width: 28, height: 28 });
  assert.equal(iconAt({ first: line(5, 270, 100), last: line(5, 270, 100) }, view, 28).y, 84 + 270 - 32);
  assert.equal(iconAt({ first: line(5, 40, 399), last: line(5, 40, 399) }, view, 28).x, 10 + 400 - 28);
  assert.equal(iconAt({ first: line(0, -200, 10), last: line(0, 900, 10) }, view, 28), null);
});

test('only text with letters is offered, and the service is asked again when the text is already in the language of the app', async () => {
  assert.deepEqual(['   ', '123 456', '!?', 'ok 1', 'chữ'].map(worthTranslating), [false, false, false, true, true]);
  const asked = [];
  const answer = (src) => async (url) => (asked.push(new URL(url).searchParams.get('tl')), { ok: true, json: async () => ({ sentences: [{ trans: 'x' }], src }) });
  assert.equal((await translate('a', 'vi', answer('vi'))).target, 'en');
  assert.equal((await translate('a', 'en', answer('en'))).target, 'vi');
  assert.equal((await translate('a', 'vi', answer('fr'))).target, 'vi');
  assert.deepEqual(asked, ['vi', 'en', 'en', 'vi', 'vi']);
  assert.deepEqual(await translate('a'.repeat(5001), 'en', answer('fr')), { error: 'long', limit: 5000 });
  assert.equal(asked.length, 5);
  assert.deepEqual(await translate('a', 'en', async () => ({ ok: false, status: 429 })), { error: 'failed' });
});

test('selecting words offers the icon without sending anything, and a press translates just those words', async () => {
  const page = await open('/read');
  const planted = await wire((await targets(PORT + 1))[0].webSocketDebuggerUrl);
  await planted(`process.getBuiltinModule('module').createRequire(${JSON.stringify(join(ROOT, 'package.json'))})('electron').session.defaultSession.cookies.set({ url: 'http://localhost:${web.address().port}', name: 'sid', value: 'planted' })`);
  await pick(page, 'words');
  await offered();
  await sleep(700);
  assert.equal(sent.length, 0);
  assert.equal(await icons(), 1);
  assert.equal(await page('String(getSelection())').then((s) => s.trim()), 'plainwords');
  assert.equal(await page("document.querySelectorAll('button').length"), 0);
  await press();
  await until('translated', async () => (await said()) === '<b>vi</b> plainwords');
  assert.equal(await ui("document.querySelectorAll('.translation .said b').length"), 0);
  assert.deepEqual(sent.map((s) => [s.text, s.target, s.cookie, s.referer]), [['plainwords', 'en', undefined, undefined], ['plainwords', 'vi', undefined, undefined]]);
  assert.ok(!sent.some((s) => s.url.includes('site.localhost') || s.url.includes('plainwords')));
  const box = await ui("(() => { const b = $('drop').getBoundingClientRect(); return [b.left >= 0, b.top >= 0, b.right <= innerWidth, b.bottom <= innerHeight, document.querySelector('.translation header h2').textContent, document.querySelector('.translation p.dim').textContent]; })()");
  assert.deepEqual(box, [true, true, true, true, 'Translation', 'From English']);
  assert.equal(await icons(), 0);
  await ui("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
  assert.equal(await ui("$('drop').hidden"), true);
});

test('the icon goes away with the selection, a key, the wheel and another address, and never shows for fields', async () => {
  const page = await open('/leave');
  await pick(page, 'words');
  await offered();
  await page('getSelection().removeAllRanges()');
  await gone();
  await pick(page, 'words');
  await offered();
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
  await gone();
  await pick(page, 'words');
  await offered();
  await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 200, y: 200, deltaX: 0, deltaY: 40 });
  await gone();
  await pick(page, 'words');
  await offered();
  await page("history.pushState(null, '', '/elsewhere')");
  await gone();
  await pick(page, 'words');
  await offered();
  await cmd('new');
  await gone();
  const fields = await open('/fields');
  for (const id of ['number', 'field', 'editor']) {
    await pick(fields, id);
    await sleep(500);
    assert.equal(await icons(), 0, id);
  }
});

test('the setting turns the icon off, and the command still translates what is selected', async () => {
  const page = await open('/quiet');
  await cmd('setting', { name: 'selectionIcon', value: false });
  await pick(page, 'words');
  await sleep(500);
  assert.equal(await icons(), 0);
  sent.length = 0;
  assert.equal(await cmd('selection'), true);
  await ui("$('url').focus(); suggestFor('>selected')");
  await until('the command', () => ui("items.some((i) => i.title === 'Translate the selected text')"));
  await ui("$('url').blur()");
  assert.equal(sent.length, 0);
  await cmd('translateSelection');
  await until('translated', async () => (await said()) === '<b>vi</b> plainwords');
  await ui('hide()');
  await page('getSelection().removeAllRanges()');
  assert.equal(await cmd('selection'), false);
  await cmd('setting', { name: 'selectionIcon', value: true });
});

test('a failing service and a too long selection are said, with a way on', async () => {
  const page = await open('/broken');
  broken = true;
  await pick(page, 'words');
  await offered();
  await press();
  await until('the error', async () => (await said())?.startsWith('Could not translate'));
  const buttons = () => ui("[...document.querySelectorAll('.translation .row button')].map((b) => b.textContent)");
  assert.deepEqual(await buttons(), ['Try again', 'Open in Google Translate']);
  broken = false;
  await ui("document.querySelector('.translation .row button').click()");
  await until('translated', async () => (await said()) === '<b>vi</b> plainwords');
  assert.deepEqual(await buttons(), ['Copy', 'Open in Google Translate']);
  await ui('hide()');
  sent.length = 0;
  await page("document.getElementById('words').textContent = 'a '.repeat(3000); getSelection().selectAllChildren(document.getElementById('words'))");
  await cmd('translateSelection');
  await until('too long', async () => (await said())?.startsWith('The selection is too long'));
  assert.equal(sent.length, 0);
});

test('in a torn off narrow window the box opens there, inside the window', async () => {
  await ui('hide()');
  const page = await open('/apart');
  const before = await ui('state.self');
  await cmd('moveTo', { id: (await ui('state')).tabs.find((t) => t.url.endsWith('/apart')).id });
  let other;
  await until('the second window', async () => {
    for (const t of (await targets()).filter((x) => x.url.includes('ui/index.html'))) {
      const shell = await wire(t.webSocketDebuggerUrl);
      if ((await shell('state.self')) !== before) return (other = shell);
    }
  });
  const insp = await wire((await targets(PORT + 1))[0].webSocketDebuggerUrl);
  await insp(`(() => { const { BaseWindow } = process.getBuiltinModule('module').createRequire(${JSON.stringify(join(ROOT, 'package.json'))})('electron'); for (const w of BaseWindow.getAllWindows()) { w.setMinimumSize(300, 300); w.setSize(340, 420); } })()`);
  await until('narrow', () => other('innerWidth < 400'));
  await sleep(500);
  await pick(page, 'words');
  await offered();
  await press();
  await until('translated there', async () => (await other("document.querySelector('.translation .said')?.textContent")) === '<b>vi</b> plainwords');
  assert.equal(await ui("$('drop').hidden"), true);
  assert.deepEqual(await other("(() => { const b = $('drop').getBoundingClientRect(); return [b.left >= 0, b.top >= 0, b.right <= innerWidth, b.bottom <= innerHeight]; })()"), [true, true, true, true]);
});

test('the right-click menu translates the whole selection, also a long one', async () => {
  await ui('hide()');
  const page = await open('/menu');
  const insp = await wire((await targets(PORT + 1))[0].webSocketDebuggerUrl);
  const press = (selectionText) => insp(`(() => { const { Menu, webContents } = process.getBuiltinModule('module').createRequire(${JSON.stringify(join(ROOT, 'package.json'))})('electron'); const build = Menu.buildFromTemplate; let items; Menu.buildFromTemplate = (list) => ((items = list), { popup() {} }); const wc = webContents.getAllWebContents().find((w) => w.getURL().endsWith('/menu')); wc.emit('context-menu', {}, { x: 60, y: 60, linkURL: '', mediaType: 'none', isEditable: false, selectionText: ${JSON.stringify(selectionText)}, formControlType: 'none', misspelledWord: '' }); Menu.buildFromTemplate = build; const item = items.find((i) => i.label === 'Translate with Google'); item.click(); return !!item; })()`);
  await page("getSelection().selectAllChildren(document.getElementById('words'))");
  assert.equal(await press('plain'), true);
  await until('translated', async () => (await said()) === '<b>vi</b> plainwords here');
  await ui('hide()');
  await page("document.getElementById('words').textContent = 'a '.repeat(3000); getSelection().selectAllChildren(document.getElementById('words'))");
  await press('a a a');
  await until('too long', async () => (await said())?.startsWith('The selection is too long'));
});

test('what is selected inside a frame is what gets translated', async () => {
  await ui('hide()');
  const page = await open('/framed');
  await page("new Promise((done) => { const frame = document.createElement('iframe'); frame.onload = done; frame.srcdoc = '<p>INNERWORD chosen</p>'; document.body.prepend(frame); })");
  await page("getSelection().selectAllChildren(document.getElementById('words')); const inner = document.querySelector('iframe'); inner.focus(); inner.contentDocument.getSelection().selectAllChildren(inner.contentDocument.querySelector('p'))");
  sent.length = 0;
  assert.equal(await menuFor('/framed', { selectionText: 'plain' }), true);
  await until('sent', () => sent.length);
  assert.equal(sent[0].text, 'plain');
  await ui('hide()');
  await page('document.activeElement.blur(); document.body.focus()');
  sent.length = 0;
  await menuFor('/framed', { selectionText: 'INNERWORD' });
  await until('sent', () => sent.length);
  assert.equal(sent[0].text, 'INNERWORD');
  await ui('hide()');
});

test('nothing of a password field is offered or sent', async () => {
  const page = await open('/password');
  await page("document.getElementById('secret').focus(); document.getElementById('secret').select()");
  sent.length = 0;
  assert.equal(await menuFor('/password', { selectionText: 'hunter2words', isEditable: true, formControlType: 'input-password' }), false);
  assert.equal(await cmd('selection'), false);
  await cmd('translateSelection');
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 5, y: 5, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(600);
  assert.equal(await icons(), 0);
  assert.equal(sent.length, 0);
});

test('a source the app has no name for keeps the translation and its buttons', async () => {
  const page = await open('/odd');
  for (const source of ['oddsource', 'nosource']) {
    await ui('hide()');
    await page(`document.getElementById('words').textContent = '${source} words'; getSelection().selectAllChildren(document.getElementById('words'))`);
    await cmd('translateSelection');
    await until(source, async () => (await said()) === `<b>en</b> ${source} words`);
    assert.deepEqual(await ui("[...document.querySelectorAll('.translation .row button')].map((b) => b.textContent)"), ['Copy', 'Open in Google Translate'], source);
    assert.equal(await ui("document.querySelector('.translation p.dim').textContent"), source === 'oddsource' ? 'From x_y!' : '');
  }
  await ui('hide()');
});

test('the words sent to Google Translate are not written to history, the session or a tab set', async () => {
  await inMain("(session.fromPartition('persist:user').protocol.handle('https', () => new Response('<title>Google Translate</title>', { headers: { 'content-type': 'text/html' } })), 0)");
  await cmd('translateOpen', { text: 'SALARYWORDS of someone', target: 'vi' });
  await until('the tab', async () => (await ui('state')).tabs.some((t) => t.url.includes('translate.google.com') && t.title === 'Google Translate'));
  await cmd('saveSet', { label: 'kept' });
  await until('written', () => ['history', 'session', 'tab-sets'].every((name) => onDisk(name).includes('translate.google.com')), 15_000);
  for (const name of ['history', 'session', 'tab-sets']) assert.ok(!onDisk(name).includes('SALARYWORDS'), `${name} ${onDisk(name)}`);
});

test('no icon on the tab of an agent, and an agent has no way to translate', async (t) => {
  const client = new Client({ name: 'claude-code', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src/mcp/server.mjs')], env: env() }));
  t.after(() => client.close().catch(() => {}));
  assert.ok(!(await client.listTools()).tools.some((t) => /translat/i.test(t.name)));
  const opened = await client.callTool({ name: 'open', arguments: { url: `${base.replace('site.localhost', 'localhost')}/robot`, new_tab: true } });
  const { tab } = JSON.parse(opened.content[0].text.split('\n')[0]);
  await cmd('activate', { id: tab });
  const page = await attach(/localhost.*\/robot$/);
  assert.equal(await page('typeof window.pair'), 'undefined');
  await pick(page, 'words');
  await sleep(600);
  assert.equal(await page('String(getSelection()).trim()'), 'plainwords');
  assert.equal(await icons(), 0);
});

test('in the grid the icon sits by the words as they are drawn, smaller', async () => {
  await inMain('BaseWindow.getAllWindows().forEach((w) => w.setSize(1400, 900))');
  const first = await open('/small');
  await open('/other');
  const ids = ['/small', '/other'];
  const tabs = (await ui('state')).tabs;
  const chosen = ids.map((path) => tabs.find((t) => t.url.endsWith(path)).id);
  await cmd('grid', { ids: chosen });
  await sleep(1500);
  await cmd('activate', { id: chosen[0] });
  await sleep(500);
  const view = await inMain("BaseWindow.getAllWindows().flatMap((w) => w.contentView.children).find((v) => v.webContents?.getURL().endsWith('/small')).getBounds()");
  const scale = view.width / (await first('innerWidth'));
  assert.ok(scale < 0.9, `scale ${scale}`);
  await first("getSelection().selectAllChildren(document.getElementById('words'))");
  const rect = await first("(() => { const r = getSelection().getRangeAt(0).getClientRects()[0]; return [r.right, r.bottom, r.left, r.top]; })()");
  await first.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect[2] * scale + 5, y: rect[3] * scale + 5, button: 'left', buttons: 0, clickCount: 1 });
  await offered();
  const at = await until('the icon in the window', () => inMain("BaseWindow.getAllWindows().flatMap((w) => w.contentView.children).find((v) => v.webContents?.getURL().includes('selection.html'))?.getBounds() ?? null"));
  assert.ok(Math.abs(at.x - (view.x + rect[0] * scale + 2)) < 4 && Math.abs(at.y - (view.y + rect[1] * scale + 4)) < 4, JSON.stringify({ at, view, rect, scale }));
  await cmd('grid');
});

test('the browser of a Playwright run has no translation at all', async () => {
  await quit();
  main = undefined;
  await launch({ PAIR_ISOLATED: '1', PAIR_PARENT: String(process.pid) });
  const page = await open('/alone');
  await pick(page, 'words');
  await sleep(600);
  assert.equal(await icons(), 0);
  sent.length = 0;
  assert.equal(await menuFor('/alone', { selectionText: 'plainwords' }), false);
  assert.equal(await cmd('selection'), false);
  await cmd('translateSelection');
  await sleep(500);
  assert.equal(sent.length, 0);
});

test('the words are taken out of any address of Google Translate, and only of those', () => {
  assert.equal(withoutText('https://translate.google.com/m?sl=auto&text=secret'), 'https://translate.google.com/m?sl=auto');
  assert.equal(withoutText('http://translate.google.com/?text=secret'), 'http://translate.google.com/');
  assert.equal(withoutText('translate.google.com/?text=secret&tl=vi'), 'https://translate.google.com/?tl=vi');
  assert.equal(withoutText('translate.google.com/translate?tl=vi&u=https://example.com/'), 'translate.google.com/translate?tl=vi&u=https://example.com/');
  assert.equal(new URL(withoutText('translate.google.com/?x=://&text=secret')).searchParams.has('text'), false);
  assert.equal(withoutText('https://translate.google.com/about'), 'https://translate.google.com/about');
  assert.equal(withoutText('https://example.com/?text=kept'), 'https://example.com/?text=kept');
});
