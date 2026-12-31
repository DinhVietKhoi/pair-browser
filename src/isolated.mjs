import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEV_HOME, HOME, INSTALLED, LAUNCH } from './shared-paths.mjs';

const PREFIX = 'pair-agent-';
const erase = (dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });

export function launchApp(extra = [], env = {}, options = {}) {
  if (!existsSync(LAUNCH)) throw new Error('open Pair Browser once first');
  const { command, args } = JSON.parse(readFileSync(LAUNCH, 'utf8'));
  const all = { ...process.env, ...env };
  delete all.ELECTRON_RUN_AS_NODE;
  return spawn(command, [...args, ...(process.env.PAIR_ARGS?.split(' ').filter(Boolean) ?? []), ...extra], { stdio: 'ignore', env: all, ...options });
}

const abandoned = (name) => {
  const pid = Number(name.slice(PREFIX.length).match(/^(\d+)-/)?.[1]);
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (e) {
    return e.code === 'ESRCH';
  }
};

export function startIsolated({ show = false, args = [], stdio = 'ignore' } = {}) {
  for (const name of readdirSync(tmpdir()).filter((n) => n.startsWith(PREFIX))) {
    const dir = join(tmpdir(), name);
    try {
      if (Date.now() - statSync(dir).mtimeMs > (abandoned(name) ? 60_000 : 86_400_000)) erase(dir);
    } catch {}
  }
  const home = mkdtempSync(join(tmpdir(), `${PREFIX}${process.pid}-`));
  const own = join(HOME, 'config.mjs');
  const borrowed = !process.env.PAIR_CONFIG && HOME === DEV_HOME && !existsSync(own);
  const settings = borrowed ? { PAIR_CONFIG: join(INSTALLED, 'config.mjs'), PAIR_FLOWS: join(HOME, 'flows') } : { PAIR_CONFIG: process.env.PAIR_CONFIG ?? own };
  const child = launchApp(['--force-color-profile=srgb', ...args], { PAIR_HOME: home, ...settings, PAIR_ISOLATED: '1', PAIR_PARENT: String(process.pid), PAIR_HIDDEN: !show ? '1' : process.env.PAIR_HIDDEN === 'away' ? 'away' : '0' }, { stdio });
  child.on('error', () => {});
  const gone = new Promise((r) => child.once('exit', r));
  let stopped = null;
  const stop = () =>
    (stopped ??= (async () => {
      child.kill();
      const late = setTimeout(() => child.kill('SIGKILL'), 4000);
      if (child.exitCode === null && child.signalCode === null) await gone;
      clearTimeout(late);
      erase(home);
    })());
  return { home, child, stop };
}
