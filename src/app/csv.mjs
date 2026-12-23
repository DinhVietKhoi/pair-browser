export const safeOrigin = (o) => /^https:\/\//.test(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);

export function parseCsv(text) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') {
      rows.at(-1).push(cell.replace(/\r$/, ''));
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell.replace(/\r$/, ''));
  const [head = [], ...body] = rows.filter((r) => r.length > 1);
  const at = (...names) => head.findIndex((h) => names.includes(h.replace(/^\uFEFF/, '').trim().toLowerCase()));
  const [url, user, pass] = [at('url', 'login_uri', 'website'), at('username', 'login_username', 'login'), at('password', 'login_password')];
  if (url < 0 || user < 0 || pass < 0) throw new Error('This file needs url, username and password columns');
  return body.flatMap((r) => {
    try {
      const origin = new URL(r[url]).origin;
      return r[pass] && safeOrigin(origin) ? [{ origin, user: r[user], pass: r[pass] }] : [];
    } catch {
      return [];
    }
  });
}
