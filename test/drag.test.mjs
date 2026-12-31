import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { describe, test, before, after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openWindow, onScreen, wait } from './open-window.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const skip = onScreen && !spawnSync('xdotool', ['version']).error ? false : 'moves the real mouse: PAIR_SCREEN=1 in xvfb with xdotool';
const PORT = +(process.env.PAIR_DRAG_PORT ?? 9411);
const mouse = async (...args) => {
  execFileSync('xdotool', args.map(String));
  await wait(150);
};

for (const [n, [theme, lang]] of [['light', 'en'], ['dark', 'vi']].entries())
  describe(`dragging with the real mouse, ${theme}, ${lang}`, { skip }, () => {
    let main, stop, shots, service;
    before(async () => {
      if (skip) return;
      service = createServer((q, r) => r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ sentences: [{ trans: 'Con cáo nâu nhanh nhẹn nhảy qua con chó lười.' }], src: 'fr' })));
      await new Promise((r) => service.listen(0, r));
      process.env.PAIR_TRANSLATE = `http://localhost:${service.address().port}/`;
      let home;
      ({ main, stop, home } = await openWindow({ port: PORT + n * 2, lang, settings: { theme }, profiles: ['b'], body: '<p style="margin:40px;padding:8px;width:520px;background:#fff;color:#000;font:20px sans-serif">The quick brown fox jumps over the lazy dog.</p>', tabs: [['/one'], ['/two'], ['/three', 'b'], ['/four', 'b']] }));
      shots = process.env.PAIR_SHOTS ?? join(home, 'shots');
      mkdirSync(shots, { recursive: true });
    });
    after(async () => {
      await stop?.();
      service?.close();
    });

    const inMain = (code) => main(`(async () => { const { BaseWindow } = process.getBuiltinModule('module').createRequire(${JSON.stringify(join(ROOT, 'package.json'))})('electron'); const ui = (w) => w.contentView.children.find((v) => v.webContents?.getURL().includes('ui/index.html'))?.webContents; return ${code}; })()`);
    const windows = () => inMain(`Promise.all(BaseWindow.getAllWindows().filter(ui).map(async (w) => ({ at: w.getContentBounds(), ...(await ui(w).executeJavaScript(\`(() => { const centre = (e) => { const b = e.getBoundingClientRect(); return { x: Math.round(b.x + Math.min(b.width / 2, 40)), y: Math.round(b.y + b.height / 2) }; }; return { id: state.self, profile: state.profile, tabs: state.tabs.map((t) => new URL(t.url).pathname), spots: Object.fromEntries(state.tabs.map((t) => [new URL(t.url).pathname, document.querySelector('#tabs .tab[data-id="' + t.id + '"]')]).filter(([, e]) => e).map(([k, e]) => [k, centre(e)])), chip: (() => { const e = document.querySelector('#tabs > .bunch[data-group="b"]'); return e && centre(e); })() }; })()\`)) })))`);
    const settle = async (what, fn) => {
      let all;
      for (const end = Date.now() + 10_000; Date.now() < end; await wait(200)) if (fn((all = await windows().catch(() => [])))) return wait(600).then(windows);
      assert.fail(`timed out: ${what}, ${JSON.stringify(all)}`);
    };
    const having = (all, path) => all.find((w) => w.tabs.includes(path));
    const at = (w, spot) => ({ x: w.at.x + spot.x, y: w.at.y + spot.y });
    const shot = (name) => execFileSync('import', ['-window', 'root', join(shots, `drag-${name}-${theme}-${lang}.png`)]);
    const place = (id, b) => inMain(`(async () => { for (const w of BaseWindow.getAllWindows().filter(ui)) if ((await ui(w).executeJavaScript('state.self')) === ${JSON.stringify(id)}) { w.setBounds(${JSON.stringify(b)}); w.moveTop(); } })()`);
    async function pull(from, to) {
      await mouse('mousemove', from.x, from.y);
      await mouse('mousedown', 1);
      for (let i = 1; i <= 8; i++) await mouse('mousemove', Math.round(from.x + ((to.x - from.x) * i) / 8), Math.round(from.y + ((to.y - from.y) * i) / 8));
      await wait(400);
    }
    const release = () => mouse('mouseup', 1);
    const apart = async (first, second) => {
      await place(first, { x: 0, y: 0, width: 920, height: 620 });
      await place(second, { x: 960, y: 420, width: 920, height: 620 });
      await wait(700);
    };

    test('a click picks the whole address, a drag over it keeps what was dragged over', async () => {
      const [a] = await settle('start', (all) => all.length === 1 && all[0].tabs.length >= 2);
      const ui = (code) => inMain(`ui(BaseWindow.getAllWindows().find(ui)).executeJavaScript(${JSON.stringify(code)})`);
      const picked = () => ui("[document.activeElement === $('url'), $('url').selectionEnd - $('url').selectionStart, $('url').value.length]");
      const [left, y] = await ui("(() => { const b = $('url').getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y + b.height / 2)]; })()");
      const box = at(a, { x: left, y });
      await mouse('mousemove', box.x + 60, box.y);
      await mouse('click', 1);
      let [focused, length, all] = await picked();
      assert.ok(focused && length === all, `click ${length} of ${all}`);
      await ui("$('url').blur(); 0");
      await wait(600);
      await pull({ x: box.x + 20, y: box.y }, { x: box.x + 110, y: box.y });
      await release();
      [focused, length, all] = await picked();
      assert.ok(focused && length > 0 && length < all, `drag ${length} of ${all}`);
      await ui("$('url').blur(); 0");
    });

    test('dragging over words shows the icon, and pressing it shows the translation', async () => {
      const [a] = await settle('start', (all) => all.length === 1 && all[0].tabs.length >= 2);
      const view = await inMain(`(() => { const w = BaseWindow.getAllWindows().find(ui); return w.contentView.children.find((v) => v.webContents?.getURL().endsWith('/one')).getBounds(); })()`);
      const icon = () => inMain(`BaseWindow.getAllWindows().flatMap((w) => w.contentView.children).find((v) => v.webContents?.getURL().endsWith('selection.html'))?.getBounds() ?? null`);
      const words = { x: a.at.x + view.x + 49, y: a.at.y + view.y + 61 };
      await pull(words, { x: words.x + 330, y: words.y });
      await release();
      let box;
      for (let i = 0; i < 30 && !(box = await icon()); i++) await wait(200);
      assert.ok(box, 'no icon');
      await wait(600);
      shot('6-selection-icon');
      await mouse('mousemove', a.at.x + box.x + 14, a.at.y + box.y + 14);
      await mouse('click', 1);
      await wait(1200);
      assert.equal(await inMain(`ui(BaseWindow.getAllWindows().find(ui)).executeJavaScript("document.querySelector('.translation .said')?.textContent")`), 'Con cáo nâu nhanh nhẹn nhảy qua con chó lười.');
      shot('7-translation');
      await mouse('key', 'Escape');
      assert.equal(await inMain(`ui(BaseWindow.getAllWindows().find(ui)).executeJavaScript("document.getElementById('drop').hidden")`), true);
    });

    test('video, its picture in picture and DevTools go on after the tab moved', async () => {
      const [a] = await settle('start', (all) => all.length === 1 && all[0].tabs.length >= 2);
      const page = (code) => inMain(`BaseWindow.getAllWindows().flatMap((w) => w.contentView.children).find((v) => v.webContents?.getURL().endsWith('/one')).webContents.executeJavaScript(${JSON.stringify(code)}, true)`);
      const wc = (code) => inMain(`((wc) => ${code})(BaseWindow.getAllWindows().flatMap((w) => w.contentView.children).find((v) => v.webContents?.getURL().endsWith('/one')).webContents)`);
      await page("new Promise((done) => { const canvas = document.createElement('canvas'); const draw = canvas.getContext('2d'); setInterval(() => draw.fillRect(Math.random() * 100, 0, 9, 9), 40); const video = Object.assign(document.createElement('video'), { muted: true, srcObject: canvas.captureStream(25) }); document.body.append(video); video.onplaying = () => done(); video.play(); })");
      const floating = await page("document.querySelector('video').requestPictureInPicture().then(() => true, () => false)");
      await wc('wc.openDevTools({ mode: "detach" })');
      await wait(1500);
      const tab = await inMain(`ui(BaseWindow.getAllWindows().find(ui)).executeJavaScript("state.tabs.find((t) => t.url.endsWith('/one')).id")`);
      const move = (args) => inMain(`ui(BaseWindow.getAllWindows().find(ui)).executeJavaScript(${JSON.stringify(`pair.cmd('moveTo', ${JSON.stringify(args)})`)})`);
      await move({ id: tab });
      const all = await settle('two windows', (all) => all.length === 2);
      const before = await page("document.querySelector('video').currentTime");
      await wait(600);
      assert.ok((await page("document.querySelector('video').currentTime")) > before);
      assert.equal(await page("document.querySelector('video').paused"), false);
      assert.equal(await page('!!document.pictureInPictureElement'), floating);
      assert.equal(await wc('wc.isDevToolsOpened()'), true);
      await wc('wc.closeDevTools()');
      await page("Promise.resolve(document.pictureInPictureElement && document.exitPictureInPicture()).then(() => document.querySelector('video').remove())");
      const b = having(all, '/one');
      await inMain(`(async () => { for (const w of BaseWindow.getAllWindows().filter(ui)) if ((await ui(w).executeJavaScript('state.self')) === ${JSON.stringify(b.id)}) await ui(w).executeJavaScript(${JSON.stringify(`void pair.cmd('moveTo', ${JSON.stringify({ id: tab, window: a.id })})`)}); })()`);
      await settle('one window again', (all) => all.length === 1);
      console.log(`picture in picture in this display: ${floating}`);
    });

    test('a tab is pulled out, shows its shadow, and lands where it is let go', async () => {
      let [a] = await settle('start', (all) => all.length === 1 && all[0].tabs.length >= 2);
      await place(a.id, { x: 0, y: 0, width: 920, height: 620 });
      [a] = await settle('placed', (all) => all[0].at.width === 920);
      await pull(at(a, a.spots['/one']), { x: 1100, y: 600 });
      shot('1-pulled-out');
      await release();
      const all = await settle('two windows', (all) => all.length === 2 && having(all, '/one'));
      const b = having(all, '/one');
      assert.deepEqual(b.tabs, ['/one']);
      assert.ok(Math.abs(b.at.x - 1100) < 250 && Math.abs(b.at.y - 600) < 120, JSON.stringify(b.at));
      shot('2-two-windows');
    });

    test('Escape drops nothing, and letting go on a tab strip merges at the mark', async () => {
      let all = await windows();
      await apart(having(all, '/two').id, having(all, '/one').id);
      all = await windows();
      let a = having(all, '/two');
      const b = having(all, '/one');
      const onStrip = { x: b.at.x + 300, y: b.at.y + 20 };
      await pull(at(a, a.spots['/two']), onStrip);
      shot('3-drop-mark');
      await mouse('key', 'Escape');
      await release();
      all = await settle('unchanged', (all) => all.length === 2);
      assert.ok(having(all, '/two').id === a.id);
      a = having(all, '/two');
      await pull(at(a, a.spots['/two']), onStrip);
      await release();
      all = await settle('merged', (all) => having(all, '/two')?.id === b.id);
      assert.deepEqual(having(all, '/two').tabs, ['/one', '/two']);
    });

    test('the only tab of a window drags the window, and onto a strip it merges', async () => {
      let all = await windows();
      const b = having(all, '/two');
      await pull(at(b, b.spots['/two']), { x: 500, y: 800 });
      await release();
      all = await settle('three windows', (all) => all.length === 3);
      let c = all.find((w) => w.tabs.join() === '/two');
      await place(c.id, { x: 960, y: 0, width: 900, height: 500 });
      await wait(700);
      c = (await windows()).find((w) => w.id === c.id);
      const from = at(c, c.spots['/two']);
      await pull(from, { x: from.x - 40, y: from.y + 500 });
      await release();
      all = await settle('moved', (all) => all.length === 3 && all.find((w) => w.id === c.id).at.y > 300);
      c = all.find((w) => w.id === c.id);
      const host = all.find((w) => w.tabs.join() === '/one');
      await place(host.id, { x: 0, y: 0, width: 900, height: 450 });
      await wait(700);
      await pull(at(c, c.spots['/two']), { x: 600, y: 20 });
      await release();
      all = await settle('merged', (all) => all.length === 2);
      assert.deepEqual(having(all, '/two').tabs, ['/one', '/two']);
    });

    test('the chip of a profile takes its group to another window, out again, and back', async () => {
      const tidy = async (top, bottom) => {
        await place(top, { x: 0, y: 0, width: 900, height: 450 });
        if (bottom) await place(bottom, { x: 960, y: 560, width: 900, height: 500 });
        await wait(700);
        return windows();
      };
      const across = async (from, to) => {
        let all = await tidy(to, from);
        const source = all.find((w) => w.id === from);
        const target = all.find((w) => w.id === to);
        await pull(at(source, source.chip), { x: target.at.x + 700, y: target.at.y + 20 });
      };
      let all = await windows();
      const alone = having(all, '/three');
      const host = having(all, '/one');
      await across(alone.id, host.id);
      await release();
      all = await settle('one window', (all) => all.length === 1);
      assert.deepEqual(all[0].tabs, ['/three', '/four']);
      [all[0]] = await tidy(all[0].id);
      await pull(at(all[0], all[0].chip), { x: 500, y: 700 });
      shot('4-group-pulled-out');
      await release();
      all = await settle('group out', (all) => all.length === 2 && having(all, '/three'));
      const out = having(all, '/three');
      assert.notEqual(out.id, host.id);
      assert.deepEqual(out.tabs, ['/three', '/four']);
      await across(out.id, host.id);
      shot('5-group-drop-mark');
      await release();
      all = await settle('group back', (all) => all.length === 1 && all[0].id === host.id);
      assert.deepEqual(all[0].tabs, ['/three', '/four']);
    });
  });
