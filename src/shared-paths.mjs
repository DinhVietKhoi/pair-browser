import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const appData = {
  darwin: () => join(homedir(), 'Library', 'Application Support'),
  win32: () => process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming')
}[process.platform] ?? (() => process.env.XDG_CONFIG_HOME || join(homedir(), '.config'));

export const homeFor = ({ PAIR_HOME, PAIR_ISOLATED }, fromSource) => PAIR_HOME ?? join(appData(), fromSource && PAIR_ISOLATED !== '1' ? 'pair-browser-dev' : 'pair-browser');
export const HOME = homeFor(process.env, !!process.defaultApp);
export const INSTALLED = join(appData(), 'pair-browser');
export const DEV_HOME = join(appData(), 'pair-browser-dev');
export const DEV = !!process.defaultApp && HOME === DEV_HOME;
export const LAUNCH = join(HOME, 'launch.json');

export function createEndpoint() {
  if (process.platform !== 'win32') return join(HOME, 'bridge.sock');
  const name = `\\\\.\\pipe\\pair-browser-${randomBytes(16).toString('hex')}`;
  writeFileSync(join(HOME, 'pipe-name'), name);
  return name;
}

export const findEndpoint = (home = HOME) => (process.platform === 'win32' ? readFileSync(join(home, 'pipe-name'), 'utf8') : join(home, 'bridge.sock'));
