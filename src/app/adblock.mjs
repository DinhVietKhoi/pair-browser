import { adsLists, ElectronBlocker, fromElectronDetails } from '@ghostery/adblocker-electron';
import { app, ipcMain } from 'electron';
import { createRequire } from 'node:module';
import { readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const PRELOAD = createRequire(import.meta.url).resolve('@ghostery/adblocker-electron-preload');
const EARLY = ['www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'www.youtube-nocookie.com'];
const FRESH = 6 * 3_600_000;
const RETRY = 60_000;
const VIETNAMESE = 'https://raw.githubusercontent.com/abpvn/abpvn/master/filter/abpvn_ublock.txt';
const LISTS = [...adsLists.map((url) => url.replace(/^.*\/ublock-origin\//, 'https://ublockorigin.github.io/uAssets/filters/')), VIETNAMESE];
const download = async (url, options) => {
  const r = await fetch(url, options);
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r;
};
const NUDGE = `(() => {
  let done = 0;
  const look = () => {
    const player = document.getElementById('movie_player');
    if (!player?.getPlayerStateObject?.()?.isBuffering) return;
    const stats = player.getStatsForNerds?.();
    if (stats?.resolution !== '0x0' || stats.buffer_health_seconds !== '0.00 s') return;
    if (!player.getPlayerResponse?.()?.playbackTracking) return;
    const seen = performance.getEntriesByType('resource');
    const video = seen.findLast((e) => e.name.includes('/videoplayback'));
    const asked = seen.findLast((e) => e.name.includes('/youtubei/v1/player?'));
    if (!video || performance.now() - video.responseEnd < 120 || video.startTime < (asked?.responseEnd ?? 0)) return;
    if (video.responseEnd > done) new Map().has('onSnackbarMessage');
    done = video.responseEnd;
    document.documentElement.append(document.createComment(''));
    document.documentElement.lastChild.remove();
  };
  setInterval(look, 60);
  addEventListener('resourcetimingbufferfull', () => performance.clearResourceTimings());
})()`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const parts = (url) => {
  const { hostname } = new URL(url);
  return { url, hostname, domain: hostname.split('.').slice(-2).join('.') };
};

export function createAdblock({ isExempt }) {
  const cache = join(app.getPath('userData'), 'ad-filters-3.bin');
  const former = join(app.getPath('userData'), 'ad-filters-2.bin');
  const settings = join(app.getPath('userData'), 'adblock.json');
  let engine = null;
  let complete = false;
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
    const read = (file) => readFile(file).then((b) => ElectronBlocker.deserialize(b)).catch(() => null);
    if (!complete) complete = !!(engine = await read(cache));
    engine ??= await read(former);
    engine ??= await ElectronBlocker.fromLists(download, LISTS.filter((url) => /\/(quick-fixes|filters)\.txt$/.test(url))).catch(() => null);
    if (engine) opened();
    if (complete && age < FRESH) return;
    const fresh = await ElectronBlocker.fromLists(download, LISTS).catch((e) => {
      if (engine) throw e;
      return ElectronBlocker.fromLists(download, [...adsLists, VIETNAMESE]);
    });
    engine = fresh;
    complete = true;
    opened();
    await writeFile(cache, fresh.serialize());
    rm(former, { force: true }).catch(() => {});
  }
  const refresh = () =>
    load()
      .catch((e) => {
        console.error('ad filters were not updated:', e.message);
        if (!complete) setTimeout(refresh, RETRY).unref();
      })
      .finally(opened);

  const early = (host) => (EARLY.includes(host) ? [...cosmetics(`https://${host}/`).scripts, NUDGE].map((s) => `try {\n${s}\n} catch {}`).join('\n') : null);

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
      setInterval(refresh, FRESH);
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
