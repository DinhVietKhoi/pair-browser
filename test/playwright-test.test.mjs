import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const box = mkdtempSync(join(tmpdir(), 'pair-runner-'));
const home = join(box, 'data folder');
const project = join(box, 'project');
let web;
let base;

const SPEC = `import { expect, test } from '@playwright/test';
test.describe.configure({ mode: 'parallel' });
test('runs in Pair', async ({ page, playwright, browser }) => {
  expect(playwright.chromium.pair).toBe(true);
  expect(browser.contexts().length).toBe(1);
  await page.goto('/');
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading')).toHaveText('Hello');
});
test('route, also from the context', async ({ page, context }) => {
  await page.route('/api/one', (r) => r.fulfill({ json: { name: 'Faked' } }));
  await context.route('**/api/two', (r) => r.abort());
  const seen = page.waitForRequest('/api/one');
  await page.goto('/');
  await seen;
  await expect(page.locator('#one')).toHaveText('Faked');
  await expect(page.locator('#two')).toHaveText('failed');
});
test.describe('phone and dark', () => {
  test.use({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', timezoneId: 'Asia/Tokyo', locale: 'fr-FR' });
  test('options of the project reach the page', async ({ page }) => {
    await page.goto('/');
    expect(await page.evaluate(() => [innerWidth, innerHeight, matchMedia('(prefers-color-scheme: dark)').matches, Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language])).toEqual([390, 844, true, 'Asia/Tokyo', 'fr-FR']);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(true);
  });
});
test.describe('one after another', () => {
  test.describe.configure({ mode: 'serial' });
  test('a fixed clock', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2001-02-03T00:00:00Z'));
    await page.goto('/');
    expect(await page.evaluate(() => new Date().getUTCFullYear())).toBe(2001);
    await page.evaluate(() => localStorage.setItem('left', 'behind'));
  });
  test('does not stay for the next test', async ({ page }) => {
    await page.goto('/');
    expect(await page.evaluate(() => [Date.now(), localStorage.getItem('left')]).then(([now, left]) => [Math.abs(now - Date.now()) < 60_000, left])).toEqual([true, null]);
  });
});
test('a second context, and a blank page like axe opens', async ({ page, browser }) => {
  await page.goto('/');
  const other = await (await browser.newContext({ colorScheme: 'dark' })).newPage();
  await other.goto('/');
  await expect(other).toHaveURL('/');
  await other.context().close();
  const blank = await page.context().newPage();
  expect(await blank.evaluate('1 + 1')).toBe(2);
  await blank.close();
  await page.context().close();
});
test('requests of a service worker, and a download', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r));
  });
  await context.route('**/api/three', (r) => r.fulfill({ json: { name: 'Behind the worker' } }));
  const seen = context.waitForEvent('request', (r) => r.url().endsWith('/api/three') && !!r.serviceWorker());
  expect(await page.evaluate(() => fetch('/api/three').then((r) => r.json()))).toEqual({ name: 'Behind the worker' });
  await seen;
  const [file] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob(['a,b'])), download: 'list.csv' }).click())]);
  expect(file.suggestedFilename()).toBe('list.csv');
  expect((await import('node:fs')).readFileSync(await file.path(), 'utf8')).toBe('a,b');
});
test('a route that fetches keeps the cookies, and only its own handler goes', async ({ context, page }) => {
  await page.request.post('/login');
  const seen = [];
  await page.route('**/who', async (r) => r.fulfill({ response: await r.fetch() }));
  await page.goto('/who');
  await expect(page.locator('body')).toHaveText('sid=1');
  await page.unroute('**/who');
  await context.route('**/who', async (r) => r.fulfill({ response: await r.fetch() }));
  await page.goto('/who');
  await expect(page.locator('body')).toHaveText('sid=1');
  await context.unroute('**/who');
  const same = (name) => [(url) => url.pathname === '/who', (r) => (seen.push(name), r.fallback())];
  const [first, second] = [same('first'), same('second')];
  await context.route(...first);
  await context.route(...second);
  await context.unroute(first[0]);
  const never = () => seen.push('never');
  context.once('request', never);
  context.off('request', never);
  await page.goto('/who');
  expect(seen).toEqual(['second']);
});

test('requests share the cookies of their own context only', async ({ browser, baseURL }) => {
  const one = await browser.newContext({ baseURL });
  const page = await one.newPage();
  expect((await page.request.post('/login')).ok()).toBe(true);
  expect((await one.cookies()).map((c) => c.name)).toEqual(['sid']);
  await page.goto('/who');
  await expect(page.locator('body')).toHaveText('sid=1');
  const two = await browser.newContext({ baseURL });
  expect(await (await two.request.get('/who')).text()).toBe('nobody');
  await one.addCookies([{ name: 'other', value: '2', url: baseURL }]);
  await one.clearCookies({ name: 'other' });
  expect((await one.cookies()).map((c) => c.name)).toEqual(['sid']);
  await page.close();
  await one.clearCookies();
  const again = await one.newPage();
  await again.goto('/who');
  await expect(again.locator('body')).toHaveText('nobody');
  await one.close();
  await two.close();
});
test('signing in holds when requests and pages run together', async ({ browser, baseURL }) => {
  const one = await browser.newContext({ baseURL });
  await Promise.all([one.request.post('/login?slow'), one.request.get('/who'), one.request.get('/who')]);
  expect(await (await one.request.get('/who')).text()).toBe('sid=1');
  expect(await (await one.request.get('/agent')).text()).toMatch(/^Mozilla.* Chrome[^ ]+ Safari[^ ]+$/);
  const saved = await one.storageState();
  await one.close();
  const two = await browser.newContext({ baseURL, storageState: saved });
  const both = await Promise.all([two.newPage(), two.newPage()]);
  for (const page of both) {
    await page.goto('/who');
    await expect(page.locator('body')).toHaveText('sid=1');
  }
  await Promise.all(both.map((page) => page.close()));
  expect((await two.cookies()).map((c) => c.name)).toEqual(['sid']);
  await two.close();
});
test('a recorded answer gives way to a route of the test', async ({ page, context }, info) => {
  const { writeFileSync } = await import('node:fs');
  const har = info.outputPath('api.har');
  await page.goto('/');
  const entry = (path, name) => ({ request: { method: 'GET', url: new URL(path, page.url()).href, httpVersion: 'HTTP/1.1', headers: [], queryString: [], cookies: [], headersSize: -1, bodySize: 0 }, response: { status: 200, statusText: 'OK', httpVersion: 'HTTP/1.1', headers: [{ name: 'content-type', value: 'application/json' }], cookies: [], content: { size: 0, mimeType: 'application/json', text: JSON.stringify({ name }) }, redirectURL: '', headersSize: -1, bodySize: -1 }, startedDateTime: new Date().toISOString(), time: 1, cache: {}, timings: { send: 0, wait: 0, receive: 0 } });
  writeFileSync(har, JSON.stringify({ log: { version: '1.2', creator: { name: 'x', version: '1' }, entries: [entry('/api/four', 'Recorded'), entry('/api/five', 'Recorded')] } }));
  await context.routeFromHAR(har, { url: '**/api/f*' });
  await context.route('**/api/five', (r) => r.fulfill({ json: { name: 'Mine' } }));
  const ask = (path) => page.evaluate((p) => fetch(p).then((r) => r.json()).then((x) => x.name), path);
  expect([await ask('/api/four'), await ask('/api/five'), await ask('/api/six')]).toEqual(['Recorded', 'Mine', 'Real']);
  await context.unrouteAll();
  expect(await ask('/api/four')).toBe('Real');
});
test('nothing of a closed context stays', async ({ browser, baseURL }) => {
  for (const value of ['first', 'second']) {
    const context = await browser.newContext({ baseURL });
    await context.exposeBinding('who', () => value);
    if (value === 'first') await context.routeWebSocket('**/live', (ws) => ws.send('faked'));
    const page = await context.newPage();
    await page.goto('/');
    expect(await page.evaluate(() => window.who())).toBe(value);
    const heard = await page.evaluate(() => new Promise((r) => { const ws = new WebSocket(location.origin.replace('http', 'ws') + '/live'); ws.onmessage = (m) => r(m.data); ws.onerror = () => r('real'); }));
    expect(heard).toBe(value === 'first' ? 'faked' : 'real');
    const never = context.waitForEvent('page').catch((e) => e.message);
    await context.close();
    expect(await never).toContain('closed');
    expect(() => context.setHTTPCredentials(null)).toThrow(/does not support/);
  }
});
test('a route used once belongs to one context', async ({ browser, baseURL }) => {
  const [one, two] = [await browser.newContext({ baseURL }), await browser.newContext({ baseURL })];
  const [a, b] = [await one.newPage(), await two.newPage()];
  await a.goto('/');
  await b.goto('/');
  await one.route('**/api/three', (r) => r.fulfill({ json: { name: 'Once' } }), { times: 1 });
  const ask = (p) => p.evaluate(() => fetch('/api/three').then((r) => r.json()).then((x) => x.name));
  expect([await ask(b), await ask(a), await ask(a)]).toEqual(['Real', 'Once', 'Real']);
  const wrong = one.waitForEvent('weberror');
  await a.evaluate(() => void setTimeout(() => { throw new Error('broken'); }));
  expect((await wrong).error().message).toContain('broken');
  await one.close();
  await two.close();
});
test('fails on purpose', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading')).toHaveText('Bye', { timeout: 300 });
});
test('stops at its own time limit', async ({ page }) => {
  test.setTimeout(2500);
  await page.goto('/');
  await page.getByText('never there').click();
});
`;

before(async () => {
  web = createServer((q, r) => {
    if (q.url.startsWith('/api/')) return r.writeHead(200, { 'content-type': 'application/json' }).end('{"name":"Real"}');
    if (q.url === '/login?slow') return setTimeout(() => r.writeHead(200, { 'set-cookie': 'sid=1; Path=/' }).end(), 200);
    if (q.url === '/agent') return r.end(q.headers['user-agent']);
    if (q.url === '/login') return r.writeHead(200, { 'set-cookie': 'sid=1; Path=/' }).end();
    if (q.url === '/who') return r.end(q.headers.cookie ?? 'nobody');
    if (q.url === '/sw.js') return r.writeHead(200, { 'content-type': 'text/javascript' }).end("oninstall = () => skipWaiting(); onactivate = (e) => e.waitUntil(clients.claim()); onfetch = (e) => e.respondWith(fetch(e.request));");
    r.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Home</title><h1>Hello</h1><p id="one"></p><p id="two"></p><script>for (const n of ['one', 'two']) fetch('/api/' + n).then((r) => r.json()).then((d) => (document.getElementById(n).textContent = d.name), () => (document.getElementById(n).textContent = 'failed'));</script>`);
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${web.address().port}`;
  mkdirSync(home);
  mkdirSync(join(project, 'e2e'), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(project, 'node_modules'), 'junction');
  writeFileSync(join(home, 'launch.json'), JSON.stringify({ command: createRequire(import.meta.url)('electron'), args: [ROOT] }));
  writeFileSync(join(home, 'config.mjs'), 'export default {};');
  writeFileSync(join(project, 'package.json'), '{"name":"project","type":"module"}');
  writeFileSync(join(project, 'playwright.config.mjs'), `import { defineConfig, devices } from '@playwright/test';\nexport default defineConfig({ testDir: 'e2e', workers: 3, use: { baseURL: ${JSON.stringify(base)}, screenshot: 'only-on-failure', trace: 'retain-on-failure', video: 'retain-on-failure' }, projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }] });`);
  writeFileSync(join(project, 'e2e', 'all.spec.mjs'), SPEC);
});
after(() => {
  web?.closeAllConnections();
  web?.close();
  rmSync(box, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
});

test('playwright test of another project runs in Pair without changes to it', async () => {
  const before = readdirSync(project).sort();
  const out = join(box, 'result.json');
  const child = spawn(process.execPath, [join(ROOT, 'dist', 'playwright-test.mjs'), '--reporter=json', `--output=${join(box, 'out')}`], {
    cwd: project,
    env: { ...process.env, PAIR_HOME: home, PAIR_CONFIG: join(home, 'config.mjs'), PLAYWRIGHT_JSON_OUTPUT_NAME: out, ...(process.env.CI && { PAIR_ARGS: '--no-sandbox' }) }
  });
  let said = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (said += d));
  const code = await new Promise((r) => child.on('close', r));
  assert.ok(existsSync(out), said);
  const got = {};
  const walk = (s) => {
    for (const x of s.specs ?? []) got[x.title] = x.tests[0].results[0];
    for (const c of s.suites ?? []) walk(c);
  };
  JSON.parse(readFileSync(out, 'utf8')).suites.forEach(walk);
  const broken = ['fails on purpose', 'stops at its own time limit'];
  for (const [title, r] of Object.entries(got)) if (!broken.includes(title)) assert.equal(r.status, 'passed', `${title}: ${r.error?.message}`);
  assert.equal(Object.keys(got).length, 15);
  assert.ok(new Set(Object.values(got).map((r) => r.workerIndex)).size >= 3);
  assert.equal(got[broken[0]].status, 'failed');
  assert.match(got[broken[0]].error.message, /Bye/);
  assert.equal(got[broken[1]].status, 'timedOut');
  const shots = got[broken[0]].attachments.filter((a) => a.name === 'screenshot' && existsSync(a.path));
  assert.equal(shots.length, 1, JSON.stringify(shots.map((x) => [x.path, readFileSync(x.path).length])));
  assert.equal(code, 1);
  assert.deepEqual(readdirSync(project).sort(), before);
});
