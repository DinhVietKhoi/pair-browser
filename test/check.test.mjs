import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { filled, variablesOf, withoutSecretValues } from '../src/app/flows.mjs';
import { aboutUser, harden } from '../src/app/hard-data.mjs';
import { codeAt, keyFrom } from '../src/app/totp.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const home = mkdtempSync(join(tmpdir(), 'pair-check-'));
const KEY = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const people = { total: 2, items: [{ id: 1, name: 'An Nguyen' }, { id: 2, name: 'Binh Tran' }] };
const sessions = new Set();
let signIns = 0;
let web;
let base;
let client;
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 100_000 });
  return { error: !!r.isError, text: r.content[0].text };
};

before(async () => {
  const page = (name) => readFileSync(new URL(`./fixtures/${name}.html`, import.meta.url));
  web = createServer((q, r) => {
    const html = (body, extra = {}) => r.writeHead(200, { 'content-type': 'text/html', ...extra }).end(body);
    const url = new URL(q.url, 'http://x');
    if (url.pathname === '/api/people') return r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(people));
    if (url.pathname === '/api/broken') return r.writeHead(500, { 'content-type': 'application/json' }).end('{}');
    if (url.pathname === '/messy' || url.pathname === '/tidy') return html(page(url.pathname.slice(1)));
    if (url.pathname === '/login') return html('<title>Sign in</title><form action="/enter"><label>Code <input name="code"></label><button>Sign in</button></form>');
    if (url.pathname === '/enter') {
      const key = keyFrom(KEY);
      if (![0, -30_000].some((d) => codeAt(key, Date.now() + d) === url.searchParams.get('code'))) return html('<p>Wrong code</p>');
      signIns++;
      sessions.add(`s${signIns}`);
      return r.writeHead(302, { location: '/inside', 'set-cookie': `sid=s${signIns}; Path=/` }).end();
    }
    if (url.pathname === '/inside') return sessions.has(q.headers.cookie?.match(/sid=(\w+)/)?.[1]) ? html('<title>Inside</title><h1>Welcome inside</h1><button>Go</button>') : r.writeHead(302, { location: '/login' }).end();
    r.writeHead(404).end();
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${web.address().port}`;
  writeFileSync(join(home, 'launch.json'), JSON.stringify({ command: createRequire(import.meta.url)('electron'), args: [ROOT] }));
  writeFileSync(join(home, 'key.txt'), `otpauth://totp/Test?secret=${KEY}&digits=6&period=30\n`);
  writeFileSync(join(home, 'config.mjs'), `export default { shotsDir: ${JSON.stringify(join(home, 'shots'))}, projects: { shop: { base: ${JSON.stringify(base)}, totp: ${JSON.stringify(`file:${join(home, 'key.txt')}`)},
    async login({ url, open, currentUrl, act, totp }) {
      await open(url);
      if (!currentUrl().includes('/login')) return { reused: true };
      await act([{ do: 'fill', target: { label: 'Code' }, value: await totp() }, { do: 'click', target: { role: 'button', name: 'Sign in' } }]);
      await open(url);
    } } } };`);
  client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src/mcp/server.mjs'), '--isolated'], env: { ...process.env, PAIR_LANG: 'en', PAIR_HOME: home, PAIR_CONFIG: join(home, 'config.mjs'), ...(process.env.CI && { PAIR_ARGS: '--no-sandbox' }) }, stderr: 'inherit' }));
});
after(async () => {
  await client?.close();
  web?.closeAllConnections();
  web?.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
});

test('two-factor codes match the standard', () => {
  const key = { secret: KEY, digits: 8 };
  for (const [at, want] of [[59, '94287082'], [1111111109, '07081804'], [20000000000, '65353130']]) assert.equal(codeAt(key, at * 1000), want);
  assert.throws(() => keyFrom('env:PAIR_NOT_SET'), /empty/);
  assert.throws(() => codeAt({ secret: 'not base 32!' }), /base32/);
});

test('hard data keeps ids and changes the rest', () => {
  const real = { data: { total: 2, people: [{ id: 'a1', name: 'An Nguyen', status: 'ACTIVE', born: '2001-02-03' }, { id: 'a2', name: 'Binh', status: 'ACTIVE', born: '2001-02-03' }] } };
  assert.deepEqual(harden(real, 'empty'), { data: { total: 0, people: [] } });
  const long = harden(real, 'long_text').data.people[0];
  assert.ok(long.name.length > 100);
  assert.deepEqual([long.id, long.status, long.born], ['a1', 'ACTIVE', '2001-02-03']);
  const many = harden(real, 'many_rows', { rows: 50 }).data;
  assert.deepEqual([many.people.length, many.total, new Set(many.people.map((p) => p.id)).size], [50, 50, 50]);
  assert.equal(harden(real, 'missing_fields', { graphql: true }).data.people[0].name, null);
  assert.ok(!('name' in harden(real, 'missing_fields').data.people[0]));
  assert.deepEqual(['GetMe', 'me', 'currentSession', 'people', 'GetAuthors', 'home'].map(aboutUser), [true, true, true, false, false, false]);
});

test('flows never hold a password', () => {
  const steps = withoutSecretValues([{ do: 'fill', target: { label: 'Password' }, value: 'hunter2', secret: true }, { do: 'fill', target: { label: 'Name' }, value: '{{who}}' }]);
  assert.doesNotMatch(JSON.stringify(steps), /hunter2|secret"/);
  const flow = { start: '/x', steps };
  assert.deepEqual(variablesOf(flow), ['password', 'who']);
  assert.throws(() => filled(flow, { who: 'An' }), /password/);
  assert.equal(filled(flow, { who: 'An', password: 'p' }).steps[1].value, 'An');
});

test('check finds what is wrong on a page and says it briefly', async () => {
  const { text, error } = await call('check', { url: `${base}/messy` });
  assert.ok(!error, text);
  const lines = text.split('\n');
  assert.ok(lines.length <= 15, text);
  assert.match(text, /sideways scroll \[390\]: \d+px wider than the screen, caused by <div class="bar">/);
  assert.match(text, /clipped text ×2: .*Nguyen Thi/);
  assert.match(text, /columns out of line: "Age": row 2 is 14px off/);
  assert.match(text, /low contrast \[dark\]: .*Everyone in the team/);
  assert.match(text, /console error: Price is missing for row 7/);
  assert.match(text, /failed request: HTTP 500 \/api\/broken/);
  const dir = text.match(/crops: (.+)/)[1];
  assert.ok(readdirSync(dir).includes('1.png'));
  assert.equal((await call('evaluate', { script: `localStorage.getItem('theme')` })).text.includes('"value":null'), true);
});

test('a page without problems takes one line, also with hard data', async () => {
  const { text } = await call('check', { url: `${base}/tidy`, data: true });
  assert.equal(text.split('\n').length, 1, text);
  assert.match(text, /^\/tidy: no problems/);
});

test('hard data shows what a page does not handle', async () => {
  const { text } = await call('check', { url: `${base}/messy`, themes: ['light'], widths: [1440], data: ['missing_fields', 'error', 'slow'] });
  assert.match(text, /exception.*\[missing_fields.*data\]: .*toUpperCase/);
  assert.match(text, /nothing tells the user \[slow data\]/);
  assert.match(text, /nothing tells the user \[error data\]/);
  assert.match((await call('snapshot')).text, /AN NGUYEN/);
});

test('steps become a flow that runs again and names the step that broke', async () => {
  await call('open', { url: `${base}/tidy` });
  const did = await call('act', { steps: [{ do: 'fill', target: { label: 'Name' }, value: 'An' }, { do: 'fill', target: { label: 'Password' }, value: 'hunter2' }, { do: 'click', target: { role: 'button', name: 'Save' } }, { do: 'wait', value: 'Saved An 7' }] });
  assert.match(did.text, /"ok":true/);
  const saved = await call('save_flow', { name: 'save a person' });
  assert.match(saved.text, /4 steps, vars: password/);
  assert.doesNotMatch(readFileSync(join(home, 'flows', 'shop', 'save a person.json'), 'utf8'), /hunter2/);
  assert.match((await call('run_flow')).text, /save a person: 4 steps from \/tidy, vars: password/);
  assert.match((await call('run_flow', { name: 'save a person' })).text, /needs vars: password/);
  const ok = await call('run_flow', { name: 'save a person', vars: { password: 'hunter2' } });
  assert.match(ok.text, /^"save a person" passed, 4 steps, [\d.]+ s$/);
  await call('save_flow', { name: 'broken', start: '/tidy', steps: [{ do: 'fill', target: { label: 'Name' }, value: 'x' }, { do: 'click', target: { role: 'button', name: 'Sav it' } }] });
  const bad = await call('run_flow', { name: 'broken' });
  assert.match(bad.text, /"broken" failed at step 2 of 2/);
  assert.match(bad.text, /click button "Sav it": element not found.*Save/);
  assert.ok(existsSync(bad.text.match(/screenshot: (.+)/)[1]));
});

test('steps wait for an animation to end', async () => {
  await call('open', { url: `${base}/tidy` });
  await call('act', { steps: [{ do: 'click', target: { role: 'button', name: 'Save' } }] });
  assert.match((await call('evaluate', { script: 'said.getAnimations().length' })).text, /"value":0/);
});

test('two pages are compared by role', async () => {
  const { text, error } = await call('compare', { before: `${base}/messy`, after: `${base}/tidy` });
  assert.ok(!error, text);
  assert.match(text, /plain button .*padding 4\/12px → 8\/16px; radius 6px → 10px/);
  assert.match(text, /spacing: .*page title from the left 20px → 32px/);
  assert.match(text, /only on the second page: .*field ×2/);
  assert.match((await call('compare', { before: `${base}/tidy`, after: `${base}/tidy` })).text, /both pages use the same styles/);
});

test('check says when the site sent it to another page', async () => {
  assert.match((await call('check', { url: `${base}/inside`, widths: [1440], themes: ['light'] })).text, /note: this looked at \/login: the site sent \/inside there/);
});

test('a project signs in with a 2FA code, and again when the session ends', async () => {
  const first = await call('login_as', { account: 'an', project: 'shop', path: '/inside' });
  assert.match(first.text, /Welcome inside/);
  sessions.clear();
  const again = await call('open', { url: '/inside' });
  assert.match(again.text, /signed in again/);
  assert.match(again.text, /Welcome inside/);
  assert.equal(signIns, 2);
});

test('the report is one file that names what passed and what failed', async () => {
  const { text } = await call('report', { title: 'People <screen>' });
  const path = text.match(/: (\/.+|[A-Z]:.+)$/)[1];
  const html = readFileSync(path, 'utf8');
  assert.match(html, /<h1>People &lt;screen&gt;<\/h1>/);
  assert.match(html, /save a person/);
  assert.match(html, /data:image\/jpeg;base64/);
  assert.doesNotMatch(html, /hunter2|src="(?!data:)/);
});
