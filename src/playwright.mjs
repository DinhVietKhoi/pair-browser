import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createReadStream, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { startIsolated } from './isolated.mjs';

const SUPPORTED = ['viewport', 'storageState', 'extraHTTPHeaders', 'colorScheme', 'reducedMotion', 'baseURL', 'timezoneId', 'locale', 'userAgent', 'deviceScaleFactor', 'isMobile', 'hasTouch', 'ignoreHTTPSErrors', 'permissions', 'acceptDownloads', 'screen', 'geolocation', 'bypassCSP', 'javaScriptEnabled', 'contrast', 'forcedColors', 'offline', 'serviceWorkers'];
const OWN_EVENTS = ['page', 'close'];
const NETWORK = ['request', 'response', 'requestfinished', 'requestfailed', 'serviceworker'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NEUTRAL = { bypassCSP: false, contrast: 'no-preference', forcedColors: 'none', javaScriptEnabled: true, locateOnlyVisible: false, offline: false, serviceWorkers: 'allow', strictSelectors: false };
const warned = new Set();
const warnOnce = (text) => warned.has(text) || (warned.add(text), console.warn(`Pair Browser: ${text}`));
const noPipe = new WeakSet();
const portOf = (home) => {
  try {
    return +readFileSync(join(home, 'DevToolsActivePort'), 'utf8').split('\n')[0];
  } catch {
    return 0;
  }
};

function pipeOf(child) {
  const [, , , input, output] = child.stdio;
  const pipe = {
    send: (message) => input.writable && input.write(`${JSON.stringify(message)}\0`),
    close: () => input.end()
  };
  let rest = [];
  input.on('error', () => {});
  output.on('error', () => {});
  output.on('data', (chunk) => {
    let from = 0;
    for (let at; (at = chunk.indexOf(0, from)) >= 0; from = at + 1) {
      const message = JSON.parse(Buffer.concat([...rest, chunk.subarray(from, at)]).toString());
      rest = [];
      setImmediate(() => pipe.onmessage?.(message));
    }
    if (from < chunk.length) rest.push(chunk.subarray(from));
  });
  output.on('close', () => setImmediate(() => pipe.onclose?.()));
  const ready = new Promise((yes) => {
    pipe.onmessage = () => yes(true);
    pipe.send({ id: 1, method: 'Browser.getVersion' });
  });
  pipe.ready = () => Promise.race([ready, sleep(200)]);
  return pipe;
}

const over = (own, inner) =>
  new Proxy(own, {
    get: (target, key) => {
      if (Object.hasOwn(target, key)) return target[key];
      const value = inner[key];
      return typeof value === 'function' ? value.bind(inner) : value;
    }
  });

export async function launch(chromium, { headless = true, args = [], slowMo, runner: inRunner = false } = {}) {
  const open = async (piped) => {
    const app = startIsolated({
      show: !headless,
      stdio: piped ? ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] : 'ignore',
      args: [...(piped ? ['--remote-debugging-pipe'] : ['--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1']), ...(headless ? ['--hide-scrollbars'] : []), ...args]
    });
    const pipe = piped && pipeOf(app.child);
    const end = Date.now() + 20_000;
    let remote;
    try {
      while (true) {
        if (Date.now() > end || app.child.exitCode !== null) throw new Error('could not start Pair Browser');
        await sleep(50);
        if (!remote && piped && (await pipe.ready())) remote = await chromium.connectOverCDP(pipe, { slowMo, isLocal: true });
        const port = remote || piped ? 0 : portOf(app.home);
        if (port) remote = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { slowMo }).catch(() => null);
        const shell = remote?.contexts()[0]?.pages().find((p) => new URL(p.url()).pathname.endsWith('/ui/index.html'));
        if (shell && (await shell.evaluate('typeof state !== "undefined" && !!state').catch(() => false))) return { app, remote, shell };
      }
    } catch (e) {
      await remote?.close().catch(() => {});
      await app.stop();
      throw e;
    }
  };
  const { app, remote, shell } = noPipe.has(chromium)
    ? await open(false)
    : await open(true).catch(() => {
        noPipe.add(chromium);
        return open(false);
      });
  const contexts = new Set();
  const root = remote.contexts()[0];
  const byToken = new Map();
  const runner = chromium._playwright;
  const hooks = remote._instrumentation;
  chromium._contexts?.delete(root);
  const resetClock = async () => {
    const clock = remote._connection?.toImpl?.(root)?.clock;
    await clock?.uninstall?.({ race: (p) => p, log() {} });
  };
  await shell.exposeFunction('pairLeave', (token) => byToken.get(token)?.() ?? true);
  const command = (name, value) => shell.evaluate(([n, v]) => window.pair.cmd(n, v), [name, value]);
  const findPage = async (match, ms = 10_000) => {
    for (const end = Date.now() + ms; ; await sleep(50)) {
      const page = root.pages().find((p) => match(p.url()));
      if (page) return page;
      if (Date.now() > end) throw new Error('the page did not open');
    }
  };

  async function newContext(given = {}) {
    const options = { ...given };
    await hooks?.runBeforeCreateBrowserContext?.(options);
    if (inRunner && options.recordVideo) {
      warnOnce('video is not recorded');
      delete options.recordVideo;
    }
    const unknown = Object.keys(options).filter((k) => options[k] !== undefined && options[k] !== NEUTRAL[k] && !SUPPORTED.includes(k));
    if (unknown.length) throw new Error(`Pair Browser does not support these context options: ${unknown.join(', ')}`);
    const { viewport = { width: 1280, height: 720 }, storageState, extraHTTPHeaders, colorScheme, reducedMotion, baseURL, timezoneId, locale, userAgent, deviceScaleFactor, isMobile, hasTouch, ignoreHTTPSErrors, permissions, screen, geolocation, bypassCSP, javaScriptEnabled, contrast, forcedColors, serviceWorkers } = options;
    const partition = randomUUID();
    const popupPrefix = `about:blank#popup:${partition}:`;
    const pages = new Set();
    const scripts = [];
    const routes = [];
    const bindings = [];
    const listeners = [];
    const network = [];
    const sessions = new Map();
    const own = new EventEmitter();
    const saved = typeof storageState === 'string' ? JSON.parse(readFileSync(storageState, 'utf8')) : storageState;
    const cookies = [...(saved?.cookies ?? [])];
    let headers = extraHTTPHeaders ?? null;
    let offline = !!options.offline;
    let place = geolocation ?? null;
    let timeout = runner?._defaultContextTimeout ?? null;
    let navigation = runner?._defaultContextNavigationTimeout ?? null;
    const some = () => sessions.values().next().value;
    const setCookies = (cdp, list) => list.length && cdp.send('Network.setCookies', { cookies: list.map(({ expires, ...c }) => ({ ...c, ...(expires > 0 && { expires }) })) });
    const setNetwork = (cdp) => cdp.send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const setPlace = (cdp) => (place ? cdp.send('Emulation.setGeolocationOverride', { accuracy: 0, ...place }) : cdp.send('Emulation.clearGeolocationOverride'));
    const setPermissions = (list) => command('testPermissions', { partition, list });
    const readCookies = async (urls) => {
      const cdp = some();
      if (!cdp) return cookies;
      return (await cdp.send(urls ? 'Network.getCookies' : 'Network.getAllCookies', urls ? { urls: [urls].flat() } : {})).cookies;
    };
    const ownRequest = Object.fromEntries(
      ['get', 'post', 'put', 'patch', 'delete', 'head', 'fetch'].map((method) => [
        method,
        async (url, o = {}) => {
          const full = baseURL ? new URL(url, baseURL).href : url;
          const cookie = (await readCookies(full)).map((c) => `${c.name}=${c.value}`).join('; ');
          return root.request[method](full, { ...o, ...(ignoreHTTPSErrors && { ignoreHTTPSErrors }), headers: { ...(cookie && { cookie }), ...headers, ...o.headers } });
        }
      ])
    );
    const noTrace = () => ({ start: async () => warnOnce('traces hold the steps of the test, not the page'), startChunk: async () => {}, stop: async () => {}, stopChunk: async () => {} });
    const request = over({ ...ownRequest, tracing: noTrace(), dispose: async () => {} }, root.request);
    const full = (match) => (baseURL && typeof match === 'string' && match.startsWith('/') ? new URL(baseURL).origin + match : match);
    const seenAs = Object.create(root, { _options: { value: { ...root._options, baseURL } } });

    const hears = (fn) => (value) => {
      const q = value.request?.() ?? value;
      const from = !q.serviceWorker || q.serviceWorker() ? null : q.frame().page();
      if (!from || pages.has(from)) fn(value);
    };
    const ownRoute = (handler) => (route, request) => {
      const from = request.serviceWorker() ? null : request.frame().page();
      return !from || pages.has(from) ? handler(route, request) : route.fallback();
    };
    const dropRoutes = async (test) => {
      const gone = routes.filter(test);
      for (const r of gone) {
        routes.splice(routes.indexOf(r), 1);
        await root.unroute(full(r.match), r.own);
      }
    };
    function keepDownload(download) {
      const saved = command('testDownload', { partition, url: download.url() });
      const path = async () => {
        const failure = await download.failure();
        const got = await saved;
        if (failure || got?.state !== 'completed') throw new Error(`download failed: ${failure ?? got?.state ?? 'it did not start'}`);
        return got.path;
      };
      return Object.assign(download, {
        path,
        createReadStream: async () => createReadStream(await path()),
        saveAs: async (to) => {
          await mkdir(dirname(to), { recursive: true });
          await copyFile(await path(), to);
        },
        delete: async () => rmSync((await saved)?.path ?? '', { force: true })
      });
    }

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
        if (event === 'download') keepDownload(value);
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
      page._browserContext = seenAs;
      for (const name of ['route', 'unroute']) {
        const own = page[name].bind(page);
        page[name] = (match, ...rest) => own(full(match), ...rest);
      }
      Object.defineProperty(page, 'request', { value: request });
      if (viewport) {
        const resize = page.setViewportSize.bind(page);
        page.setViewportSize = async (size) => {
          await command('testViewport', { token, size: { width: size.width, height: size.height } });
          await resize(size);
          if (deviceScaleFactor || isMobile || screen) await cdp.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: deviceScaleFactor ?? 1, mobile: !!isMobile, ...(screen && { screenWidth: screen.width, screenHeight: screen.height }) });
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
      if (place) await setPlace(cdp);
      if (bypassCSP) await cdp.send('Page.setBypassCSP', { enabled: true });
      if (javaScriptEnabled === false) await cdp.send('Emulation.setScriptExecutionDisabled', { value: true });
      if (serviceWorkers === 'block') await page.addInitScript(() => navigator.serviceWorker && (navigator.serviceWorker.register = async () => console.warn('Service Worker registration blocked by Playwright')));
      if (timeout !== null) page.setDefaultTimeout(timeout);
      if (navigation !== null) page.setDefaultNavigationTimeout(navigation);
      if (headers) await page.setExtraHTTPHeaders(headers);
      const media = Object.fromEntries(Object.entries({ colorScheme, reducedMotion, contrast, forcedColors }).filter(([k, v]) => v !== undefined && v !== NEUTRAL[k]));
      if (Object.keys(media).length) await page.emulateMedia(media);
      if (baseURL) {
        const goto = page.goto.bind(page);
        page.goto = (url, o) => goto(new URL(url, baseURL).href, o);
      }
      for (const o of saved?.origins ?? []) await page.addInitScript(({ origin, localStorage: items }) => location.origin === origin && items.forEach(({ name, value }) => localStorage.getItem(name) === null && localStorage.setItem(name, value)), o);
      for (const b of bindings) await page.exposeFunction(...b);
      for (const s of scripts) await page.addInitScript(...s);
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
      tracing: noTrace(),
      debugger: Object.assign(new EventEmitter(), { pausedDetails: () => null }),
      _options: { ...options, baseURL },
      browser: () => browser,
      pages: () => [...pages],
      async newPage() {
        const token = randomUUID();
        await command('testTab', { partition, token });
        const page = await adopt(await findPage((url) => url === `about:blank#${token}`), token);
        page.pairToken = token;
        own.emit('page', page);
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
      async setGeolocation(value) {
        place = value;
        for (const cdp of sessions.values()) await setPlace(cdp);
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
      async route(match, handler, o) {
        const own = ownRoute(handler);
        routes.push({ match, handler, own });
        await root.route(full(match), own, o);
      },
      unroute: (match, handler) => dropRoutes((r) => String(r.match) === String(match) && (!handler || r.handler === handler)),
      unrouteAll: () => dropRoutes(() => true),
      on(event, fn) {
        if (OWN_EVENTS.includes(event)) own.on(event, fn);
        else if (NETWORK.includes(event)) {
          const heard = hears(fn);
          network.push([event, fn, heard]);
          root.on(event, heard);
        }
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
        const i = network.findIndex((n) => n[0] === event && n[1] === fn);
        if (i >= 0) root.off(event, network.splice(i, 1)[0][2]);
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
        if (!contexts.delete(context)) return;
        await hooks?.runBeforeCloseBrowserContext?.(context);
        root.off('page', popupSeen);
        for (const page of [...pages]) await page.close();
        chromium._contexts?.delete(context);
        for (const [event, , heard] of network.splice(0)) root.off(event, heard);
        await dropRoutes(() => true).catch(() => {});
        if (!contexts.size) await resetClock();
        own.emit('close', context);
      }
    };
    const context = over(api, root);
    if (permissions?.length) await setPermissions(permissions);
    contexts.add(context);
    chromium._contexts?.add(context);
    await hooks?.runAfterCreateBrowserContext?.(context);
    return context;
  }

  const browser = {
    _connection: remote._connection,
    browserType: () => chromium,
    newContext,
    newPage: async (options) => (await newContext(options)).newPage(),
    contexts: () => [...contexts],
    version: () => remote.version(),
    isConnected: () => remote.isConnected(),
    on: (event, fn) => (remote.on(event, fn), browser),
    once: (event, fn) => (remote.once(event, fn), browser),
    off: (event, fn) => (remote.off(event, fn), browser),
    async close() {
      for (const context of [...contexts]) await context.close().catch(() => {});
      await remote.close().catch(() => {});
      await app.stop();
    }
  };
  return browser;
}
