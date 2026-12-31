import '../ui/lang.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { app, BaseWindow, WebContentsView, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, screen, session, shell } from 'electron';
import { appendFileSync, copyFileSync, existsSync, readFileSync, mkdirSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEndpoint, DEV, HOME, LAUNCH } from '../shared-paths.mjs';
import { createAdblock } from './adblock.mjs';
import { startBridge } from './bridge.mjs';
import { placeOf, runCheck, STATES } from './check.mjs';
import { config, DOWNLOADS, FLOWS, ISOLATED, projectNamed, projectOf, SHOTS, useDownloads } from './config.mjs';
import { addBookmarks, addressOf, clearHistory, contextMenu, handleDownloads, isBookmarked, lastSession, alreadyMayUse, dropBookmark, dropSet, listSets, saveSet, forget, keepIcon, listBookmarks, listDownloads, listHistory, mayUse, recent, store, suggest, toggleBookmark, visited } from './daily.mjs';
import { compare, compareRoles } from './compare.mjs';
import { filled, flowStore, stepText, variablesOf, withoutSecretValues } from './flows.mjs';
import { calc, cleanUrl, ENGINES, searchUrl, siteSearch } from './find.mjs';
import { createSync } from './sync.mjs';
import { createGuard } from './guard.mjs';
import { accountOf, refreshAccount, watchAccount } from './accounts.mjs';
import { allProfiles, COLORS, dropEnvironment, dropProfile, environments, profileOf, saveEnvironment, saveProfile, startProfile, startWith } from './profiles.mjs';
import { setups } from '../agents.mjs';
import { createVault } from './vault.mjs';
import { createPolicy, withoutSecrets } from './policy.mjs';
import { browsersHere, importBookmarks, pageTools } from './tools.mjs';
import { allowFolders, devServer, localServers, readsFolders, stopWorker } from './source.mjs';
import { hasReact, openReact } from './react.mjs';
import { createUpdater } from './update.mjs';
import { dropStorage, readStorage, writeStorage } from './storage.mjs';
import { pathOf, Tab } from './tab.mjs';
import { totp } from './totp.mjs';
import { writeReport } from './report.mjs';
import { fitBounds, placeAt, targetAt } from './tear.mjs';
import { iconAt, LIMIT as TRANSLATE_LIMIT, page as translatePage, translate, withoutText, worthTranslating } from './translate.mjs';

if (!app.requestSingleInstanceLock()) {
  if (process.defaultApp) writeSync(1, 'Pair Browser is already running, showing its window\n');
  app.exit(0);
}
if (process.platform === 'win32') app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

if (ISOLATED && process.env.PAIR_HIDDEN === '1') app.disableHardwareAcceleration();

const MAC = process.platform === 'darwin';
const TITLE = DEV ? 'Pair Browser (dev)' : 'Pair Browser';
const QUIET = MAC && ['1', 'away'].includes(process.env.PAIR_HIDDEN);
const silence = (win) => {
  win.setOpacity(0);
  for (const name of ['show', 'focus', 'moveTop', 'restore', 'setFullScreen']) win[name] = () => {};
};
if (QUIET) {
  app.setActivationPolicy('prohibited');
  app.focus = () => {};
  app.dock.show = async () => {};
  app.on('browser-window-created', (_e, win) => silence(win));
  dialog.showMessageBox = (...args) => {
    const { signal, cancelId = 0 } = args.at(-1);
    const answer = { response: cancelId, checkboxChecked: false };
    return !signal || signal.aborted ? Promise.resolve(answer) : new Promise((r) => signal.addEventListener('abort', () => r(answer), { once: true }));
  };
  dialog.showMessageBoxSync = (...args) => args.at(-1).cancelId ?? 0;
  dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
  Menu.prototype.popup = () => {};
}
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const UI = fileURLToPath(new URL('../ui/', import.meta.url));
const WAYLAND = process.platform === 'linux' && (!!process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland') && app.commandLine.getSwitchValue('ozone-platform') !== 'x11';
const { isBlocked, agentMayOpen, redact } = createPolicy(config);
const MAX_AGENT_TABS = config.maxAgentTabs;
const USER = 'persist:user';
const tabs = new Map();
const keptPicks = store('picks', []);
const picks = keptPicks.get().map((p) => ({ ...p, tab: null }));
const live = new Map();
function keepPicks() {
  const next = redact(picks.filter((p) => p.state !== 'received' && !p.unsaved).slice(-50));
  if (JSON.stringify(next) !== JSON.stringify(keptPicks.get())) keptPicks.set(next);
}
function addPick(tab, data) {
  const p = { id: ++pickSeq, tab: tab?.id, note: '', state: 'draft', at: Date.now(), ...(tab?.private && { unsaved: true }), ...data };
  picks.push(p);
  if (p.state === 'draft' && !settings.get().side) settings.set({ ...settings.get(), side: true });
  return p;
}
const forAgent = (p) => clipboard.writeText(live.size ? ASK : redact(pickText(p)));
const prepared = new Set();
const servers = new Map();
let seq = 0;
let windowSeq = 0;
let usedSeq = 0;
const newState = (id = `w${++windowSeq}`) => ({ id, used: ++usedSeq, gone: false, closing: false, win: null, chrome: null, active: null, person: null, full: null, grid: null, gridBy: 'tabs', gridAll: [], gridAt: 0, single: false, cells: {}, area: { x: 0, y: 84, width: 1320, height: 916 }, shift: 0, floating: false, timer: null, thumbs: null, picturing: false });
let main = newState();
const windows = [main];
const everyWindow = () => [...windows];
const current = new AsyncLocalStorage();
const here = () => {
  const w = current.getStore();
  return w && !w.gone ? w : main;
};
const within = (w, fn, ...args) => current.run(w, fn, ...args);
const W = new Proxy({}, { get: (_t, k) => here()[k], set: (_t, k, v) => ((here()[k] = v), true) });
const homeOf = (t) => (t.owner || isTest(t) || !t.home || t.home.gone ? main : t.home);
const isHome = (t) => homeOf(t) === here();
const atHome = (t, fn) => (...args) => within(homeOf(t), fn, ...args);
const latestWindow = (list) => list.reduce((best, w) => (w.used > best.used ? w : best));
const front = () => latestWindow(windows);
const touch = (w) => (w.used = ++usedSeq);
const userTabs = (w) => ordered().filter((t) => !t.owner && !isTest(t) && homeOf(t) === w);
let restored = false;
let quitting = false;
const ads = createAdblock({ isExempt: agentMayOpen });
const asleep = new Map();
const closed = [];
const sleepMinutes = () => settings.get().sleep ?? config.sleepAfterMinutes ?? 10;
const sleepAfter = () => (ISOLATED || !sleepMinutes() ? Infinity : sleepMinutes() * 60_000);
const testTabs = new Map();
const testPopups = new Map();
const testDownloads = [];
function keepTestDownload(partition, item) {
  const path = join(HOME, 'test-downloads', randomUUID());
  mkdirSync(join(HOME, 'test-downloads'), { recursive: true });
  item.setSavePath(path);
  testDownloads.push({ partition, url: item.getURL(), done: new Promise((r) => item.once('done', (_e, state) => r({ path, state }))) });
}
const testGrants = new Map();
const settings = store('settings', {});
const focusOn = (wc) => process.env.PAIR_HIDDEN === 'away' || wc.focus();
const speak = () => {
  const wanted = settings.get().lang ?? 'system';
  globalThis.pairLang = (wanted === 'system' ? process.env.PAIR_LANG ?? app.getPreferredSystemLanguages()[0] ?? 'en' : wanted).startsWith('vi') ? 'vi' : 'en';
};
const loadShell = () => W.chrome.webContents.loadFile(join(UI, 'index.html'), { query: { lang: globalThis.pairLang } });
const raise = (w) => {
  if (process.env.PAIR_HIDDEN === '1' || process.env.PAIR_HIDDEN === 'away') return;
  w.win.show();
  w.win.focus();
};
const engine = () => (Object.hasOwn(ENGINES, settings.get().engine ?? '') ? settings.get().engine : 'google');
const sync = createSync({ onChange: () => push() });
const updater = createUpdater(() => push());
const PER_PAGE = 9;
const stills = new Map();
let offer = null;
const READER = readFileSync(new URL('./reader.js', import.meta.url), 'utf8');
const JSON_VIEW = readFileSync(new URL('./json-view.js', import.meta.url), 'utf8');
const guard = createGuard({ isExempt: agentMayOpen });
const vault = createVault({
  isUserPage: (wc) => [...tabs.values()].some((t) => t.wc === wc && !t.owner && !t.temporary),
  onOffer: (id, info) => {
    const tab = [...tabs.values()].find((t) => t.wc.id === id);
    if (!tab) return;
    if (settings.get().offer === false) return vault.answer(id, 'later');
    offer = { ...info, tab: tab.id, wc: id };
    push();
  }
});
let saved = null;
let pickSeq = Math.max(0, ...picks.map((p) => p.id));
let progress = null;
let local = [];
let connect = {};

function prepare(partition, own) {
  if (prepared.has(partition)) return;
  prepared.add(partition);
  const test = partition.startsWith('test-');
  const s = session.fromPartition(partition);
  s.setUserAgent(s.getUserAgent().replace(/\s(?:Electron|Pair Browser|pair-browser)\/\S+/gi, ''));
  s.webRequest.onBeforeRequest((d, done) => {
    const cancel = isBlocked(d.url);
    if (cancel) [...tabs.values()].find((t) => t.wc.id === d.webContentsId)?.addError('blocked', `blocked a request to ${new URL(d.url).host}`);
    if (!cancel && !own && d.resourceType === 'mainFrame') {
      const tab = [...tabs.values()].find((t) => t.wc.id === d.webContentsId);
      if (tab && !tab.signingIn && !agentMayOpen(d.url)) {
        tab.addError('blocked', `${new URL(d.url).host} is not in agentHosts, so the page was not opened`);
        return done({ cancel: true });
      }
    }
    if (cancel || !own || test) return done({ cancel });
    if (d.resourceType === 'mainFrame' && guard.isDangerous(d.url)) {
      const tab = [...tabs.values()].find((t) => t.wc.id === d.webContentsId);
      if (tab) tab.danger = d.url;
      return done({ cancel: true });
    }
    const page = d.frame?.top?.url || d.webContents?.getURL();
    done(ads.match(d, page) ?? {});
  });
  if (test) s.registerPreloadScript({ type: 'frame', filePath: fileURLToPath(new URL('./test-preload.cjs', import.meta.url)) });
  if (own && !test) {
    ads.watch(s);
    vault.watch(s);
  }
  if (own && !test && !partition.startsWith('temporary-')) watchAccount(partition, () => push());
  handleDownloads(s, own, notify, test && ((item) => keepTestDownload(partition, item)));
  const granted = (permission) => ['clipboard-sanitized-write', 'fullscreen'].includes(permission) || !!testGrants.get(partition)?.has(permission);
  s.setPermissionCheckHandler((_wc, permission, origin) => (own && !test ? alreadyMayUse(origin, permission) : granted(permission)));
  s.setPermissionRequestHandler((wc, permission, done, details) => {
    if (!own || test) return done(granted(permission));
    const asking = [...tabs.values()].find((t) => t.wc === wc);
    mayUse((asking ? homeOf(asking) : front()).win, wc?.getURL() ?? '', permission, details).then((ok) => {
      const tab = [...tabs.values()].find((t) => t.wc === wc);
      if (ok && permission === 'media' && tab) tab.busy = true;
      done(ok);
    }, () => done(false));
  });
}

const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return 'this page';
  }
};
const notify = (text, path = null) => {
  if (path) saved = path;
  const at = current.getStore();
  (at && !at.gone ? at : front()).chrome?.webContents?.send('notice', { text, path: !!path });
};
const UNSAVED = `(() => {
  const changed = navigator.userActivation?.hasBeenActive !== false && [...document.querySelectorAll('input, textarea, select')].some((el) => el.type !== 'hidden' && (el.matches('[type=checkbox], [type=radio]') ? el.checked !== el.defaultChecked : el.matches('select') ? false : el.value !== el.defaultValue && el.type !== 'range'));
  const leave = document.createEvent('BeforeUnloadEvent');
  leave.initEvent('beforeunload', false, true);
  if (!changed) window.dispatchEvent(leave);
  let kept = null;
  try { kept = { origin: location.origin, items: Object.entries(sessionStorage) }; } catch {}
  return { keep: changed || leave.defaultPrevented || leave.returnValue !== '', kept };
})()`;
const isDev = (tab) => !!tab.owner || !!tab.steps || !!tab.picking || hasReact(tab) || !!servers.get(tab.id) || agentMayOpen(tab.wc.getURL());

async function sleepIdle(limit = sleepAfter()) {
  const mustStay = (t) => within(homeOf(t), stays, t);
  const stays = (t) => t.closed || !tabs.has(t.id) || t.inflight.size || t.owner || t.floating || t.id === W.active || keeps(t) || (W.grid?.includes(t.id) && !isStill(t)) || t.speed || t.steps || hasReact(t) || t.busy || t.picking || blank(t) || t.wc.isLoading() || t.wc.isCurrentlyAudible() || t.wc.isDevToolsOpened() || t.mocks.length || t.viewport || Date.now() - t.seen < limit;
  for (const t of [...tabs.values()]) {
    if (mustStay(t)) continue;
    const page = await Promise.race([t.wc.executeJavaScript(UNSAVED).catch(() => null), new Promise((r) => setTimeout(r, 2000, null))]);
    if (page?.keep) t.busy = true;
    if (!page || mustStay(t)) continue;
    if (light() && !stills.has(t.id)) await snap(t);
    asleep.set(t.id, { id: t.id, home: t.home, title: t.wc.getTitle(), url: t.wc.getURL(), partition: t.partition, label: t.label, isPrivate: t.private, temporary: t.temporary, pos: t.pos, keep: t.keep, pinned: t.pinned, icon: t.icon, seen: t.seen, kept: page.kept, entries: t.wc.navigationHistory.getAllEntries(), index: t.wc.navigationHistory.getActiveIndex() });
    closeTab(t.id, true);
  }
}

const keeps = (t) => !!t.keep || (settings.get().keep ?? []).includes(t.partition);
const light = () => !!settings.get().light;
const isStill = (t) => light() && !!homeOf(t).grid?.includes(t.id) && t.id !== homeOf(t).active && !isWatched(t) && !blank(t) && stills.has(t.id);
async function snap(t) {
  t.snapped = Date.now();
  const src = await Promise.race([picture(t).catch(() => null), new Promise((r) => setTimeout(r, 3000, null))]);
  if (!src || t.closed) return;
  stills.set(t.id, src);
  const w = homeOf(t);
  if (w.grid?.includes(t.id)) w.chrome.webContents.send('thumb', { id: t.id, src });
}

function wake(id, background = false) {
  const s = asleep.get(id);
  if (!s) return;
  if (!isHome(s)) return within(homeOf(s), wake, id, background);
  asleep.delete(id);
  const tab = newTab({ id, home: s.home, partition: s.partition, label: s.label, isPrivate: s.isPrivate, temporary: s.temporary, background, restore: (wc) => wc.navigationHistory.restore({ entries: s.entries ?? [{ url: s.url, title: s.title }], index: s.index ?? 0 }) });
  Object.assign(tab, { from: s.url, pos: s.pos, keep: s.keep, pinned: s.pinned, icon: s.icon, waking: { kept: s.kept } });
  arrange();
}

const place = (t) => (t.pos ?? +t.id.slice(1)) - (t.pinned ? 1e6 : 0);
const ordered = () => [...tabs.values(), ...asleep.values()].sort((a, b) => place(a) - place(b));

function moveTab(id, beforeId) {
  const moved = tabs.get(id) ?? asleep.get(id);
  const list = ordered().filter((t) => t.id !== id && moved && homeOf(t) === homeOf(moved));
  const at = beforeId ? list.findIndex((t) => t.id === beforeId) : list.length;
  if (!moved || at < 0) return;
  const pins = list.filter((t) => t.pinned).length;
  const pinned = at === pins ? !!moved.pinned : at < pins;
  const zone = list.filter((t) => !!t.pinned === pinned);
  const i = pinned ? at : at - pins;
  const left = i > 0 ? place(zone[i - 1]) : (zone[0] ? place(zone[0]) : place(moved)) - 2;
  const right = zone[i] ? place(zone[i]) : left + 2;
  moved.pinned = pinned;
  moved.pos = (left + right) / 2 + (pinned && (zone.length || at < pins) ? 1e6 : 0);
  saveSession();
  push();
}

const icons = new Map();
async function loadIcon(tab, urls) {
  const url = urls.find((u) => /^https?:/.test(u));
  if (!url) return;
  if (!icons.has(url)) {
    if (icons.size > 200) icons.delete(icons.keys().next().value);
    icons.set(url, null);
    const res = await tab.wc.session.fetch(url);
    const type = res.headers.get('content-type') ?? '';
    const data = Buffer.from(await res.arrayBuffer());
    if (res.ok && /^image\//.test(type) && data.length < 60_000) icons.set(url, `data:${type.split(';')[0]};base64,${data.toString('base64')}`);
  }
  tab.icon = icons.get(url);
  if (!tab.temporary) keepIcon(tab.wc.getURL(), tab.icon);
  push();
}

const addressNow = (t) => t.url ?? (t.wc.getURL() || t.from || '');
const placement = (w) => (w.win && !w.win.isDestroyed() ? { bounds: w.win.getNormalBounds(), maximized: w.win.isMaximized() } : {});

function saveSession() {
  if (quitting) return;
  const list = ordered().filter((t) => !t.owner && !t.temporary && !t.wc?.isDestroyed() && addressNow(t).startsWith('http'));
  const at = (w) => list.findIndex((t) => t.id === w.active);
  lastSession.set({
    tabs: list.map((t) => ({ title: withoutText(withoutSecrets(t.title ?? t.wc.getTitle())), url: withoutText(withoutSecrets(addressNow(t))), partition: t.partition, label: t.label, isPrivate: t.isPrivate ?? t.private, pinned: !!t.pinned, ...(t.keep && { keep: true }), window: homeOf(t).id })),
    active: at(main),
    windows: windows.filter((w) => list.some((t) => homeOf(t) === w)).sort((a, b) => a.used - b.used).map((w) => ({ id: w.id, main: w === main, active: at(w), ...placement(w) }))
  });
}

function startTab() {
  const { partition, label, isPrivate } = startProfile();
  return newTab({ partition, label, isPrivate });
}

const onScreen = (bounds) => fitBounds(bounds, screen.getAllDisplays().map((d) => d.workArea));

function restoreSession() {
  const { tabs: list, active: at, windows: records = [] } = lastSession.get();
  const kept = ISOLATED ? [] : records.filter((r) => list.some((t) => t.window === r.id));
  const first = kept.find((r) => r.main) ?? kept[0];
  const homes = new Map();
  if (first) {
    main.id = first.id;
    if (first.bounds) main.win.setBounds(onScreen(first.bounds));
    if (first.maximized && onDesk()) main.win.maximize();
  }
  for (const r of kept) homes.set(r.id, r === first ? main : openWindow(r));
  for (const r of kept) touch(homes.get(r.id));
  windowSeq = Math.max(windowSeq, ...kept.map((r) => +r.id.slice(1) || 0));
  const entries = list.map(({ window, ...t }) => {
    const id = `t${++seq}`;
    const entry = { ...t, id, home: homes.get(window) ?? main };
    asleep.set(id, entry);
    return entry;
  });
  for (const w of everyWindow()) {
    within(w, () => {
      const mine = entries[kept.find((r) => homes.get(r.id) === w)?.active ?? at];
      const id = mine && isHome(mine) ? mine.id : entries.filter(isHome).at(-1)?.id;
      if (id) return wake(id);
      const { partition, label, isPrivate } = startProfile();
      newTab({ partition, label, isPrivate });
    });
  }
  for (const t of [...asleep.values()]) if (keeps(t)) wake(t.id, true);
  if (windows.length > 1) raise(front());
}

const TEST_PERMISSIONS = { 'clipboard-write': 'clipboard-sanitized-write', camera: 'media', microphone: 'media' };

async function openTestTab(partition, token) {
  const watch = (!!W.grid && !W.single) || ![...tabs.values()].some(isTest);
  const tab = newTab({ partition, label: 'Test' });
  testTabs.set(token, tab.id);
  await tab.ready;
  await tab.wc.loadURL(`about:blank#${token}`);
  if (process.env.PAIR_HIDDEN === '1') return;
  if (watch) setGrid([...tabs.values()].filter(isTest).map((t) => t.id).slice(-9));
  for (const t of [...tabs.values()]) if (!isWatched(t) && blank(t) && isHome(t)) closeTab(t.id, true);
}

function openTestPopup(from, url) {
  const token = `popup:${from.partition.slice('test-'.length)}:${randomUUID()}`;
  testPopups.set(token, { url, opener: [...testTabs].find(([, id]) => id === from.id)?.[0] });
  return openTestTab(from.partition, token);
}

function mayLeave(tab) {
  if (isTest(tab)) return tab.leave !== false;
  if (tab.owner) return tab.answer?.accept ?? true;
  if (process.env.PAIR_HIDDEN === '1') return true;
  return dialog.showMessageBoxSync(W.win, { type: 'question', message: L('Leave this page?'), detail: L`Changes you made on ${hostOf(tab.wc.getURL())} may not be saved.`, buttons: [L('Leave'), L('Stay')], defaultId: 0, cancelId: 1 }) === 0;
}

const isTest = (tab) => tab.partition.startsWith('test-');
const inView = (tab) => {
  const w = homeOf(tab);
  return w.win.isVisible() && (w.grid ? w.grid.includes(tab.id) && !!w.cells[tab.id] : tab.id === w.active);
};
const isWatched = (tab) => !!tab.owner || isTest(tab);

function newTab({ id = `t${++seq}`, partition = USER, label = 'Default', owner = null, isPrivate = false, temporary = false, background = false, restore = null, home = here() } = {}) {
  const at = homeOf({ owner, partition, home });
  if (at !== here()) {
    const made = within(at, newTab, { id, partition, label, owner, isPrivate, temporary, background, restore, home: at });
    if (!owner && !background && !restore) raise(at);
    return made;
  }
  if (!owner) isPrivate = profileOf(partition)?.isPrivate ?? isPrivate;
  prepare(partition, !owner);
  const tab = new Tab({ id, partition, label, owner, restore });
  tab.home = at;
  tab.private = isPrivate || temporary;
  tab.temporary = temporary;
  tab.seen = Date.now();
  tabs.set(tab.id, tab);
  W.win.contentView.addChildView(tab.view, owner ? 0 : 1);
  tab.ready.then(atHome(tab, () => place1(tab))).catch((e) => tab.addError('app', e.message));
  tab.wc.once('destroyed', () => {
    if (tabs.get(tab.id) !== tab) return;
    const home = homeOf(tab);
    tabs.delete(tab.id);
    tab.closed = true;
    tab.removeAllListeners();
    if (quitting || tab.owner || !home.win || home.win.isDestroyed()) return;
    emptied(home);
    push();
  });
  tab.on('change', reveal);
  for (const e of ['change', 'issues', 'requests']) tab.on(e, push);
  tab.wc.on('did-start-navigation', (d) => {
    if (d.isMainFrame) hideIcon(tab);
    if (!d.isMainFrame || d.isSameDocument) return;
    tab.floating = false;
    tab.failed = null;
    tab.icon = null;
  });
  tab.wc.on('did-fail-load', (_e, code, reason, url, main) => {
    if (!main || code === -3) return;
    tab.failed = { reason: tab.danger === url ? 'DANGEROUS' : reason, url };
    tab.danger = null;
    reveal();
    push();
  });
  tab.on('picked', (info) => {
    tab.picking = false;
    if (info) addPick(tab, info);
    push();
  });
  tab.wc.on('focus', atHome(tab, () => {
    if (!W.grid?.includes(tab.id) || W.active === tab.id) return;
    W.active = tab.id;
    push();
  }));
  if (!owner) everyday(tab);
  tab.wc.on('input-event', (_e, input) => {
    if (['mouseDown', 'mouseWheel', 'keyDown', 'rawKeyDown', 'gestureScrollBegin', 'touchStart'].includes(input.type)) hideIcon(tab);
    if (input.type === 'mouseUp') setTimeout(() => offerIcon(tab), 60);
    if (!['mouseDown', 'mouseUp', 'keyDown', 'rawKeyDown', 'gestureTap', 'touchEnd'].includes(input.type)) return;
    tab.gesture = Date.now();
    if (!tab.owner) touch(homeOf(tab));
  });
  tab.wc.on('did-create-window', (child, { url }) => {
    const name = () => !child.isDestroyed() && child.setTitle(hostOf(child.webContents.getURL() || url));
    child.on('page-title-updated', (e) => e.preventDefault());
    child.webContents.on('did-navigate', name);
    name();
    child.webContents.setWindowOpenHandler(({ url: next }) => {
      if (/^https?:/.test(next)) newTab({ partition, label, isPrivate, temporary, home: homeOf(tab) }).open(next).catch(() => {});
      return { action: 'deny' };
    });
  });
  tab.wc.setWindowOpenHandler(atHome(tab, ({ url, disposition }) => {
    if (partition.startsWith('test-')) {
      if (/^https?:/.test(url)) openTestPopup(tab, url).catch((e) => tab.addError('app', e.message));
      return { action: 'deny' };
    }
    if (Date.now() - (tab.gesture ?? 0) > 5000) {
      if (!owner) notify(L`Blocked a pop-up from ${hostOf(tab.wc.getURL())}`);
      return { action: 'deny' };
    }
    tab.gesture = 0;
    if (owner && agentTabs() >= MAX_AGENT_TABS) {
      tab.addError('blocked', `a new tab was not opened: ${MAX_AGENT_TABS} agent tabs are already open`);
      return { action: 'deny' };
    }
    if (!owner && disposition === 'new-window' && /^(https?:|about:blank)/.test(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } } };
    if (/^https?:/.test(url) && (!owner || agentMayOpen(url))) {
      const beside = !owner && W.gridBy === 'tabs' && W.grid?.includes(tab.id) ? W.gridAll : null;
      const next = newTab({ partition, label, owner, isPrivate, temporary, background: !!beside || disposition === 'background-tab' });
      Object.assign(next, { openedBy: tab.id, agentName: tab.agentName, watched: owner ? () => inView(next) : undefined });
      next.open(url).catch(() => {});
      if (beside) setGrid(beside.flatMap((id) => (id === tab.id ? [id, next.id] : [id])));
    }
    return { action: 'deny' };
  }));
  tab.wc.on('will-prevent-unload', atHome(tab, (e) => {
    if (mayLeave(tab)) e.preventDefault();
  }));
  tab.wc.on('will-navigate', (e, url) => {
    if (owner && !agentMayOpen(url)) e.preventDefault();
  });
  tab.wc.on('before-input-event', atHome(tab, (e, input) => {
    if (isShortcut(input)) e.preventDefault();
  }));
  if ((!owner && !background) || !W.active) activate(tab.id);
  push();
  return tab;
}

async function followVideo(tab) {
  const turn = (tab.following = {});
  while (tab.following === turn && !tab.closed && !tab.wc.isDestroyed()) {
    const on = await tab.wc
      .executeJavaScript(`new Promise((done) => { const now = () => !!document.pictureInPictureElement; if (now() !== ${!!tab.floating}) return done(now()); const stop = new AbortController(); for (const e of ['enterpictureinpicture', 'leavepictureinpicture']) document.addEventListener(e, () => setTimeout(() => { stop.abort(); done(now()); }), { capture: true, signal: stop.signal }); })`)
      .catch(() => null);
    if (on === null || tab.following !== turn) return;
    tab.floating = on;
    push();
  }
}
function everyday(tab) {
  const { wc, temporary } = tab;
  const follow = () => {
    tab.watch(isDev(tab)).catch(() => {});
    saveSession();
  };
  wc.on('page-favicon-updated', (_e, urls) => loadIcon(tab, urls).catch(() => {}));
  wc.on('audio-state-changed', push);
  wc.on('dom-ready', () => {
    followVideo(tab);
    wc.executeJavaScript(JSON_VIEW).catch(() => {});
    if (tab.steps) tab.call('record', true).catch(() => {});
    if (tab.picking) tab.call('pick', true).catch(() => {});
  });
  wc.on('did-navigate', (_e, url) => {
    vault.settle(wc.id);
    tab.busy = false;
    const origin = new URL(url).origin;
    if (tab.origin && tab.origin !== origin) {
      servers.delete(tab.id);
      tab.forget();
      if (agentMayOpen(url)) refreshServers().catch(() => {});
    }
    tab.origin = origin;
    if (!temporary) visited(url);
    follow();
  });
  wc.on('did-navigate-in-page', (_e, url, main) => {
    if (main) hideIcon(tab);
    if (main) setTimeout(() => vault.settle(wc.id), 1500);
    if (main && !temporary) visited(url);
    follow();
  });
  wc.on('page-title-updated', (_e, title) => {
    if (!temporary) visited(wc.getURL(), title);
  });
  wc.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && (input.key.length === 1 && (!(input.meta || input.control) || input.key.toLowerCase() === 'v'))) tab.busy = true;
  });
  wc.on('context-menu', (_e, p) =>
    contextMenu(wc, p, {
      openTab: (url) => newTab({ partition: tab.partition, label: tab.label, isPrivate: tab.private, temporary: tab.temporary, background: true, home: homeOf(tab) }).open(url).catch(() => {}),
      inspect: () => wc.inspectElement(p.x, p.y),
      translate: !ISOLATED && p.formControlType !== 'input-password' && (async () => {
        const view = tab.view.getBounds();
        const bare = (text) => text.replace(/\s/g, '');
        const whole = (await probe(tab))?.text;
        showTranslation(tab, whole && bare(whole).startsWith(bare(p.selectionText)) ? whole : p.selectionText, { x: view.x + p.x, y: view.y + p.y + 8, top: view.y + p.y - 8 });
      }),
      onEdit: () => (tab.busy = true),
      search: { name: ENGINES[engine()][0], url: (text) => searchUrl(text, engine()) }
    })
  );
  wc.on('enter-html-full-screen', atHome(tab, () => {
    tab.wasFull = W.win.isFullScreen();
    W.win.setFullScreen(true);
    W.full = tab;
    fillWindow();
  }));
  wc.on('leave-html-full-screen', atHome(tab, () => {
    W.full = null;
    if (!tab.wasFull) W.win.setFullScreen(false);
    place1(tab).catch(() => {});
  }));
  wc.on('found-in-page', (_e, r) => homeOf(tab).chrome.webContents.send('found', { at: r.activeMatchOrdinal, of: r.matches }));
}

const fillWindow = () => {
  const { width, height } = W.win.getContentBounds();
  W.full?.view.setBounds({ x: 0, y: 0, width, height });
};

const PROBE = `(() => {
  const a = document.activeElement;
  if (a && /^(IFRAME|FRAME)$/.test(a.tagName)) return null;
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName)) return { editable: true, text: a.type === 'password' ? '' : String(a.value).slice(a.selectionStart ?? 0, a.selectionEnd ?? 0) };
  const s = getSelection();
  if (!s.rangeCount || s.isCollapsed) return null;
  const node = s.focusNode?.nodeType === 1 ? s.focusNode : s.focusNode?.parentElement;
  const rects = [...s.getRangeAt(0).getClientRects()].filter((r) => r.width && r.height).map(({ left, top, right, bottom }) => ({ left, top, right, bottom }));
  return { editable: !!(a?.isContentEditable || node?.isContentEditable), text: s.toString().slice(0, ${TRANSLATE_LIMIT * 2}), first: rects[0], last: rects.at(-1) };
})()`;
const ICON = 28;
let icon = null;
const probe = (tab) => tab.wc.executeJavaScriptInIsolatedWorld(1007, [{ code: PROBE }]).catch(() => null);
const onShow = (tab) => tabs.get(tab.id) === tab && !homeOf(tab).floating && (homeOf(tab).active === tab.id || !!homeOf(tab).grid?.includes(tab.id));
const offersIcon = (tab) => !ISOLATED && !tab.owner && !isTest(tab) && !tab.picking && !tab.viewport && !drag && settings.get().selectionIcon !== false && onShow(tab);
const inWindow = (tab, rect) => {
  const zoom = tab.wc.getZoomFactor() * tab.scale;
  return Object.fromEntries(Object.entries(rect).map(([key, value]) => [key, value * zoom]));
};

function hideIcon(tab) {
  if (tab) tab.selectionTurn = (tab.selectionTurn ?? 0) + 1;
  if (!icon || (tab && icon.tab !== tab)) return;
  const { view, w, timer } = icon;
  icon = null;
  clearInterval(timer);
  if (!w.gone) w.win.contentView.removeChildView(view);
  view.webContents.close();
}

async function offerIcon(tab) {
  const turn = (tab.selectionTurn = (tab.selectionTurn ?? 0) + 1);
  if (!offersIcon(tab)) return;
  const found = await probe(tab);
  if (turn !== tab.selectionTurn || !offersIcon(tab) || !found?.first || found.editable || !worthTranslating(found.text)) return;
  const at = iconAt({ first: inWindow(tab, found.first), last: inWindow(tab, found.last) }, tab.view.getBounds(), ICON);
  if (!at) return;
  hideIcon();
  const w = homeOf(tab);
  const view = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true } });
  view.setBackgroundColor('#00000000');
  view.setBounds(at);
  w.win.contentView.addChildView(view);
  const seen = JSON.stringify(found);
  const timer = setInterval(async () => {
    const now = await probe(tab);
    if (icon?.view === view && (JSON.stringify(now) !== seen || !offersIcon(tab))) hideIcon(tab);
  }, 300);
  icon = { view, w, tab, timer };
  view.webContents.on('input-event', (_e, input) => {
    if (input.type === 'mouseUp') setImmediate(() => showTranslation(tab, found.text, { x: at.x, y: at.y + at.height + 4, top: at.y }));
  });
  view.webContents.loadFile(join(UI, 'selection.html')).then(() => view.webContents.executeJavaScript(`for (const name of ['aria-label', 'title']) document.querySelector('button').setAttribute(name, ${JSON.stringify(L('Translate'))})`)).catch(() => {});
}

function showTranslation(tab, text, at) {
  hideIcon();
  const w = homeOf(tab);
  if (w.gone || !text.trim()) return;
  focusOn(w.chrome.webContents);
  w.chrome.webContents.send('translate', { text: text.trim(), ...at });
}

async function translateSelection() {
  const tab = tabs.get(W.active);
  if (ISOLATED || !tab || blank(tab)) return;
  const found = await probe(tab);
  if (!found?.text.trim()) return;
  const view = tab.view.getBounds();
  const last = found.last && inWindow(tab, found.last);
  const first = found.first && inWindow(tab, found.first);
  showTranslation(tab, found.text, last ? { x: Math.round(view.x + last.left), y: Math.round(view.y + last.bottom + 8), top: Math.round(view.y + first.top) } : { x: view.x + 20, y: view.y + 20, top: view.y + 20 });
}

function activate(id) {
  const wanted = anyTab(id);
  if (wanted && !isHome(wanted)) {
    const w = homeOf(wanted);
    touch(w);
    within(w, activate, id);
    return raise(w);
  }
  if (asleep.has(id)) return wake(id);
  if (W.single && !W.grid.includes(id)) setGrid(null);
  const last = tabs.get(W.active);
  if (last) last.seen = Date.now();
  if (last && last.id !== id) last.snapped = 0;
  if (last && last.id !== id && !W.grid && settings.get().pauseMedia && !last.owner && !last.floating && !keeps(last)) last.wc.executeJavaScript("document.querySelectorAll('video, audio').forEach((m) => m.pause())").catch(() => {});
  const tab = tabs.get(id);
  if (!tab) return;
  W.active = id;
  if (!tab.owner) W.person = groupOf(tab);
  if (W.grid && !W.grid.includes(id)) swapIn(tab);
  hideIcon();
  if (!W.grid) W.win.contentView.addChildView(tab.view);
  if (W.floating) W.win.contentView.addChildView(W.chrome);
  arrange();
  push();
  fitTest();
}

const blank = (tab) => tab.wc.isDestroyed() || /^(about:blank)?$/.test(tab.wc.getURL());
const place1 = (tab) => {
  const cell = W.grid && !isTest(tab) ? W.cells[tab.id] : null;
  if (!cell && W.grid?.includes(tab.id) && !isWatched(tab)) return Promise.resolve();
  if (tab.owner) return tab.layout(W.area && { ...W.area, y: W.area.y + W.shift }, null, cell && { ...cell, y: cell.y + W.shift });
  const box = cell ?? W.area;
  return tab.layout(box && { ...box, y: box.y + W.shift }, cell ? 1280 : null);
};
const arrange = () => {
  for (const t of tabs.values()) if (t !== homeOf(t).full) within(homeOf(t), place1, t).catch(() => {});
  reveal();
};

const samePerson = (a, b) => !a.owner && !b.owner && !a.temporary && !b.temporary && a.partition === b.partition;
const anyTab = (id) => tabs.get(id) ?? asleep.get(id);
const latest = (list) => list.reduce((best, t) => (!best || (t.seen ?? 0) > (best.seen ?? 0) ? t : best), null);

function swapIn(tab) {
  if (W.gridAll.includes(tab.id)) return setGrid(W.gridAll);
  if (W.gridBy === 'tabs' && blank(tab) && !isWatched(tab)) return setGrid([...W.gridAll, tab.id]);
  if (W.gridBy !== 'profiles' || tab.owner || tab.temporary) return setGrid(null);
  const old = W.gridAll.find((id) => anyTab(id) && samePerson(anyTab(id), tab));
  if (old) W.cells[tab.id] = W.cells[old];
  setGrid(old ? W.gridAll.map((id) => (id === old ? tab.id : id)) : [...W.gridAll, tab.id]);
}

function profileGrid() {
  const list = ordered().filter((t) => !t.owner && !t.temporary && isHome(t));
  const rows = allProfiles().map((p) => ({ p, mine: list.filter((t) => t.partition === p.partition) }));
  const few = rows.filter((r) => r.mine.length).length < 2;
  const ids = rows.filter((r) => r.mine.length || few).map(({ p, mine }) => {
    if (mine.length) return (mine.find((t) => t.id === W.active) ?? latest(mine)).id;
    const tab = newTab({ partition: p.partition, label: p.label, isPrivate: p.isPrivate, background: true });
    tab.filler = true;
    return tab.id;
  });
  setGrid(ids, 'profiles');
}

function fitTest() {
  if (process.env.PAIR_HIDDEN === '1') return;
  const tab = tabs.get(W.active);
  if (!tab || !isTest(tab) || blank(tab) || (W.grid && !W.single)) return;
  const { width = 0, height = 0 } = tab.viewport ?? {};
  const big = width > W.area.width || height > W.area.height;
  if (big === !!W.single) return;
  setGrid(big ? [tab.id] : null, 'tabs', big);
}

function setGrid(ids, by = W.gridBy, single = false) {
  W.single = single;
  W.gridAll = ids?.filter((id) => anyTab(id) && isHome(anyTab(id))) ?? [];
  const was = W.grid;
  const index = W.gridAll.indexOf(W.active);
  W.gridAt = index >= 0 ? Math.floor(index / PER_PAGE) : Math.min(W.gridAt, Math.max(0, Math.ceil(W.gridAll.length / PER_PAGE) - 1));
  W.grid = W.gridAll.length ? W.gridAll.slice(W.gridAt * PER_PAGE, (W.gridAt + 1) * PER_PAGE) : null;
  W.gridBy = W.grid ? by : 'tabs';
  if (!W.grid) W.gridAt = 0;
  if (W.grid && !W.grid.includes(W.active)) W.active = W.grid[0];
  const shown = anyTab(W.active);
  if (was && !W.grid && shown && !shown.owner) W.person = groupOf(shown);
  for (const id of W.grid ?? []) if (asleep.has(id) && (!light() || id === W.active)) wake(id, true);
  for (const id of W.grid ?? []) if (stills.has(id)) W.chrome.webContents.send('thumb', { id, src: stills.get(id) });
  if (was && !W.grid) for (const t of [...tabs.values()]) if (t.filler && blank(t) && isHome(t) && t.id !== W.active) closeTab(t.id, true);
  arrange();
  clearInterval(W.thumbs);
  const w = here();
  if (W.grid) W.thumbs = setInterval(() => within(w, sendThumbs), ISOLATED ? 500 : 1200);
  push();
}
async function picture(t) {
  const shrunk = !MAC && !isTest(t) && W.cells[t.id]?.width < 1280;
  const image = shrunk ? nativeImage.createFromBuffer(Buffer.from((await t.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 90 })).data, 'base64')) : await Promise.race([t.wc.capturePage(), new Promise((_, no) => setTimeout(no, 1500, new Error('no picture')))]);
  const css = image.getSize();
  if (!css.width || !css.height) return null;
  const dense = screen.getDisplayMatching(W.win.getBounds()).scaleFactor;
  const cell = W.cells[t.id] ?? { width: 720, height: 720 };
  const wanted = W.grid?.length === 1 ? Infinity : Math.round(Math.min(cell.width, (cell.height * css.width) / css.height) * dense);
  const source = Math.max(...image.getScaleFactors());
  const raw = nativeImage.createFromBitmap(image.toBitmap({ scaleFactor: source }), { width: Math.round(css.width * source), height: Math.round(css.height * source) });
  const fitted = raw.getSize().width > wanted ? raw.resize({ width: Math.max(wanted, 1), quality: 'best' }) : raw;
  return `data:image/jpeg;base64,${fitted.toJPEG(88).toString('base64')}`;
}
async function sendThumbs() {
  if (W.picturing || !W.win.isVisible() || W.win.isMinimized()) return;
  W.picturing = true;
  try {
    for (const id of W.grid ?? []) {
      const t = tabs.get(id);
      if (t && light() && !isWatched(t) && !blank(t) && !t.wc.isLoading() && t.id !== W.active && W.cells[t.id] && Date.now() - (t.snapped ?? 0) > (stills.has(t.id) ? 15_000 : 1000)) {
        await snap(t);
        reveal();
        push();
      }
      if (!t || !isTest(t) || blank(t)) continue;
      const src = await picture(t).catch(() => null);
      if (src && W.grid) W.chrome.webContents.send('thumb', { id, src });
    }
  } finally {
    W.picturing = false;
  }
}

const copyOf = (tab, extra = {}) => {
  const url = tab.wc.getURL();
  const next = newTab({ partition: tab.partition, label: tab.label, isPrivate: tab.private, temporary: tab.temporary, ...extra });
  next.open(url).catch(() => {});
  return next;
};

const reveal = () => everyWindow().forEach((w) => w.win && !w.win.isDestroyed() && within(w, revealHere));
const revealHere = () => {
  for (const t of tabs.values()) {
    if (!isHome(t)) continue;
    const front = W.grid ? W.grid.includes(t.id) && !!W.cells[t.id] && !isTest(t) && !isStill(t) : t.id === W.active;
    const always = isWatched(t);
    t.view.setVisible(!blank(t) && !t.failed && (front || always));
    const stack = W.win.contentView.children;
    const over = stack.indexOf(t.view) > stack.indexOf(W.chrome);
    if (always && !front && over) W.win.contentView.addChildView(t.view, 0);
    else if (front && !over && !W.floating && t !== W.full) W.win.contentView.addChildView(t.view);
  }
};

function closeTab(id, sleeping = false) {
  if (!sleeping && asleep.has(id)) {
    const w = homeOf(asleep.get(id));
    asleep.delete(id);
    stills.delete(id);
    if (w.gridAll.includes(id)) within(w, () => setGrid(W.gridAll));
    emptied(w);
    saveSession();
    return push();
  }
  const tab = tabs.get(id);
  if (!tab) return;
  if (!isHome(tab)) return within(homeOf(tab), closeTab, id, sleeping);
  if (!sleeping && !tab.owner && !tab.temporary && !blank(tab)) closed.push({ url: tab.wc.getURL(), partition: tab.partition, label: tab.label, window: homeOf(tab).id });
  if (W.full === tab) W.full = null;
  if (offer?.tab === id) offer = null;
  if (W.grid?.includes(id)) {
    const next = W.gridBy === 'profiles' && !sleeping ? latest(ordered().filter((t) => t.id !== id && isHome(t) && samePerson(t, tab))) : null;
    if (next) {
      W.cells[next.id] = W.cells[id];
      if (W.active === id) W.active = next.id;
    }
    if (!sleeping) setGrid(W.gridAll.flatMap((x) => (x === id ? (next ? [next.id] : []) : [x])));
  }
  if (!sleeping) stills.delete(id);
  discard(tab);
  if (W.active === id) {
    W.active = null;
    const next = nextAfter(tab);
    if (next) activate(next.id);
  }
  if (!sleeping && !tab.owner) {
    emptied(here());
    saveSession();
  }
  push();
}

function discard(tab) {
  const { win } = homeOf(tab);
  tabs.delete(tab.id);
  servers.delete(tab.id);
  win.contentView.removeChildView(tab.view);
  tab.close();
}

function nextAfter(gone) {
  const others = [...tabs.values()].filter((t) => t !== gone && isHome(t));
  return (gone.owner ? null : latest(ordered().filter((t) => t !== gone && isHome(t) && !t.owner && groupOf(t) === groupOf(gone)))) ?? others.filter((t) => !t.owner).at(-1) ?? [...asleep.values()].filter((t) => t !== gone && isHome(t)).at(-1) ?? others.at(-1);
}

const emptied = (w) => {
  if (!ISOLATED && !quitting && !w.gone && windows.length > 1 && !userTabs(w).length) removeWindow(w);
};

const onDesk = () => !(MAC && ['1', 'away'].includes(process.env.PAIR_HIDDEN));

function openWindow({ id, bounds, maximized } = {}) {
  const w = newState(id);
  windows.push(w);
  within(w, () => openShell(TITLE, true, bounds && onScreen(bounds)));
  if (maximized && onDesk()) w.win.maximize();
  return w;
}

function handOver(next) {
  const old = main;
  main = next;
  for (const t of tabs.values()) {
    if (!t.owner && !isTest(t)) continue;
    old.win.contentView.removeChildView(t.view);
    next.win.contentView.addChildView(t.view, 0);
    t.home = next;
  }
  arrange();
}

function removeWindow(w) {
  if (drag?.from === w) endDrag();
  if (w === main) handOver(latestWindow(windows.filter((x) => x !== w)));
  w.gone = true;
  windows.splice(windows.indexOf(w), 1);
  clearTimeout(w.timer);
  clearInterval(w.thumbs);
  w.win.destroy();
}

function leaveFullScreen() {
  const tab = W.full;
  W.full = null;
  if (!tab.wasFull) W.win.setFullScreen(false);
  tab.wasFull = true;
  tab.wc.executeJavaScript('document.exitFullscreen?.()').catch(() => {});
}

const movable = (t) => !!t && !ISOLATED && !t.owner && !isTest(t);
const toEnd = (t) => {
  if (!t.pinned) t.pos = Math.max(0, ...ordered().filter((x) => !x.pinned).map(place)) + 1;
};

const groupTabs = (w, id) => {
  const p = allProfiles().find((x) => x.id === id);
  return p ? userTabs(w).filter((t) => !t.temporary && t.partition === p.partition) : [];
};

function moveToWindow(ids, target, before) {
  const list = ids.map(anyTab).filter(movable);
  if (!list.length) return;
  const from = homeOf(list[0]);
  if (from === target) return list.length > 1 || before === undefined ? undefined : moveTab(list[0].id, before);
  let shown;
  within(from, () => {
    const wasFront = list.some((t) => t.id === W.active);
    shown = wasFront ? W.active : (latest(list.filter((t) => tabs.has(t.id))) ?? latest(list)).id;
    if (wasFront) W.active = null;
    if (list.includes(W.full)) leaveFullScreen();
    for (const t of list) t.filler = false;
    if (list.some((t) => W.gridAll.includes(t.id))) setGrid(W.gridAll.filter((x) => !list.some((t) => t.id === x)));
    for (const t of list) {
      t.home = target;
      if (!tabs.has(t.id)) continue;
      from.win.contentView.removeChildView(t.view);
      target.win.contentView.addChildView(t.view, 1);
    }
    if (!wasFront || W.active) return;
    const next = nextAfter(list[0]);
    if (next) activate(next.id);
  });
  touch(target);
  within(target, () => {
    if (W.grid) setGrid(null);
    if (before) moveTab(list[0].id, before);
    else list.forEach(toEnd);
    activate(shown);
    const live = tabs.get(shown);
    if (live) focusOn(live.wc);
  });
  emptied(from);
  raise(target);
  saveSession();
  push();
}

function detach(ids, bounds) {
  const list = ids.map(anyTab).filter(movable);
  if (!list.length || userTabs(homeOf(list[0])).length <= list.length) return;
  const { x, y, width, height } = homeOf(list[0]).win.getNormalBounds();
  moveToWindow(ids, openWindow({ bounds: bounds ?? { x: x + 30, y: y + 30, width, height } }));
}

const recordOf = (t) => {
  if (!tabs.has(t.id)) return { ...t, id: undefined, home: undefined };
  return { title: t.wc.getTitle(), url: t.wc.getURL(), partition: t.partition, label: t.label, isPrivate: t.private, temporary: false, pos: t.pos, keep: t.keep, pinned: t.pinned, icon: t.icon, seen: t.seen, entries: t.wc.navigationHistory.getAllEntries(), index: t.wc.navigationHistory.getActiveIndex() };
};

async function mayCloseWindow(w) {
  if (process.env.PAIR_HIDDEN === '1') return true;
  const pages = await Promise.all(userTabs(w).filter((t) => tabs.has(t.id) && !blank(t)).map((t) => Promise.race([t.wc.executeJavaScript(UNSAVED).catch(() => null), new Promise((r) => setTimeout(r, 2000, null))])));
  if (quitting || w.gone || !pages.some((p) => p?.keep)) return true;
  const { response } = await dialog.showMessageBox(w.win, { type: 'question', message: L('Close this window?'), detail: L('Changes you made on a page in this window may not be saved.'), buttons: [L('Close'), L('Stay')], defaultId: 0, cancelId: 1 });
  return response === 0;
}

async function closeWindow(w) {
  if (w.closing) return;
  w.closing = true;
  try {
    if (!(await mayCloseWindow(w)) || quitting || w.gone) return;
    if (windows.length === 1) return app.quit();
    const list = userTabs(w);
    const saved = list.filter((t) => !t.temporary && (t.url ?? (blank(t) ? '' : t.wc.getURL())));
    if (saved.length) closed.push({ window: w.id, tabs: saved.map(recordOf), active: Math.max(0, saved.findIndex((t) => t.id === w.active)), ...placement(w) });
    for (const t of list) {
      stills.delete(t.id);
      if (offer?.tab === t.id) offer = null;
      if (!asleep.delete(t.id)) discard(tabs.get(t.id));
    }
    removeWindow(w);
    saveSession();
    push();
  } finally {
    w.closing = false;
  }
}

function reopenWindow(last) {
  const w = openWindow({ id: windows.some((x) => x.id === last.window) ? undefined : last.window, bounds: last.bounds, maximized: last.maximized });
  const ids = last.tabs.map((t) => {
    const id = `t${++seq}`;
    asleep.set(id, { ...t, id, home: w });
    return id;
  });
  within(w, () => activate(ids[last.active] ?? ids[0]));
  for (const id of ids) if (asleep.has(id) && keeps(asleep.get(id))) wake(id, true);
  raise(w);
  saveSession();
  push();
}

const titleOf = (w) => {
  const t = anyTab(w.active);
  return (t?.title ?? t?.wc.getTitle()) || L('New tab');
};

let drag = null;
let ghost = null;

function showGhost(title) {
  const win = new BaseWindow({ width: 220, height: 34, frame: false, hasShadow: false, show: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, resizable: false });
  if (QUIET) silence(win);
  win.setIgnoreMouseEvents(true);
  const view = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true } });
  win.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, width: 220, height: 34 });
  view.webContents.loadFile(join(UI, 'ghost.html')).then(() => view.webContents.executeJavaScript(`document.querySelector('span').textContent = ${JSON.stringify(title)}`)).catch(() => {});
  ghost = { win, view };
}

function followGhost(point) {
  ghost.win.setPosition(point.x + 14, point.y + 14);
  if (onDesk() && !ghost.win.isVisible()) ghost.win.showInactive();
}

function hideGhost() {
  if (!ghost) return;
  ghost.view.webContents.close();
  ghost.win.destroy();
  ghost = null;
}

const dropTarget = (point) => {
  const found = targetAt(point, windows.filter((w) => !(drag.alone && w === drag.from)).map((w) => ({ window: w, used: w.used, minimized: w.win.isMinimized(), bounds: w.win.getBounds(), content: w.win.getContentBounds() })))?.window;
  return found === drag.from ? null : (found ?? null);
};

const markAt = (w, point) => {
  const t = anyTab(drag.ids[0]);
  const group = drag.group ?? (!t || t.temporary ? 'temporary' : (allProfiles().find((p) => p.partition === t.partition)?.id ?? null));
  const x = drag.group ? Number.MAX_SAFE_INTEGER : point.x - w.win.getContentBounds().x;
  return w.chrome.webContents.executeJavaScript(`window.dropMark(${x}, ${JSON.stringify(group)})`).catch(() => null);
};
const unmark = (w) => w && !w.gone && w.chrome.webContents.executeJavaScript('window.dropMark(null)').catch(() => {});

function endDrag() {
  if (!drag) return;
  unmark(drag.over);
  hideGhost();
  drag = null;
}

const dragging = {
  start: ({ id, group }) => {
    endDrag();
    const from = group ? here() : anyTab(id) && homeOf(anyTab(id));
    const list = from ? (group ? groupTabs(from, group) : [anyTab(id)]).filter(movable) : [];
    if (!list.length || WAYLAND) return;
    const point = screen.getCursorScreenPoint();
    const at = from.win.getBounds();
    drag = { ids: list.map((t) => t.id), group, from, alone: userTabs(from).length === list.length, at, maximized: from.win.isMaximized(), grab: { x: point.x - at.x, y: point.y - at.y }, over: null };
    if (!drag.alone) showGhost(group ? (list.length === 1 ? L`${labelOf(list[0])}, 1 tab` : L`${labelOf(list[0])}, ${list.length} tabs`) : (list[0].title ?? list[0].wc.getTitle()) || L('New tab'));
  },
  move: () => {
    if (!drag || drag.from.gone) return;
    const point = screen.getCursorScreenPoint();
    const { win } = drag.from;
    if (ghost) followGhost(point);
    else if (!win.isFullScreen()) {
      if (win.isMaximized()) {
        win.unmaximize();
        drag.grab.x = Math.round(win.getBounds().width / 3);
      }
      win.setPosition(point.x - drag.grab.x, point.y - drag.grab.y);
    }
    const over = dropTarget(point);
    if (over !== drag.over) unmark(drag.over);
    drag.over = over;
    if (over) markAt(over, point);
  },
  drop: async () => {
    const d = drag;
    if (!d || d.from.gone || !d.ids.some(anyTab)) return endDrag();
    const point = screen.getCursorScreenPoint();
    const target = dropTarget(point);
    const before = target && (await markAt(target, point));
    if (drag !== d) return;
    d.over = target ?? d.over;
    endDrag();
    if (target) return moveToWindow(d.ids, target, before ?? null);
    if (d.alone) return saveSession();
    const size = d.from.win.getNormalBounds();
    detach(d.ids, placeAt(point, { x: MAC ? 110 : 40, y: 22 }, size, screen.getAllDisplays().map((x) => x.workArea)));
  },
  cancel: () => {
    if (drag?.alone && !drag.from.gone && !drag.from.win.isFullScreen()) {
      drag.from.win.setBounds(drag.at);
      if (drag.maximized) drag.from.win.maximize();
    }
    endDrag();
  }
};

const openPanel = (name) => {
  focusOn(W.chrome.webContents);
  W.chrome.webContents.send('panel', name);
};
const focusAddress = (text = null) => {
  focusOn(W.chrome.webContents);
  W.chrome.webContents.send('focus-url', text);
};

function reopen() {
  const last = closed.pop();
  if (!last) return;
  if (last.tabs) return reopenWindow(last);
  newTab({ partition: last.partition, label: last.label, home: windows.find((w) => w.id === last.window) ?? here() }).open(last.url).catch(() => {});
}

const makeDefault = () => ['http', 'https'].forEach((p) => app.setAsDefaultProtocolClient(p));

function shortcut(input) {
  const key = input.key.toLowerCase();
  const tab = tabs.get(W.active);
  if (key === 't' && input.shift) reopen(); else if (key === 't') commands.new();
  else if (/^[1-9]$/.test(key)) activate((key === '9' ? visible().at(-1) : visible()[key - 1])?.id);
  else if (key === '[') tab?.wc.navigationHistory.goBack();
  else if (key === ']') tab?.wc.navigationHistory.goForward();
  else if (key === '0') tab?.wc.setZoomLevel(0);
  else if (key === '=' || key === '+') tab?.wc.setZoomLevel(Math.min(tab.wc.getZoomLevel() + 0.5, 5));
  else if (key === '-') tab?.wc.setZoomLevel(Math.max(tab.wc.getZoomLevel() - 0.5, -4));
  else if (key === 'd') commands.bookmark();
  else if (key === 'b' && input.shift) commands.setting({ name: 'shelf', value: settings.get().shelf === false });
  else if (key === 'g' && input.shift) commands.grid();
  else if (key === 'p' && input.shift) focusAddress('>');
  else if (key === (MAC ? 'y' : 'h') || (key === 'h' && input.shift)) openPanel('history');
  else if (key === 'j') openPanel('downloads');
  else if (key === ',') openPanel('settings');
  else if (key === 's' && input.shift) openPanel('sketch');
  else if (key === 'n' && input.shift) commands.privateTab();
  else if (key === 'f') {
    focusOn(W.chrome.webContents);
    W.chrome.webContents.send('find');
  }
  else if (key === 'w') commands.close({ id: W.active });
  else if (key === 'r') commands.reload();
  else if (key === 'l') {
    focusAddress();
  } else if (key === 'e' && input.shift) pick();
  else if (key === 'i' && (MAC ? input.alt : input.shift)) tab?.wc.toggleDevTools();
  else return false;
  return true;
}

const isShortcut = (input) => input.type === 'keyDown' && (MAC ? input.meta : input.control && !input.meta && !input.alt) && shortcut(input);

function pick() {
  const tab = tabs.get(W.active);
  if (!tab || tab.wc.isDestroyed()) return;
  tab.picking = !tab.picking;
  focusOn(tab.wc);
  tab.watch(true).then(() => tab.call('pick', tab.picking)).catch((e) => tab.addError('app', e.message));
  push();
}

async function readProgress() {
  try {
    const next = await config.progress(progress);
    if (!next || next === progress) return;
    progress = next;
    push();
  } catch (e) {
    console.error('config.progress failed:', e.message);
  }
}

async function refreshServers() {
  for (const t of [...tabs.values()]) {
    const info = t.wc.isDestroyed() ? null : await devServer(t.wc.getURL());
    if (!tabs.has(t.id)) continue;
    servers.set(t.id, info);
    if (!t.owner) t.watch(isDev(t)).catch(() => {});
  }
  local = await localServers();
  push();
}

const colorOf = (t) => (t.temporary ? '#5f6b7a' : (profileOf(t.partition)?.color ?? null));
const labelOf = (t) => (t.owner || t.temporary ? t.label : (profileOf(t.partition)?.label ?? t.label));
const groupOf = (t) => (t.temporary ? 'temporary' : t.partition);
function visible(onlyPerson = false) {
  const all = ordered().filter(isHome);
  if (W.grid && W.gridBy === 'profiles' && !onlyPerson) return all;
  const shown = new Set([W.person, ...(W.grid && !onlyPerson ? W.gridAll.map(anyTab).filter((t) => t && !t.owner).map(groupOf) : [])]);
  return W.person ? all.filter((t) => isWatched(t) || shown.has(groupOf(t))) : all;
}

function push() {
  for (const w of everyWindow()) within(w, pushHere);
}
function pushHere() {
  if (W.timer) return;
  W.timer = setTimeout(() => {
    W.timer = null;
    keepPicks();
    if (!W.chrome?.webContents || W.chrome.webContents.isDestroyed() || (process.env.PAIR_HIDDEN === '1' && testTabs.size)) return;
    const tab = tabs.get(W.active);
    W.chrome.webContents.send(
      'state',
      redact({
        active: W.active,
        dev: !!tab && !blank(tab) && (isDev(tab) || picks.some((p) => p.tab === tab.id && p.state !== 'received')),
        canBack: !!tab && tab.wc.navigationHistory.canGoBack(),
        canForward: !!tab && tab.wc.navigationHistory.canGoForward(),
        failed: tab?.failed ?? null,
        grid: W.grid,
        gridBy: W.gridBy,
        single: !!W.single,
        pages: W.grid ? Math.ceil(W.gridAll.length / PER_PAGE) : 0,
        page: W.gridAt,
        light: light(),
        side: settings.get().side !== false,
        pins: settings.get().pins ?? [],
        offer: offer?.tab === W.active ? { user: offer.user, host: offer.host, update: offer.update } : null,
        speed: tab?.speed ?? null,
        floating: !!tab?.floating,
        environments: environments(),
        canSignIn: !!config.login || Object.values(config.projects ?? {}).some((p) => p.login),
        connected: !!settings.get().connected,
        update: updater.state(),
        agents: [...new Set([...live.values()].map((a) => a.name))],
        sessions: [...live].map(([id, a]) => ({ id, ...a, tabs: [...tabs.values()].filter((t) => t.owner === id).length })),
        engine: engine(),
        engines: Object.entries(ENGINES).map(([id, [name]]) => ({ id, name })),
        shelf: settings.get().shelf === false ? [] : listBookmarks().reverse().slice(0, 40),
        starred: !!tab && isBookmarked(tab.wc.getURL()),
        bookmarks: listBookmarks().slice(-12),
        recent: recent(),
        self: W.id,
        windows: ISOLATED ? [] : windows.filter((w) => w !== here()).map((w) => ({ id: w.id, title: titleOf(w) })),
        alone: userTabs(here()).length === 1,
        detachable: !ISOLATED && userTabs(here()).length > 1,
        tearable: !ISOLATED && !WAYLAND,
        movable: !ISOLATED,
        tabs: visible().map((t) => asleep.has(t.id) ? { id: t.id, title: t.title, url: t.url, label: labelOf(t), profile: t.temporary ? null : profileOf(t.partition)?.id, pinned: !!t.pinned, icon: t.icon, color: colorOf(t), keep: keeps(t), asleep: true } : ({
          id: t.id,
          title: t.wc.getTitle(),
          url: t.failed?.url ?? t.wc.getURL().replace(/^about:blank$/, ''),
          label: labelOf(t),
          profile: t.owner || t.temporary ? null : profileOf(t.partition)?.id,
          pinned: !!t.pinned,
          color: colorOf(t),
          group: t.owner,
          failed: !!t.failed,
          size: W.grid ? (t.viewport?.width ?? null) : null,
          tall: W.grid && isTest(t) ? (t.viewport?.height ?? null) : null,
          live: isTest(t),
          still: isStill(t),
          keep: keeps(t),
          agent: t.owner && (live.get(t.owner)?.title || t.agentName || 'Agent'),
          errors: t.errors.length,
          loading: t.wc.isLoading(),
          icon: t.icon ?? null,
          sound: t.wc.isAudioMuted() ? 'muted' : t.wc.isCurrentlyAudible() ? 'on' : null,
          server: servers.get(t.id) ?? null
        })),
        viewport: tab?.viewport ?? null,
        picking: !!tab?.picking,
        recording: tab?.steps?.length ?? null,
        ads: ads.on,
        errors: tab?.errors.slice(-80).reverse() ?? [],
        requests:
          tab?.requests
            .slice(-80)
            .reverse()
            .map((r) => ({ seq: r.seq, ...(r.gql?.length ? { op: r.gql.map((g) => g.op).join(', '), variables: r.gql.map((g) => g.variables) } : { op: `${r.method} ${pathOf(r.url)}`, method: r.method, path: pathOf(r.url), url: r.url, variables: r.post ? [r.post.slice(0, 4000)] : [] }), status: r.failed ?? r.status, ms: r.ms, errors: r.errors, body: r.body?.slice(0, 4000) })) ?? [],
        mocks: tab?.mocks ?? [],
        picks: picks.slice().reverse(),
        progress,
        canLoadTests: !!config.progress && !readsFolders(),
        local,
        profiles: allProfiles().map(({ id, label, color, isPrivate, fixed, partition }) => {
          const count = userTabs(here()).filter((t) => !t.temporary && t.partition === partition).length;
          return { id, label, color, isPrivate, fixed, start: id === startProfile().id, tabs: count, alone: count > 0 && count === userTabs(here()).length, account: accountOf(partition) };
        }),
        colors: COLORS,
        profile: tab && !tab.owner ? (tab.temporary ? 'temporary' : (allProfiles().find((p) => p.partition === tab.partition)?.id ?? null)) : null
      })
    );
  }, 120);
}

function pickText(p) {
  const components = (p.chain ?? [])
    .filter((c) => /^[A-Z]/.test(c.name))
    .slice(0, 5)
    .map((c) => `${c.name}${c.at ? ` (${c.at})` : ''}`)
    .join(' < ');
  return [
    p.note,
    `Page: ${p.url}`,
    p.source && `Code: ${p.root}/${p.source}${p.branch ? ` (branch ${p.branch})` : ''}`,
    components && `Component: ${components}`,
    p.element && `Element: ${p.element}`,
    p.text && `Text: ${p.text}`,
    p.errors?.join('\n'),
    p.steps && `Steps:\n${p.steps.map((s) => JSON.stringify(s)).join('\n')}`,
    p.shot && `Screenshot: ${p.shot}`
  ]
    .filter(Boolean)
    .join('\n');
}

const ASK = 'Look at what I just sent from Pair Browser (get_selection) and do it.';

const commands = {
  area: (a) => {
    W.area = { x: Math.round(a.x), y: Math.round(a.y), width: Math.round(a.width), height: Math.round(a.height) };
    W.cells = a.cells ?? {};
    arrange();
    fitTest();
  },
  ready: () => {
    push();
    refreshServers();
  },
  new: ({ profile } = {}) => {
    const p = allProfiles().find((x) => (profile ? x.id === profile : x.partition === W.person)) ?? startProfile();
    const tab = newTab({ partition: p.partition, label: p.label, isPrivate: p.isPrivate });
    if (p.url && profile) tab.open(p.url).catch((e) => tab.addError('app', e.message));
    else focusAddress(W.grid ? 'cell' : null);
  },
  pin: ({ id = W.active } = {}) => {
    const t = tabs.get(id) ?? asleep.get(id);
    if (!t || t.owner) return;
    t.pinned = !t.pinned;
    saveSession();
    push();
  },
  tabMenu: ({ id }) => {
    const t = tabs.get(id) ?? asleep.get(id);
    if (!t) return;
    const live = tabs.get(id);
    const list = visible().filter((x) => !x.owner);
    const after = list.slice(list.indexOf(t) + 1).filter((x) => !x.pinned);
    const others = list.filter((x) => x !== t && !x.pinned);
    const shut = (all) => () => all.forEach((x) => closeTab(x.id));
    Menu.buildFromTemplate([
      ...(t.owner ? [] : [{ label: t.pinned ? L('Unpin Tab') : L('Pin Tab'), click: () => commands.pin({ id }) }]),
      ...(t.owner ? [] : [{ label: L('Keep Running in the Background'), type: 'checkbox', checked: !!t.keep, click: () => commands.keep({ id }) }, { label: L`Keep All Tabs of ${labelOf(t)} Running`, type: 'checkbox', checked: (settings.get().keep ?? []).includes(t.partition), click: () => commands.keep({ id, profile: true }) }]),
      { label: L('Duplicate'), enabled: !!live && !t.owner && !blank(live), click: () => copyOf(live) },
      { label: W.grid?.includes(id) ? L('Remove From Grid') : L('Add to Grid'), click: () => commands.gridToggle({ id }) },
      ...(!movable(t) ? [] : [{ label: L('Move to New Window'), enabled: userTabs(homeOf(t)).length > 1, click: () => commands.moveTo({ id }) }, ...windows.filter((w) => w !== homeOf(t)).map((w) => ({ label: L`Move to Window: ${titleOf(w).slice(0, 60).replaceAll('&', '&&')}`, click: () => commands.moveTo({ id, window: w.id }) }))]),
      ...(live ? [{ label: live.wc.isAudioMuted() ? L('Unmute Tab') : L('Mute Tab'), click: () => commands.mute({ id }) }] : []),
      { type: 'separator' },
      { label: L('Close Tab'), click: () => commands.close({ id }) },
      ...(t.owner ? [] : [{ label: L('Close Other Tabs'), enabled: others.length > 0, click: shut(others) }, { label: L('Close Tabs to the Right'), enabled: after.length > 0, click: shut(after) }])
    ].map(({ click, ...item }) => ({ ...item, ...(click && { click: AsyncLocalStorage.bind(click) }) }))).popup({ window: W.win });
  },
  sets: () => listSets().map((s) => ({ label: s.label, n: s.tabs.length, titles: s.tabs.map((t) => t.title || t.url) })),
  saveSet: ({ label }) =>
    saveSet(label, visible().filter((t) => !t.owner && !t.temporary && (t.url ?? t.wc.getURL()).startsWith('http')).map((t) => ({ title: withoutText(withoutSecrets(t.title ?? t.wc.getTitle())), url: withoutText(withoutSecrets(t.url ?? t.wc.getURL())), partition: t.partition, label: t.label, isPrivate: t.isPrivate ?? t.private, icon: (t.icon ?? '').length < 12_000 ? t.icon : null }))),
  dropSet: ({ label }) => dropSet(label),
  openSet: ({ label }) => {
    const known = new Set([USER, ...allProfiles().map((p) => p.partition)]);
    const ids = (listSets().find((s) => s.label === label)?.tabs ?? []).map((t) => {
      const id = `t${++seq}`;
      asleep.set(id, { ...t, id, home: here(), ...(known.has(t.partition) || t.partition.startsWith('persist:me-') ? {} : { partition: USER, label: 'Default', isPrivate: false }) });
      return id;
    });
    if (ids.length) activate(ids[0]);
    saveSession();
    push();
  },
  reader: async () => {
    const tab = tabs.get(W.active);
    if (!tab || blank(tab) || tab.owner) return;
    const r = await tab.wc.executeJavaScript(READER, true).catch(() => 'none');
    return r === 'none' ? { error: L('No article found on this page.') } : {};
  },
  translate: () => {
    const tab = tabs.get(W.active);
    if (!tab || blank(tab) || tab.owner) return;
    if (tab.private || isDev(tab)) return { error: L('Only public pages can be translated.') };
    newTab({ partition: tab.partition, label: tab.label }).open(`https://translate.google.com/translate?sl=auto&tl=${app.getLocale().split('-')[0]}&u=${encodeURIComponent(withoutSecrets(tab.wc.getURL()))}`).catch(() => {});
  },
  selection: async () => {
    const tab = tabs.get(W.active);
    return !ISOLATED && !!tab && !blank(tab) && !!(await probe(tab))?.text.trim();
  },
  translateSelection,
  translateText: ({ text }) => translate(String(text), globalThis.pairLang, (url, options) => net.fetch(url, options)),
  translateOpen: ({ text, target }) => {
    const tab = tabs.get(W.active);
    newTab(tab && !tab.owner ? { partition: tab.partition, label: tab.label, isPrivate: tab.private, temporary: tab.temporary } : {}).open(translatePage(String(text), target === 'en' ? 'en' : 'vi')).catch(() => {});
  },
  storage: () => {
    const tab = tabs.get(W.active);
    return tab && !blank(tab) && !tab.owner ? readStorage(tab).catch(() => []) : [];
  },
  setStorage: (x) => writeStorage(tabs.get(W.active), x),
  dropStorage: (x) => dropStorage(tabs.get(W.active), x),
  privateTab: () => {
    newTab({ partition: `temporary-${++seq}`, label: L('Private'), temporary: true });
    focusAddress();
  },
  openAs: ({ profile }) => {
    const tab = tabs.get(W.active);
    const p = allProfiles().find((x) => x.id === profile);
    if (tab && p && !blank(tab)) copyOf(tab, { partition: p.partition, label: p.label, isPrivate: p.isPrivate, temporary: false });
  },
  openOn: ({ url }) => {
    const tab = tabs.get(W.active);
    if (!tab || blank(tab)) return;
    const now = new URL(tab.wc.getURL());
    const next = new URL(now.pathname + now.search + now.hash, url).href;
    if (isBlocked(next)) return { error: L('This host is blocked in config.mjs.') };
    newTab({ partition: tab.partition, label: tab.label, isPrivate: tab.private, temporary: tab.temporary }).open(next).catch(() => {});
  },
  saveProfile: (p) => {
    const r = saveProfile(p);
    if (r.error) return r;
    if (p.start) startWith(r.id);
    const { partition, isPrivate } = allProfiles().find((x) => x.id === r.id);
    for (const t of tabs.values()) if (!t.owner && t.partition === partition) t.private = !!isPrivate;
    for (const t of asleep.values()) if (t.partition === partition) t.isPrivate = !!isPrivate;
    saveSession();
    push();
    return r;
  },
  showProfile: ({ id }) => {
    const p = allProfiles().find((x) => x.id === id);
    const last = p && latest(ordered().filter((t) => !t.owner && !t.temporary && isHome(t) && t.partition === p.partition));
    if (last) activate(last.id);
  },
  switchProfile: ({ id }) => {
    const p = allProfiles().find((x) => x.id === id);
    if (!p) return;
    const mine = ordered().filter((t) => !t.owner && !t.temporary && isHome(t) && t.partition === p.partition);
    if (W.grid && W.gridBy === 'profiles' && mine.length) return activate((mine.find((t) => W.grid.includes(t.id)) ?? latest(mine)).id);
    if (W.grid) setGrid(null);
    const empty = mine.find((t) => tabs.has(t.id) && blank(t));
    if (!empty) return commands.new({ profile: id });
    activate(empty.id);
    focusAddress();
  },
  accounts: async () => {
    await Promise.allSettled(allProfiles().map((p) => refreshAccount(p.partition)));
    push();
  },
  googleAccount: ({ id }) => {
    const p = allProfiles().find((x) => x.id === id);
    if (!p) return;
    const url = accountOf(p.partition) ? 'https://myaccount.google.com/' : 'https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmyaccount.google.com%2F';
    newTab({ partition: p.partition, label: p.label, isPrivate: p.isPrivate }).open(url).catch(() => {});
  },
  signOutProfile: async ({ id }) => {
    const p = allProfiles().find((x) => x.id === id);
    if (!p) return;
    const { response } = await dialog.showMessageBox(W.win, { type: 'question', message: L`Sign ${p.label} out of every site?`, detail: L('Cookies and site data of this profile are erased and its tabs reload. Bookmarks, history and saved passwords are kept.'), buttons: [L('Sign Out Everywhere'), L('Cancel')], defaultId: 1, cancelId: 1 });
    if (response) return { kept: true };
    const s = session.fromPartition(p.partition);
    await s.clearStorageData();
    await refreshAccount(p.partition);
    for (const t of tabs.values()) if (!t.owner && t.partition === p.partition && !blank(t)) t.wc.reload();
    push();
    return {};
  },
  dropProfile: async ({ id }) => {
    const p = allProfiles().find((x) => x.id === id && !x.fixed && x.id !== 'default');
    if (!p) return;
    const { response } = await dialog.showMessageBox(W.win, { type: 'question', message: L`Delete the profile ${p.label}?`, detail: L('Its tabs close and its sign-ins are erased. Saved passwords and bookmarks are kept.'), buttons: [L('Delete Profile'), L('Cancel')], defaultId: 1, cancelId: 1 });
    if (response) return;
    for (const t of ordered()) if (t.partition === p.partition) closeTab(t.id);
    for (let i = closed.length; i--; ) {
      const entry = closed[i];
      if (entry.tabs) {
        const kept = entry.tabs.filter((t) => t.partition !== p.partition);
        entry.active = Math.max(0, kept.indexOf(entry.tabs[entry.active]));
        entry.tabs = kept;
      }
      if (entry.tabs ? !entry.tabs.length : entry.partition === p.partition) closed.splice(i, 1);
    }
    await session.fromPartition(p.partition).clearData();
    dropProfile(id);
    push();
  },
  saveEnvironment: (e) => {
    const r = saveEnvironment(e);
    push();
    return r;
  },
  dropEnvironment: ({ url }) => {
    dropEnvironment(url);
    push();
  },
  grid: ({ ids, by } = {}) => {
    if (ids) return setGrid(ids, 'tabs');
    if (W.grid && !by && !W.single) {
      setGrid(null);
      return fitTest();
    }
    if (by) settings.set({ ...settings.get(), gridBy: by === 'profiles' ? 'profiles' : 'tabs' });
    if (settings.get().gridBy === 'profiles' && allProfiles().length > 1) return profileGrid();
    const all = visible(true).filter((t) => asleep.has(t.id) || !blank(t));
    if (!all.length) return notify(L('Open a page first'));
    setGrid(all.map((t) => t.id), 'tabs');
  },
  gridPage: ({ at }) => {
    if (!W.grid || !(at >= 0) || at * PER_PAGE >= W.gridAll.length) return;
    activate(W.gridAll[at * PER_PAGE]);
  },
  light: ({ on } = {}) => {
    settings.set({ ...settings.get(), light: on ?? !light() });
    if (W.grid) setGrid(W.gridAll);
    push();
  },
  keep: ({ id = W.active, profile } = {}) => {
    const t = anyTab(id);
    if (!t || t.owner) return;
    if (profile) {
      const now = settings.get().keep ?? [];
      settings.set({ ...settings.get(), keep: now.includes(t.partition) ? now.filter((p) => p !== t.partition) : [...now, t.partition] });
    } else t.keep = !t.keep;
    for (const x of [...asleep.values()]) if (keeps(x)) wake(x.id, true);
    saveSession();
    push();
  },
  gridToggle: ({ id }) => W.grid && W.gridBy === 'profiles' && !W.grid.includes(id) ? activate(id) : setGrid(W.grid ? (W.gridAll.includes(id) ? W.gridAll.filter((x) => x !== id) : [...W.gridAll, id]) : [...new Set([W.active, id])]),
  sizes: () => {
    const tab = tabs.get(W.active);
    if (!tab || blank(tab) || tab.owner) return;
    const made = [{ width: 1440 }, { width: 768, height: 1024, mobile: true }, { width: 390, height: 844, mobile: true }].map((v) => {
      const t = copyOf(tab, { background: true });
      t.viewport = v;
      return t.id;
    });
    setGrid(made, 'tabs');
  },
  speed: ({ speed }) => tabs.get(W.active)?.setSpeed(speed).then(push),
  curl: async ({ seq: at }) => {
    const tab = tabs.get(W.active);
    const q = tab?.requests.find((x) => x.seq === at);
    if (!q?.headers) return false;
    const cookies = await tab.wc.session.cookies.get({ url: q.url });
    const sh = (x) => `'${String(x).replaceAll("'", "'\\''")}'`;
    const headers = Object.entries({ ...q.headers, ...(cookies.length && { cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; ') }) }).filter(([k]) => !k.startsWith(':'));
    clipboard.writeText(['curl', sh(q.url), '-X', q.method, ...headers.flatMap(([k, v]) => ['-H', sh(`${k}: ${v}`)]), ...(q.post ? ['--data-raw', sh(q.post)] : [])].join(' '));
    return true;
  },
  signInAs: async ({ account }) => {
    const here = tabs.get(W.active);
    const base = here && isDev(here) && !blank(here) ? new URL(here.wc.getURL()).origin : config.defaultBase;
    const project = projectOf(base);
    if (!project.login || !base) return { error: L('config.mjs has no login function.') };
    if (!goodAccount(account.trim())) return { error: L('That is not an account name.') };
    const partition = `persist:me-${account.trim().toLowerCase()}@@${new URL(base).host}`;
    const tab = newTab({ partition, label: account.trim() });
    try {
      await signIn(tab, { partition, account: account.trim(), base, project, path: here && !blank(here) ? new URL(here.wc.getURL()).pathname : '/' });
    } catch (e) {
      return { error: e.message };
    }
  },
  answerOffer: ({ choice }) => {
    if (offer) vault.answer(offer.wc, choice);
    offer = null;
    push();
  },
  logins: () => vault.list(),
  copyLogin: (l) => vault.copy(l).catch(() => false),
  dropLogin: (l) => vault.remove(l),
  importLogins: () => vault.importCsv(W.win).then((n) => ({ n }), (e) => ({ error: e.message })),
  openAnyway: () => {
    const tab = tabs.get(W.active);
    if (tab?.failed?.reason !== 'DANGEROUS') return;
    guard.allow(tab.failed.url);
    tab.open(tab.failed.url).catch(() => {});
  },
  drop: ({ height }) => {
    const next = Math.max(0, Math.min(2000, Math.round(height)));
    if (next === W.shift) return;
    W.shift = next;
    arrange();
  },
  float: ({ on }) => {
    if (W.floating === !!on) return;
    W.floating = !!on;
    hideIcon();
    if (W.floating) W.win.contentView.addChildView(W.chrome);
    else {
      W.win.contentView.addChildView(W.chrome, 0);
      reveal();
    }
  },
  activate: ({ id }) => activate(id),
  close: ({ id }) => {
    const t = anyTab(id);
    const p = t && !t.owner && !t.temporary && !W.grid && profileOf(t.partition);
    if (t && !isHome(t)) return within(homeOf(t), commands.close, { id });
    const rest = userTabs(here()).filter((x) => x.id !== id);
    const last = p && (rest.length || windows.length === 1) && groupOf(t) === W.person && !rest.some((x) => groupOf(x) === W.person);
    if (last && !(tabs.has(id) && blank(t))) newTab({ partition: p.partition, label: p.label, isPrivate: p.isPrivate });
    closeTab(id);
  },
  go: (to) => {
    let u = addressOf(to).trim();
    if (/^\d{4,5}(\/|$)/.test(u)) u = `http://localhost:${u}`;
    else if (/^(localhost|127\.)/.test(u)) u = `http://${u}`;
    else if (!/^https?:\/\//.test(u)) u = /^[^\s/]+\.[a-z]{2,}(\/|$|:)/i.test(u) ? `https://${u}` : searchUrl(u, engine());
    if (isBlocked(u)) return { error: L('This host is blocked in config.mjs.') };
    const tab = tabs.get(W.active) ?? startTab();
    tab.open(u).then(refreshServers).catch((e) => tab.addError('app', e.message));
  },
  move: ({ id, before }) => moveTab(id, before),
  moveTo: ({ id = W.active, window } = {}) => {
    if (!window) return detach([id]);
    const target = windows.find((w) => w.id === window);
    if (target) moveToWindow([id], target);
  },
  moveGroup: ({ id, window } = {}) => {
    const ids = groupTabs(here(), id).map((t) => t.id);
    if (!window) return detach(ids);
    const target = windows.find((w) => w.id === window);
    if (target) moveToWindow(ids, target);
  },
  groupMenu: ({ id }) => {
    const list = groupTabs(here(), id).filter(movable);
    if (!list.length) return;
    Menu.buildFromTemplate(
      [
        { label: L('Move Group to New Window'), enabled: userTabs(here()).length > list.length, click: () => commands.moveGroup({ id }) },
        ...windows.filter((w) => w !== here()).map((w) => ({ label: L`Move Group to Window: ${titleOf(w).slice(0, 60).replaceAll('&', '&&')}`, click: () => commands.moveGroup({ id, window: w.id }) }))
      ].map(({ click, ...item }) => ({ ...item, click: AsyncLocalStorage.bind(click) }))
    ).popup({ window: W.win });
  },
  drag: ({ phase, id, group }) => (Object.hasOwn(dragging, phase) ? dragging[phase]({ id, group }) : undefined),
  mute: ({ id }) => {
    const wc = tabs.get(id)?.wc;
    wc?.setAudioMuted(!wc.isAudioMuted());
    push();
  },
  suggest: ({ text }) => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    const open = ordered().filter((t) => t.id !== W.active).map((t) => ({ tab: t.id, url: t.url ?? t.wc.getURL(), title: t.title ?? t.wc.getTitle(), label: labelOf(t) }));
    const live = open.filter((t) => t.url && words.length && words.every((w) => `${t.title} ${t.url}`.toLowerCase().includes(w))).slice(0, 4);
    return [...live, ...suggest(text).filter((x) => !live.some((t) => t.url === x.url)).slice(0, 6)];
  },
  assist: ({ text }) => ({ sites: siteSearch(text), sum: calc(text) }),
  copyText: ({ text }) => clipboard.writeText(String(text).slice(0, 10_000)),
  engine: ({ id }) => {
    if (!Object.hasOwn(ENGINES, id)) return;
    settings.set({ ...settings.get(), engine: id });
    push();
  },
  copyClean: () => {
    const tab = tabs.get(W.active);
    if (!tab || blank(tab)) return;
    clipboard.writeText(cleanUrl(tab.wc.getURL()));
    notify(L('Copied the link without tracking'));
  },
  tidy: () => {
    const seen = new Map();
    const list = ordered().filter((t) => !t.owner && isHome(t) && (t.url ?? t.wc.getURL()).startsWith('http'));
    const extra = [];
    for (const t of list.sort((a, b) => (b.id === W.active) - (a.id === W.active) || !!b.pinned - !!a.pinned)) {
      const key = `${t.partition} ${t.url ?? t.wc.getURL()}`;
      if (!seen.has(key)) seen.set(key, t);
      else if (!t.pinned && !t.busy) extra.push(t.id);
    }
    extra.forEach((id) => closeTab(id));
    notify(extra.length ? L`Closed ${extra.length} duplicate ${extra.length === 1 ? 'tab' : 'tabs'}` : L('No duplicate tabs'));
  },
  playback: async ({ rate }) => {
    const tab = tabs.get(W.active);
    if (!tab || blank(tab) || ![1, 1.25, 1.5, 1.75, 2].includes(rate)) return;
    const n = await tab.wc.executeJavaScript(`[...document.querySelectorAll('video, audio')].map((v) => (v.playbackRate = ${rate})).length`, true).catch(() => 0);
    notify(n ? L`Playing at ${rate}×` : L('There is no video on this page'));
  },
  pdf: async () => {
    const tab = tabs.get(W.active);
    if (!tab || blank(tab)) return;
    try {
      const name = (tab.wc.getTitle() || 'page').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').trim().slice(0, 80) || 'page';
      mkdirSync(DOWNLOADS, { recursive: true });
      let path = join(DOWNLOADS, `${name}.pdf`);
      for (let i = 2; existsSync(path); i++) path = join(DOWNLOADS, `${name} ${i}.pdf`);
      writeFileSync(path, await tab.wc.printToPDF({ printBackground: true, preferCSSPageSize: true }));
      notify(L('Saved as PDF'), path);
    } catch (e) {
      notify(L`The PDF was not saved: ${e.message}`);
    }
  },
  sync: () => sync.view(),
  syncChoose: () => sync.choose(W.win).then(() => sync.view(), (e) => ({ ...sync.view(), error: e.message })),
  syncNow: () => sync.run().then(() => sync.view()),
  syncStop: () => (sync.stop(), sync.view()),
  bookmark: () => {
    const tab = tabs.get(W.active);
    if (tab) toggleBookmark(tab.wc.getURL(), tab.wc.getTitle());
    push();
  },
  bookmarkMenu: (to) => {
    const url = addressOf(to);
    const act = (label, click) => ({ label, click: AsyncLocalStorage.bind(click) });
    Menu.buildFromTemplate([
      act(L('Open in New Tab'), () => commands.openNew({ url })),
      act(L('Remove Bookmark'), () => commands.dropBookmark({ url })),
      { type: 'separator' },
      act(L('Hide the Bookmarks Bar'), () => commands.setting({ name: 'shelf', value: false }))
    ]).popup({ window: W.win });
  },
  allBookmarks: ({ from = 0 }) => {
    const rest = listBookmarks().reverse().slice(from, from + 200);
    if (rest.length) Menu.buildFromTemplate(rest.map((b) => ({ label: (b.title || hostOf(b.url)).slice(0, 60).replaceAll('&', '&&'), click: AsyncLocalStorage.bind(() => commands.go({ url: b.url })) }))).popup({ window: W.win });
  },
  openNew: (to) => {
    commands.new();
    commands.go(to);
  },
  find: ({ text, next, back }) => {
    const wc = tabs.get(W.active)?.wc;
    if (!wc) return;
    if (text) wc.findInPage(text, { findNext: !next, forward: !back });
    else wc.stopFindInPage('keepSelection');
  },
  tool: async ({ name }) => {
    const tab = tabs.get(W.active);
    if (!Object.hasOwn(pageTools, name)) return;
    if (!tab || tab.owner || !/^https?:/.test(tab.wc.getURL())) return { error: L('Open a page first.') };
    return Promise.resolve(pageTools[name](tab, { win: W.win, notify })).then(() => ({}), (e) => ({ error: e.message }));
  },
  reopen: () => reopen(),
  clearHistory: () => clearHistory(W.win),
  browsers: () => browsersHere(),
  importBookmarks: ({ name }) => importBookmarks(name, addBookmarks).then(notify),
  settings: async () => ({
    theme: nativeTheme.themeSource,
    lang: settings.get().lang ?? 'system',
    engine: engine(),
    restore: settings.get().restore !== false,
    shelf: settings.get().shelf !== false,
    sleep: sleepMinutes(),
    light: light(),
    pauseMedia: !!settings.get().pauseMedia,
    selectionIcon: settings.get().selectionIcon !== false,
    ads: ads.on,
    offer: settings.get().offer !== false,
    downloads: DOWNLOADS,
    isDefault: app.isDefaultProtocolClient('https'),
    canBeDefault: app.isPackaged,
    agentHosts: config.agentHosts.filter((x) => typeof x === 'string'),
    version: app.getVersion(),
    chromium: process.versions.chrome,
    update: updater.state()?.version ?? null
  }),
  pinTool: ({ id, on }) => {
    if (!['grid', 'people', 'light', 'ads', 'pip', 'side', 'theme', 'devtools'].includes(id)) return;
    const rest = (settings.get().pins ?? []).filter((x) => x !== id);
    settings.set({ ...settings.get(), pins: on ? [...rest, id] : rest });
    push();
  },
  setting: async ({ name, value }) => {
    const allowed = { theme: ['system', 'light', 'dark'], restore: [true, false], offer: [true, false], lang: ['system', 'en', 'vi'], sleep: [0, 5, 10, 30, 60], selectionIcon: [true, false], pauseMedia: [true, false], side: [true, false], shelf: [true, false] };
    if (!allowed[name]?.includes(value)) return;
    settings.set({ ...settings.get(), [name]: value });
    if (name === 'theme') nativeTheme.themeSource = value;
    if (name === 'lang') {
      const before = globalThis.pairLang;
      speak();
      if (before !== globalThis.pairLang) {
        const { webContents } = W.chrome;
        webContents.once('did-finish-load', () => setTimeout(() => webContents.send('panel', 'settings'), 150));
        setTimeout(() => everyWindow().forEach((w) => within(w, loadShell)), 50);
      }
    }
    push();
  },
  downloadsTo: async () => {
    const { filePaths } = await dialog.showOpenDialog(W.win, { properties: ['openDirectory', 'createDirectory'], defaultPath: DOWNLOADS });
    if (!filePaths[0]) return DOWNLOADS;
    settings.set({ ...settings.get(), downloads: filePaths[0] });
    return useDownloads(filePaths[0]);
  },
  makeDefault: () => makeDefault(),
  openData: () => shell.openPath(HOME),
  releases: () => shell.openExternal('https://github.com/DinhVietKhoi/pair-browser/releases'),
  pip: async () => {
    const tab = tabs.get(W.active);
    if (!tab || blank(tab)) return;
    const now = await tab.wc.executeJavaScript(`(async () => { if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return 'off'; } const v = [...document.querySelectorAll('video')].filter((x) => x.readyState > 1).sort((a, b) => b.clientWidth - a.clientWidth)[0]; if (!v) return 'none'; v.disablePictureInPicture = false; await v.requestPictureInPicture(); return 'on'; })()`, true).catch((e) => e.message);
    if (now === 'none') notify(L('There is no video on this page'));
    else if (!['on', 'off'].includes(now)) notify(L`Picture in picture did not start: ${now}`);
    push();
  },
  testTab: ({ partition, token }) => (ISOLATED ? openTestTab(`test-${partition}`, token) : null),
  testGo: ({ token }) => {
    const popup = testPopups.get(token);
    const tab = tabs.get(testTabs.get(token));
    testPopups.delete(token);
    if (!popup || !tab) return null;
    tab.wc.loadURL(popup.url).catch(() => {});
    return popup.opener ?? null;
  },
  testViewport: async ({ token, size }) => {
    await tabs.get(testTabs.get(token))?.setViewport({ ...size, exact: true });
    fitTest();
    push();
  },
  testDownload: ({ partition, url }) => {
    const i = testDownloads.findIndex((d) => d.partition === `test-${partition}` && d.url === url);
    return i < 0 ? null : testDownloads.splice(i, 1)[0].done;
  },
  testPermissions: ({ partition, list }) => {
    if (ISOLATED) testGrants.set(`test-${partition}`, new Set(list.map((p) => TEST_PERMISSIONS[p] ?? p)));
  },
  closeTest: ({ token }) => {
    if (testTabs.has(token)) closeTab(testTabs.get(token), true);
    testTabs.delete(token);
  },
  allowFolders: () => {
    allowFolders();
    if (config.progress) readProgress();
    return refreshServers();
  },
  sleepNow: () => sleepIdle(0),
  history: ({ text }) => listHistory(text),
  forget: ({ url }) => {
    forget(url);
    push();
  },
  dropBookmark: (to) => {
    dropBookmark(addressOf(to));
    push();
  },
  downloads: () => listDownloads(),
  openDownload: ({ path }) => listDownloads().some((d) => d.path === path) && shell.showItemInFolder(path),
  showDownload: () => saved && shell.showItemInFolder(saved),
  back: () => tabs.get(W.active)?.wc.navigationHistory.goBack(),
  forward: () => tabs.get(W.active)?.wc.navigationHistory.goForward(),
  reload: () => {
    const tab = tabs.get(W.active);
    if (tab?.failed) tab.open(tab.failed.url).catch(() => {});
    else tab?.wc.reload();
  },
  devtools: () => tabs.get(W.active)?.wc.toggleDevTools(),
  viewport: ({ width }) => tabs.get(W.active)?.setViewport(width ? { width } : null).then(push),
  theme: async () => {
    const tab = tabs.get(W.active);
    if (!tab) return;
    const { themeKey = 'theme', themeValue } = projectOf(tab.wc.getURL());
    const now = await tab.cdp('Runtime.evaluate', { expression: `localStorage.getItem(${JSON.stringify(themeKey)})`, returnByValue: true });
    await tab.setTheme(now.result.value === (themeValue?.('dark') ?? 'dark') ? 'light' : 'dark');
  },
  pick,
  sendPick: ({ id, note }) => {
    const p = picks.find((x) => x.id === id);
    if (!p) return;
    Object.assign(p, { note, state: 'sent' });
    forAgent(p);
    push();
  },
  copyPick: ({ id, note }) => {
    const p = picks.find((x) => x.id === id);
    if (p) clipboard.writeText(redact(pickText({ ...p, note })));
  },
  dropPick: ({ id }) => {
    const i = picks.findIndex((x) => x.id === id);
    if (i < 0) return;
    const [{ shot }] = picks.splice(i, 1);
    if (shot) rmSync(shot, { force: true });
    push();
  },
  react: async () => {
    const tab = tabs.get(W.active);
    if (!tab || blank(tab) || tab.owner) return { error: L('Open a page first.') };
    return openReact(tab, { show: process.env.PAIR_HIDDEN !== '1' }).then(() => ({}), (e) => ({ error: e.message }));
  },
  record: async () => {
    const tab = tabs.get(W.active);
    if (!tab || blank(tab) || tab.owner) return { error: L('Open a page first.') };
    if (!tab.steps) {
      await tab.record(true);
      focusOn(tab.wc);
      return {};
    }
    const { steps, from } = await tab.record(false);
    if (!steps.length) return { error: L('Nothing was recorded.') };
    addPick(tab, { kind: 'steps', url: from, steps });
    push();
    return {};
  },
  replay: async ({ id }) => {
    const p = picks.find((x) => x.id === id);
    const tab = tabs.get(W.active);
    if (!p?.steps || !tab || tab.owner) return { error: L('Open a page first.') };
    if (tab.wc.getURL() !== p.url) await tab.open(p.url);
    const r = await tab.act(p.steps.filter((s) => s.value !== '[hidden]'), { timeout: 15_000 });
    return r.ok ? { done: r.done } : { error: L`Step ${r.failed.step} did not work: ${r.failed.error}` };
  },
  snap: async () => {
    const tab = tabs.get(W.active);
    if (!tab || blank(tab)) return { error: L('Open a page first.') };
    const file = await tab.shot({ name: 'sketch' });
    const src = `data:image/png;base64,${readFileSync(file).toString('base64')}`;
    rmSync(file);
    return { src };
  },
  saveSketch: ({ data, note, action }) => {
    const image = Buffer.from(data.split(',')[1], 'base64');
    if (action === 'copy') return clipboard.writeImage(nativeImage.createFromBuffer(image));
    const path = join(action === 'send' ? SHOTS : DOWNLOADS, `sketch-${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, image);
    if (action !== 'send') return notify(L('Picture saved'), path);
    const tab = tabs.get(W.active);
    forAgent(addPick(tab, { kind: 'sketch', url: tab?.wc.getURL() ?? '', shot: path, note, state: 'sent' }));
    push();
  },
  sendErrors: () => {
    const tab = tabs.get(W.active);
    if (!tab?.errors.length) return;
    addPick(tab, { kind: 'errors', url: tab.wc.getURL(), note: 'Look into these errors', state: 'sent', errors: tab.errors.slice(-20).map((e) => `${e.kind}: ${e.text}`) });
    push();
  },
  clearErrors: () => {
    const tab = tabs.get(W.active);
    if (tab) tab.errors = [];
    push();
  },
  mock: ({ operation, path, method, mode }) => {
    const tab = tabs.get(W.active);
    if (!tab) return;
    const rest = tab.mocks.filter((m) => (path ? m.path !== path || m.method !== method : m.operation !== operation));
    return tab.setMocks(mode ? [...rest, { ...(path ? { path, method } : { operation }), mode, ...(mode === 'slow' && { delayMs: 5000 }) }] : rest).then(push);
  },
  ads: async () => {
    await ads.toggle();
    push();
    const tab = tabs.get(W.active);
    if (tab && !tab.owner) tab.wc.reload();
    return ads.on;
  },
  getUpdate: () => updater.next(),
  async checkUpdate() {
    try {
      const next = await updater.check();
      return { version: next?.version ?? null };
    } catch (e) {
      return { error: L`Could not check for updates: ${e.message}` };
    }
  },
  copyConnect: ({ kind = 'message' } = {}) => Object.hasOwn(connect, kind) && clipboard.writeText(connect[kind]),
  showShot: ({ id }) => {
    const p = picks.find((x) => x.id === id);
    if (p?.shot) shell.showItemInFolder(p.shot);
  }
};

const agentTabs = () => [...tabs.values()].filter((t) => t.owner).length;
const goodAccount = (name) => /^[\p{L}\p{N}_.@+ -]{1,120}$/u.test(name) && !name.includes('..');
const mine = (client) => [...tabs.values()].filter((t) => t.owner === client.id);

function writable(client, id) {
  const tab = id ? tabs.get(id) : (mine(client).findLast((t) => !t.openedBy) ?? mine(client).at(-1));
  if (!tab) throw new Error(id ? `no tab ${id}` : 'no tab yet, call login_as or open first');
  if (tab.owner !== client.id) throw new Error('this tab belongs to the user or another session and is read-only; open your own with login_as or open');
  return tab;
}

function readable(client, id) {
  if (!id) return writable(client);
  const tab = tabs.get(id === 'active' ? front().active : id);
  if (!tab) throw new Error(`no tab ${id}`);
  if (tab.private) throw new Error('this tab uses a private profile');
  if (tab.owner && tab.owner !== client.id) throw new Error('this tab belongs to another session');
  if (!tab.owner && !agentMayOpen(tab.wc.getURL())) throw new Error('this tab shows a site outside agentHosts, so agents cannot see it');
  return tab;
}

function agentTab(client, options) {
  if (agentTabs() >= MAX_AGENT_TABS) throw new Error(`${MAX_AGENT_TABS} agent tabs are already open, close some first`);
  const current = tabs.get(W.active);
  const tab = newTab({ ...options, owner: client.id });
  tab.agentName = client.name;
  tab.watched = () => inView(tab);
  if (current && blank(current)) activate(tab.id);
  return tab;
}

const check = (url) => {
  if (!agentMayOpen(url)) throw new Error('host not in agentHosts (config.mjs)');
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MEASURE = `(async () => {
  const seen = (type) => new Promise((r) => { const all = []; try { new PerformanceObserver((l) => all.push(...l.getEntries())).observe({ type, buffered: true }); } catch {} setTimeout(() => r(all), 300); });
  const [lcp, shifts, tasks] = await Promise.all(['largest-contentful-paint', 'layout-shift', 'longtask'].map(seen));
  const nav = performance.getEntriesByType('navigation')[0];
  const files = performance.getEntriesByType('resource');
  const ms = (n) => (n === undefined ? null : Math.round(n));
  return { ttfb_ms: ms(nav?.responseStart), first_paint_ms: ms(performance.getEntriesByName('first-contentful-paint')[0]?.startTime), largest_paint_ms: ms(lcp.at(-1)?.startTime), layout_shift: Math.round(shifts.filter((s) => !s.hadRecentInput).reduce((a, s) => a + s.value, 0) * 1000) / 1000, load_ms: ms(nav?.loadEventEnd), long_tasks: tasks.length, blocking_ms: ms(tasks.reduce((a, t) => a + Math.max(0, t.duration - 50), 0)), requests: files.length, transferred_kb: Math.round(files.reduce((a, f) => a + f.transferSize, 0) / 1024) };
})()`;
const own = (chain) => chain.filter((c) => c.at || /^[A-Z]/.test(c.name));

async function view(tab, settled) {
  const s = await tab.call('snapshot', {});
  return { tab: tab.id, url: s.url, title: s.title, ...(settled?.why && { note: `not settled: ${settled.why}` }), page: s.text };
}

function installMcp() {
  const command = process.env.APPIMAGE ?? process.execPath;
  const script = app.isPackaged ? join(HOME, 'mcp.mjs') : join(ROOT, 'src', 'mcp', 'server.mjs');
  if (app.isPackaged) for (const name of ['mcp.mjs', 'playwright.mjs', 'playwright-test.mjs']) copyFileSync(join(ROOT, 'dist', name), join(HOME, name));
  writeFileSync(LAUNCH, JSON.stringify({ command, args: app.isPackaged ? [] : [ROOT] }));
  return setups(command, script, process.platform === 'win32', DEV ? HOME : undefined);
}

function signIn(tab, { partition, account, base, path, project }) {
  const url = new URL(path, base).href;
  return project.login({
    account,
    base,
    url,
    open: (to) => tab.open(to),
    currentUrl: () => tab.wc.getURL(),
    cookies: session.fromPartition(partition).cookies,
    profileFetch: (id, input, init) => {
      prepare(`persist:${id}`, true);
      return session.fromPartition(`persist:${id}`).fetch(input, { credentials: 'include', ...init });
    },
    devServer,
    totp: (source = project.totp) => totp(typeof source === 'function' ? source(account) : source),
    act: async (steps) => {
      const { failed } = await tab.perform(steps);
      if (failed) throw new Error(`sign-in step ${failed.step} (${failed.do}): ${failed.error}`);
    }
  });
}

const signedOut = (url, project) => {
  if (typeof project.signedOut === 'function') return !!project.signedOut(url);
  const path = new URL(url).pathname;
  return project.signedOut instanceof RegExp ? path.search(project.signedOut) >= 0 : /\/(log-?in|sign-?in)\b/i.test(path);
};
async function signInAgain(tab, url) {
  const s = tab.signedAs;
  if (!s || !/^https?:/.test(url) || new URL(url).origin !== new URL(s.base).origin || signedOut(url, s.project) || !signedOut(tab.wc.getURL(), s.project)) return null;
  tab.signingIn = true;
  try {
    await signIn(tab, { ...s, path: url });
    if (signedOut(tab.wc.getURL(), s.project)) throw new Error(`the session of ${s.account} ended and signing in again did not work`);
    check(tab.wc.getURL());
  } catch (e) {
    if (!tab.wc.isDestroyed() && !agentMayOpen(tab.wc.getURL())) closeTab(tab.id);
    throw e;
  } finally {
    tab.signingIn = false;
    if (!tab.wc.isDestroyed()) tab.done = { start: tab.wc.getURL(), steps: [] };
  }
  return 'the session had ended, signed in again';
}
async function visit(tab, url) {
  const r = await tab.open(url);
  const note = await signInAgain(tab, url);
  return note ? { ...(await tab.open(url)), note } : r;
}

function keepResult(client, r) {
  client.results ??= new Map();
  client.results.delete(r.name);
  client.results.set(r.name, r);
  if (client.results.size > 200) client.results.delete(client.results.keys().next().value);
}
async function recorded(client, name, work) {
  try {
    return await work();
  } catch (e) {
    keepResult(client, { name, ok: false, about: e.message, items: [], pictures: [] });
    throw e;
  }
}
const stampDir = (kind) => join(SHOTS, `${kind}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
const projectFor = (tab, base) => projectOf(base ?? tab?.wc.getURL() ?? config.defaultBase);
const flows = flowStore(FLOWS);

const tools = {
  session(client, { title, helper, status, since }) {
    const a = live.get(client.id);
    if (a) live.set(client.id, { ...a, title: String(title ?? '').slice(0, 80), helper: !!helper, status: ['busy', 'idle'].includes(status) ? status : null, since: Number(since) || null });
    push();
    return {};
  },
  hello(client, { name, folder }) {
    if (!settings.get().connected) settings.set({ ...settings.get(), connected: true });
    client.name = [[/claude/i, 'Claude'], [/codex/i, 'Codex'], [/gemini/i, 'Gemini'], [/cursor/i, 'Cursor'], [/visual studio code|vscode/i, 'VS Code']].find(([re]) => re.test(name))?.[1] ?? String(name).slice(0, 24);
    live.set(client.id, { ...live.get(client.id), name: client.name, folder: String(folder ?? '').slice(0, 60) });
    push();
    return {};
  },
  async login_as(client, { account, project: named, base = named ? projectNamed(named).base : config.defaultBase, path = '/' }) {
    const project = base ? { ...projectOf(base), ...(named && { ...projectNamed(named), name: named }) } : config;
    if (!project.login) throw new Error('config.mjs has no login function');
    if (!base) throw new Error('pass base, or set defaultBase in config.mjs');
    check(new URL(path, base).href);
    if (!goodAccount(account)) throw new Error('account may only hold letters, digits, spaces and _ . @ + -');
    const partition = `persist:acc-${account.toLowerCase()}@@${new URL(base).host}`;
    if ([...tabs.values()].some((t) => t.partition.startsWith(`persist:acc-${account.toLowerCase()}@@`) && t.owner && t.owner !== client.id)) throw new Error(`${account} is in use by another session, pick another test account`);
    const current = mine(client).find((t) => t.partition === partition);
    const tab = current ?? agentTab(client, { partition, label: account });
    try {
      tab.signingIn = true;
      const signedAs = { partition, account, base, path, project };
      const result = await signIn(tab, signedAs);
      tab.signedAs = signedAs;
      tab.done = { start: tab.wc.getURL(), steps: [] };
      tab.signingIn = false;
      check(tab.wc.getURL());
      return { login: result?.reused ? 'reused session' : 'signed in', ...(await view(tab)) };
    } catch (e) {
      tab.signingIn = false;
      tab.done = null;
      if (!current || !agentMayOpen(tab.wc.getURL())) closeTab(tab.id);
      throw e;
    }
  },
  async open(client, { url, tab: id, new_tab: fresh }) {
    const current = id ? writable(client, id) : mine(client).at(-1);
    const full = current && url.startsWith('/') ? new URL(url, current.wc.getURL()).href : url;
    check(full);
    const tab = !current || fresh ? agentTab(client, { partition: current?.partition ?? `agent-${client.id}`, label: current?.label ?? 'not signed in' }) : current;
    if (tab !== current && tab.partition === current?.partition) tab.signedAs = current.signedAs;
    const r = await visit(tab, full);
    return { ...(r.note && { session: r.note }), ...(await view(tab, r)), requests: tab.happened(r.mark), mark: r.mark };
  },
  async snapshot(client, { tab, root, max_chars: maxChars, max_rows: maxRows }) {
    const t = readable(client, tab);
    const s = await t.call('snapshot', { root, maxChars, maxRows });
    readable(client, t.id);
    return { tab: t.id, url: s.url, page: s.text };
  },
  async act(client, { tab, steps, timeout }) {
    const t = writable(client, tab);
    const before = new Set(mine(client));
    const from = t.wc.getURL();
    const result = await t.act(steps, { timeout });
    const leaving = [...steps, ...(t.done?.steps.slice(-steps.length) ?? [])].some((s) => /log ?-?out|sign ?-?out|đăng xuất/i.test(JSON.stringify(s.target ?? '')));
    const again = leaving ? null : await signInAgain(t, from);
    if (again) result.session = `${again}, now at the page where these steps began. Repeat them if they did not finish`;
    const opened = mine(client).filter((x) => !before.has(x));
    return { ...result, ...(opened.length && { opened_tabs: opened.map((x) => ({ tab: x.id, url: x.wc.getURL() })) }) };
  },
  async wait_for(client, { tab, ...rest }) {
    const t = readable(client, tab);
    const result = await t.waitFor(rest);
    readable(client, t.id);
    return result;
  },
  requests(client, { tab, since, operation, body, all, limit = 30 }) {
    const list = readable(client, tab).listRequests({ since, operation, body, all });
    return { total: list.length, requests: list.slice(-limit) };
  },
  async check(client, { url, tab: id, themes, widths = [1440, 390], data, name }) {
    const current = id ? writable(client, id) : mine(client).at(-1);
    const full = url && (current && url.startsWith('/') ? new URL(url, current.wc.getURL()).href : url);
    if (!full && (!current || blank(current) || current.failed)) throw new Error('pass a url, or open a page first');
    check(full ?? current.wc.getURL());
    const t = current ?? agentTab(client, { partition: `agent-${client.id}`, label: 'not signed in' });
    const began = Date.now();
    const wanted = themes ?? (full ? ['light', 'dark'] : null);
    const address = full ?? t.wc.getURL();
    const project = projectOf(address);
    const { themeKey = 'theme' } = project;
    const key = JSON.stringify(themeKey);
    let kept;
    let opened = false;
    const load = async (theme) => {
      let r;
      if (full && !opened) r = await visit(t, full);
      opened = true;
      if (!theme) return r ?? { mark: t.loadedAt ?? 0, settled: true };
      kept ??= { value: (await t.evaluate(`localStorage.getItem(${key})`)).value, scheme: t.features?.['prefers-color-scheme'] };
      const mark = r && r.note ? t.mark() : (r?.mark ?? t.mark());
      if (r && kept.value === null && theme === 'light' && !t.features?.['prefers-color-scheme']) {
        await t.media({ 'prefers-color-scheme': theme });
        await t.evaluate(`localStorage.setItem(${key}, ${JSON.stringify(project.themeValue?.(theme) ?? theme)})`);
        const looks = (await t.inAudit('find')).background;
        if (/^#[c-f]/i.test(looks)) return { ...r, mark, ...(await t.settle(3000)) };
      }
      return { mark, ...(await t.setTheme(theme)), ...(r?.note && { note: r.note }) };
    };
    const restore = wanted && (async () => {
      if (!kept) return;
      await t.evaluate(kept.value === null ? `localStorage.removeItem(${key})` : `localStorage.setItem(${key}, ${JSON.stringify(kept.value)})`);
      await t.media({ 'prefers-color-scheme': kept.scheme ?? '' });
      await t.reload();
      await t.settle(undefined, { fresh: true });
    });
    const states = data === true ? STATES : data;
    const { pathname, host, search, hash } = new URL(withoutSecrets(address));
    const title = name ?? `${host}${pathname}${search}${hash}`;
    const r = await recorded(client, title, () => runCheck(t, { load, wanted: full, themes: wanted, widths, data: states, dir: stampDir('check'), restore }));
    check(t.wc.getURL());
    const locked = !!full && !signedOut(full, project) && signedOut(t.wc.getURL(), project);
    keepResult(client, { name: title, ok: r.ok && !locked, about: r.tried, items: [...r.all, ...r.notes.map((text) => ({ text }))], pictures: r.pictures });
    return { report: [`${pathname}: ${r.lines[0]}, ${((Date.now() - began) / 1000).toFixed(1)} s`, ...r.lines.slice(1)].join('\n') };
  },
  async save_flow(client, { name, tab: id, start, steps }) {
    const t = writable(client, id);
    const from = start ? new URL(start, t.wc.getURL()).href : t.done?.start;
    const list = steps ? await Promise.all(steps.map(async (s) => ({ ...s, ...(await t.lasting(s)) }))) : t.done?.steps;
    if (!from || !list?.length) throw new Error('nothing to save: open a page and act on it first, or pass start and steps');
    if (JSON.stringify(list).match(/"(?:target|to)":(?:"e\d+"|\{"ref")/)) throw new Error('a step uses a ref that is gone from the page: give that target as role + name, label or css');
    check(from);
    const at = new URL(withoutSecrets(from));
    const project = projectFor(t, from).name;
    const flow = { start: at.pathname + at.search + at.hash, base: at.origin, steps: withoutSecretValues(list) };
    await flows.save(project, name, flow);
    const vars = variablesOf(flow);
    return { report: `saved "${name}" for ${project}: starts at ${flow.start}, ${flow.steps.length} steps${vars.length ? `, vars: ${vars.join(', ')}` : ''}` };
  },
  async run_flow(client, { name, vars, base, tab: id }) {
    const current = id ? writable(client, id) : mine(client).at(-1);
    const project = projectFor(current && !blank(current) ? current : null, base).name;
    if (!name) {
      const list = await flows.all(project);
      return { report: list.length ? list.map((f) => `${f.name}: ${f.steps.length} steps from ${f.start}${variablesOf(f).length ? `, vars: ${variablesOf(f).join(', ')}` : ''}`).join('\n') : `no flow is saved for ${project}` };
    }
    const owners = await flows.owners(name);
    const flow = await flows.read(!owners.includes(project.replace(/[^\p{L}\p{N}_.-]/gu, '_')) && owners.length === 1 ? owners[0] : project, name);
    const { start, steps } = filled(flow, vars);
    const url = new URL(start, base ?? (current && /^https?:/.test(current.wc.getURL()) ? current.wc.getURL() : flow.base)).href;
    check(url);
    const t = current ?? agentTab(client, { partition: `agent-${client.id}`, label: 'not signed in' });
    const began = Date.now();
    const title = base ? `${name}, ${new URL(url).host}` : name;
    const visited = await recorded(client, title, () => visit(t, url));
    const { done, failed } = await t.perform(steps);
    check(t.wc.getURL());
    const took = `${((Date.now() - began) / 1000).toFixed(1)} s`;
    const errors = [...new Set(t.errors.filter((e) => e.seq > visited.mark).map((e) => `${e.kind}: ${e.text.split('\n')[0].slice(0, 200)}`))].slice(0, 4);
    const lines = [failed ? `"${name}" failed at step ${failed.step} of ${steps.length}, ${took}` : `"${name}" passed, ${steps.length} steps, ${took}`];
    if (visited.note) lines.push(`note: ${visited.note}`);
    const shot = await t.shot({ path: join(stampDir('flow'), 'page.png') }).catch(() => null);
    if (failed) lines.push(`${stepText(flow.steps[failed.step - 1])}: ${failed.error}`, `at ${t.wc.getURL()}`);
    else for (const d of done.filter((x) => x.read !== undefined)) lines.push(`step ${d.step} read: ${d.read.slice(0, 300)}`);
    lines.push(...errors.map((e) => `- ${e}`));
    if (failed && shot) lines.push(`screenshot: ${shot}`);
    keepResult(client, { name: title, ok: !failed, about: lines[0], items: lines.slice(1).filter((l) => !l.startsWith('screenshot')).map((text) => ({ text })), pictures: shot ? [{ label: name, path: shot }] : [] });
    return { report: lines.join('\n') };
  },
  async report(client, { title }) {
    const results = [...(client.results?.values() ?? [])];
    if (!results.length) throw new Error('nothing to report yet: run check or run_flow first');
    const dir = stampDir('report');
    await mkdir(dir, { recursive: true });
    const r = await writeReport(join(dir, 'report.html'), { title, results: redact(results) });
    return { report: `${r.passed} passed, ${r.failed} failed: ${r.path}` };
  },
  async console_errors(client, { tab, since = 0 }) {
    const t = readable(client, tab);
    const overlay = await t.call('overlay').catch(() => []);
    const errors = t.errors.filter((e) => e.seq > since).slice(-40);
    const places = await Promise.all(errors.map(placeOf));
    return { errors: errors.map((e, i) => ({ kind: e.kind, text: e.text, ...(places[i] && { at: places[i] }), ...(e.count > 1 && { count: e.count }) })), ...(overlay.length && { overlay }) };
  },
  async screenshot(client, { tab, path, target, full, widths, theme }) {
    const t = widths || theme ? writable(client, tab) : readable(client, tab);
    if (blank(t) || t.failed) throw new Error('no page is loaded in this tab, open a page first');
    if (theme) await t.setTheme(theme);
    if (!widths) return { files: [await t.shot({ path, target, full })] };
    const before = t.viewport;
    const files = [];
    try {
      for (const width of widths) {
        await t.setViewport({ width, height: 900 });
        await t.settle(5000);
        files.push(await t.shot({ path: path?.replace(/(\.png)$/i, `-${width}$1`), target, full, name: String(width) }));
      }
    } finally {
      await t.setViewport(before);
    }
    return { files };
  },
  async viewport(client, { tab, width, height = 900 }) {
    const t = writable(client, tab);
    await t.setViewport(width ? { width, height } : null);
    return { viewport: t.viewport ?? 'follows the window' };
  },
  async inspect(client, { tab, target }) {
    const { chain, ...rest } = await readable(client, tab).inspect(target);
    return { ...rest, components: own(chain) };
  },
  get_selection(_client, { include_received: again = false }) {
    const list = picks.filter((p) => p.state === 'sent' || (again && p.state === 'received'));
    for (const p of list) p.state = 'received';
    push();
    if (!list.length) return { selections: [], note: 'nothing sent yet: the user clicks Show agent, chooses an element, writes a note and clicks Send' };
    return { selections: list.map(({ state: _state, at: _at, unsaved: _unsaved, chain, steps, ...p }) => ({ ...p, ...(steps && { steps: steps.filter((s) => s.value !== '[hidden]'), ...(steps.some((s) => s.value === '[hidden]') && { left_out: steps.filter((s) => s.value === '[hidden]').map((s) => s.target) }) }), ...(chain && { components: own(chain) }) })) };
  },
  async mock_response(client, { tab, mocks }) {
    const t = writable(client, tab);
    await t.setMocks(mocks.map(({ delay_ms: delayMs, ...m }) => ({ ...m, ...(m.path && { method: (m.method ?? 'GET').toUpperCase() }), delayMs: delayMs ?? (m.mode === 'slow' ? 3000 : undefined) })));
    return { active: t.mocks.map((m) => `${m.operation ?? `${m.method} ${m.path}`}: ${m.mode}`) };
  },
  async evaluate(client, { tab, script }) {
    const t = writable(client, tab);
    check(t.wc.getURL());
    return { tab: t.id, ...(await t.evaluate(script)) };
  },
  async emulate(client, { tab, ...rest }) {
    const t = writable(client, tab);
    await t.emulate(rest);
    return { tab: t.id, active: rest };
  },
  async measure(client, { tab }) {
    const t = writable(client, tab);
    if (blank(t) || t.failed) throw new Error('no page is loaded in this tab, open a page first');
    check(t.wc.getURL());
    await t.reload();
    await t.settle(undefined, { fresh: true });
    const { value } = await t.evaluate(MEASURE);
    await t.cdp('Performance.enable');
    const { metrics } = await t.cdp('Performance.getMetrics');
    const of = (name) => metrics.find((m) => m.name === name)?.value;
    return { tab: t.id, ...value, js_heap_mb: Math.round(of('JSHeapUsedSize') / 1e5) / 10, dom_nodes: of('Nodes'), listeners: of('JSEventListeners') };
  },
  async audit(client, { tab, themes, widths, keyboard }) {
    const t = writable(client, tab);
    if (blank(t) || t.failed) throw new Error('no page is loaded in this tab, open a page first');
    check(t.wc.getURL());
    const size = t.viewport;
    const key = JSON.stringify(projectOf(t.wc.getURL()).themeKey ?? 'theme');
    const kept = themes && (await t.evaluate(`localStorage.getItem(${key})`)).value;
    const scheme = t.features?.['prefers-color-scheme'] ?? '';
    const results = [];
    try {
      for (const theme of themes ?? [null]) {
        if (theme) await t.setTheme(theme);
        for (const width of widths ?? [null]) {
          if (width) {
            await t.setViewport({ width, height: 900 });
            await t.settle(5000);
          }
          results.push({ ...(theme && { theme }), ...(width && { width }), ...(await t.audit({ keyboard: keyboard && width === (widths ?? [null])[0] })) });
        }
      }
    } finally {
      if (widths) await t.setViewport(size);
      if (themes) {
        await t.evaluate(kept === null ? `localStorage.removeItem(${key})` : `localStorage.setItem(${key}, ${JSON.stringify(kept)})`);
        await t.media({ 'prefers-color-scheme': scheme });
        await t.reload();
        await t.settle(undefined, { fresh: true });
      }
    }
    const same = themes?.length > 1 && new Set(results.map((r) => r.background)).size === 1;
    return { url: t.wc.getURL(), results, ...(same && { note: 'the page background is the same in both themes: the theme may not have switched, check themeKey in config.mjs' }) };
  },
  async compare(client, { before, after, width = 1440 }) {
    const isPage = (x) => /^t\d+$|^https?:|^\//.test(x) && !/\.png$/i.test(x);
    if (!isPage(before) && !isPage(after)) return compare(before, after);
    if (!isPage(before) || !isPage(after)) throw new Error('compare two .png files, or two pages (address or tab id)');
    const here = mine(client).at(-1);
    const address = (x) => (x.startsWith('/') ? new URL(x, here?.wc.getURL()).href : x);
    [before, after].filter((x) => !/^t\d+$/.test(x)).forEach((x) => check(address(x)));
    const seen = [];
    const sizes = new Map();
    let spare = null;
    try {
      for (const x of [before, after]) {
        const t = /^t\d+$/.test(x) ? writable(client, x) : (spare ??= agentTab(client, { partition: here?.partition ?? `agent-${client.id}`, label: here?.label ?? 'not signed in' }));
        if (t === spare && here) t.signedAs = here.signedAs;
        if (!sizes.has(t)) sizes.set(t, t.viewport);
        await t.setViewport({ width, height: 900 });
        if (t === spare) await visit(t, address(x));
        else await t.settle(5000);
        check(t.wc.getURL());
        seen.push(await t.roles());
      }
    } finally {
      for (const [t, size] of sizes) if (t !== spare) await t.setViewport(size).catch(() => {});
      if (spare) closeTab(spare.id, true);
    }
    const r = compareRoles(...seen);
    return { report: [r.lines.length ? `${r.lines.length} differences at ${width} px, first → second. ${r.same} kinds of element look the same` : `both pages use the same styles at ${width} px (${r.same} kinds of element)`, ...r.lines.map((l) => `- ${l}`)].join('\n') };
  },
  async tabs(client) {
    await refreshServers();
    const list = [...tabs.values()].filter((t) => !t.private && (t.owner ? t.owner === client.id : agentMayOpen(t.wc.getURL())));
    const { active } = front();
    return { active: list.some((t) => t.id === active) ? active : null, tabs: list.map((t) => ({ id: t.id, url: t.wc.getURL(), title: t.wc.getTitle(), account: t.label, access: t.owner ? 'own' : 'read-only', ...(servers.get(t.id) && { server: servers.get(t.id) }) })) };
  },
  close(client, { tab }) {
    const list = tab ? [writable(client, tab)] : mine(client);
    list.forEach((t) => closeTab(t.id));
    return { closed: list.map((t) => t.id) };
  }
};

const bringUp = (w = front()) => {
  if (!w.win || QUIET) return;
  app.dock?.show();
  w.win.show();
  w.win.focus();
};
const openOutside = (url) => /^https?:/.test(url ?? '') && app.whenReady().then(() => setTimeout(() => {
  const tab = within(front(), startTab);
  tab.open(url).catch(() => {});
  bringUp(homeOf(tab));
}, W.chrome ? 0 : 500));
app.on('open-url', (e, url) => {
  e.preventDefault();
  openOutside(url);
});
app.on('second-instance', (_e, argv) => {
  openOutside(argv.find((a) => /^https?:/.test(a)));
  bringUp();
});
app.on('activate', () => bringUp());
app.on('before-quit', () => (quitting = true));
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => stopWorker());
process.on('uncaughtException', (e) => {
  console.error(e);
  appendFileSync(join(HOME, 'errors.log'), `${new Date().toISOString()} ${e.stack}\n`);
});

function openShell(title, show = true, bounds = null) {
  const away = process.env.PAIR_HIDDEN === 'away';
  const hidden = process.env.PAIR_HIDDEN === '1' || away;
  W.win = new BaseWindow({ width: 1680, height: 1000, ...bounds, minWidth: 900, minHeight: 600, title, icon: join(ROOT, 'assets', 'icon.png'), show: show && !hidden, ...(MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 12 } } : { titleBarStyle: 'hidden', titleBarOverlay: true, autoHideMenuBar: true }) });
  const { win } = here();
  if (QUIET) silence(win);
  const w = here();
  const paintTitleBar = () => win.setTitleBarOverlay({ color: nativeTheme.shouldUseDarkColors ? '#12101c' : '#e9e7f3', symbolColor: nativeTheme.shouldUseDarkColors ? '#efecfb' : '#1c1830', height: 40 });
  if (!MAC) {
    paintTitleBar();
    nativeTheme.on('updated', paintTitleBar);
  }
  if (away) {
    W.win.setIgnoreMouseEvents(true);
    W.win.showInactive();
  }
  const paintBack = () => win.contentView.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#12101c' : '#e9e7f3');
  paintBack();
  nativeTheme.on('updated', paintBack);
  if (hidden && !MAC) W.win.showInactive();
  if (hidden) app.dock?.hide();
  else app.dock?.setIcon(fileURLToPath(new URL('../../assets/icon.png', import.meta.url)));
  W.chrome = new WebContentsView({ webPreferences: { preload: join(UI, 'preload.cjs'), sandbox: true, contextIsolation: true } });
  const { chrome } = w;
  chrome.setBackgroundColor('#00000000');
  W.win.contentView.addChildView(W.chrome);
  const fit = () => {
    const [width, height] = win.getContentSize();
    chrome.setBounds({ x: 0, y: 0, width, height });
  };
  fit();
  win.on('resize', () => within(w, () => {
    fit();
    fillWindow();
  }));
  const keep = () => restored && !w.gone && saveSession();
  win.on('resize', keep);
  win.on('move', keep);
  win.on('focus', () => {
    touch(w);
    keep();
  });
  win.on('close', (e) => {
    if (quitting) return;
    if (windows.length === 1 || ISOLATED) return app.quit();
    e.preventDefault();
    closeWindow(w);
  });
  const flush = () => {
    saveSession();
    lastSession.flush();
  };
  win.on('query-session-end', flush);
  win.on('session-end', () => {
    flush();
    quitting = true;
  });
  win.once('closed', () => {
    nativeTheme.off('updated', paintBack);
    nativeTheme.off('updated', paintTitleBar);
    if (chrome.webContents && !chrome.webContents.isDestroyed()) chrome.webContents.close();
  });
  loadShell();
  W.chrome.webContents.on('will-navigate', (e) => e.preventDefault());
  W.chrome.webContents.on('before-input-event', (e, input) => within(w, () => {
    if (isShortcut(input)) e.preventDefault();
  }));
}

app.whenReady().then(() => {
  speak();
  mkdirSync(HOME, { recursive: true });
  nativeTheme.themeSource = settings.get().theme ?? 'system';
  nativeTheme.setMaxListeners(0);
  if (settings.get().downloads && existsSync(settings.get().downloads)) useDownloads(settings.get().downloads);
  connect = installMcp();
  openShell(TITLE);
  ipcMain.on('test:leave', async (e) => {
    const [token, id] = [...testTabs].find(([, i]) => tabs.get(i)?.wc === e.sender) ?? [];
    const answer = token ? await W.chrome.webContents.executeJavaScript(`window.pairLeave?.(${JSON.stringify(token)})`).catch(() => true) : true;
    if (tabs.has(id)) tabs.get(id).leave = answer !== false;
    e.returnValue = null;
  });
  ipcMain.on('tab:waking', (e) => {
    const tab = [...tabs.values()].find((t) => t.wc === e.sender);
    e.returnValue = tab?.waking ?? null;
    if (tab) tab.waking = null;
  });
  ipcMain.handle('cmd', (e, name, args) => {
    const w = everyWindow().find((x) => x.chrome?.webContents === e.sender);
    if (!w || !Object.hasOwn(commands, name)) return undefined;
    if (!['area', 'ready', 'drop', 'float', 'storage'].includes(name)) touch(w);
    return within(w, commands[name], args ?? {});
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([...(MAC ? [{ role: 'appMenu' }] : []), { role: 'editMenu' }, { role: 'windowMenu' }]));
  if (ISOLATED) {
    const parent = Number(process.env.PAIR_PARENT);
    setInterval(() => {
      try {
        process.kill(parent, 0);
      } catch (e) {
        if (e.code === 'ESRCH') app.quit();
      }
    }, 2000);
  } else {
    if (config.checkUpdates) updater.start();
    ads.start();
    sync.start();
    guard.start();
  }
  const hidden = ['1', 'away'].includes(process.env.PAIR_HIDDEN);
  if (settings.get().restore === false) startTab();
  else if (!hidden || lastSession.get().tabs.length) restoreSession();
  restored = true;
  setInterval(() => sleepIdle().catch(() => {}), 60_000);
  startBridge(createEndpoint(), tools, (client) => {
    live.delete(client.id);
    mine(client).forEach((t) => closeTab(t.id));
    push();
  }, redact, (client, method) => {
    const a = live.get(client.id);
    if (!a || a.used || ['hello', 'session'].includes(method)) return;
    a.used = true;
    push();
  });
  setInterval(refreshServers, 15_000);
  if (config.progress && !ISOLATED) {
    setInterval(() => readsFolders() && readProgress(), 3000);
    if (readsFolders()) readProgress();
  }
});
