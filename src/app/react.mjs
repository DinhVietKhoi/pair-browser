import { BrowserWindow, ipcMain } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const BACKEND = at('../../dist/react-backend.js');
const open = new Map();
const find = (sender) => [...open.values()].find((r) => r.win.webContents === sender);

ipcMain.on('react:ready', (e) => find(e.sender)?.start());
ipcMain.on('react:out', (e, text) => find(e.sender)?.toPage(text));

export async function openReact(tab, { show = true } = {}) {
  if (open.has(tab.id)) return open.get(tab.id).win.show();
  if (!existsSync(BACKEND)) throw new Error('Run npm run bundle first.');
  const win = new BrowserWindow({ width: 1000, height: 680, show, title: 'React', autoHideMenuBar: true, webPreferences: { preload: at('../react/preload.cjs'), sandbox: true, contextIsolation: true } });
  const run = (expression) => tab.cdp('Runtime.evaluate', { expression }).catch(() => {});
  const name = () => win.setTitle(`React, ${tab.wc.getTitle()}`);
  const entry = {
    win,
    start: () => {
      name();
      return run('window.__pairReactStart?.()');
    },
    toPage: (text) => run(`window.__pairReactIn?.(${JSON.stringify(text)})`)
  };
  open.set(tab.id, entry);
  win.on('page-title-updated', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  let identifier = null;
  tab.onReact = (text) => !win.isDestroyed() && win.webContents.send('react:in', text);
  const again = () => !win.isDestroyed() && win.webContents.reload();
  const gone = () => !win.isDestroyed() && win.close();
  tab.wc.once('destroyed', gone);
  win.once('closed', () => {
    open.delete(tab.id);
    tab.onReact = null;
    if (tab.wc.isDestroyed()) return;
    tab.wc.off('dom-ready', again);
    tab.wc.off('destroyed', gone);
    if (identifier) tab.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier }).catch(() => {});
  });
  try {
    await tab.watch(true);
    await tab.cdp('Runtime.addBinding', { name: '__pairReact' });
    ({ identifier } = await tab.cdp('Page.addScriptToEvaluateOnNewDocument', { source: readFileSync(BACKEND, 'utf8') }));
    await win.loadFile(at('../react/index.html'));
  } catch (e) {
    gone();
    throw e;
  }
  tab.wc.on('dom-ready', again);
  tab.wc.reload();
}
export const hasReact = (tab) => open.has(tab.id);
