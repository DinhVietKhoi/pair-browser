import { app } from 'electron';
import { execFile, fork } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { config } from './config.mjs';
import { findServer, isGuarded, runtimePorts, serverEnv, serverRoot } from './dev-servers.mjs';
import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping';

const run = promisify(execFile);
let mayRead = process.platform !== 'darwin' || !app.isPackaged;
export const readsFolders = () => mayRead;
export function allowFolders() {
  mayRead = true;
  servers.clear();
}
const WORKER = fileURLToPath(new URL('./babel-worker.mjs', import.meta.url));
const servers = new Map();
const cache = new Map();
let worker = null;
let seq = 0;
const waiting = new Map();

function babel(root, file, source) {
  if (!worker) {
    worker = fork(WORKER, { stdio: 'ignore' });
    worker.on('message', (m) => {
      waiting.get(m.id)?.(m);
      waiting.delete(m.id);
    });
    worker.on('exit', () => {
      worker = null;
      for (const done of waiting.values()) done({ error: 'babel worker stopped' });
      waiting.clear();
    });
  }
  return new Promise((done) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      waiting.delete(id);
      done({ error: 'babel took over 15 seconds' });
    }, 15_000);
    waiting.set(id, (m) => {
      clearTimeout(timer);
      done(m);
    });
    worker.send({ id, root, file, source });
  });
}

export const stopWorker = () => worker?.kill();

export async function devServer(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/^(localhost|127\.0\.0\.1)$/.test(u.hostname) || !u.port) return null;
  const hit = servers.get(u.port);
  if (hit && Date.now() - hit.at < 15_000) return hit.info;
  let info = null;
  try {
    const server = await findServer(+u.port);
    const pid = server?.pid;
    const root = pid && (await serverRoot(pid));
    if (root && !mayRead && isGuarded(root)) info = { port: +u.port, pid: +pid, root, branch: null, api: null, locked: true };
    else if (root) {
      const branch = await run('git', ['-C', root, 'branch', '--show-current']).then((r) => r.stdout.trim() || 'detached', () => null);
      const env = await serverEnv(pid);
      const files = await Promise.all(['.env', '.env.local', '.env.development', '.env.development.local'].map((f) => readFile(join(root, f), 'utf8').catch(() => '')));
      const fromFile = (name) => files.map((t) => t.match(new RegExp(`^\\s*${name}\\s*=\\s*["']?([^\\s"'#]+)`, 'm'))?.[1]).find(Boolean);
      files.reverse();
      const api = config.envVars.map((name) => env.match(new RegExp(`(?:^|\\s)${name}=(\\S+)`))?.[1] ?? fromFile(name)).find(Boolean) ?? null;
      info = { port: +u.port, pid: +pid, root, branch, api };
    }
  } catch {}
  servers.set(u.port, { at: Date.now(), info });
  return info;
}

export async function localServers() {
  try {
    const ports = (await runtimePorts()).slice(0, 12);
    const list = await Promise.all(ports.map((p) => devServer(`http://localhost:${p}`)));
    return list.filter((s) => s?.locked || (s && s.branch !== null && existsSync(join(s.root, 'package.json'))));
  } catch {
    return [];
  }
}

const inlineMap = (code) => {
  const m = [...code.matchAll(/sourceMappingURL=data:application\/json[^,]*,([A-Za-z0-9+/=]+)/g)].pop();
  return m ? JSON.parse(Buffer.from(m[1], 'base64').toString()) : null;
};

async function load(url, root) {
  const u = new URL(url);
  const file = resolve(root, '.' + decodeURIComponent(u.pathname));
  const inside = relative(root, file);
  if (inside.startsWith('..') || isAbsolute(inside) || !existsSync(file)) return null;
  const source = await readFile(file, 'utf8');
  const key = u.origin + u.pathname + u.search;
  const hit = cache.get(key);
  if (hit?.source === source) return hit;
  const served = inlineMap(await (await fetch(url)).text());
  if (!served) return null;
  const middle = served.sourcesContent?.[0] ?? '';
  const entry = { file, source, first: new TraceMap(served), second: null, exact: middle.trim() === source.trim() };
  if (!entry.exact) {
    const out = await babel(root, file, source);
    if (out.map && out.code.trim() === middle.trim()) {
      entry.second = new TraceMap(out.map);
      entry.exact = true;
    } else entry.why = out.error ?? 'compiled output does not match the file on disk';
  }
  cache.set(key, entry);
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return entry;
}

export async function locate(frame) {
  const server = await devServer(frame.url);
  if (!server) return null;
  if (server.locked) return { file: new URL(frame.url).pathname.slice(1), line: null, note: 'line unknown: the user has not let Pair Browser read project folders. They can click Show branch names on the start page' };
  const entry = await load(frame.url, server.root).catch(() => null);
  if (!entry) return null;
  const rel = relative(server.root, entry.file).split(sep).join('/');
  if (!entry.exact) return { file: rel, line: null, note: `line unknown: ${entry.why}` };
  let pos = originalPositionFor(entry.first, { line: frame.line, column: Math.max(0, frame.column - 1) });
  if (entry.second && pos.line) pos = originalPositionFor(entry.second, { line: pos.line, column: pos.column });
  return { file: rel, line: pos.line ?? null, column: pos.column === null ? null : pos.column + 1 };
}

export async function withSource(info) {
  const chain = [];
  for (const c of info.chain) {
    const at = c.frame ? await locate(c.frame) : null;
    chain.push({ name: c.name, ...(at && { at: at.line ? `${at.file}:${at.line}` : at.file }), ...(at?.note && { note: at.note }) });
  }
  const server = info.chain.find((c) => c.frame) ? await devServer(info.chain.find((c) => c.frame).frame.url) : null;
  const own = chain.find((c) => c.at);
  return { ...info, chain, source: own?.at ?? null, ...(server && { root: server.root, branch: server.branch }) };
}
