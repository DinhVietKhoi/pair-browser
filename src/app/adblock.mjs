import { ElectronBlocker, fromElectronDetails } from '@ghostery/adblocker-electron';
import { app, ipcMain } from 'electron';
import { createRequire } from 'node:module';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const PRELOAD = createRequire(import.meta.url).resolve('@ghostery/adblocker-electron-preload');
const EARLY = ['www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'www.youtube-nocookie.com'];
const DAY = 86_400_000;
const parts = (url) => {
  const { hostname } = new URL(url);
  return { url, hostname, domain: hostname.split('.').slice(-2).join('.') };
};

export function createAdblock({ isExempt, onReady }) {
  const cache = join(app.getPath('userData'), 'ad-filters.bin');
  const settings = join(app.getPath('userData'), 'adblock.json');
  let engine = null;
  let on = true;

  const cosmetics = (url, msg) => {
    const first = !msg;
    return engine.getCosmeticsFilters({ ...parts(url), classes: msg?.classes, hrefs: msg?.hrefs, ids: msg?.ids, getBaseRules: first, getInjectionRules: first, getExtendedRules: false, getRulesFromHostname: first, getRulesFromDOM: !first });
  };
  const active = (page) => on && !!engine && /^https?:/.test(page ?? '') && !isExempt(page);

  async function load() {
    if (!on) return;
    const age = await stat(cache).then((s) => Date.now() - s.mtimeMs, () => Infinity);
    if (age < Infinity) engine = await readFile(cache).then((b) => ElectronBlocker.deserialize(b), () => null);
    if (engine) onReady();
    if (engine && age < DAY) return;
    const fresh = await ElectronBlocker.fromPrebuiltAdsOnly(fetch);
    await writeFile(cache, fresh.serialize());
    engine = fresh;
    onReady();
  }
  const refresh = () => load().catch((e) => console.error('ad filters were not updated:', e.message));

  ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', () => on && !!engine);
  ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', async (e, _url, msg) => {
    const frame = e.senderFrame;
    if (!frame || !active(frame.top?.url) || !/^https?:/.test(frame.url)) return;
    const { active: applies, styles, scripts } = cosmetics(frame.url, msg);
    if (applies === false) return;
    if (styles) e.sender.insertCSS(styles, { cssOrigin: 'user' }).catch(() => {});
    if (EARLY.includes(new URL(frame.url).hostname)) return;
    for (const s of scripts) frame.executeJavaScript(s, true).catch(() => {});
  });

  return {
    async start() {
      on = await readFile(settings, 'utf8').then((t) => JSON.parse(t).on !== false, () => true);
      setInterval(refresh, DAY);
      await refresh();
    },
    watch: (session) => session.registerPreloadScript({ type: 'frame', filePath: PRELOAD }),
    match(details, page) {
      if (details.resourceType === 'mainFrame' || !active(page)) return null;
      const { redirect, match } = engine.match(fromElectronDetails(details));
      return redirect ? { redirectURL: redirect.dataUrl } : match ? { cancel: true } : null;
    },
    earlyScript() {
      if (!on || !engine) return null;
      return EARLY.map((host) => `if (location.hostname === ${JSON.stringify(host)}) {\n${cosmetics(`https://${host}/`).scripts.map((s) => `try {\n${s}\n} catch {}`).join('\n')}\n}`).join('\n');
    },
    get on() {
      return on;
    },
    async toggle() {
      on = !on;
      await writeFile(settings, JSON.stringify({ on }));
      if (on && !engine) await refresh();
    }
  };
}
