export const ENGINES = {
  google: ['Google', 'https://www.google.com/search?q='],
  duckduckgo: ['DuckDuckGo', 'https://duckduckgo.com/?q='],
  bing: ['Bing', 'https://www.bing.com/search?q='],
  brave: ['Brave Search', 'https://search.brave.com/search?q='],
  coccoc: ['Cốc Cốc', 'https://coccoc.com/search?query=']
};
export const SITES = {
  yt: ['YouTube', 'https://www.youtube.com/results?search_query='],
  gh: ['GitHub', 'https://github.com/search?type=repositories&q='],
  maps: ['Google Maps', 'https://www.google.com/maps/search/'],
  img: ['Google Images', 'https://www.google.com/search?udm=2&q='],
  wiki: ['Wikipedia', 'https://en.wikipedia.org/w/index.php?search='],
  npm: ['npm', 'https://www.npmjs.com/search?q='],
  mdn: ['MDN', 'https://developer.mozilla.org/en-US/search?q='],
  so: ['Stack Overflow', 'https://stackoverflow.com/search?q=']
};
const engineOf = (id) => ENGINES[id] ?? ENGINES.google;
export const searchUrl = (text, engine) => engineOf(engine)[1] + encodeURIComponent(text);

export function siteSearch(text) {
  const [, key, rest] = /^@(\w*)\s*(.*)$/s.exec(text.trim()) ?? [];
  if (key === undefined) return [];
  if (rest && Object.hasOwn(SITES, key)) return [{ site: SITES[key][0], title: rest, url: SITES[key][1] + encodeURIComponent(rest) }];
  return Object.entries(SITES).filter(([k]) => k.startsWith(key)).map(([k, [name]]) => ({ site: name, title: `@${k}`, fill: `@${k} ` }));
}

export function calc(text) {
  if (!/^[\d\s.,+\-*/()%^]+$/.test(text) || !/\d\s*[+\-*/%^]\s*[\d(.+-]/.test(text)) return null;
  const tokens = text.replace(/,(?=\d{3}(?!\d))/g, '').replace(/\s+/g, '').match(/\d+\.?\d*|\.\d+|[+\-*/()%^]|./g);
  let i = 0;
  const fail = () => {
    throw new Error('not a sum');
  };
  const atom = () => {
    const t = tokens[i++];
    if (t === '(') {
      const v = sum();
      return tokens[i++] === ')' ? v : fail();
    }
    return t && /\d/.test(t) ? Number(t) : fail();
  };
  const power = () => {
    const v = atom();
    return tokens[i] === '^' ? (i++, v ** signed()) : v;
  };
  const signed = () => (tokens[i] === '-' ? (i++, -signed()) : tokens[i] === '+' ? (i++, signed()) : power());
  const product = () => {
    let v = signed();
    while (['*', '/', '%'].includes(tokens[i])) {
      const op = tokens[i++];
      const w = signed();
      v = op === '*' ? v * w : op === '/' ? v / w : v % w;
    }
    return v;
  };
  const sum = () => {
    let v = product();
    while (['+', '-'].includes(tokens[i])) v = tokens[i++] === '+' ? v + product() : v - product();
    return v;
  };
  try {
    const v = sum();
    return i === tokens.length && Number.isFinite(v) ? String(Number(v.toPrecision(12))) : null;
  } catch {
    return null;
  }
}

const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|yclid|ttclid|twclid|igshid|igsh|mc_cid|mc_eid|_hsenc|_hsmi|mkt_tok|vero_id|oly_enc_id|oly_anon_id)$/i;
export function cleanUrl(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return address;
  }
  const video = /(^|\.)(youtube\.com|youtu\.be|spotify\.com)$/.test(url.hostname);
  const drop = [...url.searchParams.keys()].filter((k) => TRACKING.test(k) || (video && ['si', 'pp', 'feature'].includes(k)));
  if (!drop.length) return address;
  for (const k of drop) url.searchParams.delete(k);
  return url.href;
}
