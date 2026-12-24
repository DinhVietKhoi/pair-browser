import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const parentOf = (pid) =>
  new Promise((done) => {
    if (process.platform === 'win32') return done(null);
    execFile('ps', ['-ww', '-o', 'ppid=,command=', '-p', String(pid)], { timeout: 3000 }, (e, out) => {
      const m = !e && /^\s*(\d+)\s+(.*)/s.exec(out);
      done(m ? { ppid: Number(m[1]), command: m[2] } : null);
    });
  });

let family = null;
async function parents() {
  const list = [];
  for (let pid = process.ppid; pid > 1 && list.length < 3; ) {
    const p = await parentOf(pid);
    list.push({ pid, helper: text(/--agent-name[ =](\S+)/.exec(p?.command ?? '')?.[1], 60) });
    if (!p) break;
    pid = p.ppid;
  }
  return list;
}

export async function aboutSession() {
  family ??= parents();
  const list = await family;
  const helper = list.find((p) => p.helper)?.helper;
  for (const { pid } of list) {
    const s = await readFile(join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'sessions', `${pid}.json`), 'utf8').then(JSON.parse).catch(() => null);
    if (s?.pid === pid) return { title: helper || text(s.name, 80), helper: !!helper, status: ['busy', 'idle'].includes(s.status) ? s.status : null };
  }
  return { title: helper ?? '', helper: !!helper, status: null };
}
