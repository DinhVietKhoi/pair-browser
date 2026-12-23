import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { startIsolated } from './isolated.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () =>
  new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

export async function launch(chromium, { headless = true } = {}) {
  const port = await freePort();
  const app = startIsolated({ show: !headless, args: [`--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1'] });
  let remote;
  let shell;
  try {
    for (const end = Date.now() + 20_000; !shell; ) {
      if (Date.now() > end || app.child.exitCode !== null) throw new Error('could not start Pair Browser');
      await sleep(150);
      remote ??= await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
      const page = remote?.contexts()[0]?.pages().find((p) => p.url().endsWith('/ui/index.html'));
      if (page && (await page.evaluate('typeof state !== "undefined" && !!state').catch(() => false))) shell = page;
    }
  } catch (e) {
    await remote?.close().catch(() => {});
    await app.stop();
    throw e;
  }
  const contexts = new Set();

  async function newContext({ viewport = { width: 1280, height: 720 }, storageState, extraHTTPHeaders, colorScheme, baseURL } = {}) {
    const partition = randomUUID();
    const pages = new Set();
    const scripts = [];
    const routes = [];
    const listeners = [];
    const cookies = [...(storageState?.cookies ?? [])];
    let timeout = null;
    let navigation = null;
    const setCookies = async (page, list) => {
      if (!list.length) return;
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Network.setCookies', { cookies: list.map(({ expires, ...c }) => ({ ...c, ...(expires > 0 && { expires }) })) });
      await cdp.detach();
    };
    const readCookies = async (urls) => {
      const [page] = pages;
      if (!page) return cookies;
      const cdp = await page.context().newCDPSession(page);
      const r = await cdp.send(urls ? 'Network.getCookies' : 'Network.getAllCookies', urls ? { urls: [urls].flat() } : {});
      await cdp.detach();
      return r.cookies;
    };
    const context = {
      pages: () => [...pages],
      async newPage() {
        const token = randomUUID();
        await shell.evaluate(([p, t]) => window.pair.cmd('testTab', { partition: p, token: t }), [partition, token]);
        let page;
        for (const end = Date.now() + 10_000; !page; await sleep(50)) {
          if (Date.now() > end) throw new Error('the page did not open');
          page = remote.contexts()[0].pages().find((p) => p.url() === `about:blank#${token}`);
        }
        pages.add(page);
        page.once('close', () => pages.delete(page));
        page.close = async () => {
          const closed = page.isClosed() ? null : page.waitForEvent('close');
          await shell.evaluate((t) => window.pair.cmd('closeTest', { token: t }), token);
          await closed;
        };
        page.context = ((original) => Object.assign(() => original(), { pair: context }))(page.context.bind(page));
        if (viewport) await page.setViewportSize(viewport);
        if (timeout !== null) page.setDefaultTimeout(timeout);
        if (navigation !== null) page.setDefaultNavigationTimeout(navigation);
        if (extraHTTPHeaders) await page.setExtraHTTPHeaders(extraHTTPHeaders);
        if (colorScheme) await page.emulateMedia({ colorScheme });
        if (baseURL) {
          const goto = page.goto.bind(page);
          page.goto = (url, options) => goto(new URL(url, baseURL).href, options);
        }
        for (const o of storageState?.origins ?? []) await page.addInitScript(({ origin, localStorage: items }) => location.origin === origin && items.forEach(({ name, value }) => localStorage.getItem(name) === null && localStorage.setItem(name, value)), o);
        for (const s of scripts) await page.addInitScript(...s);
        for (const r of routes) await page.route(...r);
        for (const [event, fn] of listeners) page.on(event, fn);
        await setCookies(page, cookies);
        return page;
      },
      async addCookies(list) {
        cookies.push(...list);
        for (const page of [...pages].slice(0, 1)) await setCookies(page, list);
      },
      cookies: readCookies,
      async clearCookies() {
        cookies.length = 0;
        for (const page of [...pages].slice(0, 1)) {
          const cdp = await page.context().newCDPSession(page);
          await cdp.send('Network.clearBrowserCookies');
          await cdp.detach();
        }
      },
      async addInitScript(...s) {
        scripts.push(s);
        for (const page of pages) await page.addInitScript(...s);
      },
      async route(...r) {
        routes.push(r);
        for (const page of pages) await page.route(...r);
      },
      async unroute(...r) {
        for (let i = routes.length; i--; ) if (routes[i][0] === r[0] && (!r[1] || routes[i][1] === r[1])) routes.splice(i, 1);
        for (const page of pages) await page.unroute(...r);
      },
      on(event, fn) {
        listeners.push([event, fn]);
        for (const page of pages) page.on(event, fn);
        return context;
      },
      setDefaultTimeout(ms) {
        timeout = ms;
        for (const page of pages) page.setDefaultTimeout(ms);
      },
      setDefaultNavigationTimeout(ms) {
        navigation = ms;
        for (const page of pages) page.setDefaultNavigationTimeout(ms);
      },
      async close() {
        for (const page of [...pages]) await page.close();
        contexts.delete(context);
      }
    };
    contexts.add(context);
    return context;
  }

  return {
    newContext,
    newPage: async (options) => (await newContext(options)).newPage(),
    contexts: () => [...contexts],
    isConnected: () => remote.isConnected(),
    async close() {
      await remote.close().catch(() => {});
      await app.stop();
    }
  };
}
