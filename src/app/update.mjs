import '../ui/lang.js';
import { app, net, shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import { access, chmod, copyFile, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const REPO = 'DinhVietKhoi/pair-browser';
const FEED = process.env.PAIR_RELEASES ?? `https://api.github.com/repos/${REPO}/releases?per_page=10`;
const FILES = process.env.PAIR_RELEASES ? new URL('/', FEED).href : `https://github.com/${REPO}/releases/download/`;
const NAME = 'Pair Browser.app';
const exec = promisify(execFile);
const parts = (v) => String(v).replace(/^v/, '').split('-')[0].split('.').map(Number);

const SWAP = `#!/bin/sh
PID="$1"; SRC="$2"; DEST="$3"; shift 3
i=0
while kill -0 "$PID" 2>/dev/null; do
  [ $i -ge 300 ] && exit 1
  sleep 0.2; i=$((i+1))
done
OLD="$(dirname "$SRC")/old.app"
if mv "$DEST" "$OLD"; then
  if ditto "$SRC" "$DEST"; then xattr -dr com.apple.quarantine "$DEST" 2>/dev/null; else rm -rf "$DEST"; mv "$OLD" "$DEST"; fi
fi
open "$@" "$DEST" && [ -d "$DEST" ] && rm -rf "$(dirname "$SRC")"
`;

export function assetFor(assets, platform, arch, appImage) {
  const end = { darwin: `-mac-${arch}.dmg`, win32: `-win-${arch}.exe`, linux: appImage ? '.AppImage' : null }[platform];
  const found = end && assets.find((a) => a.name.endsWith(end) && /^sha256:[0-9a-f]{64}$/.test(a.digest ?? '') && a.browser_download_url.startsWith(FILES));
  return found ? { name: found.name.replace(/[^\w.-]/g, '_'), url: found.browser_download_url, size: found.size, sha256: found.digest.slice(7) } : null;
}

export function newest(releases, current) {
  const later = (a, b) => {
    const [x, y] = [parts(a), parts(b)];
    const i = x.findIndex((n, k) => n !== y[k]);
    return i >= 0 && x[i] > y[i];
  };
  return releases
    .filter((r) => !r.draft && /^v\d+\.\d+\.\d+$/.test(r.tag_name) && r.assets?.length)
    .map((r) => ({ version: r.tag_name.slice(1), url: `https://github.com/${REPO}/releases/tag/${r.tag_name}`, assets: r.assets }))
    .filter((r) => later(r.version, current))
    .reduce((best, r) => (!best || later(r.version, best.version) ? r : best), null);
}

async function download(asset, dir, onProgress) {
  const r = await net.fetch(asset.url, { credentials: 'omit' });
  if (!r.ok) throw new Error(L`The download failed (${r.status}).`);
  const path = join(dir, asset.name);
  const out = createWriteStream(path);
  const hash = createHash('sha256');
  let got = 0;
  try {
    for await (const chunk of r.body) {
      hash.update(chunk);
      got += chunk.length;
      if (!out.write(chunk)) await new Promise((ok, bad) => out.once('drain', ok).once('error', bad));
      onProgress(Math.min(99, Math.floor((got / asset.size) * 100)));
    }
  } finally {
    await new Promise((done) => out.end(done));
  }
  if (hash.digest('hex') !== asset.sha256) throw new Error(L('The downloaded file is damaged. Try again.'));
  return path;
}

async function prepareMac(dmg, dir) {
  const at = process.execPath.indexOf('.app/Contents/MacOS/');
  const bundle = process.execPath.slice(0, at + 4);
  await Promise.all([bundle, dirname(bundle)].map((p) => access(p, constants.W_OK)));
  const mount = join(dir, 'mount');
  await mkdir(mount);
  await exec('hdiutil', ['attach', '-nobrowse', '-noautoopen', '-readonly', '-mountpoint', mount, dmg]);
  const staged = join(dir, NAME);
  try {
    await exec('ditto', [join(mount, NAME), staged]);
  } finally {
    await exec('hdiutil', ['detach', mount, '-quiet', '-force']).catch(() => {});
  }
  await rm(dmg);
  const script = join(dir, 'swap.sh');
  await writeFile(script, SWAP, { mode: 0o700 });
  const env = ['PAIR_HOME', 'PAIR_HIDDEN'].filter((k) => process.env[k]).flatMap((k) => ['--env', `${k}=${process.env[k]}`]);
  return () => spawn('/bin/sh', [script, String(process.pid), staged, bundle, ...env], { detached: true, stdio: 'ignore' }).unref();
}

async function prepareAppImage(file) {
  const target = process.env.APPIMAGE;
  const next = `${target}.new`;
  await copyFile(file, next);
  await chmod(next, 0o755);
  await rm(dirname(file), { recursive: true, force: true });
  return async () => {
    await rename(next, target);
    app.relaunch({ execPath: target, args: [] });
  };
}

export function createUpdater(changed) {
  let found = null;
  let phase = 'new';
  let percent = 0;
  let install = null;
  const set = (next, n = 0) => {
    if (phase === next && percent === n) return;
    phase = next;
    percent = n;
    changed();
  };
  const look = async () => {
    if (phase !== 'new') return;
    const r = await net.fetch(FEED, { headers: { accept: 'application/vnd.github+json' }, credentials: 'omit' });
    if (!r.ok) throw new Error(L`GitHub answered ${r.status}`);
    found = newest(await r.json(), app.getVersion());
    changed();
  };
  const fetchIt = async (asset) => {
    set('loading');
    const dir = await mkdtemp(join(app.getPath('temp'), 'pair-browser-update-'));
    try {
      const file = await download(asset, dir, (n) => set('loading', n));
      if (process.platform === 'darwin') install = await prepareMac(file, dir);
      else if (process.platform === 'win32') install = () => spawn(file, ['--updated', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
      else install = await prepareAppImage(file);
      set('ready');
    } catch (e) {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
      set('new');
      throw e;
    }
  };
  return {
    start() {
      if (!app.isPackaged && !process.env.PAIR_RELEASES) return;
      const quietly = () => look().catch(() => {});
      setTimeout(quietly, process.env.PAIR_RELEASES ? 0 : 10_000);
      setInterval(quietly, 3600_000);
    },
    async check() {
      await look();
      return found && { version: found.version };
    },
    state: () => found && { version: found.version, phase, percent },
    async next() {
      if (!found || phase === 'loading') return;
      if (phase === 'ready') {
        await install();
        app.quit();
        return;
      }
      const arch = process.platform === 'darwin' && app.runningUnderARM64Translation ? 'arm64' : process.arch;
      const asset = app.isPackaged ? assetFor(found.assets, process.platform, arch, process.env.APPIMAGE) : null;
      if (!asset) return shell.openExternal(found.url);
      return fetchIt(asset).catch((e) => {
        shell.openExternal(found.url);
        return { error: L`Could not update by itself: ${e.message}` };
      });
    }
  };
}
