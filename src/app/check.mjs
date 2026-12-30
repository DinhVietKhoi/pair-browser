import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { HARD } from './hard-data.mjs';
import { locate } from './source.mjs';

export const STATES = [...HARD, 'error', 'slow'];
const MAX = 15;
const SHOTS = 6;
const NAMES = {
  blank: 'blank page', exception: 'exception', overlay: 'build error', request: 'failed request', console: 'console error', sideways: 'sideways scroll', clipped: 'clipped text',
  misaligned: 'columns out of line', contrast: 'low contrast', picture: 'broken picture', cut: 'shortened text without a tooltip', nameless: 'control without a name', silent: 'nothing tells the user'
};
const ORDER = Object.keys(NAMES);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const keyOf = (s) => s.replace(/https?:\/\/[^\s)]+/g, (u) => u.split('?')[0]).replace(/\d+/g, '#').slice(0, 300);
const pathOf = (url) => new URL(url).pathname.replace(/(.)\/$/, '$1');
const phone = (width) => (width < 600 ? 844 : 900);

export async function placeOf(e) {
  const at = e.frame && (await locate(e.frame).catch(() => null));
  return at ? (at.line ? `${at.file}:${at.line}` : at.file) : null;
}

function whereText(seen, passes) {
  if (passes.length < 2 || seen.size === passes.length) return '';
  const list = passes.filter((p) => seen.has(p.label));
  for (const k of ['theme', 'width']) {
    const v = list[0]?.[k];
    if (v && list.every((p) => p[k] === v) && passes.filter((p) => p[k] === v).length === list.length) return ` [${v}]`;
  }
  return ` [${list.map((p) => p.label).join(', ')}]`;
}

export async function runCheck(t, { load, wanted, themes, widths, data = [], dir, restore }) {
  const found = new Map();
  const passes = [];
  const notes = [];
  const pictures = [];
  const grounds = new Set();
  let shots = 0;
  const add = async (kind, text, label, { count = 1, ref, frame, key = text } = {}) => {
    const id = `${kind}|${keyOf(key)}`;
    let f = found.get(id);
    if (!f) {
      f = { kind, text, seen: new Set(), count: 0 };
      found.set(id, f);
      if (ref) f.at = (await t.inspect({ ref }).catch(() => null))?.source ?? null;
      else f.at = await placeOf({ frame });
      if (ref && shots < SHOTS) {
        const path = join(dir, `${shots + 1}.png`);
        const done = await t.shot({ path, target: { ref }, pad: 24, most: [1000, 700] }).catch(() => null);
        if (done) f.shot = ++shots;
      }
    }
    for (const l of [label].flat()) f.seen.add(l);
    f.count = Math.max(f.count, count);
  };
  const errorsSince = async (mark, label, only) => {
    const fresh = new Map();
    for (const e of t.errors.filter((x) => x.seq > mark && (!only || only.includes(x.kind)))) {
      const kind = e.kind === 'exception' || e.kind === 'crash' ? 'exception' : e.kind === 'network' || e.kind === 'graphql' ? 'request' : 'console';
      const text = cut(e.text.split('\n')[0], 220);
      const id = `${kind}|${keyOf(text)}`;
      fresh.set(id, { kind, text, frame: e.frame, count: (fresh.get(id)?.count ?? 0) + e.count });
    }
    for (const { kind, text, ...rest } of fresh.values()) await add(kind, text, label, rest);
    for (const text of await t.call('overlay').catch(() => [])) await add('overlay', cut(text, 220), label);
  };
  const look = async (label, only) => {
    const r = await t.inAudit('find');
    grounds.add(r.background);
    if (r.blank) await add('blank', r.blank, label);
    for (const i of r.issues) if (!only || only.includes(i.kind)) await add(i.kind, i.text, label, { count: i.count, ref: i.ref, key: i.key });
    if (r.issues.length) await t.evaluate('scrollTo(0, 0)');
  };
  const picture = async (label) => {
    const path = await t.shot({ path: join(dir, `page-${label.replace(/\W+/g, '-')}.png`) }).catch(() => null);
    if (path) pictures.push({ label, path });
  };

  await mkdir(dir, { recursive: true });
  const size = t.viewport;
  try {
    for (const [i, theme] of (themes ?? [null]).entries()) {
      await t.setViewport({ width: widths[0], height: phone(widths[0]) });
      let mark = t.mark();
      if (theme || (i === 0 && load)) {
        const r = await load(theme);
        mark = r.mark;
        if (t.status >= 400) await add('request', `HTTP ${t.status} ${t.wc.getURL()}`, widths.map((w) => [theme, w].filter(Boolean).join(' ')));
        if (!r.settled && r.why) notes.push(`the page did not come to rest: ${r.why}`);
        if (r.note) notes.push(r.note);
        if (wanted && pathOf(t.wc.getURL()) !== pathOf(wanted)) notes.push(`this looked at ${pathOf(t.wc.getURL())}: the site sent ${pathOf(wanted)} there`);
      }
      for (const [j, width] of widths.entries()) {
        const pass = { label: [theme, width].filter(Boolean).join(' '), theme, width };
        passes.push(pass);
        if (j) {
          await t.setViewport({ width, height: phone(width) });
          await t.settle(5000);
        }
        await look(pass.label);
        await errorsSince(mark, j ? pass.label : widths.map((w) => [theme, w].filter(Boolean).join(' ')));
        mark = t.mark();
        if (!i) await picture(pass.label);
      }
    }
    if (themes?.length > 1 && grounds.size === 1) notes.push('the background is the same in light and dark: the theme may not have switched, see themeKey in config.mjs');
    if (data.length) await hardStates();
  } finally {
    await t.setViewport(size).catch(() => {});
    await restore?.();
  }

  async function hardStates() {
    const kept = t.mocks;
    const home = t.wc.getURL();
    try {
      for (const mode of data) {
        const label = `data ${mode}`;
        const real = { 'long_text': ['sideways', 'clipped', 'misaligned', 'cut'], 'many_rows': ['sideways', 'clipped', 'misaligned'] }[mode] ?? ['sideways'];
        await t.setViewport({ width: widths[0], height: phone(widths[0]) });
        await t.setMocks([{ any: true, mode, ...(mode === 'slow' && { delayMs: 3000 }) }]);
        const mark = t.mark();
        await t.reload(home);
        if (mode === 'slow') {
          for (const end = Date.now() + 8000; !t.mocks[0].hits && Date.now() < end; ) await sleep(50);
          await sleep(700);
          if (t.mocks[0].hits && !(await t.inAudit('loadingSign'))) await add('silent', 'no spinner, skeleton or text while the data is loading', label);
        }
        const rest = await t.settle(15_000, { fresh: true });
        if (!rest.settled) notes.push(`${mode} data: the page did not come to rest: ${rest.why}`);
        if (pathOf(t.wc.getURL()) !== pathOf(home)) notes.push(`${mode} data: the site went to ${pathOf(t.wc.getURL())}`);
        if (!t.mocks[0].hits) {
          notes.push(`${mode}: the page asked for no data that could be faked`);
          continue;
        }
        if (mode !== 'slow') {
          for (const width of widths) {
            await t.setViewport({ width, height: phone(width) });
            await t.settle(5000);
            await look(label, real);
          }
          if (mode === 'error' && !(await t.inAudit('tellsFailure'))) await add('silent', 'the data failed to load and the page shows no message', label);
        }
        await errorsSince(mark, label, ['exception', 'crash']);
        await picture(label);
      }
    } finally {
      await t.setMocks(kept);
      await t.reload(home);
      await t.settle(undefined, { fresh: true });
    }
  }

  const byStatus = new Map();
  for (const [id, f] of found) {
    const [, status, name] = (f.kind === 'request' && f.text.match(/^HTTP (\d+) (.+)$/)) || [];
    if (!status) continue;
    const group = `${status} ${[...f.seen].join()}`;
    const first = byStatus.get(group);
    const short = URL.canParse(name) ? new URL(name).pathname : name;
    if (!first) byStatus.set(group, Object.assign(f, { names: [short], status }));
    else {
      first.names.push(short);
      first.count += f.count;
      first.at ??= f.at;
      found.delete(id);
    }
  }
  for (const f of byStatus.values()) f.text = `HTTP ${f.status} ${f.names.slice(0, 5).join(', ')}${f.names.length > 5 ? ` and ${f.names.length - 5} more` : ''}`;
  const list = [...found.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.seen.size - a.seen.size || b.count - a.count);
  const dataOf = (f) => [...f.seen].filter((s) => s.startsWith('data ')).map((s) => s.slice(5));
  const detail = (f) => {
    const states = dataOf(f);
    const where = states.length === f.seen.size ? ` [${states.join(', ')} data]` : whereText(new Set([...f.seen].filter((s) => !s.startsWith('data '))), passes);
    return `${f.count > 1 ? ` ×${f.count}` : ''}${where}: ${f.text}${f.at ? ` — ${f.at}` : ''}`;
  };
  const text = (f) => `${NAMES[f.kind]}${detail(f)}${f.shot ? ` (${f.shot}.png)` : ''}`;
  const tried = `${themes ? `${themes.join(' + ')}, ` : ''}${widths.join(' + ')} px${data.length ? `, data ${data.join(' + ')}` : ''}`;
  const lines = [list.length ? `${list.length} ${list.length === 1 ? 'problem' : 'problems'} (${tried})` : `no problems (${tried})`];
  const extra = notes.length + (shots ? 1 : 0);
  const room = MAX - 1 - Math.min(extra, 4);
  const shown = list.length > room ? list.slice(0, room - 1) : list;
  shown.forEach((f) => lines.push(`- ${cut(text(f), 330)}`));
  if (shown.length < list.length) lines.push(`- … ${list.length - shown.length} more: ${[...new Set(list.slice(shown.length).map((f) => NAMES[f.kind]))].join(', ')}`);
  for (const n of [...new Set(notes)].slice(0, shots ? 3 : 4)) lines.push(`note: ${n}`);
  if (shots) lines.push(`crops: ${dir}`);
  return { ok: !list.length, lines, tried, all: list.map((f) => ({ kind: NAMES[f.kind], text: detail(f), shot: f.shot ? join(dir, `${f.shot}.png`) : null })), notes: [...new Set(notes)], pictures };
}
