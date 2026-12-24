import { app } from 'electron';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { HOME } from '../shared-paths.mjs';

app.setName('Pair Browser');
app.setPath('userData', HOME);

const file = process.env.PAIR_CONFIG ?? join(app.getPath('userData'), 'config.mjs');
const loaded = existsSync(file) ? (await import(pathToFileURL(file).href)).default : {};
const expand = (p) => resolve(p.replace(/^~(?=[\\/]|$)/, homedir()));

export const config = {
  agentHosts: ['localhost', '127.0.0.1'],
  blockedHosts: [],
  profiles: [],
  redact: [],
  envVars: ['VITE_API_URL', 'API_URL'],
  maxAgentTabs: 6,
  checkUpdates: true,
  ...loaded
};
export const ISOLATED = process.env.PAIR_ISOLATED === '1';
export const SHOTS = expand(config.shotsDir ?? (ISOLATED ? join(tmpdir(), 'pair-browser-shots') : join(app.getPath('userData'), 'shots')));
export let DOWNLOADS = expand(config.downloadsDir ?? app.getPath('downloads'));
export const useDownloads = (path) => (DOWNLOADS = expand(path));
const roots = [SHOTS, tmpdir(), '/tmp', '/private/tmp', ...(config.fileRoots ?? []).map(expand)];

export function uploadPath(path) {
  let full;
  try {
    full = realpathSync(resolve(expand(path)));
  } catch {
    throw new Error(`there is no file at ${path}`);
  }
  const root = roots.filter(existsSync).map((d) => realpathSync(d)).find((d) => full.startsWith(d + sep));
  if (!root) throw new Error('files to upload must be in shotsDir, a configured fileRoots folder, or the temp folder: copy the file there first');
  if (full.slice(root.length).split(sep).some((part) => part.startsWith('.'))) throw new Error('hidden files cannot be uploaded');
  if (!statSync(full).isFile()) throw new Error(`${path} is not a file`);
  return full;
}
export function safePath(path) {
  const full = resolve(SHOTS, path);
  if (!roots.some((d) => full.startsWith(d + sep)) || !/\.png$/i.test(full)) throw new Error('image path must be a .png inside shotsDir, a configured fileRoots folder, or the temp folder');
  return full;
}
