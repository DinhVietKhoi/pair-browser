import { app } from 'electron';
import { existsSync } from 'node:fs';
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
export const SHOTS = expand(config.shotsDir ?? join(app.getPath('userData'), 'shots'));
export const DOWNLOADS = expand(config.downloadsDir ?? app.getPath('downloads'));
const roots = [SHOTS, tmpdir(), '/tmp', '/private/tmp', ...(config.fileRoots ?? []).map(expand)];

export function safePath(path) {
  const full = resolve(SHOTS, path);
  if (!roots.some((d) => full.startsWith(d + sep)) || !/\.png$/i.test(full)) throw new Error('image path must be a .png inside shotsDir, a configured fileRoots folder, or the temp folder');
  return full;
}
