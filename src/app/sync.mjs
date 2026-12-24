import '../ui/lang.js';
import { app, dialog } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { basename, join } from 'node:path';
import { bookmarks, sets, store } from './daily.mjs';
import { merge } from './merge.mjs';
import { withoutSecrets } from './policy.mjs';
import { own, places } from './profiles.mjs';

const NAME = 'Pair Browser Sync';
const EVERY = 30_000;
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const web = (v) => typeof v === 'string' && v.length < 4000 && /^https?:\/\//.test(v) && withoutSecrets(v) === v;
const page = (t) => web(t?.url) && /^persist:[\w-]{1,60}$/.test(t.partition) && { title: str(t.title, 300), url: t.url, partition: t.partition, label: str(t.label, 60), isPrivate: false };

const KINDS = {
  bookmarks: { store: bookmarks, key: 'url', clean: (b) => web(b?.url) && { url: b.url, title: str(b.title, 300) } },
  environments: { store: places, key: 'url', clean: (e) => web(e?.url) && { label: str(e.label, 40), url: e.url } },
  sets: {
    store: sets,
    key: 'label',
    clean: (s) => {
      const tabs = Array.isArray(s?.tabs) && s.tabs.length <= 500 && !s.tabs.some((t) => t?.isPrivate) && s.tabs.map(page);
      return tabs && tabs.length && tabs.every(Boolean) && { label: str(s.label, 60), tabs };
    }
  },
  profiles: { store: own, key: 'id', clean: (p) => /^[\w-]{1,40}$/.test(p?.id) && str(p.label, 40) && { id: p.id, label: str(p.label, 40), isPrivate: !!p.isPrivate, color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : null } }
};

const read = ({ store, key, clean }) => Object.fromEntries(store.get().map(clean).filter((v) => v && v[key] && v[key] !== '__proto__').map((v) => [v[key], v]));
function apply({ store, key, clean }, values) {
  const left = new Map(Object.entries(values));
  const kept = store.get().flatMap((item) => {
    const mine = clean(item);
    if (!mine) return [item];
    const wanted = left.get(mine[key]);
    left.delete(mine[key]);
    return wanted ? [JSON.stringify(wanted) === JSON.stringify(mine) ? item : wanted] : [];
  });
  const next = [...kept, ...left.values()];
  if (JSON.stringify(next) !== JSON.stringify(store.get())) return store.set(next), true;
}
function trusted(kind, items) {
  if (!items || typeof items !== 'object') return {};
  const { key, clean } = KINDS[kind];
  return Object.fromEntries(Object.entries(items).slice(0, 20_000).flatMap(([k, e]) => {
    if (k === '__proto__' || !Number.isFinite(e?.t)) return [];
    if (e.gone) return [[k, { gone: true, t: e.t }]];
    const v = clean(e.v);
    return v && v[key] === k ? [[k, { v, t: e.t }]] : [];
  }));
}

export const cloudFolders = () => {
  const home = homedir();
  const drives = join(home, 'Library', 'CloudStorage');
  let mounted = [];
  try {
    mounted = readdirSync(drives).map((n) => join(drives, n));
  } catch {}
  return [join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs'), process.env.OneDrive, ...mounted, join(home, 'Dropbox'), join(home, 'OneDrive'), join(home, 'Google Drive')].filter((p) => p && existsSync(p));
};

export function createSync({ onChange }) {
  const saved = store('sync', {});
  let status = { at: null, error: null, others: [] };
  let running = null;
  let written = null;
  const fileOf = (s) => join(s.folder, `pair-${s.device}.json`);

  function settle(others = []) {
    const s = saved.get();
    const meta = {};
    let changed = false;
    for (const [kind, def] of Object.entries(KINDS)) {
      const r = merge({ local: read(def), meta: s.meta?.[kind], others: others.map((o) => o.items[kind]), now: Date.now(), first: !s.meta });
      meta[kind] = r.meta;
      changed = apply(def, r.values) || changed;
    }
    if (JSON.stringify(meta) !== JSON.stringify(s.meta)) saved.set({ ...s, meta });
    const body = JSON.stringify({ app: 'pair-browser', version: 1, name: hostname().replace(/\.local$/, ''), items: meta });
    if (body !== written || !existsSync(fileOf(s))) {
      writeFileSync(`${fileOf(s)}.tmp`, body, { mode: 0o600 });
      renameSync(`${fileOf(s)}.tmp`, fileOf(s));
      written = body;
    }
    return changed;
  }

  async function pull() {
    const s = saved.get();
    if (!existsSync(s.folder)) throw new Error(L('The sync folder is not there. Is the drive connected?'));
    const names = (await readdir(s.folder)).filter((n) => /^pair-[\w-]+\.json$/.test(n) && n !== basename(fileOf(s)));
    const others = [];
    for (const name of names.slice(0, 20)) {
      const path = join(s.folder, name);
      const info = await stat(path);
      if (info.size > 20_000_000) continue;
      const data = await readFile(path, 'utf8').then(JSON.parse).catch(() => null);
      if (data?.app !== 'pair-browser' || data.version !== 1) continue;
      others.push({ name: str(data.name, 60) || L('Another computer'), at: info.mtimeMs, items: Object.fromEntries(Object.keys(KINDS).map((k) => [k, trusted(k, data.items?.[k])])) });
    }
    if (saved.get().folder !== s.folder) return;
    const changed = settle(others);
    status = { at: Date.now(), error: null, others: others.map(({ name, at }) => ({ name, at })) };
    if (changed) onChange();
  }
  const run = () => {
    if (!saved.get().folder) return Promise.resolve();
    running ??= pull()
      .catch((e) => (status = { ...status, error: e.message }))
      .finally(() => (running = null));
    return running;
  };

  return {
    start() {
      setInterval(run, EVERY).unref();
      app.on('before-quit', () => {
        const s = saved.get();
        if (!s.folder || !s.meta || !existsSync(s.folder)) return;
        try {
          settle();
        } catch (e) {
          console.error('sync was not saved on quit:', e.message);
        }
      });
      return run();
    },
    run,
    view: () => ({ folder: saved.get().folder ?? null, ...status }),
    async use(folder) {
      const path = basename(folder) === NAME ? folder : join(folder, NAME);
      mkdirSync(path, { recursive: true });
      written = null;
      saved.set({ device: saved.get().device ?? randomUUID(), folder: path });
      await running;
      return run();
    },
    async choose(win) {
      const { filePaths } = await dialog.showOpenDialog(win, { message: L('Choose a folder that your cloud drive keeps on all your computers'), defaultPath: cloudFolders()[0], properties: ['openDirectory', 'createDirectory'] });
      if (filePaths[0]) await this.use(filePaths[0]);
    },
    stop() {
      saved.set({ device: saved.get().device });
      status = { at: null, error: null, others: [] };
    }
  };
}
