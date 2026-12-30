#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { constants } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './playwright.mjs';

const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};
const direct = !!process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url));

function usePair(chromium) {
  if (!chromium || chromium.pair) return;
  Object.defineProperty(chromium, 'pair', { value: true });
  chromium.launch = (options = {}) => {
    const { headless = true, args, slowMo, proxy } = { ...chromium._playwright?._defaultLaunchOptions, ...options };
    if (proxy) throw new Error('Pair Browser does not support this launch option: proxy');
    return launch(chromium, { headless, args, slowMo, runner: true });
  };
}

function run() {
  const args = process.argv.slice(2);
  let cli;
  try {
    cli = join(dirname(createRequire(join(process.cwd(), 'package.json')).resolve('@playwright/test/package.json')), 'cli.js');
  } catch {
    console.error('Pair Browser: @playwright/test is not installed here. Run this in the folder of the project.');
    process.exit(1);
  }
  const child = spawn(process.execPath, [cli, ...(args[0] === 'test' ? [] : ['test']), ...args], {
    stdio: 'inherit',
    env: { ...process.env, NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${import.meta.url}`].filter(Boolean).join(' ') }
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.platform === 'win32' || child.kill(signal));
  child.on('exit', (code, signal) => process.exit(code ?? 128 + (constants.signals[signal] ?? 1)));
}

if (direct) run();
else {
  const load = Module._load;
  Module._load = function (id, ...rest) {
    const loaded = load.call(this, id, ...rest);
    if (id === 'playwright-core') usePair(loaded.chromium);
    return loaded;
  };
}
