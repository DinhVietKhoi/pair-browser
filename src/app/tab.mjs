import { EventEmitter } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { nativeImage, WebContentsView } from 'electron';
import { projectOf, safePath, uploadPath } from './config.mjs';
import { aboutUser, HARD, harden } from './hard-data.mjs';
import { withSource } from './source.mjs';

const LIB = readFileSync(new URL('./page-lib.js', import.meta.url), 'utf8');
const AUDIT = readFileSync(new URL('./audit.js', import.meta.url), 'utf8');
const ROLES = readFileSync(new URL('./roles.js', import.meta.url), 'utf8');
const NOISE = /ResizeObserver loop|unload is not allowed|Download the React DevTools|maskClosable/;
const BINDINGS = ['__pairPicked', '__pairStep'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEYS = {
  Enter: [13, 'Enter', '\r'], Escape: [27, 'Escape'], Tab: [9, 'Tab'], Backspace: [8, 'Backspace'], Delete: [46, 'Delete'], Space: [32, 'Space', ' '],
  ArrowUp: [38, 'ArrowUp'], ArrowDown: [40, 'ArrowDown'], ArrowLeft: [37, 'ArrowLeft'], ArrowRight: [39, 'ArrowRight'],
  Home: [36, 'Home'], End: [35, 'End'], PageUp: [33, 'PageUp'], PageDown: [34, 'PageDown']
};
const MODS = { Alt: 1, Control: 2, Meta: 4, Shift: 8, Mod: process.platform === 'darwin' ? 4 : 2 };

function gqlOf(text) {
  try {
    const parsed = JSON.parse(text);
    return (Array.isArray(parsed) ? parsed : [parsed]).filter((o) => o?.query || o?.operationName).map((o) => ({ op: o.operationName ?? o.query.match(/(?:query|mutation)\s+(\w+)/)?.[1] ?? '(anonymous)', variables: o.variables ?? {}, kind: /^\s*mutation/.test(o.query ?? '') ? 'mutation' : 'query' }));
  } catch {
    return [];
  }
}

export const pathOf = (url) => {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

const LIBRARY = /node_modules|\/@vite\/|\/@id\/|\/@react-refresh/;
const anyData = (p, ops) => (ops.length ? ops.every((o) => o.kind === 'query' && !aboutUser(o.op)) : p.request.method === 'GET' && !/graphql/.test(p.request.url) && !aboutUser(pathOf(p.request.url).split('/').filter(Boolean).at(-1) ?? ''));
const frameOf = (frames) => {
  const f = frames?.find((x) => /^https?:/.test(x.url) && !LIBRARY.test(x.url));
  return f && { frame: { url: f.url, line: f.lineNumber + 1, column: f.columnNumber + 1 } };
};

export class Tab extends EventEmitter {
  constructor({ id, partition, label, owner = null, restore = null }) {
    super();
    Object.assign(this, { id, partition, label, owner, restore, viewport: null, zoom: 1, area: null });
    const forScript = partition.startsWith('test-');
    this.bare = forScript && process.env.PAIR_HIDDEN === '1';
    this.requests = [];
    this.dialogs = [];
    this.errors = [];
    this.scale = 1;
    this.inflight = new Set();
    this.stuck = new Set();
    this.lastNet = 0;
    this.seq = 0;
    this.mocks = [];
    this.byId = new Map();
    this.sessions = new Map();
    this.view = new WebContentsView({ webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: true, backgroundThrottling: !owner && !forScript, disableHtmlFullscreenWindowResize: ['1', 'away'].includes(process.env.PAIR_HIDDEN) } });
    this.wc = this.view.webContents;
    this.ready = this.attach();
    for (const e of ['did-navigate', 'did-navigate-in-page', 'page-title-updated', 'did-start-loading', 'did-stop-loading']) this.wc.on(e, () => this.emit('change'));
    this.wc.on('did-navigate', (_e, url, code) => {
      this.status = code;
      const origin = URL.canParse(url) ? new URL(url).origin : null;
      if (!this.owner && this.themed && origin !== this.themed) {
        this.themed = null;
        this.media({ 'prefers-color-scheme': '' }).catch(() => {});
      }
    });
    this.wc.on('did-navigate', () => {
      this.placed = null;
      if (this.area) this.layout(this.area, this.fit, this.cell).catch(() => {});
    });
    this.wc.on('did-start-navigation', (d) => {
      if (d.isMainFrame && !d.isSameDocument) this.loadedAt = this.seq;
    });
    this.wc.on('render-process-gone', (_e, d) => this.addError('crash', `page crashed: ${d.reason}`));
  }

  async attach() {
    const d = this.wc.debugger;
    d.attach('1.3');
    d.on('message', (_e, method, params) => {
      Promise.resolve(this.onEvent(method, params)).catch(() => {});
    });
    d.on('detach', (_e, reason) => {
      if (this.closed || this.wc.isDestroyed()) return;
      this.detached = reason;
      this.emit('change');
    });
    if (this.bare) return;
    if (!this.restore) await this.wc.loadURL('about:blank');
    const setup = [
      this.cdp('Page.enable'),
      this.cdp('Runtime.enable'),
      this.cdp('Log.enable'),
      this.cdp('Network.enable', { maxPostDataSize: 1_000_000 }),
      this.addBindings(),
      this.cdp('Page.addScriptToEvaluateOnNewDocument', { source: LIB }),
      this.owner && this.cdp('Emulation.setFocusEmulationEnabled', { enabled: true })
    ];
    if (this.restore) this.restore(this.wc).catch((e) => this.addError('app', e.message));
    await Promise.all(setup);
  }

  async cdp(method, params = {}) {
    if (this.wc.isDestroyed()) throw new Error('tab is closed');
    if (!this.wc.debugger.isAttached()) {
      this.wc.debugger.attach('1.3');
      this.detached = null;
      if (method !== 'Page.enable') {
        for (const m of ['Page.enable', 'Runtime.enable', 'Log.enable', 'Network.enable']) await this.wc.debugger.sendCommand(m);
        for (const name of [...BINDINGS, ...(this.onReact ? ['__pairReact'] : [])]) await this.wc.debugger.sendCommand('Runtime.addBinding', { name });
        if (this.owner) await this.wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
        if (this.mocks.length) await this.enableMocks();
        await this.wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: LIB });
      }
    }
    return this.wc.debugger.sendCommand(method, params);
  }

  async watch(on) {
    if (this.unwatched === !on || (!on && this.speed)) return;
    this.unwatched = !on;
    for (const domain of ['Network', 'Log', 'Runtime']) await this.cdp(`${domain}.${on ? 'enable' : 'disable'}`, on && domain === 'Network' ? { maxPostDataSize: 1_000_000 } : {});
    if (on) return this.addBindings();
    this.forget();
  }

  addBindings() {
    return Promise.all(BINDINGS.map((name) => this.cdp('Runtime.addBinding', { name })));
  }

  forget() {
    Object.assign(this, { requests: [], errors: [] });
    this.byId.clear();
    this.inflight.clear();
    this.emit('change');
  }

  addError(kind, text, extra) {
    if (!text || NOISE.test(text)) return;
    const last = this.errors.at(-1);
    if (last?.text === text && last.seq > (this.marked ?? 0)) last.count++;
    else this.errors.push({ seq: ++this.seq, kind, text: text.slice(0, 1200), count: 1, at: Date.now(), ...extra });
    if (this.errors.length > 300) this.errors.shift();
    this.emit('issues');
  }

  async onEvent(method, p) {
    if (method === 'Runtime.bindingCalled' && p.name === '__pairPicked') return this.picking && p.payload.length < 200_000 && this.picked(JSON.parse(p.payload));
    if (method === 'Runtime.bindingCalled' && p.name === '__pairReact') return this.onReact?.(p.payload);
    if (method === 'Runtime.bindingCalled' && p.name === '__pairStep') return this.steps && p.payload.length < 20_000 && this.onStep(JSON.parse(p.payload));
    if (method === 'Runtime.exceptionThrown') {
      const e = p.exceptionDetails;
      return this.addError('exception', e.exception?.description ?? e.text, frameOf(e.stackTrace?.callFrames));
    }
    if (method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'assert')) {
      const [first, ...rest] = p.args.map((a) => String(a.value ?? a.description ?? a.unserializableValue ?? a.type));
      let i = 0;
      const text = (first ?? '').replace(/%[sdifoOc]/g, (m) => (m === '%c' ? (i++, '') : (rest[i++] ?? '')));
      return this.addError('console', [text, ...rest.slice(i)].join(' ').trim(), frameOf(p.stackTrace?.callFrames));
    }
    if (method === 'Log.entryAdded' && p.entry.level === 'error' && p.entry.source !== 'network') return this.addError('log', p.entry.text);
    if (method === 'Page.javascriptDialogOpening' && this.owner) {
      const answer = this.answer ?? {};
      const accept = answer.accept ?? p.type !== 'confirm';
      this.dialogs.push({ type: p.type, message: p.message.slice(0, 500), answer: accept ? 'accepted' : 'dismissed' });
      return this.cdp('Page.handleJavaScriptDialog', { accept, ...(p.type === 'prompt' && { promptText: answer.text ?? p.defaultPrompt ?? '' }) });
    }
    if (method === 'Page.fileChooserOpened') return this.onChooser?.(p);
    if (method === 'Input.dragIntercepted') return this.onDrag?.(p.data);
    if (method === 'Fetch.requestPaused') return this.onPaused(p);
    if (method === 'Network.requestWillBeSent') return this.onRequest(p);
    if (method === 'Network.responseReceived') {
      const r = this.byId.get(p.requestId);
      if (r) Object.assign(r, { status: p.response.status });
      return;
    }
    if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') return this.onDone(method, p);
  }

  onRequest(p) {
    if (!['XHR', 'Fetch'].includes(p.type) || p.request.method === 'OPTIONS') return;
    const isGql = /graphql/.test(p.request.url);
    const r = { seq: ++this.seq, at: Date.now(), url: p.request.url, method: p.request.method, gql: isGql ? gqlOf(p.request.postData ?? '') : null, status: null, errors: [], ...frameOf(p.initiator?.stack?.callFrames) };
    if (!this.owner) Object.assign(r, { headers: p.request.headers, post: p.request.postData?.slice(0, 100_000) });
    this.byId.set(p.requestId, r);
    this.inflight.add(p.requestId);
    this.lastNet = Date.now();
    this.requests.push(r);
    if (this.requests.length > 400) this.requests.shift();
    const old = this.requests.at(-100);
    if (old) {
      delete old.post;
      delete old.body;
    }
    if (isGql && !p.request.postData && p.request.hasPostData) this.cdp('Network.getRequestPostData', { requestId: p.requestId }).then((d) => (r.gql = gqlOf(d.postData)), () => {});
  }

  async onDone(method, p) {
    const r = this.byId.get(p.requestId);
    if (!r) return;
    r.ms = Date.now() - r.at;
    if (method === 'Network.loadingFailed') {
      r.failed = p.canceled ? 'canceled' : p.errorText;
      if (!p.canceled) this.addError('network', `${r.gql?.[0]?.op ?? r.url.split('?')[0]}: ${p.errorText}`, r.frame && { frame: r.frame });
    } else {
      const body = await this.cdp('Network.getResponseBody', { requestId: p.requestId }).then((b) => (b.base64Encoded ? '' : b.body), () => '');
      if (this.byId.get(p.requestId) !== r) return;
      r.body = body.slice(0, 200_000);
      if (r.gql) {
        try {
          const json = JSON.parse(body);
          r.errors = (Array.isArray(json) ? json : [json]).flatMap((j) => j.errors ?? []).map((e) => e.message);
        } catch {}
        if (r.errors.length) this.addError('graphql', `${r.gql.map((g) => g.op).join(', ')}: ${r.errors.join(' ; ')}`, r.frame && { frame: r.frame });
      }
      if (r.status >= 400 && !r.errors.length) this.addError('network', `HTTP ${r.status} ${r.gql?.[0]?.op ?? r.url.split('?')[0]}`, r.frame && { frame: r.frame });
    }
    this.byId.delete(p.requestId);
    this.inflight.delete(p.requestId);
    this.lastNet = Date.now();
    this.emit('requests');
  }

  async onPaused(p) {
    const go = () => this.cdp('Fetch.continueRequest', { requestId: p.requestId });
    const ops = gqlOf(p.request.postData ?? '');
    const mock = p.request.method === 'OPTIONS' ? null : this.mocks.find((m) => (m.any ? anyData(p, ops) : m.path ? p.request.method === m.method && pathOf(p.request.url) === m.path : ops.some((o) => o.op === m.operation)));
    if (!mock) return go();
    const origin = p.request.headers.Origin ?? p.request.headers.origin ?? new URL(this.wc.getURL()).origin;
    const reply = (status, body) =>
      this.cdp('Fetch.fulfillRequest', {
        requestId: p.requestId,
        responseCode: status,
        responseHeaders: [
          { name: 'content-type', value: 'application/json' },
          { name: 'access-control-allow-origin', value: origin },
          { name: 'access-control-allow-credentials', value: 'true' }
        ],
        body: Buffer.from(JSON.stringify(body)).toString('base64')
      });
    const isResponse = p.responseStatusCode !== undefined || p.responseErrorReason !== undefined;
    if (!isResponse) {
      mock.hits++;
      if (mock.delayMs) await sleep(mock.delayMs);
      if (mock.mode === 'error' && (mock.path || !ops.length)) return reply(mock.status ?? 500, { message: mock.message ?? 'Mocked error from Pair Browser' });
      if (mock.mode === 'error') return reply(200, { data: null, errors: [{ message: mock.message ?? 'Mocked error from Pair Browser' }] });
      if (mock.mode === 'http_error') return reply(mock.status ?? 500, { message: mock.message ?? 'Internal Server Error' });
      if (mock.mode === 'network_error') return this.cdp('Fetch.failRequest', { requestId: p.requestId, errorReason: 'ConnectionFailed' });
      if (mock.mode === 'data') return reply(mock.status ?? 200, mock.path ? (mock.data ?? null) : { data: mock.data });
      return go();
    }
    if (!HARD.includes(mock.mode)) return go();
    if (p.responseErrorReason || (p.responseStatusCode >= 300 && p.responseStatusCode < 400)) return go();
    try {
      const b = await this.cdp('Fetch.getResponseBody', { requestId: p.requestId });
      return await reply(p.responseStatusCode ?? 200, harden(JSON.parse(b.base64Encoded ? Buffer.from(b.body, 'base64').toString() : b.body), mock.mode, { rows: mock.rows, graphql: ops.length > 0 }));
    } catch {
      return go();
    }
  }

  async setMocks(mocks) {
    this.mocks = mocks.map((m) => ({ ...m, hits: 0 }));
    return mocks.length ? this.enableMocks() : this.cdp('Fetch.disable');
  }

  enableMocks() {
    const patterns = this.mocks.flatMap((m) => {
      if (m.any) return ['XHR', 'Fetch'].flatMap((resourceType) => ['Request', ...(HARD.includes(m.mode) ? ['Response'] : [])].map((requestStage) => ({ urlPattern: '*', resourceType, requestStage })));
      const urlPattern = m.path ? `*${m.path.replace(/[*?\\]/g, '?')}*` : '*graphql*';
      return [{ urlPattern, requestStage: 'Request' }, ...(HARD.includes(m.mode) ? [{ urlPattern, requestStage: 'Response' }] : [])];
    });
    return this.wc.debugger.sendCommand('Fetch.enable', { patterns });
  }

  async call(fn, ...args) {
    const expression = `window.__pair ? __pair.${fn}(${args.map((x) => JSON.stringify(x) ?? 'undefined').join(', ')}) : "__pair_missing"`;
    for (let i = 0; ; i++) {
      try {
        const r = await this.cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).split('\n')[0].replace(/^Error: /, ''));
        if (r.result.value !== '__pair_missing') return r.result.value;
        await this.cdp('Runtime.evaluate', { expression: LIB });
      } catch (e) {
        if (i > 3 || !/context|navigat/i.test(e.message)) throw e;
        await sleep(200);
      }
      if (i > 5) throw new Error('page is not ready');
    }
  }

  async settle(timeout = 20_000, { fresh = false, still = 150 } = {}) {
    const start = Date.now();
    const where = this.wc.getURL().split(/[?#]/)[0];
    let s = {};
    while (Date.now() - start < timeout) {
      s = await this.call('status').catch(() => ({}));
      const netQuiet = [...this.inflight].every((id) => this.stuck.has(id)) && Date.now() - this.lastNet > (fresh ? 600 : 250);
      const drawn = !fresh || (Date.now() - start > 600 && s.controls > 0) || (Date.now() - start > 1500 && s.quietMs > 1000) || Date.now() - start > 6000;
      if (s.ready && drawn && !s.busy && (!s.moving || Date.now() - start > (this.restless === where ? 700 : 5000)) && netQuiet && !this.wc.isLoadingMainFrame() && (s.quietMs > still || Date.now() - start > 3000)) {
        if (s.moving) this.restless = where;
        return { settled: true, ms: Date.now() - start };
      }
      await sleep(30);
    }
    for (const id of this.inflight) this.stuck.add(id);
    return { settled: false, ms: Date.now() - start, why: !s.ready ? 'page has not rendered' : s.busy ? 'still loading (spinner or skeleton)' : `${this.inflight.size} requests pending` };
  }

  async open(url, timeout) {
    await this.ready;
    const mark = this.mark();
    this.done = { start: url, steps: [] };
    this.inflight.clear();
    let failed = null;
    await Promise.race([this.wc.loadURL(url).catch((e) => (failed = e)), sleep(timeout ?? 30_000)]);
    if (failed && failed.code !== 'ERR_ABORTED') throw new Error(`could not open the page: ${failed.code ?? failed.message}`);
    const settled = await this.settle(timeout, { fresh: true });
    await this.showCursor();
    return { mark, ...settled };
  }

  mark() {
    this.marked = this.seq;
    return this.seq;
  }

  listRequests({ since = 0, operation, body = false, all = false } = {}) {
    return this.requests
      .filter((r) => r.seq > since && (all || operation || r.gql) && (!operation || (r.gql?.length ? r.gql.map((g) => g.op) : [`${r.method} ${r.url}`]).some((name) => name.toLowerCase().includes(operation.toLowerCase()))))
      .map((r) => ({
        seq: r.seq,
        ...(r.gql?.length ? { op: r.gql.map((g) => g.op).join(', '), variables: r.gql.length === 1 ? r.gql[0].variables : r.gql.map((g) => g.variables) } : { url: `${r.method} ${r.url}` }),
        status: r.failed ?? r.status ?? 'pending',
        ms: r.ms,
        ...(r.errors.length && { errors: r.errors }),
        ...(body && { body: r.body })
      }));
  }

  happened(since) {
    const site = (u) => new URL(u).hostname.split('.').slice(-2).join('.');
    const home = URL.canParse(this.wc.getURL()) ? site(this.wc.getURL()) : null;
    const list = this.requests
      .filter((r) => r.seq > since && (r.gql || r.failed || r.status >= 400 || site(r.url) === home))
      .map((r) => `${r.gql?.length ? r.gql.map((g) => g.op).join(', ') : `${r.method} ${new URL(r.url).pathname.slice(0, 100)}`} ${r.failed ?? r.status ?? 'pending'}${r.errors.length ? ' ERROR: ' + r.errors.join('; ') : ''}`);
    return list.length > 30 ? [...list.slice(0, 30), `… ${list.length - 30} more`] : list;
  }

  async showCursor(at, { click = false } = {}) {
    if (!this.owner) return;
    const size = this.viewport ?? this.area ?? { width: 1280, height: 800 };
    this.cursor = at ?? this.cursor ?? { x: size.width / 2, y: (size.height ?? 800) / 2 };
    await this.call('cursor', { ...this.cursor, name: this.agentName ?? 'Agent', click, glide: !!at }).catch(() => {});
    if (at && !click && this.watched?.()) await sleep(280);
  }

  async mouse(type, x, y, extra = {}) {
    await this.placing?.catch(() => {});
    await this.cdp('Input.dispatchMouseEvent', { type, x: x * this.scale, y: y * this.scale, button: 'none', ...extra });
  }

  async at(target, options) {
    const end = Date.now() + 5000;
    for (;;) {
      try {
        return await this.call('point', target, options);
      } catch (e) {
        if (Date.now() > end || /is gone from the page|elements match/.test(e.message)) throw e;
        await sleep(120);
      }
    }
  }

  async click(target, { count = 1, button = 'left' } = {}) {
    const p = await this.at(target);
    await this.showCursor(p);
    await this.mouse('mouseMoved', p.x, p.y);
    await this.showCursor(p, { click: true });
    for (let i = 1; i <= count; i++) {
      await this.mouse('mousePressed', p.x, p.y, { button, clickCount: i });
      await this.mouse('mouseReleased', p.x, p.y, { button, clickCount: i });
    }
    return p.what;
  }

  async upload(target, files) {
    const list = files.map(uploadPath);
    const found = await this.cdp('Runtime.evaluate', { expression: `__pair.fileInput(${JSON.stringify(target)})` });
    if (found.exceptionDetails) throw new Error(found.exceptionDetails.exception.description.split('\n')[0].replace(/^Error: /, ''));
    if (found.result.objectId) {
      await this.cdp('DOM.setFileInputFiles', { files: list, objectId: found.result.objectId });
      return { what: `${list.length} file(s)` };
    }
    await this.cdp('Page.setInterceptFileChooserDialog', { enabled: true });
    try {
      const chooser = new Promise((resolve) => (this.onChooser = resolve));
      await this.click(target);
      const opened = await Promise.race([chooser, sleep(5000)]);
      if (!opened) throw new Error('that element did not open a file chooser');
      await this.cdp('DOM.setFileInputFiles', { files: list, backendNodeId: opened.backendNodeId });
    } finally {
      this.onChooser = null;
      await this.cdp('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => {});
    }
    return { what: `${list.length} file(s)` };
  }

  async dropFiles(target, files) {
    const data = { items: [], files: files.map(uploadPath), dragOperationsMask: 1 };
    const { x, y, what } = await this.at(target);
    for (const type of ['dragEnter', 'dragOver', 'drop']) await this.cdp('Input.dispatchDragEvent', { type, x: x * this.scale, y: y * this.scale, data });
    return { what };
  }

  async drag(target, to) {
    const a = await this.at(target);
    await this.showCursor(a);
    await this.cdp('Input.setInterceptDrags', { enabled: true });
    let data = null;
    this.onDrag = (d) => (data = d);
    let down = false;
    try {
      await this.mouse('mouseMoved', a.x, a.y);
      await this.mouse('mousePressed', a.x, a.y, { button: 'left', buttons: 1, clickCount: 1 });
      down = true;
      await sleep(60);
      for (const d of [4, 9, 14]) await this.mouse('mouseMoved', a.x + d, a.y + d / 2, { button: 'left', buttons: 1 });
      await sleep(120);
      const b = await this.call('dropPoint', to);
      if (data) for (const type of ['dragEnter', 'dragOver', 'drop']) await this.cdp('Input.dispatchDragEvent', { type, x: b.x * this.scale, y: b.y * this.scale, data });
      else {
        for (let i = 1; i <= 12; i++) {
          await this.mouse('mouseMoved', a.x + ((b.x - a.x) * i) / 12, a.y + ((b.y - a.y) * i) / 12, { button: 'left', buttons: 1 });
          await sleep(16);
        }
        await sleep(80);
      }
      await this.mouse('mouseReleased', b.x, b.y, { button: 'left', clickCount: 1 });
      down = false;
      await this.showCursor(b);
      return { what: a.what };
    } finally {
      this.onDrag = null;
      if (down) await this.mouse('mouseReleased', a.x, a.y, { button: 'left', clickCount: 1 }).catch(() => {});
      await this.cdp('Input.setInterceptDrags', { enabled: false }).catch(() => {});
    }
  }

  async evaluate(source) {
    const code = /^\s*(async\s+)?(function\b|\([^()]*\)\s*=>|\w+\s*=>)/.test(source) ? `(${source})()` : source;
    const r = await Promise.race([
      this.cdp('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, replMode: /^\s*(await|const|let|class)\b/.test(source) }),
      sleep(15_000).then(() => { throw new Error('the script took over 15 seconds'); })
    ]);
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 1000));
    const text = JSON.stringify(r.result.value) ?? r.result.type;
    return text.length > 20_000 ? { cut: true, value: text.slice(0, 20_000) } : { value: r.result.value ?? null };
  }

  async emulate({ network, cpu, timezone, reduced_motion: calm }) {
    if (network) await this.setSpeed(network === 'normal' ? null : network);
    if (cpu) await this.cdp('Emulation.setCPUThrottlingRate', { rate: cpu });
    if (timezone !== undefined) await this.cdp('Emulation.setTimezoneOverride', { timezoneId: timezone });
    if (calm !== undefined) await this.media({ 'prefers-reduced-motion': calm ? 'reduce' : '' });
  }

  async press(combo) {
    const parts = combo.split('+');
    const key = parts.pop() || '+';
    const modifiers = parts.reduce((m, k) => {
      if (!MODS[k]) throw new Error(`unknown modifier: ${k}`);
      return m | MODS[k];
    }, 0);
    if (this.owner && modifiers & ~MODS.Shift && /^v$/i.test(key)) throw new Error('pasting is off: agents cannot read the clipboard. Use fill.');
    const special = KEYS[key];
    if (!special && key.length !== 1) throw new Error(`unknown key ${key}`);
    const [code, name, text] = special ?? [key.toUpperCase().charCodeAt(0), /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : /\d/.test(key) ? `Digit${key}` : '', key];
    const base = { key: key === 'Space' ? ' ' : key, code: name, windowsVirtualKeyCode: code, modifiers };
    const typed = modifiers & ~MODS.Shift ? undefined : text;
    await this.cdp('Input.dispatchKeyEvent', { type: typed ? 'keyDown' : 'rawKeyDown', ...base, ...(typed && { text: typed }) });
    await this.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }

  async type(text) {
    if (text) await this.cdp('Input.insertText', { text });
  }

  async fill(target, value) {
    const p = await this.at(target);
    await this.showCursor(p);
    await this.call('focusForFill', target);
    if (value === '') await this.press('Backspace');
    else await this.type(value);
    const now = await this.call('readValue', target);
    const same = now === '[hidden]' || now.replace(/\r\n/g, '\n').trimEnd() === value.trimEnd();
    return { what: p.what, ...(same ? {} : { note: `field now shows "${now.slice(0, 80)}"` }) };
  }

  async select(target, values) {
    const list = [values].flat();
    const info = await this.call('selectInfo', target);
    if (info.native) {
      await this.call('nativeSelect', target, list[0]);
      return {};
    }
    const box = info.ref;
    if (!info.open) await this.click(box);
    for (const value of list) {
      let found = { ref: null, seen: [] };
      let typed = false;
      const end = Date.now() + 8000;
      while (Date.now() < end) {
        found = await this.call('option', value);
        if (found.ref) break;
        if (!typed && info.searchable && Date.now() > end - 7200) {
          await this.type(value);
          typed = true;
        }
        await sleep(120);
      }
      if (!found.ref) {
        await this.press('Escape');
        throw new Error(`option "${value}" not found${found.seen.length ? `, available: ${found.seen.join(' | ')}` : ''}`);
      }
      await this.click(found.ref);
    }
    if (list.length > 1) await this.press('Escape');
    return {};
  }

  async step(s, timeout) {
    switch (s.do) {
      case 'click': return { what: await this.click(s.target, { count: s.double ? 2 : 1, button: s.right ? 'right' : 'left' }) };
      case 'fill': return this.fill(s.target, String(s.value ?? ''));
      case 'type': await this.type(String(s.value ?? '')); return {};
      case 'select': return this.select(s.target, s.value);
      case 'press': if (s.target) await this.call('focusForFill', s.target); await this.press(String(s.value)); return {};
      case 'hover': { const p = await this.at(s.target, { allowDisabled: true }); await this.showCursor(p); await this.mouse('mouseMoved', p.x, p.y); await sleep(350); return { what: p.what }; }
      case 'upload': return this.upload(s.target, s.files ?? []);
      case 'drop': return this.dropFiles(s.target, s.files ?? []);
      case 'drag': return this.drag(s.target, s.to);
      case 'scroll': await this.call('scroll', s.target ?? null, s.value === undefined ? undefined : Number(s.value)); return {};
      case 'back': this.wc.navigationHistory.goBack(); return {};
      case 'reload': await this.reload(); return {};
      case 'wait': {
        if (!s.target && s.value === undefined) throw new Error('wait needs a target, or value: the text to wait for');
        const r = await this.waitFor({ target: s.target, text: s.value === undefined ? undefined : String(s.value), timeout });
        if (!r.ok) throw new Error(r.error);
        return {};
      }
      case 'read':
        if (!s.target) throw new Error('read needs a target');
        return { read: await this.call('read', s.target) };
      default: throw new Error(`unknown action ${s.do}`);
    }
  }

  async reload(url) {
    const started = new Promise((r) => this.wc.once('did-start-loading', r));
    const now = this.wc.getURL();
    if (url && url.split('#')[0] !== now.split('#')[0]) this.wc.loadURL(url).catch(() => {});
    else {
      if (url && url !== now) await this.wc.loadURL(url).catch(() => {});
      this.wc.reload();
    }
    await Promise.race([started, sleep(1000)]);
  }

  async lasting(s) {
    const typing = s.do === 'fill' || s.do === 'type';
    return this.call('lasting', { target: s.target, to: s.to, typing }).catch(() => (typing ? { unsure: true } : {}));
  }

  async perform(steps, timeout) {
    const done = [];
    for (const [i, s] of steps.entries()) {
      try {
        this.answer = s.dialog ? { accept: s.dialog === 'accept', text: s.dialog_text } : null;
        const typing = s.do === 'fill' || s.do === 'type';
        let kept = await this.lasting(s);
        const r = await this.step(s, timeout);
        if (typing && !kept.secret) {
          const after = await this.lasting(s);
          if (kept.unsure || after.secret) kept = after;
        }
        await sleep(60);
        const st = await this.settle(timeout, { fresh: s.do === 'reload' || s.do === 'back', still: i < steps.length - 1 && ['fill', 'type', 'select', 'hover'].includes(s.do) ? 60 : 150 });
        await this.showCursor();
        if (s.do !== 'read' && this.done && this.done.steps.length < 200) this.done.steps.push({ ...s, ...kept });
        done.push({ step: i + 1, do: s.do, ...r, ...(!st.settled && { note: `not settled: ${st.why}` }) });
      } catch (e) {
        return { done, failed: { step: i + 1, do: s.do, error: e.message } };
      }
    }
    return { done, failed: null };
  }

  async act(steps, { timeout } = {}) {
    const before = await this.call('snapshot', { maxChars: 40_000, maxRows: 50 });
    const toastFrom = (await this.call('toasts')).total;
    const mark = this.mark();
    this.dialogs = [];
    const { done, failed } = await this.perform(steps, timeout);
    const after = await this.call('snapshot', { maxChars: 40_000, maxRows: 50 });
    const toast = await this.call('toasts', before.url.split('?')[0] === after.url.split('?')[0] ? toastFrom : 0).catch(() => ({ list: [] }));
    const oldLines = new Set(before.text.split('\n'));
    const newLines = new Set(after.text.split('\n'));
    const added = [...newLines].filter((l) => !oldLines.has(l));
    const removed = [...oldLines].filter((l) => !newLines.has(l));
    const cap = (l, n) => (l.length > n ? [...l.slice(0, n), `… ${l.length - n} more lines`] : l);
    return {
      ok: !failed,
      ...(failed ? { failed, done: done.length } : { done: done.length }),
      ...(done.some((d) => d.note) && { notes: done.filter((d) => d.note).map((d) => `step ${d.step}: ${d.note}`) }),
      ...(done.some((d) => d.read !== undefined) && { reads: done.filter((d) => d.read !== undefined).map((d) => ({ step: d.step, text: d.read })) }),
      url: after.url,
      added: cap(added, 40),
      removed: cap(removed, 12),
      ...(this.dialogs.length && { dialogs: this.dialogs }),
      ...(toast.list.length && { toasts: toast.list }),
      requests: this.happened(mark),
      ...(this.errors.some((e) => e.seq > mark) && { errors: this.errors.filter((e) => e.seq > mark).map((e) => `${e.kind}: ${e.text.slice(0, 300)}`) }),
      mark
    };
  }

  async waitFor({ text, gone, target, operation, since = 0, timeout = 15_000 }) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const ok = operation
        ? this.requests.some((r) => r.seq > since && r.ms !== undefined && r.gql?.some((g) => g.op === operation))
        : gone
          ? !(await this.call('exists', { text: gone }))
          : await this.call('exists', target ?? { text });
      if (ok) return { ok: true, waitedMs: timeout - (end - Date.now()) };
      await sleep(120);
    }
    return { ok: false, error: `not seen after ${timeout} ms` };
  }

  async setViewport(size) {
    this.viewport = size;
    await this.layout(this.area, this.fit, this.cell);
  }

  layout(area, fit = null, cell = null) {
    this.area = area;
    this.fit = fit;
    this.cell = cell;
    if (!this.placing && !cell && area && !(fit && area.width < fit)) this.view.setBounds(area);
    this.placing = (this.placing ?? this.ready.catch(() => {})).then(() => this.place());
    return this.placing;
  }

  async place() {
    if (this.closed || this.wc.isDestroyed()) return;
    const { area, fit, cell } = this;
    const viewport = this.viewport ?? (fit && area && area.width < fit ? { width: fit } : null);
    const key = JSON.stringify([area, viewport, cell]);
    if (key === this.placed) return;
    this.placed = key;
    if (cell && area) {
      const width = viewport?.width ?? area.width;
      const height = viewport?.height ?? area.height;
      const scale = Math.min(1, cell.width / width, cell.height / height);
      const shown = { width: Math.round(width * scale), height: Math.round(height * scale) };
      this.view.setBounds({ x: cell.x + Math.floor((cell.width - shown.width) / 2), y: cell.y, ...shown });
      await this.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 0, mobile: !!viewport?.mobile, scale });
      this.scale = scale;
      return;
    }
    this.scale = 1;
    if (!viewport) {
      if (area) this.view.setBounds(area);
      await this.cdp('Emulation.clearDeviceMetricsOverride').catch(() => {});
      return;
    }
    const { width, height } = viewport;
    if (viewport.exact) {
      this.view.setBounds({ x: area?.x ?? 0, y: area?.y ?? 0, width, height });
      return;
    }
    const scale = this.owner || !area ? 1 : Math.min(1, area.width / width);
    this.scale = scale;
    if (area) this.view.setBounds({ x: area.x, y: area.y, width: Math.min(area.width, Math.round(width * scale)), height: area.height });
    await this.cdp('Emulation.setDeviceMetricsOverride', { width, height: height ?? Math.round((area?.height ?? 900) / scale), deviceScaleFactor: 0, mobile: !!viewport.mobile, scale });
  }

  async setSpeed(speed) {
    this.speed = speed;
    await this.watch(true);
    const slow = { slow: { latency: 400, downloadThroughput: 50_000, uploadThroughput: 50_000 }, fast: { latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000 } }[speed] ?? { latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
    await this.cdp('Network.emulateNetworkConditions', { offline: speed === 'offline', ...slow });
    this.emit('change');
  }

  async inAudit(call) {
    await this.call('status');
    const r = await this.cdp('Runtime.evaluate', { expression: `(window.__pairAudit ??= ${AUDIT.trim()}).${call}()`, returnByValue: true });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 500));
    return r.result.value;
  }

  async roles() {
    await this.call('status');
    return (await this.evaluate(ROLES)).value;
  }

  async audit({ keyboard = false } = {}) {
    await this.call('status');
    const found = await this.evaluate(`(window.__pairAudit = ${AUDIT.trim()}).run()`);
    const result = found.value;
    if (!keyboard) return result;
    const unseen = [];
    const missing = [];
    let steps = 0;
    await this.evaluate('document.activeElement?.blur()');
    for (; steps < 60; steps++) {
      await this.press('Tab');
      await sleep(40);
      for (const end = Date.now() + 300; (await this.call('status')).moving && Date.now() < end; ) await sleep(20);
      const { value } = await this.evaluate('window.__pairAudit.focus()');
      missing.push(...value.missing);
      if (value.unseen) unseen.push(value.unseen);
      if (value.end) break;
    }
    return { ...result, keyboard: { stops: steps, no_visible_focus: missing.slice(0, 15), focus_on_unseen: unseen.slice(0, 15) } };
  }

  media(changes) {
    this.features = { ...this.features, ...changes };
    return this.cdp('Emulation.setEmulatedMedia', { features: Object.entries(this.features).map(([name, value]) => ({ name, value: value ?? '' })) });
  }

  async setTheme(theme) {
    const { themeKey = 'theme', themeValue } = projectOf(this.wc.getURL());
    await this.cdp('Runtime.evaluate', { expression: `localStorage.setItem(${JSON.stringify(themeKey)}, ${JSON.stringify(themeValue?.(theme) ?? theme)})` });
    await this.media({ 'prefers-color-scheme': theme });
    this.themed = new URL(this.wc.getURL()).origin;
    await this.reload();
    return this.settle(undefined, { fresh: true });
  }

  async shot({ path, target, full, name = 'shot', trusted = false, pad = 8, most = [Infinity, Infinity] } = {}) {
    const file = (trusted ? resolve : safePath)(path ?? `${new Date().toISOString().replace(/[:.]/g, '-')}-${name.replace(/[^\w-]/g, '_')}.png`);
    let clip;
    if (target) {
      const b = await this.call('box', target);
      clip = { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: Math.min(b.width + pad * 2, most[0]), height: Math.min(b.height + pad * 2, most[1]), scale: 1 };
    } else if (full) {
      const m = await this.cdp('Page.getLayoutMetrics');
      clip = { x: 0, y: 0, width: m.cssContentSize.width, height: m.cssContentSize.height, scale: 1 };
    }
    await this.call('hideCursor', true).catch(() => {});
    const nudge = setInterval(() => !this.wc.isDestroyed() && this.wc.invalidate(), 300);
    const r = await Promise.race([this.cdp('Page.captureScreenshot', { format: 'png', ...(clip && { clip, captureBeyondViewport: true }) }), sleep(15_000).then(() => { throw new Error('screenshot took over 15 seconds. If the Pair Browser window is minimized, ask the user to open it.'); })]).finally(() => {
      clearInterval(nudge);
      return this.call('hideCursor', false).catch(() => {});
    });
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, Buffer.from(r.data, 'base64'));
    return file;
  }

  async still(box) {
    const file = await this.shot({ name: 'pick' });
    const image = nativeImage.createFromBuffer(await readFile(file));
    const { width, height } = image.getSize();
    const seen = await this.cdp('Runtime.evaluate', { expression: 'innerWidth', returnByValue: true });
    const k = width / seen.result.value;
    const x = Math.max(0, Math.round((box.x - 8) * k));
    const y = Math.max(0, Math.round((box.y - 8) * k));
    const area = { x, y, width: Math.min(width - x, Math.round((box.width + 16) * k)), height: Math.min(height - y, Math.round((box.height + 16) * k)) };
    if (area.width > 0 && area.height > 0) await writeFile(file, image.crop(area).toPNG());
    return file;
  }

  async inspect(target) {
    return withSource(await this.call('inspect', target));
  }

  onStep({ do: action, target: raw, value }) {
    if (!['click', 'fill', 'select', 'press'].includes(action) || this.steps.length >= 200) return;
    if (action === 'press' && !['Enter', 'Escape'].includes(value)) return;
    const target = raw && Object.fromEntries(Object.entries(raw).filter(([k, v]) => (['role', 'name', 'label', 'css'].includes(k) && typeof v === 'string' && v.length < 300) || (k === 'nth' && Number.isInteger(v))));
    if (action !== 'press' && !Object.keys(target ?? {}).length) return;
    const step = { do: action, ...(target && { target }), ...(value !== undefined && { value: String(value).slice(0, 2000) }) };
    const last = this.steps.at(-1);
    if (action === 'fill' && last?.do === 'fill' && JSON.stringify(last.target) === JSON.stringify(target)) this.steps.pop();
    this.steps.push(step);
    this.emit('change');
  }

  async record(on) {
    if (on) {
      await this.watch(true);
      this.steps = [];
      this.from = this.wc.getURL();
    }
    await this.call('record', on);
    if (on) return this.emit('change');
    const { steps, from } = this;
    this.steps = null;
    this.emit('change');
    return { steps, from };
  }

  async picked(info) {
    if (!info) return this.emit('picked', null);
    const { ref, element, text, box, style, chain } = info;
    const shot = await this.still(box).catch(() => null);
    this.emit('picked', { ...(await withSource({ ref, element: String(element), text: String(text), box, style, chain })), url: this.wc.getURL(), shot });
  }

  close() {
    this.closed = true;
    this.removeAllListeners();
    if (!this.wc.isDestroyed()) this.wc.close();
  }
}
