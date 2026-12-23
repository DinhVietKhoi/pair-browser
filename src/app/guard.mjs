import { app } from 'electron';
import { createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const FEEDS = ['https://malware-filter.gitlab.io/malware-filter/phishing-filter-hosts.txt', 'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-hosts-online.txt'];
const EVERY = 6 * 3_600_000;
const key = (host) => createHash('sha256').update(host).digest().readUIntBE(0, 6);

export function createGuard({ isExempt }) {
  const file = join(app.getPath('userData'), 'dangerous-hosts.bin');
  const allowed = new Set();
  let keys = new Float64Array(0);

  const has = (k) => {
    let lo = 0;
    let hi = keys.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (keys[mid] === k) return true;
      if (keys[mid] < k) lo = mid + 1;
      else hi = mid - 1;
    }
    return false;
  };
  async function load() {
    const age = await stat(file).then((s) => Date.now() - s.mtimeMs, () => Infinity);
    if (!keys.length && age < Infinity) {
      const b = await readFile(file);
      if (b.length % 8 === 0) keys = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    }
    if (age < EVERY) return;
    const texts = await Promise.all(FEEDS.map(async (u) => {
      const r = await fetch(u, { signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`);
      return r.text();
    }));
    const next = new Set();
    for (const t of texts) for (const m of t.matchAll(/^0\.0\.0\.0 (\S+)/gm)) next.add(key(m[1]));
    if (next.size < 1000) throw new Error('the list of dangerous sites looks incomplete');
    keys = Float64Array.from(next).sort();
    await writeFile(file, Buffer.from(keys.buffer));
  }
  const refresh = () => load().catch((e) => {
    console.error('dangerous sites were not updated:', e.message);
    setTimeout(refresh, 5 * 60_000).unref();
  });
  return {
    start() {
      setInterval(refresh, EVERY);
      return refresh();
    },
    isDangerous(url) {
      if (!keys.length || !/^https?:/.test(url) || isExempt(url)) return false;
      const host = new URL(url).hostname;
      return !allowed.has(host) && (has(key(host)) || has(key(host.replace(/^www\./, ''))));
    },
    allow: (url) => allowed.add(new URL(url).hostname)
  };
}
