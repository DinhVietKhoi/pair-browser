import { app } from 'electron';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEV, HOME, INSTALLED } from '../shared-paths.mjs';

app.setName('Pair Browser');
app.setPath('userData', HOME);

const own = join(app.getPath('userData'), 'config.mjs');
const borrowed = DEV && !process.env.PAIR_CONFIG && !existsSync(own);
const file = process.env.PAIR_CONFIG ?? (borrowed ? join(INSTALLED, 'config.mjs') : own);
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
const inProject = (host, rule) => (rule instanceof RegExp ? rule.test(host) : rule.startsWith('*.') ? host.endsWith(rule.slice(1)) : host === rule);
export function projectOf(url) {
  const at = URL.canParse(url ?? '') ? new URL(url) : null;
  const all = Object.entries(config.projects ?? {}).map(([name, p]) => ({ name, ...p }));
  const found = at && (all.find((p) => p.base && new URL(p.base).origin === at.origin) ?? all.find((p) => p.hosts?.some((r) => inProject(at.hostname, r))));
  return { themeKey: config.themeKey, themeValue: config.themeValue, login: config.login, signedOut: config.signedOut, base: config.defaultBase, ...found, name: found?.name ?? at?.host.replace(/[^\w.-]/g, '_') ?? 'default' };
}
export const projectNamed = (name) => {
  const p = config.projects?.[name];
  if (!p) throw new Error(`no project "${name}" in config.mjs${config.projects ? `, there is: ${Object.keys(config.projects).join(', ')}` : ''}`);
  return p;
};
export const FLOWS = expand(config.flowsDir ?? process.env.PAIR_FLOWS ?? join(borrowed ? HOME : dirname(file), 'flows'));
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
