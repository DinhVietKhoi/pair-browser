export const LIMIT = 5000;
const SERVICE = process.env.PAIR_TRANSLATE ?? 'https://translate.googleapis.com/translate_a/single';

export const page = (text, target) => `https://translate.google.com/?${new URLSearchParams({ sl: 'auto', tl: target, text, op: 'translate' })}`;

export const withoutText = (url) => {
  if (!/^(https?:\/\/)?translate\.google\.com\//.test(url)) return url;
  const full = /^https?:\/\//.test(url) ? url : `https://${url}`;
  if (!URL.canParse(full)) return 'https://translate.google.com/';
  const at = new URL(full);
  if (!at.searchParams.has('text')) return url;
  at.searchParams.delete('text');
  return at.href;
};

export const worthTranslating = (text) => /\p{L}/u.test(text);

export function iconAt({ last, first }, view, size) {
  const below = last.bottom + 4;
  const above = first.top - size - 4;
  const y = below + size <= view.height ? below : above;
  if (y < 0 || y + size > view.height) return null;
  const x = y === below ? last.right + 2 : first.left;
  return { x: Math.round(view.x + Math.min(Math.max(x, 0), view.width - size)), y: Math.round(view.y + y), width: size, height: size };
}

export async function translate(text, lang, fetch) {
  if (text.length > LIMIT) return { error: 'long', limit: LIMIT };
  const ask = async (target) => {
    const r = await fetch(`${SERVICE}?client=gtx&sl=auto&tl=${target}&dt=t&dj=1`, { method: 'POST', body: new URLSearchParams({ q: text }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' }, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(String(r.status));
    const { sentences, src } = await r.json();
    const said = sentences.map((s) => s.trans ?? '').join('');
    if (!said) throw new Error('empty');
    return { text: said, source: String(src), target };
  };
  try {
    const first = await ask(lang);
    return first.source === lang ? await ask(lang === 'en' ? 'vi' : 'en') : first;
  } catch {
    return { error: 'failed' };
  }
}
