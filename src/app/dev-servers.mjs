import { execFile } from 'node:child_process';
import { readFile, readlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const run = (cmd, args) => exec(cmd, args, { maxBuffer: 16 << 20, windowsHide: true }).then((r) => r.stdout);
const RUNTIME = /^(node|bun|deno|MainThread|next-server|vite)/i;

const mac = {
  async listening() {
    const out = await run('/usr/sbin/lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcn']);
    const found = [];
    let pid;
    let name;
    for (const line of out.split('\n')) {
      if (line[0] === 'p') pid = +line.slice(1);
      else if (line[0] === 'c') name = line.slice(1);
      else if (line[0] === 'n') found.push({ pid, name, port: +line.match(/:(\d+)$/)?.[1] });
    }
    return found;
  },
  root: async (pid) => (await run('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'])).split('\n').find((l) => l[0] === 'n')?.slice(1),
  env: (pid) => run('/bin/ps', ['eww', '-o', 'command=', '-p', String(pid)])
};

const linux = {
  listening: async () =>
    (await run('ss', ['-ltnpH'])).split('\n').flatMap((line) => {
      const port = line.trim().split(/\s+/)[3]?.match(/:(\d+)$/)?.[1];
      return port ? [...line.matchAll(/\("([^"]+)",pid=(\d+)/g)].map((m) => ({ name: m[1], pid: +m[2], port: +port })) : [];
    }),
  root: (pid) => readlink(`/proc/${pid}/cwd`),
  env: async (pid) => (await readFile(`/proc/${pid}/environ`, 'utf8')).replaceAll('\0', '\n')
};

const windows = {
  async listening() {
    const [net, tasks] = await Promise.all([run('netstat', ['-ano', '-p', 'TCP']), run('tasklist', ['/FO', 'CSV', '/NH'])]);
    const names = new Map([...tasks.matchAll(/^"([^"]+)","(\d+)"/gm)].map((m) => [+m[2], m[1]]));
    const v6 = await run('netstat', ['-ano', '-p', 'TCPv6']).catch(() => '');
    return [...`${net}\n${v6}`.matchAll(/^\s*TCP\s+\S+:(\d+)\s+\S+:0\s+\S+\s+(\d+)\s*$/gm)].map((m) => ({ port: +m[1], pid: +m[2], name: names.get(+m[2]) ?? '' }));
  },
  async root(pid) {
    const line = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`]);
    return line.match(/([a-z]:\\[^"]*?)\\node_modules\\/i)?.[1];
  },
  env: async () => ''
};

const system = { darwin: mac, win32: windows }[process.platform] ?? linux;

const GUARDED = ['Desktop', 'Documents', 'Downloads', join('Library', 'Mobile Documents'), join('Library', 'CloudStorage')];
export const isGuarded = (path, home = homedir()) => path.startsWith(`/Volumes${sep}`) || GUARDED.some((d) => `${path}${sep}`.startsWith(join(home, d) + sep));

export const findServer = async (port) => (await system.listening()).find((s) => s.port === port);
export const runtimePorts = async () => [...new Set((await system.listening()).filter((s) => RUNTIME.test(s.name) && s.port >= 1024 && s.port < 49152).map((s) => s.port))];
export const serverRoot = (pid) => system.root(pid);
export const serverEnv = (pid) => system.env(pid).catch(() => '');
