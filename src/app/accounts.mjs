import { session } from 'electron';

const GOOGLE = process.env.PAIR_GOOGLE ?? 'https://accounts.google.com';
const known = new Map();
const watched = new Set();

const str = (v) => (typeof v === 'string' && v ? v.slice(0, 200) : null);
export function firstAccount(text) {
  try {
    const list = JSON.parse(text.slice(text.indexOf('[')))[1];
    const a = Array.isArray(list) && list.find((x) => Array.isArray(x) && /@/.test(x[3]));
    return a ? { name: str(a[2]), email: str(a[3]), photo: str(a[4]) } : null;
  } catch {
    return null;
  }
}

async function picture(s, url) {
  if (!url || !(url.startsWith('https://') || url.startsWith(GOOGLE))) return null;
  const r = await s.fetch(url, { signal: AbortSignal.timeout(8000) });
  const type = r.headers.get('content-type')?.split(';')[0] ?? '';
  const data = Buffer.from(await r.arrayBuffer());
  return r.ok && /^image\/(png|jpeg|webp|gif)$/.test(type) && data.length < 200_000 ? `data:${type};base64,${data.toString('base64')}` : null;
}

async function look(partition) {
  const s = session.fromPartition(partition);
  const [cookie] = await s.cookies.get({ url: GOOGLE, name: 'SID' });
  if (!cookie) return null;
  const found = await s
    .fetch(`${GOOGLE}/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard`, { method: 'POST', signal: AbortSignal.timeout(8000) })
    .then(async (r) => (r.ok ? firstAccount(await r.text()) : null))
    .catch(() => null);
  return { name: null, email: null, ...found, photo: await picture(s, found?.photo).catch(() => null) };
}

export const accountOf = (partition) => known.get(partition) ?? null;
export async function refreshAccount(partition) {
  known.set(partition, await look(partition));
}

export function watchAccount(partition, changed) {
  if (watched.has(partition)) return;
  watched.add(partition);
  let timer = null;
  const update = () => refreshAccount(partition).then(changed, () => {});
  session.fromPartition(partition).cookies.on('changed', (_e, cookie, _cause, removed) => {
    if (cookie.name !== 'SID' || (removed && !known.get(partition))) return;
    clearTimeout(timer);
    timer = setTimeout(update, 1500);
  });
  update();
}
