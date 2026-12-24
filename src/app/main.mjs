import '../ui/lang.js';
import { randomUUID } from 'node:crypto';
import { app, BaseWindow, WebContentsView, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, screen, session, shell } from 'electron';
import { appendFileSync, copyFileSync, existsSync, readFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEndpoint, HOME, LAUNCH } from '../shared-paths.mjs';
import { createAdblock } from './adblock.mjs';
import { startBridge } from './bridge.mjs';
import { config, DOWNLOADS, ISOLATED, SHOTS, useDownloads } from './config.mjs';
import { addBookmarks, clearHistory, contextMenu, handleDownloads, isBookmarked, lastSession, alreadyMayUse, dropBookmark, dropSet, listSets, saveSet, forget, keepIcon, listBookmarks, listDownloads, listHistory, mayUse, recent, store, suggest, toggleBookmark, visited } from './daily.mjs';
import { compare } from './compare.mjs';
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

if (!app.requestSingleInstanceLock()) app.exit(0);
if (process.platform === 'win32') app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

if (ISOLATED && process.env.PAIR_HIDDEN === '1') app.disableHardwareAcceleration();

const MAC = process.platform === 'darwin';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const UI = fileURLToPath(new URL('../ui/', import.meta.url));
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
  return p;
}
const forAgent = (p) => clipboard.writeText(live.size ? ASK : redact(pickText(p)));
const prepared = new Set();
const servers = new Map();
let win;
let chrome;
let area;
let active = null;
let seq = 0;
const ads = createAdblock({ isExempt: agentMayOpen });
const asleep = new Map();
const closed = [];
const sleepMinutes = () => settings.get().sleep ?? config.sleepAfterMinutes ?? 10;
const sleepAfter = () => (ISOLATED || !sleepMinutes() ? Infinity : sleepMinutes() * 60_000);
const testTabs = new Map();
const testPopups = new Map();
const testGrants = new Map();
const settings = store('settings', {});
const focusOn = (wc) => process.env.PAIR_HIDDEN === 'away' || wc.focus();
const speak = () => {
  const wanted = settings.get().lang ?? 'system';
  globalThis.pairLang = (wanted === 'system' ? process.env.PAIR_LANG ?? app.getPreferredSystemLanguages()[0] ?? 'en' : wanted).startsWith('vi') ? 'vi' : 'en';
};
const loadShell = () => chrome.webContents.loadFile(join(UI, 'index.html'), { query: { lang: globalThis.pairLang } });
const engine = () => (Object.hasOwn(ENGINES, settings.get().engine ?? '') ? settings.get().engine : 'google');
const sync = createSync({ onChange: () => push() });
const updater = createUpdater(() => push());
let full = null;
let grid = null;
let gridBy = 'tabs';
let gridAll = [];
let gridAt = 0;
const PER_PAGE = 9;
const stills = new Map();
let cells = {};
let shift = 0;
let floating = false;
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
let timer = null;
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
  handleDownloads(s, own, notify);
  const granted = (permission) => ['clipboard-sanitized-write', 'fullscreen'].includes(permission) || !!testGrants.get(partition)?.has(permission);
  s.setPermissionCheckHandler((_wc, permission, origin) => (own && !test ? alreadyMayUse(origin, permission) : granted(permission)));
  s.setPermissionRequestHandler((wc, permission, done, details) => {
    if (!own || test) return done(granted(permission));
    mayUse(win, wc?.getURL() ?? '', permission, details).then((ok) => {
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
  chrome?.webContents.send('notice', { text, path: !!path });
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
  const mustStay = (t) => t.closed || !tabs.has(t.id) || t.inflight.size || t.owner || t.floating || t.id === active || keeps(t) || (grid?.includes(t.id) && !isStill(t)) || t.speed || t.steps || hasReact(t) || t.busy || t.picking || blank(t) || t.wc.isLoading() || t.wc.isCurrentlyAudible() || t.wc.isDevToolsOpened() || t.mocks.length || t.viewport || Date.now() - t.seen < limit;
  for (const t of [...tabs.values()]) {
    if (mustStay(t)) continue;
    const page = await Promise.race([t.wc.executeJavaScript(UNSAVED).catch(() => null), new Promise((r) => setTimeout(r, 2000, null))]);
    if (page?.keep) t.busy = true;
    if (!page || mustStay(t)) continue;
    if (light() && !stills.has(t.id)) await snap(t);
    asleep.set(t.id, { id: t.id, title: t.wc.getTitle(), url: t.wc.getURL(), partition: t.partition, label: t.label, isPrivate: t.private, temporary: t.temporary, pos: t.pos, keep: t.keep, pinned: t.pinned, icon: t.icon, seen: t.seen, kept: page.kept, entries: t.wc.navigationHistory.getAllEntries(), index: t.wc.navigationHistory.getActiveIndex() });
    closeTab(t.id, true);
  }
}

const keeps = (t) => !!t.keep || (settings.get().keep ?? []).includes(t.partition);
const light = () => !!settings.get().light;
const isStill = (t) => light() && !!grid?.includes(t.id) && t.id !== active && !isWatched(t) && !blank(t) && stills.has(t.id);
async function snap(t) {
  t.snapped = Date.now();
  const src = await Promise.race([picture(t).catch(() => null), new Promise((r) => setTimeout(r, 3000, null))]);
  if (!src || t.closed) return;
  stills.set(t.id, src);
  if (grid?.includes(t.id)) chrome.webContents.send('thumb', { id: t.id, src });
}

function wake(id, background = false) {
  const s = asleep.get(id);
  if (!s) return;
  asleep.delete(id);
  const tab = newTab({ id, partition: s.partition, label: s.label, isPrivate: s.isPrivate, temporary: s.temporary, background, restore: (wc) => wc.navigationHistory.restore({ entries: s.entries ?? [{ url: s.url, title: s.title }], index: s.index ?? 0 }) });
  Object.assign(tab, { pos: s.pos, keep: s.keep, pinned: s.pinned, icon: s.icon, waking: { kept: s.kept } });
  arrange();
}

const place = (t) => (t.pos ?? +t.id.slice(1)) - (t.pinned ? 1e6 : 0);
const ordered = () => [...tabs.values(), ...asleep.values()].sort((a, b) => place(a) - place(b));

function moveTab(id, beforeId) {
  const list = ordered().filter((t) => t.id !== id);
  const moved = tabs.get(id) ?? asleep.get(id);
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
  if (!tab.private) keepIcon(tab.wc.getURL(), tab.icon);
  push();
}

function saveSession() {
  const list = ordered().filter((t) => !t.owner && !t.temporary && !t.wc?.isDestroyed() && (t.url ?? t.wc.getURL()).startsWith('http'));
  lastSession.set({ tabs: list.map((t) => ({ title: withoutSecrets(t.title ?? t.wc.getTitle()), url: withoutSecrets(t.url ?? t.wc.getURL()), partition: t.partition, label: t.label, isPrivate: t.isPrivate ?? t.private, pinned: !!t.pinned, ...(t.keep && { keep: true }) })), active: list.findIndex((t) => t.id === active) });
}

function startTab() {
  const { partition, label, isPrivate } = startProfile();
  return newTab({ partition, label, isPrivate });
}

function restoreSession() {
  const { tabs: list, active: at } = lastSession.get();
  for (const t of list) {
    const id = `t${++seq}`;
    asleep.set(id, { ...t, id });
  }
  const id = [...asleep.keys()][at] ?? [...asleep.keys()].at(-1);
  if (id) wake(id);
  else startTab();
  for (const t of [...asleep.values()]) if (keeps(t)) wake(t.id, true);
}

const TEST_PERMISSIONS = { 'clipboard-write': 'clipboard-sanitized-write', camera: 'media', microphone: 'media' };

async function openTestTab(partition, token) {
  const watch = !!grid || ![...tabs.values()].some(isTest);
  const tab = newTab({ partition, label: 'Test' });
  testTabs.set(token, tab.id);
  await tab.ready;
  await tab.wc.loadURL(`about:blank#${token}`);
  if (process.env.PAIR_HIDDEN === '1') return;
  if (watch) setGrid([...tabs.values()].filter(isTest).map((t) => t.id).slice(-9));
  for (const t of [...tabs.values()]) if (!isWatched(t) && blank(t)) closeTab(t.id, true);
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
  return dialog.showMessageBoxSync(win, { type: 'question', message: L('Leave this page?'), detail: L`Changes you made on ${hostOf(tab.wc.getURL())} may not be saved.`, buttons: [L('Leave'), L('Stay')], defaultId: 0, cancelId: 1 }) === 0;
}

const isTest = (tab) => tab.partition.startsWith('test-');
const inView = (tab) => win.isVisible() && (grid ? grid.includes(tab.id) && !!cells[tab.id] : tab.id === active);
const isWatched = (tab) => !!tab.owner || isTest(tab);

function newTab({ id = `t${++seq}`, partition = USER, label = 'Default', owner = null, isPrivate = false, temporary = false, background = false, restore = null } = {}) {
  if (!owner) isPrivate = profileOf(partition)?.isPrivate ?? isPrivate;
  prepare(partition, !owner);
  const tab = new Tab({ id, partition, label, owner, restore });
  tab.private = isPrivate || temporary;
  tab.temporary = temporary;
  tab.seen = Date.now();
  tabs.set(tab.id, tab);
  win.contentView.addChildView(tab.view, owner ? 0 : 1);
  tab.ready.then(() => place1(tab)).catch((e) => tab.addError('app', e.message));
  tab.wc.once('destroyed', () => {
    if (tabs.get(tab.id) !== tab) return;
    tabs.delete(tab.id);
    tab.closed = true;
    tab.removeAllListeners();
  });
  tab.on('change', reveal);
  for (const e of ['change', 'issues', 'requests']) tab.on(e, push);
  tab.wc.on('did-start-navigation', (d) => {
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
  tab.wc.on('focus', () => {
    if (!grid?.includes(tab.id) || active === tab.id) return;
    active = tab.id;
    push();
  });
  if (!owner) everyday(tab, isPrivate || temporary);
  tab.wc.on('input-event', (_e, input) => {
    if (['mouseDown', 'mouseUp', 'keyDown', 'rawKeyDown', 'gestureTap', 'touchEnd'].includes(input.type)) tab.gesture = Date.now();
  });
  tab.wc.on('did-create-window', (child, { url }) => {
    const name = () => !child.isDestroyed() && child.setTitle(hostOf(child.webContents.getURL() || url));
    child.on('page-title-updated', (e) => e.preventDefault());
    child.webContents.on('did-navigate', name);
    name();
    child.webContents.setWindowOpenHandler(({ url: next }) => {
      if (/^https?:/.test(next)) newTab({ partition, label, isPrivate, temporary }).open(next).catch(() => {});
      return { action: 'deny' };
    });
  });
  tab.wc.setWindowOpenHandler(({ url, disposition }) => {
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
      const beside = !owner && gridBy === 'tabs' && grid?.includes(tab.id) ? gridAll : null;
      const next = newTab({ partition, label, owner, isPrivate, temporary, background: !!beside || disposition === 'background-tab' });
      Object.assign(next, { openedBy: tab.id, agentName: tab.agentName, watched: owner ? () => inView(next) : undefined });
      next.open(url).catch(() => {});
      if (beside) setGrid(beside.flatMap((id) => (id === tab.id ? [id, next.id] : [id])));
    }
    return { action: 'deny' };
  });
  tab.wc.on('will-prevent-unload', (e) => {
    if (mayLeave(tab)) e.preventDefault();
  });
  tab.wc.on('will-navigate', (e, url) => {
    if (owner && !agentMayOpen(url)) e.preventDefault();
  });
  tab.wc.on('before-input-event', (e, input) => {
    if (isShortcut(input)) e.preventDefault();
  });
  if ((!owner && !background) || !active) activate(tab.id);
  push();
  return tab;
}

function everyday(tab, isPrivate) {
  const { wc } = tab;
  const follow = () => {
    tab.watch(isDev(tab)).catch(() => {});
    saveSession();
  };
  wc.on('page-favicon-updated', (_e, urls) => loadIcon(tab, urls).catch(() => {}));
  wc.on('audio-state-changed', push);
  wc.on('dom-ready', () => {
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
    if (!isPrivate) visited(url);
    follow();
  });
  wc.on('did-navigate-in-page', (_e, url, main) => {
    if (main) setTimeout(() => vault.settle(wc.id), 1500);
    if (main && !isPrivate) visited(url);
    follow();
  });
  wc.on('page-title-updated', (_e, title) => {
    if (!isPrivate) visited(wc.getURL(), title);
  });
  wc.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && (input.key.length === 1 && (!(input.meta || input.control) || input.key.toLowerCase() === 'v'))) tab.busy = true;
  });
  wc.on('context-menu', (_e, p) =>
    contextMenu(wc, p, {
      openTab: (url) => newTab({ partition: tab.partition, label: tab.label, isPrivate: tab.private, temporary: tab.temporary, background: true }).open(url).catch(() => {}),
      inspect: () => wc.inspectElement(p.x, p.y),
      onEdit: () => (tab.busy = true),
      search: { name: ENGINES[engine()][0], url: (text) => searchUrl(text, engine()) }
    })
  );
  wc.on('enter-html-full-screen', () => {
    tab.wasFull = win.isFullScreen();
    win.setFullScreen(true);
    full = tab;
    fillWindow();
  });
  wc.on('leave-html-full-screen', () => {
    full = null;
    if (!tab.wasFull) win.setFullScreen(false);
    place1(tab).catch(() => {});
  });
  wc.on('found-in-page', (_e, r) => chrome.webContents.send('found', { at: r.activeMatchOrdinal, of: r.matches }));
}

const fillWindow = () => {
  const { width, height } = win.getContentBounds();
  full?.view.setBounds({ x: 0, y: 0, width, height });
};

function activate(id) {
  if (asleep.has(id)) return wake(id);
  const last = tabs.get(active);
  if (last) last.seen = Date.now();
  if (last && last.id !== id) last.snapped = 0;
  if (last && last.id !== id && !grid && settings.get().pauseMedia && !last.owner && !last.floating && !keeps(last)) last.wc.executeJavaScript("document.querySelectorAll('video, audio').forEach((m) => m.pause())").catch(() => {});
  const tab = tabs.get(id);
  if (!tab) return;
  active = id;
  if (grid && !grid.includes(id)) swapIn(tab);
  if (!grid) win.contentView.addChildView(tab.view);
  if (floating) win.contentView.addChildView(chrome);
  arrange();
  push();
}

const blank = (tab) => tab.wc.isDestroyed() || /^(about:blank)?$/.test(tab.wc.getURL());
const place1 = (tab) => {
  const cell = grid && !isTest(tab) ? cells[tab.id] : null;
  if (!cell && grid?.includes(tab.id) && !isWatched(tab)) return Promise.resolve();
  if (tab.owner) return tab.layout(area && { ...area, y: area.y + shift }, null, cell && { ...cell, y: cell.y + shift });
  const box = cell ?? area;
  return tab.layout(box && { ...box, y: box.y + shift }, cell ? 1280 : null);
};
const arrange = () => {
  for (const t of tabs.values()) if (t !== full) place1(t).catch(() => {});
  reveal();
};

const samePerson = (a, b) => !a.owner && !b.owner && !a.temporary && !b.temporary && a.partition === b.partition;
const anyTab = (id) => tabs.get(id) ?? asleep.get(id);
const latest = (list) => list.reduce((best, t) => (!best || (t.seen ?? 0) > (best.seen ?? 0) ? t : best), null);

function swapIn(tab) {
  if (gridAll.includes(tab.id)) return setGrid(gridAll);
  if (gridBy === 'tabs' && blank(tab) && !isWatched(tab)) return setGrid([...gridAll, tab.id]);
  if (gridBy !== 'profiles' || tab.owner || tab.temporary) return setGrid(null);
  const old = gridAll.find((id) => anyTab(id) && samePerson(anyTab(id), tab));
  if (old) cells[tab.id] = cells[old];
  setGrid(old ? gridAll.map((id) => (id === old ? tab.id : id)) : [...gridAll, tab.id]);
}

function profileGrid() {
  const list = ordered().filter((t) => !t.owner && !t.temporary);
  const rows = allProfiles().map((p) => ({ p, mine: list.filter((t) => t.partition === p.partition) }));
  const few = rows.filter((r) => r.mine.length).length < 2;
  const ids = rows.filter((r) => r.mine.length || few).map(({ p, mine }) => {
    if (mine.length) return (mine.find((t) => t.id === active) ?? latest(mine)).id;
    const tab = newTab({ partition: p.partition, label: p.label, isPrivate: p.isPrivate, background: true });
    tab.filler = true;
    return tab.id;
  });
  setGrid(ids, 'profiles');
}

function setGrid(ids, by = gridBy) {
  gridAll = ids?.filter((id) => tabs.has(id) || asleep.has(id)) ?? [];
  const was = grid;
  const here = gridAll.indexOf(active);
  gridAt = here >= 0 ? Math.floor(here / PER_PAGE) : Math.min(gridAt, Math.max(0, Math.ceil(gridAll.length / PER_PAGE) - 1));
  grid = gridAll.length ? gridAll.slice(gridAt * PER_PAGE, (gridAt + 1) * PER_PAGE) : null;
  gridBy = grid ? by : 'tabs';
  if (!grid) gridAt = 0;
  if (grid && !grid.includes(active)) active = grid[0];
  for (const id of grid ?? []) if (asleep.has(id) && (!light() || id === active)) wake(id, true);
  for (const id of grid ?? []) if (stills.has(id)) chrome.webContents.send('thumb', { id, src: stills.get(id) });
  if (was && !grid) for (const t of [...tabs.values()]) if (t.filler && blank(t) && t.id !== active) closeTab(t.id, true);
  arrange();
  clearInterval(thumbs);
  if (grid) thumbs = setInterval(sendThumbs, ISOLATED ? 500 : 1200);
  push();
}
let thumbs = null;
let picturing = false;
async function picture(t) {
  const shrunk = !MAC && !isTest(t) && cells[t.id]?.width < 1280;
  const image = shrunk ? nativeImage.createFromBuffer(Buffer.from((await t.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 90 })).data, 'base64')) : await t.wc.capturePage();
  const css = image.getSize();
  if (!css.width || !css.height) return null;
  const dense = screen.getDisplayMatching(win.getBounds()).scaleFactor;
  const cell = cells[t.id] ?? { width: 720, height: 720 };
  const wanted = Math.round(Math.min(cell.width, (cell.height * css.width) / css.height) * dense);
  const source = Math.max(...image.getScaleFactors());
  const raw = nativeImage.createFromBitmap(image.toBitmap({ scaleFactor: source }), { width: Math.round(css.width * source), height: Math.round(css.height * source) });
  const fitted = raw.getSize().width > wanted ? raw.resize({ width: Math.max(wanted, 1), quality: 'best' }) : raw;
  return `data:image/jpeg;base64,${fitted.toJPEG(88).toString('base64')}`;
}
async function sendThumbs() {
  if (picturing || !win.isVisible() || win.isMinimized()) return;
  picturing = true;
  try {
    for (const id of grid ?? []) {
      const t = tabs.get(id);
      if (t && light() && !isWatched(t) && !blank(t) && !t.wc.isLoading() && t.id !== active && cells[t.id] && Date.now() - (t.snapped ?? 0) > (stills.has(t.id) ? 15_000 : 1000)) {
        await snap(t);
        reveal();
        push();
      }
      if (!t || !isTest(t) || blank(t)) continue;
      const src = await picture(t).catch(() => null);
      if (src && grid) chrome.webContents.send('thumb', { id, src });
    }
  } finally {
    picturing = false;
  }
}

const copyOf = (tab, extra = {}) => {
  const url = tab.wc.getURL();
  const next = newTab({ partition: tab.partition, label: tab.label, isPrivate: tab.private, temporary: tab.temporary, ...extra });
  next.open(url).catch(() => {});
  return next;
};

const reveal = () => {
  if (win.isDestroyed()) return;
  for (const t of tabs.values()) {
    const front = grid ? grid.includes(t.id) && !!cells[t.id] && !isTest(t) && !isStill(t) : t.id === active;
    const always = isWatched(t);
    t.view.setVisible(!blank(t) && !t.failed && (front || always));
    const stack = win.contentView.children;
    const over = stack.indexOf(t.view) > stack.indexOf(chrome);
    if (always && !front && over) win.contentView.addChildView(t.view, 0);
    else if (front && !over && !floating && t !== full) win.contentView.addChildView(t.view);
  }
};

function closeTab(id, sleeping = false) {
  if (!sleeping && asleep.delete(id)) {
    stills.delete(id);
    if (gridAll.includes(id)) setGrid(gridAll);
    saveSession();
    return push();
  }
  const tab = tabs.get(id);
  if (!tab) return;
  if (!sleeping && !tab.owner && !tab.private && !blank(tab)) closed.push({ url: tab.wc.getURL(), partition: tab.partition, label: tab.label });
  if (full === tab) full = null;
  if (offer?.tab === id) offer = null;
  if (grid?.includes(id)) {
    const next = gridBy === 'profiles' && !sleeping ? latest(ordered().filter((t) => t.id !== id && samePerson(t, tab))) : null;
    if (next) {
      cells[next.id] = cells[id];
      if (active === id) active = next.id;
    }
    if (!sleeping) setGrid(gridAll.flatMap((x) => (x === id ? (next ? [next.id] : []) : [x])));
  }
  if (!sleeping) stills.delete(id);
  tabs.delete(id);
  servers.delete(id);
  win.contentView.removeChildView(tab.view);
  tab.close();
  if (active === id) {
    active = null;
    const next = [...tabs.values()].filter((t) => !t.owner).at(-1) ?? [...asleep.values()].at(-1) ?? [...tabs.values()].at(-1);
    if (next) activate(next.id);
  }
  if (!sleeping && !tab.owner) saveSession();
  push();
}

const openPanel = (name) => {
  focusOn(chrome.webContents);
  chrome.webContents.send('panel', name);
};
const focusAddress = (text = null) => {
  focusOn(chrome.webContents);
  chrome.webContents.send('focus-url', text);
};

function reopen() {
  const last = closed.pop();
  if (last) newTab(last).open(last.url).catch(() => {});
}

const makeDefault = () => ['http', 'https'].forEach((p) => app.setAsDefaultProtocolClient(p));

function shortcut(input) {
  const key = input.key.toLowerCase();
  const tab = tabs.get(active);
  if (key === 't' && input.shift) reopen(); else if (key === 't') commands.new();
  else if (/^[1-9]$/.test(key)) activate((key === '9' ? visible().at(-1) : visible()[key - 1])?.id);
  else if (key === '[') tab?.wc.navigationHistory.goBack();
  else if (key === ']') tab?.wc.navigationHistory.goForward();
  else if (key === '0') tab?.wc.setZoomLevel(0);
  else if (key === '=' || key === '+') tab?.wc.setZoomLevel(Math.min(tab.wc.getZoomLevel() + 0.5, 5));
  else if (key === '-') tab?.wc.setZoomLevel(Math.max(tab.wc.getZoomLevel() - 0.5, -4));
  else if (key === 'd') commands.bookmark();
  else if (key === 'g' && input.shift) commands.grid();
  else if (key === 'p' && input.shift) focusAddress('>');
  else if (key === (MAC ? 'y' : 'h') || (key === 'h' && input.shift)) openPanel('history');
  else if (key === 'j') openPanel('downloads');
  else if (key === ',') openPanel('settings');
  else if (key === 's' && input.shift) openPanel('sketch');
  else if (key === 'n' && input.shift) commands.privateTab();
  else if (key === 'f') {
    focusOn(chrome.webContents);
    chrome.webContents.send('find');
  }
  else if (key === 'w') closeTab(active);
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
  const tab = tabs.get(active);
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
const separate = () => !!settings.get().separate;
function visible() {
  const here = tabs.get(active);
  const all = ordered();
  if (!separate() || grid || !here || here.owner) return all;
  return all.filter((t) => t.owner || (here.temporary ? t.temporary : t.partition === here.partition && !t.temporary));
}

function push() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    keepPicks();
    if (!chrome || chrome.webContents.isDestroyed()) return;
    const tab = tabs.get(active);
    chrome.webContents.send(
      'state',
      redact({
        active,
        dev: !!tab && !blank(tab) && (isDev(tab) || picks.some((p) => p.tab === tab.id && p.state !== 'received')),
        canBack: !!tab && tab.wc.navigationHistory.canGoBack(),
        canForward: !!tab && tab.wc.navigationHistory.canGoForward(),
        failed: tab?.failed ?? null,
        grid,
        gridBy,
        pages: grid ? Math.ceil(gridAll.length / PER_PAGE) : 0,
        page: gridAt,
        light: light(),
        offer: offer?.tab === active ? { user: offer.user, host: offer.host, update: offer.update } : null,
        speed: tab?.speed ?? null,
        floating: !!tab?.floating,
        environments: environments(),
        canSignIn: !!config.login,
        connected: !!settings.get().connected,
        update: updater.state(),
        agents: [...new Set([...live.values()].map((a) => a.name))],
        sessions: [...live].map(([id, a]) => ({ id, ...a, tabs: [...tabs.values()].filter((t) => t.owner === id).length })),
        engine: engine(),
        engines: Object.entries(ENGINES).map(([id, [name]]) => ({ id, name })),
        starred: !!tab && isBookmarked(tab.wc.getURL()),
        bookmarks: listBookmarks().slice(-12),
        recent: recent(),
        separate: separate(),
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
          size: grid ? (t.viewport?.width ?? null) : null,
          live: isTest(t),
          still: isStill(t),
          keep: keeps(t),
          agent: t.owner && (t.agentName ?? 'Agent'),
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
        profiles: allProfiles().map(({ id, label, color, isPrivate, fixed, partition }) => ({ id, label, color, isPrivate, fixed, start: id === startProfile().id, tabs: ordered().filter((t) => !t.owner && !t.temporary && t.partition === partition).length, account: accountOf(partition) })),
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
    area = { x: Math.round(a.x), y: Math.round(a.y), width: Math.round(a.width), height: Math.round(a.height) };
    cells = a.cells ?? {};
    arrange();
  },
  ready: () => {
    push();
    refreshServers();
  },
  new: ({ profile } = {}) => {
    const here = tabs.get(active);
    const p = allProfiles().find((x) => (profile ? x.id === profile : x.partition === here?.partition)) ?? startProfile();
    const tab = newTab({ partition: p.partition, label: p.label, isPrivate: p.isPrivate });
    if (p.url && profile) tab.open(p.url).catch((e) => tab.addError('app', e.message));
    else focusAddress(grid ? 'cell' : null);
  },
  pin: ({ id = active } = {}) => {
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
    const list = ordered().filter((x) => !x.owner);
    const after = list.slice(list.indexOf(t) + 1).filter((x) => !x.pinned);
    const others = list.filter((x) => x !== t && !x.pinned);
    const shut = (all) => () => all.forEach((x) => closeTab(x.id));
    Menu.buildFromTemplate([
      ...(t.owner ? [] : [{ label: t.pinned ? L('Unpin Tab') : L('Pin Tab'), click: () => commands.pin({ id }) }]),
      ...(t.owner ? [] : [{ label: L('Keep Running in the Background'), type: 'checkbox', checked: !!t.keep, click: () => commands.keep({ id }) }, { label: L`Keep All Tabs of ${labelOf(t)} Running`, type: 'checkbox', checked: (settings.get().keep ?? []).includes(t.partition), click: () => commands.keep({ id, profile: true }) }]),
      { label: L('Duplicate'), enabled: !!live && !t.owner && !blank(live), click: () => copyOf(live) },
      { label: grid?.includes(id) ? L('Remove From Grid') : L('Add to Grid'), click: () => commands.gridToggle({ id }) },
      ...(live ? [{ label: live.wc.isAudioMuted() ? L('Unmute Tab') : L('Mute Tab'), click: () => commands.mute({ id }) }] : []),
      { type: 'separator' },
      { label: L('Close Tab'), click: () => closeTab(id) },
      ...(t.owner ? [] : [{ label: L('Close Other Tabs'), enabled: others.length > 0, click: shut(others) }, { label: L('Close Tabs to the Right'), enabled: after.length > 0, click: shut(after) }])
    ]).popup();
  },
  sets: () => listSets().map((s) => ({ label: s.label, n: s.tabs.length, titles: s.tabs.map((t) => t.title || t.url) })),
  saveSet: ({ label }) =>
    saveSet(label, ordered().filter((t) => !t.owner && !t.temporary && (t.url ?? t.wc.getURL()).startsWith('http')).map((t) => ({ title: withoutSecrets(t.title ?? t.wc.getTitle()), url: withoutSecrets(t.url ?? t.wc.getURL()), partition: t.partition, label: t.label, isPrivate: t.isPrivate ?? t.private, icon: (t.icon ?? '').length < 12_000 ? t.icon : null }))),
  dropSet: ({ label }) => dropSet(label),
  openSet: ({ label }) => {
    const known = new Set([USER, ...allProfiles().map((p) => p.partition)]);
    const ids = (listSets().find((s) => s.label === label)?.tabs ?? []).map((t) => {
      const id = `t${++seq}`;
      asleep.set(id, { ...t, id, ...(known.has(t.partition) || t.partition.startsWith('persist:me-') ? {} : { partition: USER, label: 'Default', isPrivate: false }) });
      return id;
    });
    if (ids.length) activate(ids[0]);
    saveSession();
    push();
  },
  reader: async () => {
    const tab = tabs.get(active);
    if (!tab || blank(tab) || tab.owner) return;
    const r = await tab.wc.executeJavaScript(READER, true).catch(() => 'none');
    return r === 'none' ? { error: L('No article found on this page.') } : {};
  },
  translate: () => {
    const tab = tabs.get(active);
    if (!tab || blank(tab) || tab.owner) return;
    if (tab.private || isDev(tab)) return { error: L('Only public pages can be translated.') };
    newTab({ partition: tab.partition, label: tab.label }).open(`https://translate.google.com/translate?sl=auto&tl=${app.getLocale().split('-')[0]}&u=${encodeURIComponent(withoutSecrets(tab.wc.getURL()))}`).catch(() => {});
  },
  storage: () => {
    const tab = tabs.get(active);
    return tab && !blank(tab) && !tab.owner ? readStorage(tab).catch(() => []) : [];
  },
  setStorage: (x) => writeStorage(tabs.get(active), x),
  dropStorage: (x) => dropStorage(tabs.get(active), x),
  privateTab: () => {
    newTab({ partition: `temporary-${++seq}`, label: L('Private'), temporary: true });
    focusAddress();
  },
  openAs: ({ profile }) => {
    const tab = tabs.get(active);
    const p = allProfiles().find((x) => x.id === profile);
    if (tab && p && !blank(tab)) copyOf(tab, { partition: p.partition, label: p.label, isPrivate: p.isPrivate, temporary: false });
  },
  openOn: ({ url }) => {
    const tab = tabs.get(active);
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
  separate: ({ on }) => {
    settings.set({ ...settings.get(), separate: !!on });
    push();
  },
  switchProfile: ({ id }) => {
    const p = allProfiles().find((x) => x.id === id);
    if (!p) return;
    const mine = ordered().filter((t) => !t.owner && !t.temporary && t.partition === p.partition);
    const next = mine.sort((a, b) => (b.id === active) - (a.id === active) || (b.seen ?? 0) - (a.seen ?? 0))[0];
    if (next) activate(next.id);
    else commands.new({ profile: id });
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
    const { response } = await dialog.showMessageBox(win, { type: 'question', message: L`Sign ${p.label} out of every site?`, detail: L('Cookies and site data of this profile are erased and its tabs reload. Bookmarks, history and saved passwords are kept.'), buttons: [L('Sign Out Everywhere'), L('Cancel')], defaultId: 1, cancelId: 1 });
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
    const { response } = await dialog.showMessageBox(win, { type: 'question', message: L`Delete the profile ${p.label}?`, detail: L('Its tabs close and its sign-ins are erased. Saved passwords and bookmarks are kept.'), buttons: [L('Delete Profile'), L('Cancel')], defaultId: 1, cancelId: 1 });
    if (response) return;
    for (const t of ordered()) if (t.partition === p.partition) closeTab(t.id);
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
    if (grid && !by) return setGrid(null);
    if (by) settings.set({ ...settings.get(), gridBy: by === 'profiles' ? 'profiles' : 'tabs' });
    if (settings.get().gridBy === 'profiles' && allProfiles().length > 1) return profileGrid();
    const all = visible().filter((t) => asleep.has(t.id) || !blank(t));
    if (!all.length) return notify(L('Open a page first'));
    setGrid(all.map((t) => t.id), 'tabs');
  },
  gridPage: ({ at }) => {
    if (!grid || !(at >= 0) || at * PER_PAGE >= gridAll.length) return;
    activate(gridAll[at * PER_PAGE]);
  },
  light: ({ on } = {}) => {
    settings.set({ ...settings.get(), light: on ?? !light() });
    if (grid) setGrid(gridAll);
    push();
  },
  keep: ({ id = active, profile } = {}) => {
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
  gridToggle: ({ id }) => grid && gridBy === 'profiles' && !grid.includes(id) ? activate(id) : setGrid(grid ? (gridAll.includes(id) ? gridAll.filter((x) => x !== id) : [...gridAll, id]) : [...new Set([active, id])]),
  sizes: () => {
    const tab = tabs.get(active);
    if (!tab || blank(tab) || tab.owner) return;
    const made = [{ width: 1440 }, { width: 768, height: 1024, mobile: true }, { width: 390, height: 844, mobile: true }].map((v) => {
      const t = copyOf(tab, { background: true });
      t.viewport = v;
      return t.id;
    });
    setGrid(made, 'tabs');
  },
  speed: ({ speed }) => tabs.get(active)?.setSpeed(speed).then(push),
  curl: async ({ seq: at }) => {
    const tab = tabs.get(active);
    const q = tab?.requests.find((x) => x.seq === at);
    if (!q?.headers) return false;
    const cookies = await tab.wc.session.cookies.get({ url: q.url });
    const sh = (x) => `'${String(x).replaceAll("'", "'\\''")}'`;
    const headers = Object.entries({ ...q.headers, ...(cookies.length && { cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; ') }) }).filter(([k]) => !k.startsWith(':'));
    clipboard.writeText(['curl', sh(q.url), '-X', q.method, ...headers.flatMap(([k, v]) => ['-H', sh(`${k}: ${v}`)]), ...(q.post ? ['--data-raw', sh(q.post)] : [])].join(' '));
    return true;
  },
  signInAs: async ({ account }) => {
    const here = tabs.get(active);
    const base = here && isDev(here) && !blank(here) ? new URL(here.wc.getURL()).origin : config.defaultBase;
    if (!config.login || !base) return { error: L('config.mjs has no login function.') };
    if (!goodAccount(account.trim())) return { error: L('That is not an account name.') };
    const partition = `persist:me-${account.trim().toLowerCase()}@@${new URL(base).host}`;
    const tab = newTab({ partition, label: account.trim() });
    try {
      await signIn(tab, partition, account.trim(), base, here && !blank(here) ? new URL(here.wc.getURL()).pathname : '/');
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
  importLogins: () => vault.importCsv(win).then((n) => ({ n }), (e) => ({ error: e.message })),
  openAnyway: () => {
    const tab = tabs.get(active);
    if (tab?.failed?.reason !== 'DANGEROUS') return;
    guard.allow(tab.failed.url);
    tab.open(tab.failed.url).catch(() => {});
  },
  drop: ({ height }) => {
    const next = Math.max(0, Math.min(2000, Math.round(height)));
    if (next === shift) return;
    shift = next;
    arrange();
  },
  float: ({ on }) => {
    if (floating === !!on) return;
    floating = !!on;
    if (floating) win.contentView.addChildView(chrome);
    else {
      win.contentView.addChildView(chrome, 0);
      reveal();
    }
  },
  activate: ({ id }) => activate(id),
  close: ({ id }) => closeTab(id),
  go: ({ url }) => {
    let u = url.trim();
    if (/^\d{4,5}(\/|$)/.test(u)) u = `http://localhost:${u}`;
    else if (/^(localhost|127\.)/.test(u)) u = `http://${u}`;
    else if (!/^https?:\/\//.test(u)) u = /^[^\s/]+\.[a-z]{2,}(\/|$|:)/i.test(u) ? `https://${u}` : searchUrl(u, engine());
    if (isBlocked(u)) return { error: L('This host is blocked in config.mjs.') };
    const tab = tabs.get(active) ?? startTab();
    tab.open(u).then(refreshServers).catch((e) => tab.addError('app', e.message));
  },
  move: ({ id, before }) => moveTab(id, before),
  mute: ({ id }) => {
    const wc = tabs.get(id)?.wc;
    wc?.setAudioMuted(!wc.isAudioMuted());
    push();
  },
  suggest: ({ text }) => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    const open = ordered().filter((t) => t.id !== active).map((t) => ({ tab: t.id, url: t.url ?? t.wc.getURL(), title: t.title ?? t.wc.getTitle(), label: labelOf(t) }));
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
    const tab = tabs.get(active);
    if (!tab || blank(tab)) return;
    clipboard.writeText(cleanUrl(tab.wc.getURL()));
    notify(L('Copied the link without tracking'));
  },
  tidy: () => {
    const seen = new Map();
    const list = ordered().filter((t) => !t.owner && (t.url ?? t.wc.getURL()).startsWith('http'));
    const extra = [];
    for (const t of list.sort((a, b) => (b.id === active) - (a.id === active) || !!b.pinned - !!a.pinned)) {
      const key = `${t.partition} ${t.url ?? t.wc.getURL()}`;
      if (!seen.has(key)) seen.set(key, t);
      else if (!t.pinned && !t.busy) extra.push(t.id);
    }
    extra.forEach((id) => closeTab(id));
    notify(extra.length ? L`Closed ${extra.length} duplicate ${extra.length === 1 ? 'tab' : 'tabs'}` : L('No duplicate tabs'));
  },
  playback: async ({ rate }) => {
    const tab = tabs.get(active);
    if (!tab || blank(tab) || ![1, 1.25, 1.5, 1.75, 2].includes(rate)) return;
    const n = await tab.wc.executeJavaScript(`[...document.querySelectorAll('video, audio')].map((v) => (v.playbackRate = ${rate})).length`, true).catch(() => 0);
    notify(n ? L`Playing at ${rate}×` : L('There is no video on this page'));
  },
  pdf: async () => {
    const tab = tabs.get(active);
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
  syncChoose: () => sync.choose(win).then(() => sync.view(), (e) => ({ ...sync.view(), error: e.message })),
  syncNow: () => sync.run().then(() => sync.view()),
  syncStop: () => (sync.stop(), sync.view()),
  bookmark: () => {
    const tab = tabs.get(active);
    if (tab) toggleBookmark(tab.wc.getURL(), tab.wc.getTitle());
    push();
  },
  find: ({ text, next, back }) => {
    const wc = tabs.get(active)?.wc;
    if (!wc) return;
    if (text) wc.findInPage(text, { findNext: !next, forward: !back });
    else wc.stopFindInPage('keepSelection');
  },
  tool: async ({ name }) => {
    const tab = tabs.get(active);
    if (!Object.hasOwn(pageTools, name)) return;
    if (!tab || tab.owner || !/^https?:/.test(tab.wc.getURL())) return { error: L('Open a page first.') };
    return Promise.resolve(pageTools[name](tab, { win, notify })).then(() => ({}), (e) => ({ error: e.message }));
  },
  reopen: () => reopen(),
  clearHistory: () => clearHistory(win),
  browsers: () => browsersHere(),
  importBookmarks: ({ name }) => importBookmarks(name, addBookmarks).then(notify),
  settings: async () => ({
    theme: nativeTheme.themeSource,
    lang: settings.get().lang ?? 'system',
    engine: engine(),
    restore: settings.get().restore !== false,
    separate: separate(),
    sleep: sleepMinutes(),
    light: light(),
    pauseMedia: !!settings.get().pauseMedia,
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
  setting: async ({ name, value }) => {
    const allowed = { theme: ['system', 'light', 'dark'], restore: [true, false], offer: [true, false], lang: ['system', 'en', 'vi'], sleep: [0, 5, 10, 30, 60], pauseMedia: [true, false] };
    if (!allowed[name]?.includes(value)) return;
    settings.set({ ...settings.get(), [name]: value });
    if (name === 'theme') nativeTheme.themeSource = value;
    if (name === 'lang') {
      const before = globalThis.pairLang;
      speak();
      if (before !== globalThis.pairLang) {
        chrome.webContents.once('did-finish-load', () => setTimeout(() => chrome.webContents.send('panel', 'settings'), 150));
        setTimeout(loadShell, 50);
      }
    }
    push();
  },
  downloadsTo: async () => {
    const { filePaths } = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: DOWNLOADS });
    if (!filePaths[0]) return DOWNLOADS;
    settings.set({ ...settings.get(), downloads: filePaths[0] });
    return useDownloads(filePaths[0]);
  },
  makeDefault: () => makeDefault(),
  openData: () => shell.openPath(HOME),
  releases: () => shell.openExternal('https://github.com/DinhVietKhoi/pair-browser/releases'),
  pip: async () => {
    const tab = tabs.get(active);
    if (!tab || blank(tab)) return;
    const now = await tab.wc.executeJavaScript(`(async () => { if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return 'off'; } const v = [...document.querySelectorAll('video')].filter((x) => x.readyState > 1).sort((a, b) => b.clientWidth - a.clientWidth)[0]; if (!v) return 'none'; v.disablePictureInPicture = false; await v.requestPictureInPicture(); return 'on'; })()`, true).catch((e) => e.message);
    if (now === 'none') notify(L('There is no video on this page'));
    else if (!['on', 'off'].includes(now)) notify(L`Picture in picture did not start: ${now}`);
    tab.floating = now === 'on';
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
  testViewport: ({ token, size }) => tabs.get(testTabs.get(token))?.setViewport({ ...size, exact: true }),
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
  dropBookmark: ({ url }) => {
    dropBookmark(url);
    push();
  },
  downloads: () => listDownloads(),
  openDownload: ({ path }) => listDownloads().some((d) => d.path === path) && shell.showItemInFolder(path),
  showDownload: () => saved && shell.showItemInFolder(saved),
  back: () => tabs.get(active)?.wc.navigationHistory.goBack(),
  forward: () => tabs.get(active)?.wc.navigationHistory.goForward(),
  reload: () => {
    const tab = tabs.get(active);
    if (tab?.failed) tab.open(tab.failed.url).catch(() => {});
    else tab?.wc.reload();
  },
  devtools: () => tabs.get(active)?.wc.toggleDevTools(),
  viewport: ({ width }) => tabs.get(active)?.setViewport(width ? { width } : null).then(push),
  theme: async () => {
    const tab = tabs.get(active);
    if (!tab) return;
    const now = await tab.cdp('Runtime.evaluate', { expression: `localStorage.getItem(${JSON.stringify(config.themeKey ?? 'theme')})`, returnByValue: true });
    await tab.setTheme(now.result.value === 'dark' ? 'light' : 'dark');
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
    const tab = tabs.get(active);
    if (!tab || blank(tab) || tab.owner) return { error: L('Open a page first.') };
    return openReact(tab, { show: process.env.PAIR_HIDDEN !== '1' }).then(() => ({}), (e) => ({ error: e.message }));
  },
  record: async () => {
    const tab = tabs.get(active);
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
    const tab = tabs.get(active);
    if (!p?.steps || !tab || tab.owner) return { error: L('Open a page first.') };
    if (tab.wc.getURL() !== p.url) await tab.open(p.url);
    const r = await tab.act(p.steps.filter((s) => s.value !== '[hidden]'), { timeout: 15_000 });
    return r.ok ? { done: r.done } : { error: L`Step ${r.failed.step} did not work: ${r.failed.error}` };
  },
  snap: async () => {
    const tab = tabs.get(active);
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
    const tab = tabs.get(active);
    forAgent(addPick(tab, { kind: 'sketch', url: tab?.wc.getURL() ?? '', shot: path, note, state: 'sent' }));
    push();
  },
  sendErrors: () => {
    const tab = tabs.get(active);
    if (!tab?.errors.length) return;
    addPick(tab, { kind: 'errors', url: tab.wc.getURL(), note: 'Look into these errors', state: 'sent', errors: tab.errors.slice(-20).map((e) => `${e.kind}: ${e.text}`) });
    push();
  },
  clearErrors: () => {
    const tab = tabs.get(active);
    if (tab) tab.errors = [];
    push();
  },
  mock: ({ operation, path, method, mode }) => {
    const tab = tabs.get(active);
    if (!tab) return;
    const rest = tab.mocks.filter((m) => (path ? m.path !== path || m.method !== method : m.operation !== operation));
    return tab.setMocks(mode ? [...rest, { ...(path ? { path, method } : { operation }), mode, ...(mode === 'slow' && { delayMs: 5000 }) }] : rest).then(push);
  },
  ads: async () => {
    await ads.toggle();
    push();
    const tab = tabs.get(active);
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
  const tab = id === 'active' ? tabs.get(active) : tabs.get(id);
  if (!tab) throw new Error(`no tab ${id}`);
  if (tab.private) throw new Error('this tab uses a private profile');
  if (tab.owner && tab.owner !== client.id) throw new Error('this tab belongs to another session');
  if (!tab.owner && !agentMayOpen(tab.wc.getURL())) throw new Error('this tab shows a site outside agentHosts, so agents cannot see it');
  return tab;
}

function agentTab(client, options) {
  if (agentTabs() >= MAX_AGENT_TABS) throw new Error(`${MAX_AGENT_TABS} agent tabs are already open, close some first`);
  const current = tabs.get(active);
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
  if (app.isPackaged) for (const name of ['mcp.mjs', 'playwright.mjs']) copyFileSync(join(ROOT, 'dist', name), join(HOME, name));
  writeFileSync(LAUNCH, JSON.stringify({ command, args: app.isPackaged ? [] : [ROOT] }));
  return setups(command, script, process.platform === 'win32');
}

function signIn(tab, partition, account, base, path) {
  const url = new URL(path, base).href;
  return config.login({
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
    devServer
  });
}

const tools = {
  hello(client, { name, folder }) {
    if (!settings.get().connected) settings.set({ ...settings.get(), connected: true });
    client.name = [[/claude/i, 'Claude'], [/codex/i, 'Codex'], [/gemini/i, 'Gemini'], [/cursor/i, 'Cursor'], [/visual studio code|vscode/i, 'VS Code']].find(([re]) => re.test(name))?.[1] ?? String(name).slice(0, 24);
    live.set(client.id, { name: client.name, folder: String(folder ?? '').slice(0, 60) });
    push();
    return {};
  },
  async login_as(client, { account, base = config.defaultBase, path = '/' }) {
    if (!config.login) throw new Error('config.mjs has no login function');
    if (!base) throw new Error('pass base, or set defaultBase in config.mjs');
    check(new URL(path, base).href);
    if (!goodAccount(account)) throw new Error('account may only hold letters, digits, spaces and _ . @ + -');
    const partition = `persist:acc-${account.toLowerCase()}@@${new URL(base).host}`;
    if ([...tabs.values()].some((t) => t.partition.startsWith(`persist:acc-${account.toLowerCase()}@@`) && t.owner && t.owner !== client.id)) throw new Error(`${account} is in use by another session, pick another test account`);
    const current = mine(client).find((t) => t.partition === partition);
    const tab = current ?? agentTab(client, { partition, label: account });
    try {
      tab.signingIn = true;
      const result = await signIn(tab, partition, account, base, path);
      tab.signingIn = false;
      check(tab.wc.getURL());
      return { login: result?.reused ? 'reused session' : 'signed in', ...(await view(tab)) };
    } catch (e) {
      tab.signingIn = false;
      if (!current || !agentMayOpen(tab.wc.getURL())) closeTab(tab.id);
      throw e;
    }
  },
  async open(client, { url, tab: id, new_tab: fresh }) {
    const current = id ? writable(client, id) : mine(client).at(-1);
    const full = current && url.startsWith('/') ? new URL(url, current.wc.getURL()).href : url;
    check(full);
    const tab = !current || fresh ? agentTab(client, { partition: current?.partition ?? `agent-${client.id}`, label: current?.label ?? 'not signed in' }) : current;
    const r = await tab.open(full);
    return { ...(await view(tab, r)), requests: tab.listRequests({ since: r.mark }).map((x) => `${x.op} ${x.status}`), mark: r.mark };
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
    const result = await t.act(steps, { timeout });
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
  async console_errors(client, { tab, since = 0 }) {
    const t = readable(client, tab);
    const overlay = await t.call('overlay').catch(() => []);
    const errors = t.errors.filter((e) => e.seq > since).slice(-40);
    return { errors: errors.map((e) => ({ kind: e.kind, text: e.text, ...(e.count > 1 && { count: e.count }) })), ...(overlay.length && { overlay }) };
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
    t.wc.reload();
    await sleep(200);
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
    const key = JSON.stringify(config.themeKey ?? 'theme');
    const kept = themes && (await t.evaluate(`localStorage.getItem(${key})`)).value;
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
        t.wc.reload();
        await sleep(200);
        await t.settle(undefined, { fresh: true });
      }
    }
    const same = themes?.length > 1 && new Set(results.map((r) => r.background)).size === 1;
    return { url: t.wc.getURL(), results, ...(same && { note: 'the page background is the same in both themes: the theme may not have switched, check themeKey in config.mjs' }) };
  },
  compare: (_client, { before, after }) => compare(before, after),
  async tabs(client) {
    await refreshServers();
    const list = [...tabs.values()].filter((t) => !t.private && (t.owner ? t.owner === client.id : agentMayOpen(t.wc.getURL())));
    return { active: list.some((t) => t.id === active) ? active : null, tabs: list.map((t) => ({ id: t.id, url: t.wc.getURL(), title: t.wc.getTitle(), account: t.label, access: t.owner ? 'own' : 'read-only', ...(servers.get(t.id) && { server: servers.get(t.id) }) })) };
  },
  close(client, { tab }) {
    const list = tab ? [writable(client, tab)] : mine(client);
    list.forEach((t) => closeTab(t.id));
    return { closed: list.map((t) => t.id) };
  }
};

const bringUp = () => {
  if (!win) return;
  app.dock?.show();
  win.show();
  win.focus();
};
const openOutside = (url) => /^https?:/.test(url ?? '') && app.whenReady().then(() => setTimeout(() => {
  startTab().open(url).catch(() => {});
  bringUp();
}, chrome ? 0 : 500));
app.on('open-url', (e, url) => {
  e.preventDefault();
  openOutside(url);
});
app.on('second-instance', (_e, argv) => {
  openOutside(argv.find((a) => /^https?:/.test(a)));
  bringUp();
});
app.on('activate', () => bringUp());
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => stopWorker());
process.on('uncaughtException', (e) => {
  console.error(e);
  appendFileSync(join(HOME, 'errors.log'), `${new Date().toISOString()} ${e.stack}\n`);
});

app.whenReady().then(() => {
  speak();
  mkdirSync(HOME, { recursive: true });
  nativeTheme.themeSource = settings.get().theme ?? 'system';
  if (settings.get().downloads && existsSync(settings.get().downloads)) useDownloads(settings.get().downloads);
  connect = installMcp();
  const away = process.env.PAIR_HIDDEN === 'away';
  const hidden = process.env.PAIR_HIDDEN === '1' || away;
  win = new BaseWindow({ width: 1680, height: 1000, minWidth: 900, minHeight: 600, title: 'Pair Browser', icon: join(ROOT, 'assets', 'icon.png'), show: !hidden, ...(MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 12 } } : { titleBarStyle: 'hidden', titleBarOverlay: true, autoHideMenuBar: true }) });
  const paintTitleBar = () => win.setTitleBarOverlay({ color: nativeTheme.shouldUseDarkColors ? '#12101c' : '#e9e7f3', symbolColor: nativeTheme.shouldUseDarkColors ? '#efecfb' : '#1c1830', height: 40 });
  if (!MAC) {
    paintTitleBar();
    nativeTheme.on('updated', paintTitleBar);
  }
  if (away) {
    const { bounds } = screen.getPrimaryDisplay();
    win.setPosition(bounds.x + bounds.width - 1, bounds.y + bounds.height - 1);
    win.setIgnoreMouseEvents(true);
    win.showInactive();
  }
  const paintBack = () => win.contentView.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#12101c' : '#e9e7f3');
  paintBack();
  nativeTheme.on('updated', paintBack);
  if (hidden && !MAC) win.showInactive();
  if (hidden) app.dock?.hide();
  else app.dock?.setIcon(fileURLToPath(new URL('../../assets/icon.png', import.meta.url)));
  chrome = new WebContentsView({ webPreferences: { preload: join(UI, 'preload.cjs'), sandbox: true, contextIsolation: true } });
  chrome.setBackgroundColor('#00000000');
  win.contentView.addChildView(chrome);
  const fit = () => {
    const [width, height] = win.getContentSize();
    chrome.setBounds({ x: 0, y: 0, width, height });
  };
  fit();
  win.on('resize', () => {
    fit();
    fillWindow();
  });
  area = { x: 0, y: 84, width: 1320, height: 916 };
  loadShell();
  chrome.webContents.on('will-navigate', (e) => e.preventDefault());
  chrome.webContents.on('before-input-event', (e, input) => {
    if (isShortcut(input)) e.preventDefault();
  });
  ipcMain.on('test:leave', async (e) => {
    const [token, id] = [...testTabs].find(([, i]) => tabs.get(i)?.wc === e.sender) ?? [];
    const answer = token ? await chrome.webContents.executeJavaScript(`window.pairLeave?.(${JSON.stringify(token)})`).catch(() => true) : true;
    if (tabs.has(id)) tabs.get(id).leave = answer !== false;
    e.returnValue = null;
  });
  ipcMain.on('tab:waking', (e) => {
    const tab = [...tabs.values()].find((t) => t.wc === e.sender);
    e.returnValue = tab?.waking ?? null;
    if (tab) tab.waking = null;
  });
  ipcMain.handle('cmd', (e, name, args) => (e.sender === chrome.webContents && Object.hasOwn(commands, name) ? commands[name](args ?? {}) : undefined));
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
  if (settings.get().restore === false) startTab();
  else if (!hidden || lastSession.get().tabs.length) restoreSession();
  setInterval(() => sleepIdle().catch(() => {}), 60_000);
  startBridge(createEndpoint(), tools, (client) => {
    live.delete(client.id);
    mine(client).forEach((t) => closeTab(t.id));
    push();
  }, redact);
  setInterval(refreshServers, 15_000);
  if (config.progress && !ISOLATED) {
    setInterval(() => readsFolders() && readProgress(), 3000);
    if (readsFolders()) readProgress();
  }
});
