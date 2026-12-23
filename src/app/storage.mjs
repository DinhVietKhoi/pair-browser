const areaOf = (area) => (area === 'session' ? 'sessionStorage' : 'localStorage');
const run = (tab, code) => tab.wc.executeJavaScript(`(() => { try { return ${code} } catch (e) { return null } })()`);
const urlOf = (c) => `http${c.secure ? 's' : ''}://${c.domain.replace(/^\./, '')}${c.path}`;

export async function readStorage(tab) {
  const cookies = await tab.wc.session.cookies.get({ url: tab.wc.getURL() });
  const [local, session] = await Promise.all(['local', 'session'].map((a) => run(tab, `Object.entries(${areaOf(a)})`)));
  const rows = (area, list) => (list ?? []).map(([key, value]) => ({ area, key, value })).sort((a, b) => a.key.localeCompare(b.key));
  return [...rows('cookie', cookies.map((c) => [c.name, c.value])), ...rows('local', local), ...rows('session', session)];
}

export async function writeStorage(tab, { area, key, value }) {
  if (!key) return { error: 'Give it a name.' };
  if (area !== 'cookie') {
    const ok = await run(tab, `(${areaOf(area)}.setItem(${JSON.stringify(key)}, ${JSON.stringify(value)}), true)`);
    return ok ? {} : { error: 'The page did not accept this value.' };
  }
  const url = tab.wc.getURL();
  const [old] = await tab.wc.session.cookies.get({ url, name: key });
  const next = old ? { url: urlOf(old), path: old.path, secure: old.secure, httpOnly: old.httpOnly, sameSite: old.sameSite, expirationDate: old.expirationDate, ...(!old.hostOnly && { domain: old.domain }) } : { url, path: '/' };
  return tab.wc.session.cookies.set({ ...next, name: key, value }).then(() => ({}), (e) => ({ error: e.message }));
}

export async function dropStorage(tab, { area, key }) {
  if (area !== 'cookie') return run(tab, `(${areaOf(area)}.removeItem(${JSON.stringify(key)}), true)`);
  for (const c of await tab.wc.session.cookies.get({ url: tab.wc.getURL(), name: key })) await tab.wc.session.cookies.remove(urlOf(c), key);
}
