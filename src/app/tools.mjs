import '../ui/lang.js';
import { app, clipboard, dialog, shell } from 'electron';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const HOME = homedir();
const roots = {
  darwin: join(HOME, 'Library', 'Application Support'),
  win32: process.env.LOCALAPPDATA ?? join(HOME, 'AppData', 'Local')
}[process.platform] ?? join(HOME, '.config');
const BROWSERS = {
  Chrome: { darwin: 'Google/Chrome', win32: 'Google/Chrome/User Data', linux: 'google-chrome' },
  Brave: { darwin: 'BraveSoftware/Brave-Browser', win32: 'BraveSoftware/Brave-Browser/User Data', linux: 'BraveSoftware/Brave-Browser' },
  'Cốc Cốc': { darwin: 'CocCoc/Browser', win32: 'CocCoc/Browser/User Data', linux: 'coccoc' },
  Edge: { darwin: 'Microsoft Edge', win32: 'Microsoft/Edge/User Data', linux: 'microsoft-edge' }
};

async function bookmarksOf(name) {
  const base = join(roots, BROWSERS[name][process.platform] ?? BROWSERS[name].linux);
  const found = [];
  const walk = (n) => (n.type === 'url' ? /^https?:/.test(n.url) && found.push({ url: n.url, title: n.name }) : n.children?.forEach(walk));
  for (const dir of await readdir(base).catch(() => [])) {
    if (dir !== 'Default' && !dir.startsWith('Profile ')) continue;
    const text = await readFile(join(base, dir, 'Bookmarks'), 'utf8').catch(() => null);
    if (text) Object.values(JSON.parse(text).roots).forEach(walk);
  }
  return found;
}

export const browsersHere = async () => {
  const names = Object.keys(BROWSERS);
  const has = await Promise.all(names.map((name) => readdir(join(roots, BROWSERS[name][process.platform] ?? BROWSERS[name].linux)).then(() => true, () => false)));
  return names.filter((_, i) => has[i]);
};

export async function importBookmarks(name, addBookmarks) {
  if (!Object.hasOwn(BROWSERS, name)) return L('Unknown browser');
  const list = await bookmarksOf(name);
  return list.length ? L`${addBookmarks(list)} bookmarks added from ${name}` : L`No bookmarks found in ${name}`;
}

export const pageTools = {
  fullShot: async (page, { notify }) => {
    const path = join(app.getPath('downloads'), `page-${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
    await page.shot({ path, full: true, trusted: true });
    notify(L('Screenshot saved'), path);
  },
  print: (page) => page.wc.print(),
  color: async (page, { notify }) => {
    page.wc.focus();
    const color = await page.wc.executeJavaScript(`new EyeDropper().open().then((r) => r.sRGBHex, () => null)`, true);
    if (!color) return;
    clipboard.writeText(color);
    notify(L`Copied ${color}`);
  },
  fresh: (page) => page.wc.reloadIgnoringCache(),
  forgetSite: async (page, { win }) => {
    const { origin, host } = new URL(page.wc.getURL());
    const { response } = await dialog.showMessageBox(win, { type: 'question', message: L`Clear cookies, storage and cache of ${host}?`, detail: L('You will be signed out of this site in this profile.'), buttons: [L('Clear'), L('Cancel')], defaultId: 1, cancelId: 1 });
    if (response) return;
    await page.wc.session.clearData({ origins: [origin] });
    page.wc.reload();
  },
  outside: (page) => shell.openExternal(page.wc.getURL())
};
