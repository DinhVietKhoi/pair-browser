import { adsLists, ElectronBlocker, fromElectronDetails } from '@ghostery/adblocker-electron';
import { app, ipcMain } from 'electron';
import { createRequire } from 'node:module';
import { readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const PRELOAD = createRequire(import.meta.url).resolve('@ghostery/adblocker-electron-preload');
const EARLY = ['www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'www.youtube-nocookie.com'];
const DAY = 86_400_000;
const LISTS = [...adsLists, 'https://raw.githubusercontent.com/abpvn/abpvn/master/filter/abpvn_ublock.txt'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const parts = (url) => {
  const { hostname } = new URL(url);
  return { url, hostname, domain: hostname.split('.').slice(-2).join('.') };
};

export function createAdblock({ isExempt }) {
  const cache = join(app.getPath('userData'), 'ad-filters-2.bin');
  const settings = join(app.getPath('userData'), 'adblock.json');
  let engine = null;
  let on = true;
  let opened;
  const opening = new Promise((r) => (opened = r));

  const cosmetics = (url, msg) => {
    const first = !msg;
    return engine.getCosmeticsFilters({ ...parts(url), classes: msg?.classes, hrefs: msg?.hrefs, ids: msg?.ids, getBaseRules: first, getInjectionRules: first, getExtendedRules: false, getRulesFromHostname: first, getRulesFromDOM: !first });
  };
  const active = (page) => on && !!engine && /^https?:/.test(page ?? '') && !isExempt(page);

  async function load() {
    if (!on) return;
    const age = await stat(cache).then((s) => Date.now() - s.mtimeMs, () => Infinity);
    if (age < Infinity) engine = await readFile(cache).then((b) => ElectronBlocker.deserialize(b), () => null);
    if (engine) opened();
    if (engine && age < DAY) return;
    const fresh = await ElectronBlocker.fromLists(fetch, LISTS).catch(() => ElectronBlocker.fromPrebuiltAdsOnly(fetch));
    await writeFile(cache, fresh.serialize());
    engine = fresh;
    opened();
  }
  const refresh = () => load().catch((e) => console.error('ad filters were not updated:', e.message)).finally(opened);

  const early = (host) => (EARLY.includes(host) ? cosmetics(`https://${host}/`).scripts.map((s) => `try {\n${s}\n} catch {}`).join('\n') : null);

  ipcMain.on('ads:early', async (e) => {
    let script = null;
    try {
      const { url } = e.senderFrame ?? {};
      if (on) await Promise.race([opening, sleep(4000)]);
      if (on && engine && url && !isExempt(e.sender.getURL() || url)) script = early(new URL(url).hostname);
    } catch (err) {
      console.error('the YouTube blocker did not start:', err.message);
    } finally {
      e.returnValue = script;
    }
  });
  ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', (e) => on && !!engine && e.senderFrame === e.sender.mainFrame);
  ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', async (e, _url, msg) => {
    const frame = e.senderFrame;
    if (!frame || frame !== e.sender.mainFrame || !active(frame.url)) return;
    const { active: applies, styles, scripts } = cosmetics(frame.url, msg);
    if (applies === false) return;
    if (styles) e.sender.insertCSS(styles, { cssOrigin: 'user' }).catch(() => {});
    if (EARLY.includes(new URL(frame.url).hostname)) return;
    for (const s of scripts) frame.executeJavaScript(s, true).catch(() => {});
  });

  return {
    async start() {
      rm(join(app.getPath('userData'), 'ad-filters.bin'), { force: true }).catch(() => {});
      on = await readFile(settings, 'utf8').then((t) => JSON.parse(t).on !== false, () => true);
      if (!on) opened();
      setInterval(refresh, DAY);
      await refresh();
    },
    watch: (session) => session.registerPreloadScript({ type: 'frame', filePath: PRELOAD }),
    match(details, page) {
      if (details.resourceType === 'mainFrame' || !active(page)) return null;
      const { redirect, match } = engine.match(fromElectronDetails(details));
      return redirect ? { redirectURL: redirect.dataUrl } : match ? { cancel: true } : null;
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
