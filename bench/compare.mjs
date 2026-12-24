import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { openWindow, wait } from '../test/open-window.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const rows = Array.from({ length: 100 }, (_, i) => ({ id: 593000 + i, customer: i % 20 ? 1000 + i : 4571, name: `Shop number ${i}`, status: ['New', 'Open', 'Paid', 'Late'][i % 4], owner: `User ${i % 7}`, due: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`, total: 100 + i }));
const PAGE = `<!doctype html><title>Board</title><style>body{font:14px sans-serif;display:grid;grid-template-columns:200px 1fr}nav a{display:block;padding:4px}td,th{padding:4px 8px;border-bottom:1px solid #ddd}#toast{position:fixed;top:10px;right:10px}</style>
<nav>${Array.from({ length: 30 }, (_, i) => `<a href="#s${i}">Section ${i}</a>`).join('')}</nav><main><h1>Group Board</h1><div role="tablist">${['Task', 'Customer', 'Invoices', 'Refund', 'Merchant'].map((t) => `<button role="tab" aria-selected="${t === 'Task'}" onclick="pick(this)">${t}</button>`).join('')}</div><div id="body"></div></main><div id="toast" role="status"></div>
<script>
const who = new URLSearchParams(location.search).get('as') || 'none'; if (who !== 'none') document.cookie = 'who=' + who;
const body = document.getElementById('body'); let tab = 'Task', list = [];
const table = () => { body.querySelector('#rows').innerHTML = '<table><thead><tr><th>ID</th><th>Customer</th><th>Name</th><th>Status</th><th>Owner</th><th>Due</th><th>Total</th></tr></thead><tbody>' + list.map((r) => '<tr><td><a href="#" onclick="edit(' + r.id + ');return false">' + r.id + '</a></td><td><a href="#c">' + r.customer + '</a></td><td>' + r.name + '</td><td>' + r.status + '</td><td>' + r.owner + '</td><td>' + r.due + '</td><td>$' + r.total + '</td></tr>').join('') + '</tbody></table>'; };
const load = async (q = '') => { list = await (await fetch('/api/' + tab.toLowerCase() + '?customer=' + q)).json(); table(); };
const show = () => { body.innerHTML = '<form onsubmit="load(this.c.value);return false"><label>Customer ID <input name="c" placeholder="Enter ID"></label></form><div id="rows"></div>'; return load(); };
const pick = (b) => { document.querySelectorAll('[role=tab]').forEach((x) => x.setAttribute('aria-selected', x === b)); tab = b.textContent; show(); };
const edit = (id) => { const d = document.createElement('dialog'); d.innerHTML = '<h2>Edit ' + id + '</h2><label>Status <select name="s"><option>New</option><option>Open</option><option>Paid</option></select></label><label>Note <input name="n"></label><button type="button">Save</button>'; document.body.append(d); d.showModal(); d.querySelector('button').onclick = async () => { await fetch('/api/save/' + id, { method: 'POST', body: JSON.stringify({ s: d.querySelector('select').value, n: d.querySelector('[name=n]').value }) }); d.close(); d.remove(); document.getElementById('toast').textContent = 'Saved ' + id; }; };
show();
</script>`;
const saved = [];
const web = createServer((q, r) => {
  const url = new URL(q.url, 'http://x');
  if (url.pathname.startsWith('/api/save/')) {
    let b = '';
    q.on('data', (c) => (b += c));
    return q.on('end', () => (saved.push([url.pathname.split('/').pop(), b, q.headers.cookie]), setTimeout(() => r.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}'), 80)));
  }
  if (url.pathname.startsWith('/api/')) return setTimeout(() => r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(rows.filter((x) => !url.searchParams.get('customer') || String(x.customer) === url.searchParams.get('customer')))), 80);
  r.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
});
await new Promise((r) => web.listen(0, r));
const base = `http://localhost:${web.address().port}`;

async function connect(command, args, env = {}) {
  const client = new Client({ name: 'claude-code', version: '1' });
  await client.connect(new StdioClientTransport({ command, args, env: { ...process.env, ...env }, stderr: 'ignore' }));
  const log = { calls: 0, read: 0, wrote: 0, ms: 0 };
  const call = async (name, a = {}) => {
    const t = performance.now();
    const r = await client.callTool({ name, arguments: a }, undefined, { timeout: 60_000 });
    log.ms += performance.now() - t;
    const text = r.content.map((c) => c.text ?? '').join('\n');
    if (r.isError) throw new Error(`${name}: ${text.slice(0, 500)}`);
    log.calls++;
    log.read += text.length;
    log.wrote += name.length + JSON.stringify(a).length;
    return text;
  };
  return { client, call, log, tools: JSON.stringify((await client.listTools()).tools).length };
}
const uid = (text, re) => {
  const line = text.split('\n').find((l) => re.test(l));
  if (!line) throw new Error(`nothing matches ${re} in\n${text.slice(0, 1500)}`);
  return /uid=(\S+)/.exec(line)[1];
};
async function withChrome({ call: raw }, { as, background }) {
  let pageId;
  const call = (name, a = {}) => raw(name, { ...a, ...(pageId && { pageId }) });
  const opened = await call('new_page', { url: `${base}/?as=${as}`, isolatedContext: as, ...(background && { background }) });
  pageId = +(opened.split('\n').find((l) => l.includes(`?as=${as}`)) ?? '').match(/^\s*-?\s*(\d+)/)?.[1];
  if (!pageId) throw new Error(`no page id in ${opened.slice(0, 800)}`);
  let s = await call('take_snapshot');
  s = await call('click', { uid: uid(s, /tab "Invoices"/), includeSnapshot: true });
  if (!/593099/.test(s)) s = await call('take_snapshot');
  await call('fill', { uid: uid(s, /textbox "Customer ID/), value: '4571' });
  s = await call('press_key', { key: 'Enter', includeSnapshot: true });
  if (/593099/.test(s)) s = await call('take_snapshot');
  s = await call('click', { uid: uid(s, /link "593000"/), includeSnapshot: true });
  await call('fill_form', { elements: [{ uid: uid(s, /combobox "Status/), value: 'Paid' }, { uid: uid(s, /textbox "Note/), value: 'checked' }] });
  s = await call('click', { uid: uid(s, /button "Save"/), includeSnapshot: true });
  if (!/Saved 593000/.test(s)) s = await call('take_snapshot');
  if (!/Saved 593000/.test(s)) throw new Error('chrome: no toast');
  if (!/save\/593000/.test(await call('list_network_requests', { resourceTypes: ['xhr', 'fetch'] }))) throw new Error('chrome: no request');
  await call('list_console_messages', { types: ['error'] });
}
async function withPair({ call }, { as }) {
  await call('open', { url: `${base}/?as=${as}`, new_tab: true });
  await call('act', { steps: [{ do: 'click', target: { role: 'tab', name: 'Invoices' } }] });
  await call('act', { steps: [{ do: 'fill', target: { placeholder: 'Enter ID' }, value: '4571' }, { do: 'press', value: 'Enter' }] });
  await call('act', { steps: [{ do: 'click', target: { role: 'link', name: '593000' } }] });
  const r = await call('act', { steps: [{ do: 'select', target: { label: 'Status' }, value: 'Paid' }, { do: 'fill', target: { label: 'Note' }, value: 'checked' }, { do: 'click', target: { role: 'button', name: 'Save' } }] });
  if (!/Saved 593000/.test(r) || !/save\/593000/.test(r)) throw new Error(`pair: ${r}`);
}
function family(root) {
  const kids = new Map();
  for (const p of readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
    try {
      const parent = +readFileSync(`/proc/${p}/stat`, 'utf8').split(') ').pop().split(' ')[1];
      kids.set(parent, [...(kids.get(parent) ?? []), +p]);
    } catch {}
  }
  const all = [];
  const walk = (p) => (all.push(p), (kids.get(p) ?? []).forEach(walk));
  walk(root);
  return all;
}
const memory = (root) => Math.round(family(root).reduce((n, p) => {
  try {
    return n + +/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${p}/smaps_rollup`, 'utf8'))[1];
  } catch (e) {
    if (e.code === 'EACCES') denied++;
    return n;
  }
}, 0) / 1024);
let denied = 0;
const startChrome = async (port) => {
  const app = spawn('google-chrome', [`--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'chrome-'))}`, '--no-first-run', '--no-default-browser-check', '--no-sandbox', '--window-size=1680,1000', `${base}/?mine`], { stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.ok).catch(() => false)) break;
    await wait(200);
  }
  await wait(2500);
  return app;
};
const mid = (l) => l.toSorted((a, b) => a - b)[l.length >> 1];
const out = {};
const summary = (runs) => ({ calls: mid(runs.map((r) => r.calls)), read: mid(runs.map((r) => r.read)), wrote: mid(runs.map((r) => r.wrote)), ms: runs.map((r) => Math.round(r.ms)) });
const ONLY = process.argv[2];

if (ONLY === 'chrome') {
  out.version = execFileSync('google-chrome', ['--version']).toString().trim();
  const app = await startChrome(9500);
  const mine = async () => {
    const page = (await (await fetch('http://127.0.0.1:9500/json')).json()).find((p) => p.url.endsWith('?mine'));
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    const v = await new Promise((r) => ((ws.onmessage = (m) => r(JSON.parse(m.data).result.result.value)), ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'document.visibilityState' } }))));
    ws.close();
    return v;
  };
  out.memoryIdle = memory(app.pid);
  const args = ['-y', `chrome-devtools-mcp@${process.env.CDM ?? 'latest'}`, '--browserUrl=http://127.0.0.1:9500'];
  const runs = [];
  out.mineBefore = await mine();
  for (let i = 0; i < 5; i++) {
    const s = await connect('npx', args);
    out.tools = s.tools;
    out.server = s.client.getServerVersion();
    await withChrome(s, { as: `u${i}`, background: true });
    if (!i) out.mineAfterBackground = await mine();
    runs.push(s.log);
    await s.client.close();
  }
  out.flow = summary(runs);
  const plain = await connect('npx', args);
  await withChrome(plain, { as: 'front' });
  out.mineAfterDefault = await mine();
  await plain.client.close();
  app.kill();
  await wait(1500);
  const fresh = await startChrome(9501);
  const three = [];
  for (let i = 0; i < 3; i++) three.push(await connect('npx', [...args.slice(0, 2), '--browserUrl=http://127.0.0.1:9501']));
  const t = performance.now();
  const done = await Promise.allSettled(three.map((s, i) => withChrome(s, { as: `p${i}`, background: true })));
  out.together = { ms: Math.round(performance.now() - t), results: done.map((d) => d.reason?.message?.slice(0, 200) ?? 'ok'), memory: memory(fresh.pid) };
  for (const s of three) await s.client.close();
  fresh.kill();
} else {
  const w = await openWindow({ port: 9600, profiles: [], tabs: [['/mine']] });
  const env = { PAIR_HOME: w.home };
  const args = [join(ROOT, 'src/mcp/server.mjs')];
  const active = () => w.ui('state.tabs.find((t) => t.id === state.active)?.url.split("/").pop()');
  out.memoryIdle = memory(w.pid);
  out.mineBefore = await active();
  const runs = [];
  for (let i = 0; i < 5; i++) {
    const s = await connect(process.execPath, args, env);
    out.tools = s.tools;
    await withPair(s, { as: `u${i}` });
    runs.push(s.log);
    await s.client.close();
  }
  out.flow = summary(runs);
  out.mineAfter = await active();
  await wait(1500);
  const three = [];
  for (let i = 0; i < 3; i++) three.push(await connect(process.execPath, args, env));
  const t = performance.now();
  const done = await Promise.allSettled(three.map((s, i) => withPair(s, { as: `p${i}` })));
  out.together = { ms: Math.round(performance.now() - t), results: done.map((d) => d.reason?.message?.slice(0, 200) ?? 'ok'), tabs: await w.ui('state.tabs.length'), memory: memory(w.pid) };
  for (const s of three) await s.client.close();
  await w.stop();
}
out.cookiesApart = saved.every(([, , c], i, l) => c && !/;/.test(c)) && new Set(saved.map((s) => s[2])).size === saved.length;
out.saved = saved.length;
out.denied = denied;
console.log(`RESULT ${ONLY} ${JSON.stringify(out, null, 1)}`);
process.exit(0);
