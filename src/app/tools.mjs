import { app, clipboard, dialog, Menu, shell } from 'electron';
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

export function toolsMenu({ win, tab, addBookmarks, notify, sleepNow, clearHistory, reopen, makeDefault, pip, reader, translate, record, sketch, react, pdf, sync, checkUpdate }) {
  const page = tab && /^https?:/.test(tab.wc.getURL()) ? tab : null;
  const origin = page && new URL(page.wc.getURL()).origin;
  const run = (fn) => () => Promise.resolve(fn()).catch((e) => notify(e.message));
  const inPage = (code) => page.wc.executeJavaScript(code, true);
  Menu.buildFromTemplate([
    { label: 'Reopen Closed Tab', click: reopen },
    { label: 'Sleep Background Tabs Now', click: sleepNow },
    { type: 'separator' },
    { label: 'Save Full-Page Screenshot', enabled: !!page, click: run(async () => {
      const path = join(app.getPath('downloads'), `page-${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
      await page.shot({ path, full: true, trusted: true });
      notify('Screenshot saved', path);
    }) },
    { label: 'Picture in Picture', enabled: !!page, click: pip },
    { label: page?.steps ? 'Stop Recording' : 'Record What I Do as Steps', enabled: !!page, click: record },
    { label: 'React Components', enabled: !!page, click: react },
    { label: 'Draw on a Screenshot', enabled: !!page, click: sketch },
    { label: 'Reading View', enabled: !!page, click: reader },
    { label: 'Translate With Google', enabled: !!page, click: translate },
    { label: 'Print…', enabled: !!page, click: () => page.wc.print() },
    { label: 'Save as PDF', enabled: !!page, click: pdf },
    { type: 'separator' },
    { label: 'Copy a Color from the Page', enabled: !!page, click: run(async () => {
      const color = await inPage(`new EyeDropper().open().then((r) => r.sRGBHex, () => null)`);
      if (!color) return;
      clipboard.writeText(color);
      notify(`Copied ${color}`);
    }) },
    { label: 'Reload Without Cache', enabled: !!page, click: () => page.wc.reloadIgnoringCache() },
    { label: `Clear Data of ${origin ? new URL(origin).host : 'This Site'}…`, enabled: !!page, click: run(async () => {
      const { response } = await dialog.showMessageBox(win, { type: 'question', message: `Clear cookies, storage and cache of ${new URL(origin).host}?`, detail: 'You will be signed out of this site in this profile.', buttons: ['Clear', 'Cancel'], defaultId: 1, cancelId: 1 });
      if (response) return;
      await page.wc.session.clearData({ origins: [origin] });
      page.wc.reload();
    }) },
    { label: 'Open in System Browser', enabled: !!page, click: () => shell.openExternal(page.wc.getURL()) },
    { type: 'separator' },
    { label: 'Import Bookmarks From', submenu: Object.keys(BROWSERS).map((name) => ({ label: name, click: run(async () => {
      const list = await bookmarksOf(name);
      notify(list.length ? `${addBookmarks(list)} bookmarks added from ${name}` : `No bookmarks found in ${name}`);
    }) })) },
    { label: 'Sync Between Computers', click: sync },
    { label: 'Clear History…', click: clearHistory },
    { label: 'Make Default Browser', enabled: app.isPackaged, click: makeDefault },
    { label: `Check for Updates (${app.getVersion()})`, click: checkUpdate }
  ]).popup();
}
