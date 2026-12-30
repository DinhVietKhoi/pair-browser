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
  assert.equal(Object.keys(got).length, 9);
  assert.ok(new Set(Object.values(got).map((r) => r.workerIndex)).size >= 3);
  assert.equal(got[broken[0]].status, 'failed');
  assert.match(got[broken[0]].error.message, /Bye/);
  assert.equal(got[broken[1]].status, 'timedOut');
  assert.equal(got[broken[0]].attachments.filter((a) => a.name === 'screenshot' && existsSync(a.path)).length, 1);
  assert.equal(code, 1);
  assert.deepEqual(readdirSync(project).sort(), before);
});
