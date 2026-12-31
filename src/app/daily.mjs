import '../ui/lang.js';
import { cleanUrl } from './find.mjs';
import { withoutSecrets } from './policy.mjs';
import { withoutText } from './translate.mjs';
import { app, clipboard, dialog, Menu, shell, systemPreferences } from 'electron';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, parse } from 'node:path';
import { DOWNLOADS, SHOTS } from './config.mjs';

const file = (name) => join(app.getPath('userData'), `${name}.json`);
app.setMaxListeners(40);
export function store(name, initial) {
  let value = initial;
  let timer = null;
  try {
    value = JSON.parse(readFileSync(file(name), 'utf8'));
  } catch {}
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    writeFileSync(`${file(name)}.tmp`, JSON.stringify(value), { mode: 0o600 });
    renameSync(`${file(name)}.tmp`, file(name));
  };
  app.on('before-quit', () => timer && flush());
  return {
    get: () => value,
    flush: () => timer && flush(),
    set(next) {
      value = next;
      timer ??= setTimeout(flush, 800);
    }
  };
}

const history = store('history', {});
export const bookmarks = store('bookmarks', []);
const faces = store('icons', {});
const downloads = [];
const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
};
export function keepIcon(url, icon) {
  const all = faces.get();
  const host = hostOf(url);
  if (!host || !icon || icon.length > 12_000 || all[host] === icon) return;
  delete all[host];
  all[host] = icon;
  const hosts = Object.keys(all);
  if (hosts.length > 150) delete all[hosts[0]];
  faces.set(all);
}
const faceOf = (url) => faces.get()[hostOf(url)] ?? null;
export const listDownloads = () => downloads.slice(-50).reverse();
export function listHistory(text = '') {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return Object.entries(history.get())
    .filter(([url, h]) => words.every((w) => `${url} ${h.title}`.toLowerCase().includes(w)))
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, 150)
    .map(([url, h]) => ({ url, title: h.title, at: h.at, icon: faceOf(url) }));
}
export function forget(url) {
  const all = history.get();
  delete all[url];
  history.set(all);
}
export const sets = store('tab-sets', []);
export const listSets = () => sets.get();
export function saveSet(name, tabs) {
  const label = String(name ?? '').trim().slice(0, 60);
  if (!label) return { error: L('Give it a name.') };
  if (!tabs.length) return { error: L('There are no open pages to save.') };
  sets.set([...sets.get().filter((s) => s.label !== label), { label, tabs }]);
  return {};
}
export const dropSet = (label) => sets.set(sets.get().filter((s) => s.label !== label));
const permissions = store('permissions', {});
export const lastSession = store('session', { tabs: [], active: 0 });

export function visited(address, name) {
  const title = name && withoutText(withoutSecrets(name));
  const url = withoutText(withoutSecrets(address));
  if (!/^https?:/.test(url)) return;
  const all = history.get();
  all[url] = { title: title || all[url]?.title || '', n: (all[url]?.n ?? 0) + (title ? 0 : 1), at: Date.now() };
  const keys = Object.keys(all);
  if (keys.length > 5000) for (const k of keys.sort((a, b) => all[a].at - all[b].at).slice(0, 500)) delete all[k];
  history.set(all);
}

export function suggest(text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const saved = new Set(bookmarks.get().map((b) => b.url));
  const all = { ...Object.fromEntries(bookmarks.get().map((b) => [b.url, { title: b.title, n: 0, at: 0 }])), ...history.get() };
  return Object.entries(all)
    .filter(([url, h]) => words.every((w) => `${url} ${h.title}`.toLowerCase().includes(w)))
    .sort(([a, x], [b, y]) => saved.has(b) - saved.has(a) || y.n - x.n || y.at - x.at)
    .slice(0, 8)
    .map(([url, h]) => ({ url, title: h.title }));
}

export const recent = () => {
  const seen = new Set();
  return Object.entries(history.get())
    .sort(([, a], [, b]) => b.at - a.at)
    .filter(([url, h]) => h.title && !seen.has(h.title) && seen.add(h.title) && !isBookmarked(url))
    .slice(0, 6)
    .map(([url, h]) => ({ url, title: h.title, icon: faceOf(url) }));
};
export const isBookmarked = (url) => bookmarks.get().some((b) => b.url === url);
export const listBookmarks = () => bookmarks.get().map((b) => ({ ...b, mark: markOf(b.url), icon: faceOf(b.url) }));
const markOf = (url) => createHash('sha1').update(url).digest('hex').slice(0, 10);
export const addressOf = ({ mark, url }) => (mark && bookmarks.get().find((b) => markOf(b.url) === mark)?.url) || url;
export const dropBookmark = (url) => bookmarks.set(bookmarks.get().filter((b) => b.url !== url));
export function toggleBookmark(url, title) {
  if (!/^https?:/.test(url)) return;
  bookmarks.set(isBookmarked(url) ? bookmarks.get().filter((b) => b.url !== url) : [...bookmarks.get(), { url, title }]);
}
export function addBookmarks(list) {
  const known = new Set(bookmarks.get().map((b) => b.url));
  const fresh = list.filter((b) => !known.has(b.url) && known.add(b.url));
  bookmarks.set([...fresh, ...bookmarks.get()]);
  return fresh.length;
}
export async function clearHistory(win) {
  const { response } = await dialog.showMessageBox(win, { type: 'question', message: L('Clear browsing history?'), detail: L('Bookmarks, sign-ins and open tabs are kept.'), buttons: [L('Clear'), L('Cancel')], defaultId: 1, cancelId: 1 });
  if (response === 0) history.set({});
}

const ASK = { media: 'use your camera or microphone', geolocation: 'know your location', notifications: 'show notifications', openExternal: 'open another app', 'clipboard-read': 'read what you copied', midi: 'use MIDI devices' };
const FREE = ['clipboard-sanitized-write', 'fullscreen', 'pointerLock'];
export const alreadyMayUse = (origin, permission) => FREE.includes(permission) || permissions.get()[`${origin.replace(/\/$/, '')} ${permission}`] === true;
export async function mayUse(win, page, permission, details) {
  if (FREE.includes(permission)) return true;
  if (!ASK[permission] || !/^https?:/.test(page)) return false;
  const origin = new URL(details.securityOrigin || details.requestingUrl || page).origin;
  const key = `${origin} ${permission}${permission === 'openExternal' ? ` ${details.externalURL?.split(':')[0]}` : ''}`;
  let answer = permissions.get()[key];
  if (answer === undefined) {
    const target = permission === 'openExternal' ? `\n${details.externalURL}` : '';
    const { response, checkboxChecked } = await dialog.showMessageBox(win, { type: 'question', message: L`${origin} wants to ${L(ASK[permission])}.`, detail: target.trim(), buttons: [L('Allow'), L('Block')], defaultId: 1, cancelId: 1, checkboxLabel: L('Remember for this site'), checkboxChecked: permission !== 'openExternal' });
    answer = response === 0;
    if (checkboxChecked) permissions.set({ ...permissions.get(), [key]: answer });
  }
  if (answer && permission === 'media' && process.platform === 'darwin') for (const t of details.mediaTypes ?? []) if (!(await systemPreferences.askForMediaAccess(t === 'video' ? 'camera' : 'microphone'))) return false;
  return answer;
}

export function handleDownloads(session, own, notify, forTest) {
  session.on('will-download', (_e, item) => {
    if (forTest) return forTest(item);
    const dir = own ? DOWNLOADS : SHOTS;
    mkdirSync(dir, { recursive: true });
    const { name, ext } = parse(item.getFilename());
    let path = join(dir, name + ext);
    for (let i = 1; existsSync(path); i++) path = join(dir, `${name} (${i})${ext}`);
    item.setSavePath(path);
    const entry = { name: `${name}${ext}`, path, state: 'running', at: Date.now(), size: item.getTotalBytes(), from: hostOf(item.getURL()) };
    if (own) downloads.push(entry);
    notify(L`Downloading ${name}${ext}`);
    item.once('done', (_ev, state) => {
      Object.assign(entry, { state, size: item.getReceivedBytes() });
      notify(state === 'completed' ? L`Saved ${name}${ext}` : L`Download failed: ${name}${ext}`, state === 'completed' ? path : null);
    });
  });
}

export function contextMenu(wc, p, { openTab, inspect, onEdit, search, translate }) {
  const items = [];
  const group = (...list) => list.length && items.push(...(items.length ? [{ type: 'separator' }] : []), ...list);
  if (/^https?:/.test(p.linkURL)) group({ label: L('Open Link in New Tab'), click: () => openTab(p.linkURL) }, { label: L('Copy Link'), click: () => clipboard.writeText(p.linkURL) }, ...(cleanUrl(p.linkURL) === p.linkURL ? [] : [{ label: L('Copy Link Without Tracking'), click: () => clipboard.writeText(cleanUrl(p.linkURL)) }]));
  if (p.mediaType === 'image') group({ label: L('Save Image'), click: () => wc.downloadURL(p.srcURL) }, { label: L('Copy Image'), click: () => wc.copyImageAt(p.x, p.y) });
  if (p.misspelledWord) group(...p.dictionarySuggestions.slice(0, 4).map((w) => ({ label: w, click: () => { onEdit(); wc.replaceMisspelling(w); } })));
  if (p.isEditable) group({ label: L('Cut'), enabled: p.editFlags.canCut, click: () => { onEdit(); wc.cut(); } }, { label: L('Copy'), enabled: p.editFlags.canCopy, click: () => wc.copy() }, { label: L('Paste'), enabled: p.editFlags.canPaste, click: () => { onEdit(); wc.paste(); } });
  else if (p.selectionText.trim()) group({ label: L('Copy'), click: () => wc.copy() }, { label: L`Search ${search.name}`, click: () => openTab(search.url(p.selectionText.trim())) });
  if (translate && p.selectionText.trim()) group({ label: L('Translate with Google'), click: translate });
  if (!items.length) group({ label: L('Back'), enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() }, { label: L('Forward'), enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() }, { label: L('Reload'), click: () => wc.reload() }, { label: L('Open in System Browser'), click: () => /^https?:/.test(wc.getURL()) && shell.openExternal(wc.getURL()) });
  group({ label: L('Inspect Element'), click: inspect });
  Menu.buildFromTemplate(items).popup();
}
