import '../ui/lang.js';
import { app, clipboard, dialog, ipcMain, safeStorage, systemPreferences } from 'electron';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, safeOrigin } from './csv.mjs';

const PRELOAD = fileURLToPath(new URL('./vault-preload.cjs', import.meta.url));
const FILE = join(app.getPath('userData'), 'logins.bin');

export function createVault({ isUserPage, onOffer }) {
  const pending = new Map();
  const usable = () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
  const read = () => (existsSync(FILE) ? JSON.parse(safeStorage.decryptString(readFileSync(FILE))) : { logins: [], never: [] });
  const write = (data) => {
    writeFileSync(`${FILE}.tmp`, safeStorage.encryptString(JSON.stringify(data)), { mode: 0o600 });
    renameSync(`${FILE}.tmp`, FILE);
  };
  const same = (a) => (b) => a.origin === b.origin && a.user === b.user;
  const trusted = (e) => e.senderFrame && e.senderFrame === e.sender.mainFrame && isUserPage(e.sender) && safeOrigin(e.senderFrame.origin) && usable();

  ipcMain.handle('vault:fill', (e) => {
    if (!trusted(e)) return null;
    const found = read().logins.filter((l) => l.origin === e.senderFrame.origin).sort((a, b) => (b.used ?? 0) - (a.used ?? 0))[0];
    return found ? { user: found.user, pass: found.pass } : null;
  });
  ipcMain.on('vault:typed', (e, login) => {
    if (!trusted(e) || typeof login?.pass !== 'string' || typeof login.user !== 'string' || !login.pass || login.pass.length > 500) return;
    pending.set(e.sender.id, { origin: e.senderFrame.origin, user: login.user.slice(0, 300), pass: login.pass, at: Date.now() });
  });
  ipcMain.on('vault:done', (e) => settle(e.sender.id));

  function settle(id) {
    const p = pending.get(id);
    if (!p || p.offered) return;
    if (Date.now() - p.at > 60_000) return pending.delete(id);
    const data = read();
    const old = data.logins.find(same(p));
    if (data.never.includes(p.origin) || old?.pass === p.pass) {
      if (old) write({ ...data, logins: data.logins.map((l) => (l === old ? { ...l, used: Date.now() } : l)) });
      return pending.delete(id);
    }
    p.offered = true;
    onOffer(id, { user: p.user, host: new URL(p.origin).host, update: !!old });
  }

  return {
    usable,
    settle,
    watch: (session) => session.registerPreloadScript({ type: 'frame', filePath: PRELOAD }),
    answer(id, choice) {
      const p = pending.get(id);
      pending.delete(id);
      if (!p || choice === 'later') return;
      const data = read();
      if (choice === 'never') write({ ...data, never: [...data.never, p.origin] });
      else write({ ...data, logins: [...data.logins.filter((l) => !same(p)(l)), { origin: p.origin, user: p.user, pass: p.pass, used: Date.now() }] });
    },
    list: () => (usable() ? read().logins.map(({ origin, user }) => ({ origin, user })).sort((a, b) => a.origin.localeCompare(b.origin)) : []),
    async copy(login) {
      if (process.platform === 'darwin' && systemPreferences.canPromptTouchID()) await systemPreferences.promptTouchID(L('copy a saved password'));
      const found = read().logins.find(same(login));
      if (!found) return false;
      clipboard.writeText(found.pass);
      setTimeout(() => clipboard.readText() === found.pass && clipboard.clear(), 45_000);
      return true;
    },
    remove(login) {
      const data = read();
      write({ ...data, logins: data.logins.filter((l) => !same(login)(l)) });
    },
    async importCsv(win) {
      if (!usable()) throw new Error(L('This computer has no secure storage, so passwords cannot be saved'));
      const { filePaths } = await dialog.showOpenDialog(win, { message: L('Choose the CSV file you exported from your old browser'), filters: [{ name: 'CSV', extensions: ['csv'] }], properties: ['openFile'] });
      if (!filePaths[0]) return null;
      const fresh = parseCsv(await readFile(filePaths[0], 'utf8'));
      const data = read();
      write({ ...data, logins: [...data.logins.filter((l) => !fresh.some(same(l))), ...fresh] });
      return fresh.length;
    }
  };
}
