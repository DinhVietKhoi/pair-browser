import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { startIsolated } from './isolated.mjs';

const SUPPORTED = ['viewport', 'storageState', 'extraHTTPHeaders', 'colorScheme', 'reducedMotion', 'baseURL', 'timezoneId', 'locale', 'userAgent', 'deviceScaleFactor', 'isMobile', 'hasTouch', 'ignoreHTTPSErrors', 'permissions', 'acceptDownloads'];
const OWN_EVENTS = ['page', 'close'];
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
  const app = startIsolated({ show: !headless, args: [`--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1', ...(headless ? ['--hide-scrollbars'] : [])] });
  let remote;
  let shell;
  try {
    for (const end = Date.now() + 20_000; !shell; ) {
      if (Date.now() > end || app.child.exitCode !== null) throw new Error('could not start Pair Browser');
      await sleep(150);
      remote ??= await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
      const page = remote?.contexts()[0]?.pages().find((p) => new URL(p.url()).pathname.endsWith('/ui/index.html'));
      if (page && (await page.evaluate('typeof state !== "undefined" && !!state').catch(() => false))) shell = page;
    }
  } catch (e) {
    await remote?.close().catch(() => {});
    await app.stop();
    throw e;
  }
  const contexts = new Set();
  const root = remote.contexts()[0];
  const byToken = new Map();
  await shell.exposeFunction('pairLeave', (token) => byToken.get(token)?.() ?? true);
  const command = (name, value) => shell.evaluate(([n, v]) => window.pair.cmd(n, v), [name, value]);
  const findPage = async (match, ms = 10_000) => {
    for (const end = Date.now() + ms; ; await sleep(50)) {
      const page = root.pages().find((p) => match(p.url()));
      if (page) return page;
      if (Date.now() > end) throw new Error('the page did not open');
    }
  };

  async function newContext(options = {}) {
    const unknown = Object.keys(options).filter((k) => options[k] !== undefined && !SUPPORTED.includes(k));
    if (unknown.length) throw new Error(`Pair Browser does not support these context options: ${unknown.join(', ')}`);
    const { viewport = { width: 1280, height: 720 }, storageState, extraHTTPHeaders, colorScheme, reducedMotion, baseURL, timezoneId, locale, userAgent, deviceScaleFactor, isMobile, hasTouch, ignoreHTTPSErrors, permissions } = options;
    const partition = randomUUID();
    const popupPrefix = `about:blank#popup:${partition}:`;
    const pages = new Set();
    const scripts = [];
    const routes = [];
    const bindings = [];
    const listeners = [];
    const sessions = new Map();
    const own = new EventEmitter();
    const saved = typeof storageState === 'string' ? JSON.parse(readFileSync(storageState, 'utf8')) : storageState;
    const cookies = [...(saved?.cookies ?? [])];
    let headers = extraHTTPHeaders ?? null;
    let offline = false;
    let timeout = null;
    let navigation = null;
    const some = () => sessions.values().next().value;
    const setCookies = (cdp, list) => list.length && cdp.send('Network.setCookies', { cookies: list.map(({ expires, ...c }) => ({ ...c, ...(expires > 0 && { expires }) })) });
    const setNetwork = (cdp) => cdp.send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const setPermissions = (list) => command('testPermissions', { partition, list });
    const readCookies = async (urls) => {
      const cdp = some();
      if (!cdp) return cookies;
      return (await cdp.send(urls ? 'Network.getCookies' : 'Network.getAllCookies', urls ? { urls: [urls].flat() } : {})).cookies;
    };
    const request = Object.fromEntries(
      ['get', 'post', 'put', 'patch', 'delete', 'head', 'fetch'].map((method) => [
        method,
        async (url, o = {}) => {
          const full = baseURL ? new URL(url, baseURL).href : url;
          const cookie = (await readCookies(full)).map((c) => `${c.name}=${c.value}`).join('; ');
          return root.request[method](full, { ...o, ...(ignoreHTTPSErrors && { ignoreHTTPSErrors }), headers: { ...(cookie && { cookie }), ...headers, ...o.headers } });
        }
      ])
    );

    async function adopt(page, token) {
      const cdp = await root.newCDPSession(page);
      sessions.set(page, cdp);
      pages.add(page);
      page.once('close', () => {
        pages.delete(page);
        sessions.delete(page);
        byToken.delete(token);
      });
      page.close = async () => {
        const closed = page.isClosed() ? null : page.waitForEvent('close');
        await command('closeTest', { token });
        await closed;
      };
      const emit = page.emit.bind(page);
      const subscribe = () => {};
      const listened = () => page.listeners('dialog').some((fn) => fn !== subscribe);
      let leaving = true;
      page.on('dialog', subscribe);
      page.emit = (event, value, ...rest) => {
        if (event !== 'dialog') return emit(event, value, ...rest);
        if (value.type() !== 'beforeunload') return listened() && emit(event, value, ...rest);
        (leaving ? value.accept() : value.dismiss()).catch(() => {});
        return true;
      };
      byToken.set(token, async () => {
        leaving = true;
        if (listened())
          leaving = await new Promise((answer) => emit('dialog', { type: () => 'beforeunload', message: () => '', defaultValue: () => '', page: () => page, accept: async () => answer(true), dismiss: async () => answer(false) }));
        return leaving;
      });
      page.context = () => context;
      Object.defineProperty(page, 'request', { value: request });
      if (viewport) {
        const resize = page.setViewportSize.bind(page);
        page.setViewportSize = async (size) => {
          await command('testViewport', { token, size: { width: size.width, height: size.height } });
          await resize(size);
          if (deviceScaleFactor || isMobile) await cdp.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: deviceScaleFactor ?? 1, mobile: !!isMobile });
        };
        await page.setViewportSize(viewport);
      }
      if (timezoneId) await cdp.send('Emulation.setTimezoneOverride', { timezoneId });
      if (locale) await cdp.send('Emulation.setLocaleOverride', { locale });
      if (userAgent || locale) await cdp.send('Emulation.setUserAgentOverride', { userAgent: userAgent ?? (await page.evaluate('navigator.userAgent')), ...(locale && { acceptLanguage: locale }) });
      if (hasTouch) await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
      if (ignoreHTTPSErrors) {
        await cdp.send('Security.enable');
        await cdp.send('Security.setIgnoreCertificateErrors', { ignore: true });
      }
      if (offline) await setNetwork(cdp);
      if (timeout !== null) page.setDefaultTimeout(timeout);
      if (navigation !== null) page.setDefaultNavigationTimeout(navigation);
      if (headers) await page.setExtraHTTPHeaders(headers);
      if (colorScheme || reducedMotion) await page.emulateMedia({ colorScheme, reducedMotion });
      if (baseURL) {
        const goto = page.goto.bind(page);
        page.goto = (url, o) => goto(new URL(url, baseURL).href, o);
      }
      for (const o of saved?.origins ?? []) await page.addInitScript(({ origin, localStorage: items }) => location.origin === origin && items.forEach(({ name, value }) => localStorage.getItem(name) === null && localStorage.setItem(name, value)), o);
      for (const b of bindings) await page.exposeFunction(...b);
      for (const s of scripts) await page.addInitScript(...s);
      for (const r of routes) await page.route(...r);
      for (const [event, fn] of listeners) page.on(event, fn);
      if (pages.size === 1) await setCookies(cdp, cookies);
      return page;
    }

    const onPopup = async (page) => {
      for (const end = Date.now() + 3000; !page.url().startsWith(popupPrefix); await sleep(30)) if (Date.now() > end || page.isClosed()) return;
      const token = page.url().slice('about:blank#'.length);
      await adopt(page, token);
      const moved = page.waitForURL((u) => !u.href.startsWith('about:blank'), { waitUntil: 'commit' });
      const opener = await command('testGo', { token });
      await moved.catch(() => {});
      own.emit('page', page);
      [...pages].find((p) => p.pairToken === opener)?.emit('popup', page);
    };
    const popupSeen = (page) => onPopup(page).catch((e) => own.emit('popuperror', e));
    root.on('page', popupSeen);

    const api = {
      request,
      browser: () => browser,
      pages: () => [...pages],
      async newPage() {
        const token = randomUUID();
        await command('testTab', { partition, token });
        const page = await adopt(await findPage((url) => url === `about:blank#${token}`), token);
        page.pairToken = token;
        return page;
      },
      newCDPSession: (page) => root.newCDPSession(page),
      async addCookies(list) {
        const all = list.map((c) => (c.url || !baseURL || c.domain ? c : { ...c, url: baseURL }));
        cookies.push(...all);
        if (some()) await setCookies(some(), all);
      },
      cookies: readCookies,
      async clearCookies() {
        cookies.length = 0;
        await some()?.send('Network.clearBrowserCookies');
      },
      async storageState({ path } = {}) {
        const origins = [];
        for (const page of pages) {
          const o = await page.evaluate(() => ({ origin: location.origin, localStorage: Object.entries(localStorage).map(([name, value]) => ({ name, value })) })).catch(() => null);
          if (o?.localStorage.length && !origins.some((x) => x.origin === o.origin)) origins.push(o);
        }
        const state = { cookies: await readCookies(), origins };
        if (path) writeFileSync(path, JSON.stringify(state, null, 2));
        return state;
      },
      grantPermissions: (list) => setPermissions(list),
      clearPermissions: () => setPermissions([]),
      async setOffline(value) {
        offline = value;
        for (const cdp of sessions.values()) await setNetwork(cdp);
      },
      async setExtraHTTPHeaders(value) {
        headers = value;
        for (const page of pages) await page.setExtraHTTPHeaders(value);
      },
      async exposeFunction(...b) {
        bindings.push(b);
        for (const page of pages) await page.exposeFunction(...b);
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
      async unrouteAll(o) {
        routes.length = 0;
        for (const page of pages) await page.unrouteAll(o);
      },
      on(event, fn) {
        if (OWN_EVENTS.includes(event)) own.on(event, fn);
        else {
          listeners.push([event, fn]);
          for (const page of pages) page.on(event, fn);
        }
        return context;
      },
      once(event, fn) {
        const once = (value) => {
          context.off(event, once);
          fn(value);
        };
        return context.on(event, once);
      },
      off(event, fn) {
        own.off(event, fn);
        for (let i = listeners.length; i--; ) if (listeners[i][0] === event && listeners[i][1] === fn) listeners.splice(i, 1);
        for (const page of pages) page.off(event, fn);
        return context;
      },
      waitForEvent(event, o = {}) {
        const { predicate = typeof o === 'function' ? o : () => true, timeout: ms = timeout ?? 30_000 } = o;
        return new Promise((resolve, reject) => {
          const timer = ms > 0 && setTimeout(() => {
            context.off(event, check);
            reject(new Error(`Timeout ${ms}ms exceeded while waiting for event "${event}"`));
          }, ms);
          const check = async (value) => {
            if (!(await predicate(value))) return;
            clearTimeout(timer);
            context.off(event, check);
            resolve(value);
          };
          context.on(event, check);
        });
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
        root.off('page', popupSeen);
        for (const page of [...pages]) await page.close();
        contexts.delete(context);
        own.emit('close', context);
      }
    };
    const context = new Proxy(api, {
      get: (target, key) => {
        if (Object.hasOwn(target, key)) return target[key];
        const inner = root[key];
        return typeof inner === 'function' ? inner.bind(root) : inner;
      }
    });
    if (permissions?.length) await setPermissions(permissions);
    contexts.add(context);
    return context;
  }

  const browser = {
    newContext,
    newPage: async (options) => (await newContext(options)).newPage(),
    contexts: () => [...contexts],
    version: () => remote.version(),
    isConnected: () => remote.isConnected(),
    on: (event, fn) => (remote.on(event, fn), browser),
    once: (event, fn) => (remote.once(event, fn), browser),
    off: (event, fn) => (remote.off(event, fn), browser),
    async close() {
      await remote.close().catch(() => {});
      await app.stop();
    }
  };
  return browser;
}
