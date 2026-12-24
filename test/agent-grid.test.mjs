import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { onScreen, openWindow, wait, whole } from './open-window.mjs';

const BODY = `<style>button,input,#from,#to{position:absolute;width:120px;height:36px}</style>
<button id="go" style="right:60px;bottom:60px" onclick="this.textContent = 'go ' + ((this.n = (this.n ?? 0) + 1))">go</button>
<input id="name" aria-label="Name" style="left:40px;top:40px">
<div style="height:3000px"></div>
<script>window.frames60 = async () => { let n = 0; const end = performance.now() + 1000; while (performance.now() < end) { await new Promise(requestAnimationFrame); n++; } return n; }</script>`;
let w, client, call;
before(async () => {
  w = await openWindow({ port: +(process.env.PAIR_AGENT_PORT ?? 9391), profiles: [], tabs: [['/mine'], ['/other']], body: BODY });
  client = new Client({ name: 'claude-code', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(fileURLToPath(new URL('..', import.meta.url)), 'src/mcp/server.mjs')], env: { ...process.env, PAIR_HOME: w.home } }));
  call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 30_000 });
    assert.ok(!r.isError, r.content[0].text);
    return r.content[0].text;
  };
});
after(async () => {
  await client?.close();
  await w?.stop();
});
const value = async (tab, script) => JSON.parse((await call('evaluate', { tab, script })).split('\n')[0]).value;
const boxOf = (id) => w.ui(`(() => { const r = document.querySelector('.cell[data-id="${id}"] .view').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`);
const inPage = (id, code) => w.onWindow(`win.contentView.children.map((v) => v.webContents).find((c) => c?.getURL().endsWith(${JSON.stringify(id)}))${code}`);

const layers = async () => JSON.parse(await w.onWindow("JSON.stringify(win.contentView.children.map((v) => [v.webContents.getURL().includes('ui/index.html') ? 'shell' : new URL(v.webContents.getURL() || 'about:blank').pathname, v.getVisible()]))"));
const allShown = async (name) => {
  const now = await layers();
  const shell = now.findIndex(([n]) => n === 'shell');
  for (const page of ['/mine', '/other', '/a1', '/a2']) {
    const at = now.findIndex(([n]) => n === page);
    assert.ok(at > shell && now[at][1], `${page} is on top of the shell (${name}): ${JSON.stringify(now)}`);
  }
  if (onScreen) whole(await w.painted(name, '.cell .view'), 4);
};

test('an agent works in the grid while the user clicks and types in its page', async () => {
  const first = JSON.parse((await call('open', { url: `${w.base.replace('site.localhost', 'localhost')}/a1`, new_tab: true })).split('\n')[0]).tab;
  const second = JSON.parse((await call('open', { url: `${w.base.replace('site.localhost', 'localhost')}/a2`, new_tab: true })).split('\n')[0]).tab;
  const size = await value(first, 'innerWidth + "x" + innerHeight');
  await w.cmd('grid', { ids: await w.ui('state.tabs.map((t) => t.id)') });
  await wait(2000);
  assert.equal(await w.ui('state.grid.length'), 4);
  await allShown('agent-grid');
  assert.equal(await value(first, 'innerWidth + "x" + innerHeight'), size, 'the page of the agent keeps its size');

  for (const tab of [first, second]) {
    await call('act', { tab, steps: [{ do: 'click', target: '#go' }, { do: 'click', target: '#go' }, { do: 'fill', target: '#name', value: 'agent' }, { do: 'scroll', value: 400 }] });
    assert.equal(await value(tab, 'document.getElementById("go").textContent + document.getElementById("name").value'), 'go 2agent');
    assert.ok(await value(tab, 'scrollY') > 300);
    await call('act', { tab, steps: [{ do: 'scroll', value: -400 }] });
  }

  const [, , cw, ch] = await boxOf(first);
  const [width, height] = size.split('x').map(Number);
  const scale = Math.min(cw / width, ch / height);
  const at = await value(first, '(() => { const r = document.getElementById("go").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()');
  const spot = { x: Math.round(at.x * scale), y: Math.round(at.y * scale), button: 'left', clickCount: 1 };
  for (const type of ['mouseDown', 'mouseUp']) await inPage('/a1', `.sendInputEvent(${JSON.stringify({ type, ...spot })})`);
  await wait(200);
  assert.equal(await value(first, 'document.getElementById("go").textContent'), 'go 3', 'a click of the user lands on the button');
  if (onScreen) assert.ok(await value(first, 'frames60()') > 30, 'the page moves smoothly');

  await w.ui('showSettings()');
  await wait(300);
  await w.ui('hide()');
  await wait(300);
  await allShown('agent-grid-after-panel');
  await w.cmd('sleepNow');
  await w.cmd('activate', { id: first });
  for (let i = 0; i < 30 && (await w.ui('state.active')) !== first; i++) await wait(100);
  assert.equal(await w.ui('state.active'), first);
  await w.cmd('grid');
  await wait(800);
  const alone = JSON.parse(await inPage('/a1', ' && JSON.stringify(win.contentView.children.find((v) => v.webContents.getURL().endsWith("/a1")).getBounds())'));
  assert.equal(await value(first, 'innerWidth + "x" + innerHeight'), `${alone.width}x${alone.height}`, 'the page fills the window again');
  await call('act', { tab: first, steps: [{ do: 'click', target: '#go' }] });
  assert.equal(await value(first, 'document.getElementById("go").textContent'), 'go 4');

  const mine = await w.ui("state.tabs.find((t) => !t.agent).id");
  await w.cmd('activate', { id: mine });
  await w.cmd('new');
  await w.ui('showSettings()');
  await wait(300);
  await w.ui('hide()');
  await wait(500);
  const now = await layers();
  const shell = now.findIndex(([n]) => n === 'shell');
  for (const page of ['/a1', '/a2']) assert.ok(now.findIndex(([n]) => n === page) < shell, `${page} stays behind the start page: ${JSON.stringify(now)}`);
  if (onScreen) assert.ok(!w.isPage((await w.picture('start-page-with-agent'))(840, 900)), 'the page of the agent does not cover the start page');
});
