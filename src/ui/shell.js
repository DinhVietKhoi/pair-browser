const $ = (id) => document.getElementById(id);
const cmd = (name, args) => window.pair.cmd(name, args);
let state = null;
let pane = 'picks';
let paneKey = '';
let lastPick = 0;
let shown = null;
const notes = new Map();
const opened = new Set();

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return el;
}
const toast = (text, path) => {
  toast.path = path;
  $('toast').textContent = path ? `${text}. Click to show.` : text;
  const spot = document.body.classList.contains('web') || document.body.classList.contains('grid') ? $('address').getBoundingClientRect() : null;
  Object.assign($('toast').style, spot ? { left: `${spot.x}px`, top: `${spot.y}px`, width: `${spot.width}px`, height: `${spot.height}px`, right: 'auto', bottom: 'auto' } : { left: '', top: '', width: '', height: '', right: '', bottom: '' });
  $('toast').classList.add('on');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $('toast').classList.remove('on'), path ? 6000 : 2600);
};
const once = new Map();
function render(el, key, build) {
  const k = JSON.stringify(key);
  if (once.get(el) === k) return;
  once.set(el, k);
  el.replaceChildren(...build());
}

let dragging = null;
let swallow = false;
function startDrag(e, el, t) {
  if (e.button || e.target.closest('.shut') || el.closest('.team')) return;
  const x0 = e.clientX;
  const all = [...document.querySelectorAll('#tabs > .tab')];
  const boxes = all.map((n) => n.getBoundingClientRect());
  const from = all.indexOf(el);
  const step = boxes[from].width + 4;
  let to = from;
  const move = (ev) => {
    const dx = ev.clientX - x0;
    if (!dragging) {
      if (Math.abs(dx) < 5) return;
      dragging = t.id;
      el.setPointerCapture(ev.pointerId);
      el.classList.add('held');
      $('tabs').classList.add('sorting');
    }
    const x = Math.min(Math.max(boxes[from].x + dx, boxes[0].x), boxes.at(-1).right - boxes[from].width);
    el.style.transform = `translateX(${x - boxes[from].x}px)`;
    const mid = x + boxes[from].width / 2;
    to = boxes.filter((b, i) => i !== from && b.x + b.width / 2 < mid).length;
    all.forEach((n, i) => {
      if (i !== from) n.style.transform = i > from && i <= to ? `translateX(${-step}px)` : i < from && i >= to ? `translateX(${step}px)` : '';
    });
  };
  const end = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    if (!dragging) return;
    dragging = null;
    swallow = true;
    setTimeout(() => (swallow = false));
    $('tabs').classList.remove('sorting');
    const mine = state.tabs.filter((x) => !x.agent);
    const [moved] = mine.splice(from, 1);
    const before = mine[to]?.id ?? null;
    mine.splice(to, 0, moved);
    state.tabs = [...mine, ...state.tabs.filter((x) => x.agent)];
    once.delete($('tabs'));
    drawTabs();
    if (to !== from) cmd('move', { id: moved.id, before });
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}
const hostOf = (url) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
};
const face = (p) => (p.icon ? h('img', { class: 'fav', src: p.icon, alt: '' }) : h('span', { class: 'letter', 'aria-hidden': 'true' }, hostOf(p.url).slice(0, 1).toUpperCase()));
const tile = (drop) => (p) => h('div', { class: 'tile', title: p.url }, h('button', { class: 'open', onclick: () => cmd('go', { url: p.url }) }, face(p), h('span', {}, h('b', {}, p.title || hostOf(p.url)), h('span', { class: 'dim' }, hostOf(p.url)))), h('button', { class: 'shut', 'aria-label': `Remove ${p.title}`, title: 'Remove', onclick: () => cmd(drop, { url: p.url }) }, '×'));

const folded = new Map();
const isFolded = (g, size) => folded.get(g) ?? size > 3;

function drawTab(t) {
  const mark = t.icon && !t.agent && !t.loading ? h('img', { class: 'fav', src: t.icon, alt: '', title: t.asleep ? 'Asleep, click to load' : t.label }) : h('span', { class: `who${t.agent ? ' agent' : ''}${t.loading ? ' busy' : ''}`, title: t.asleep ? 'Asleep, click to load' : t.label });
  const el = h('div', { class: `tab${t.id === state.active ? ' on' : ''}${t.asleep ? ' asleep' : ''}${t.pinned ? ' pinned' : ''}${state.grid?.includes(t.id) ? ' shown' : ''}`, oncontextmenu: (e) => { e.preventDefault(); cmd('tabMenu', { id: t.id }); }, onauxclick: (e) => e.button === 1 && cmd('close', { id: t.id }), onpointerdown: (e) => startDrag(e, el, t) },
    mark,
    h('button', { class: 'name', role: 'tab', 'aria-selected': String(t.id === state.active), title: `${t.title}\n${t.label}\n${window.pair.mac ? '⌘' : 'Ctrl'}-click to add to the grid`, onclick: (e) => !swallow && cmd(e.metaKey || e.ctrlKey ? 'gridToggle' : 'activate', { id: t.id }) }, t.url ? t.title || t.url : 'New tab'),
    t.sound && h('button', { class: 'shut', 'aria-label': t.sound === 'on' ? 'Mute tab' : 'Unmute tab', title: t.sound === 'on' ? 'Mute tab' : 'Unmute tab', onclick: () => cmd('mute', { id: t.id }) }, t.sound === 'on' ? '♪' : '♪̸'),
    h('button', { class: 'shut', 'aria-label': 'Close tab', onclick: () => cmd('close', { id: t.id }) }, '×'));
  if (t.color) el.style.setProperty('--tint', t.color);
  el.classList.toggle('mixed', !!t.color && new Set(state.tabs.filter((x) => !x.agent).map((x) => x.label)).size > 1);
  return el;
}

function drawTabs() {
  if (dragging) return;
  render($('tabs'), [state.active, state.grid, [...folded], new Set(state.tabs.filter((t) => !t.agent).map((t) => t.label)).size > 1, state.tabs.map((t) => [t.id, t.title, t.url, t.agent, t.loading, t.label, t.asleep, t.icon, t.sound, t.color, t.pinned, t.errors > 0])], () => {
    const groups = Map.groupBy(state.tabs.filter((t) => t.agent), (t) => t.group);
    return [
      ...state.tabs.filter((t) => !t.agent).map(drawTab),
      h('button', { class: 'add', 'aria-label': 'New tab', title: window.pair.mac ? '⌘T' : 'Ctrl+T', onclick: () => cmd('new', {}) }, '+'),
      ...[...groups].map(([g, list]) => {
        const shut = isFolded(g, list.length);
        const bad = list.filter((t) => t.errors).length;
        return h('div', { class: 'team' },
          h('button', { class: 'chip', 'aria-expanded': String(!shut), title: shut ? 'Show these tabs' : 'Fold these tabs', onclick: () => { folded.set(g, !shut); drawTabs(); } }, `${list[0].agent} ${list.length}`, bad > 0 && h('span', { class: 'n bad' }, `${bad} with errors`)),
          h('button', { class: 'chip', title: 'Watch all of them side by side', onclick: () => cmd('grid', { ids: list.map((t) => t.id) }) }, 'Watch'),
          ...list.filter((t) => !shut || t.id === state.active).map(drawTab));
      })
    ];
  });
}

const thumbs = new Map();
function drawGrid() {
  $('grid').hidden = !state.grid;
  $('gridder').setAttribute('aria-pressed', String(!!state.grid));
  if (!state.grid) return thumbs.clear();
  const n = state.grid.length;
  const list = state.grid.map((id) => state.tabs.find((t) => t.id === id)).filter(Boolean);
  const sized = n > 1 && n < 5 && list.every((t) => t.size);
  $('grid').style.gridTemplateColumns = sized ? list.map((t) => `minmax(0, ${Math.max(t.size, 480)}fr)`).join(' ') : `repeat(${n <= 1 ? 1 : n === 3 ? 3 : n <= 4 ? 2 : 3}, minmax(0, 1fr))`;
  render($('grid'), [state.active, list.map((t) => [t.id, t.title, t.label, t.errors, t.failed, t.agent, t.url, t.size])], () =>
    list.map((t) => {
      const el = h('section', { class: `cell${t.id === state.active ? ' on' : ''}`, 'data-id': t.id },
        h('header', {}, h('i', {}), h('b', { title: t.url }, t.title || 'New tab'), h('span', { class: t.size ? 'dim size' : 'dim' }, t.size ? `${t.size} px` : t.agent ? `${t.agent}, ${t.label}` : t.label), t.errors > 0 && h('span', { class: 'pill bad' }, `${t.errors} ${t.errors === 1 ? 'error' : 'errors'}`),
          h('button', { class: 'quiet push', onclick: () => cmd('grid').then(() => cmd('activate', { id: t.id })) }, 'Open'),
          h('button', { class: 'shut', 'aria-label': 'Remove from grid', title: 'Remove from grid', onclick: () => cmd('gridToggle', { id: t.id }) }, '×')),
        h('div', { class: 'view' }, t.failed ? h('p', { class: 'dim' }, 'This page did not load.') : t.live ? h('img', { alt: `Live view of ${t.title}`, src: thumbs.get(t.id) ?? 'data:,' }) : ''));
      if (t.color) el.style.setProperty('--tint', t.color);
      return el;
    }));
  sendArea();
}
function sendArea() {
  const rect = (el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x: Math.round(x), y: Math.round(y - shifted), width: Math.round(width), height: Math.round(height) };
  };
  const { x, y, width, height } = $('stage').getBoundingClientRect();
  const cells = state?.grid ? Object.fromEntries([...document.querySelectorAll('.cell')].map((c) => [c.dataset.id, rect(c.querySelector('.view'))])) : {};
  const next = JSON.stringify([x, y, width, height, cells]);
  if (next === sendArea.last) return;
  sendArea.last = next;
  cmd('area', { x, y, width, height, cells });
}

let shifted = 0;
let mode = null;
let items = [];
let at = 0;
function show(next, ...content) {
  mode = next;
  if (next && next !== 'offer') $('answers').replaceChildren();
  $('drop').hidden = !next;
  $('drop').replaceChildren(...content);
  $('drop').className = next ?? '';
  $('url').setAttribute('aria-expanded', String(next === 'list'));
  shifted = next ? $('drop').offsetHeight : 0;
  $('grid').style.transform = shifted ? `translateY(${shifted}px)` : '';
  cmd('drop', { height: shifted });
}
const hide = () => {
  if (mode) show(null);
  if (state?.offer) drawOffer();
};

const actions = () => {
  const tab = state.tabs.find((t) => t.id === state.active);
  const web = !!tab?.url && !tab.agent;
  const key = (mac, other) => (window.pair.mac ? mac : other);
  const list = {
    'This page': web ? [
      ['Desktop, tablet and phone side by side', 'sizes'],
      ['Show an element to the agent', 'pick', {}, key('⌘⇧E', 'Ctrl+Shift+E')],
      [state.recording === null ? 'Record what I do as steps' : 'Stop recording', 'record'],
      ['Draw on a screenshot', () => showSketch(), null, key('⌘⇧S', 'Ctrl+Shift+S')],
      ['React components and profiler', 'react'],
      ['Reading view', 'reader'],
      ['Translate with Google', 'translate'],
      ['Picture in picture', 'pip'],
      ['Toggle light / dark', 'theme'],
      ['Copy link without tracking', 'copyClean'],
      ['Save as PDF', 'pdf'],
      [state.starred ? 'Remove bookmark' : 'Add bookmark', 'bookmark', {}, key('⌘D', 'Ctrl+D')]
    ] : [],
    'Open as': web ? state.profiles.filter((p) => p.id !== state.profile).map((p) => [p.label, 'openAs', { profile: p.id }]) : [],
    'Open on': web ? places().filter((p) => originOf(p.url) !== originOf(tab.url)).map((p) => [p.label, 'openOn', { url: p.url }]) : [],
    Network: web ? [state.speed && ['Normal', 'speed', { speed: null }], ['Slow', 'speed', { speed: 'slow' }], ['Average mobile', 'speed', { speed: 'fast' }], ['Offline', 'speed', { speed: 'offline' }]] : [],
    'Video speed': web ? [1, 1.25, 1.5, 1.75, 2].map((rate) => [`${rate}×`, 'playback', { rate }]) : [],
    'Search with': state.engines.filter((e) => e.id !== state.engine).map((e) => [e.name, 'engine', { id: e.id }]),
    Tabs: [
      [state.grid ? 'Leave the grid' : 'Show side by side', 'grid', {}, key('⌘⇧G', 'Ctrl+Shift+G')],
      ['New private tab', 'privateTab', {}, key('⌘⇧N', 'Ctrl+Shift+N')],
      [tab?.pinned ? 'Unpin this tab' : 'Pin this tab', 'pin'],
      ['Put background tabs to sleep', 'sleepNow'],
      ['Close duplicate tabs', 'tidy'],
      ['Saved tab sets', () => showSets()]
    ],
    Manage: [
      ['Sync between computers', () => showSync()],
      ['Profiles', () => showProfiles()],
      ['Environments', () => showPlaces()],
      ['Saved passwords', () => showLogins()],
      ['History', () => showHistory(), null, key('⌘Y', 'Ctrl+H')],
      ['Downloads', () => showDownloads(), null, key('⌘J', 'Ctrl+J')],
      state.canSignIn && ['Sign in as a test account', () => showSignIn()],
      ['Connect Claude Code', () => $('connect').click()]
    ]
  };
  return Object.entries(list).flatMap(([kind, rows]) => rows.filter(Boolean).map(([title, run, args, sub]) => ({ kind, title, sub, run: typeof run === 'function' ? run : () => cmd(run, args ?? {}).then((r) => r?.error && toast(r.error)) })));
};
const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};
const places = () => {
  const list = [...state.environments, ...state.local.map((l) => ({ label: `localhost:${l.port}${l.branch ? ` (${l.branch})` : ''}`, url: `http://localhost:${l.port}` }))];
  return list.filter((p, i) => list.findIndex((q) => originOf(q.url) === originOf(p.url)) === i);
};
const go = async (url) => {
  const r = await cmd('go', { url });
  if (r?.error) toast(r.error);
};

async function suggestFor(text) {
  const q = text.trim();
  const turn = (suggestFor.turn = (suggestFor.turn ?? 0) + 1);
  if (q.startsWith('>')) {
    const words = q.slice(1).toLowerCase().split(/\s+/).filter(Boolean);
    items = actions().filter((a) => words.every((w) => `${a.kind} ${a.title}`.toLowerCase().includes(w)));
  } else if (!q) items = [];
  else {
    const [found, extra] = await Promise.all([cmd('suggest', { text: q }), cmd('assist', { text: q })]);
    if (turn !== suggestFor.turn) return;
    const sites = extra.sites.map((s) => ({ kind: 'Search on', title: s.title, sub: s.site, fill: s.fill, run: () => go(s.url) }));
    items = [
      ...(q.startsWith('@') ? sites : []),
      !(sites[0]?.fill && q.startsWith('@')) && { kind: /^\S+\.\S{2,}$|^\d{4,5}|^localhost|^https?:/.test(q) ? 'Open' : 'Search', title: q, sub: '', run: () => go(q) },
      ...(extra.sum ? [{ kind: 'Result', title: extra.sum, sub: 'Copy the result', run: () => cmd('copyText', { text: extra.sum }).then(() => toast(`Copied ${extra.sum}`)) }] : []),
      ...found.map((f) => (f.tab ? { kind: 'Tab', title: f.title || f.url, sub: `${hostOf(f.url)}, ${f.label}`, run: () => cmd('activate', { id: f.tab }) } : { kind: 'Visited', title: f.title || f.url, sub: f.url, run: () => go(f.url) })),
      ...actions().filter((a) => `${a.kind} ${a.title}`.toLowerCase().includes(q.toLowerCase())).slice(0, 3)
    ].filter(Boolean);
  }
  at = 0;
  drawList();
}
const input = () => (document.activeElement === $('query') ? $('query') : $('url'));
function drawList() {
  const home = input() === $('query');
  if (!items.length) {
    $('answers').replaceChildren();
    return mode === 'list' ? hide() : undefined;
  }
  const list = h('div', { role: 'listbox', id: 'options' }, items.map((it, i) =>
    h('button', { role: 'option', id: `o${i}`, type: 'button', tabindex: '-1', 'aria-selected': String(i === at), onmousedown: (e) => { e.preventDefault(); choose(i); } }, h('span', { class: 'kind' }, it.kind === items[i - 1]?.kind ? '' : it.kind), h('b', {}, it.title), h('span', { class: 'dim' }, it.sub ?? ''))));
  if (home) $('answers').replaceChildren(list);
  else show('list', list);
  input().setAttribute('aria-activedescendant', `o${at}`);
  $(`o${at}`)?.scrollIntoView({ block: 'nearest' });
}
function choose(i) {
  const it = items[i];
  if (it?.fill) {
    input().value = it.fill;
    return suggestFor(it.fill);
  }
  items = [];
  $('query').value = '';
  input().blur();
  hide();
  it?.run();
}

const field = (name, props = {}) => h('input', { name, 'aria-label': props.placeholder, autocomplete: 'off', spellcheck: 'false', ...props });
const panel = (title, ...rest) => h('div', { class: 'panel' }, h('header', {}, h('h2', {}, title), h('button', { class: 'shut', 'aria-label': 'Close', title: 'Close', onclick: hide }, '×')), ...rest);
const saver = (name, after) => async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  const r = await cmd(name, { ...data, isPrivate: data.isPrivate === 'on' });
  if (r?.error) return (form.querySelector('.err').textContent = r.error);
  setTimeout(after, 200);
};

const paint = (el, color) => {
  if (color) el.style.setProperty('--tint', color);
  return el;
};
const portrait = (p) => paint(h('span', { class: 'who-is', 'aria-hidden': 'true' }, p.account?.photo ? h('img', { src: p.account.photo, alt: '' }) : p.label.slice(0, 1).toUpperCase()), p.color);
const signedInAs = (p) => (p.account ? (p.account.email ?? 'Signed in to Google') : 'Not signed in to Google');

function showProfiles(fresh = true) {
  const tab = state.tabs.find((t) => t.id === state.active);
  const row = (p) => h('div', { class: `line person${p.id === state.profile ? ' here' : ''}` },
    h('button', { class: 'open', title: p.id === state.profile ? 'You are using this profile' : `Switch to ${p.label}`, onclick: () => { hide(); if (p.id !== state.profile) cmd('switchProfile', { id: p.id }); } },
      portrait(p),
      h('span', { class: 'names' }, h('b', {}, p.label), h('span', { class: 'dim' }, signedInAs(p)))),
    p.isPrivate && h('span', { class: 'pill' }, 'Hidden from agents'),
    p.id === state.profile ? h('span', { class: 'pill good' }, 'In use') : p.tabs > 0 && h('span', { class: 'dim' }, `${p.tabs} ${p.tabs === 1 ? 'tab' : 'tabs'}`),
    tab?.url && !tab.agent && p.id !== state.profile && h('button', { class: 'quiet', title: `Open ${hostOf(tab.url)} as ${p.label}`, onclick: () => { hide(); cmd('openAs', { profile: p.id }); } }, 'Open this page'),
    h('button', { class: 'quiet', onclick: () => { hide(); cmd('googleAccount', { id: p.id }); } }, p.account ? 'Account' : 'Sign in'),
    h('button', { class: 'quiet', 'aria-label': `Edit ${p.label}`, onclick: () => editProfile(p) }, 'Edit'));
  show('panel', panel('Profiles',
    h('p', { class: 'dim' }, 'Each profile keeps its own sign-ins, so you can be several people on one site at once.'),
    h('div', { class: 'lines' }, state.profiles.map(row)),
    h('div', { class: 'row' },
      h('button', { class: 'primary', onclick: () => editProfile() }, 'Add a profile'),
      h('label', { class: 'row push' }, h('input', { type: 'checkbox', class: 'switch', checked: state.separate, onchange: (e) => cmd('separate', { on: e.currentTarget.checked }) }), 'Show only the tabs of the profile in use'))));
  if (fresh) cmd('accounts').then(() => setTimeout(() => $('drop').querySelector('.person') && showProfiles(false), 200));
}

function editProfile(p) {
  const free = state.colors.find((c) => !state.profiles.some((x) => x.color === c)) ?? state.colors[0];
  const chosen = p?.color ?? (p ? null : free);
  const back = () => setTimeout(showProfiles, 200);
  show('panel', panel(p ? `Edit ${p.label}` : 'Add a profile',
    h('form', { class: 'sheet', onsubmit: async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const d = Object.fromEntries(new FormData(form));
      const r = await cmd('saveProfile', { id: p?.id, label: d.label, color: d.color, isPrivate: d.isPrivate === 'on', start: d.start === 'on' });
      if (r?.error) return (form.querySelector('.err').textContent = r.error);
      if (d.google !== 'on') return back();
      hide();
      cmd('googleAccount', { id: r.id });
    } },
      h('label', { class: 'field' }, h('span', {}, 'Name'), field('label', { placeholder: 'Such as Work or Manager', value: p?.label ?? '', maxlength: '40', required: true })),
      h('fieldset', { class: 'field' }, h('legend', {}, 'Color'), h('div', { class: 'row' }, state.colors.map((c, i) => paint(h('input', { type: 'radio', name: 'color', value: c, class: 'swatch', checked: c === chosen, 'aria-label': `Color ${i + 1}` }), c)))),
      !p?.fixed && p?.id !== 'default' && h('label', { class: 'row' }, h('input', { type: 'checkbox', name: 'isPrivate', checked: !!p?.isPrivate }), 'Hide its tabs from agents'),
      !p?.start && h('label', { class: 'row' }, h('input', { type: 'checkbox', name: 'start' }), 'Use it for links opened from other apps and for the first tab'),
      !p && h('label', { class: 'row' }, h('input', { type: 'checkbox', name: 'google', checked: true }), 'Sign in to Google next'),
      h('p', { class: 'err', role: 'alert' }),
      h('div', { class: 'row' },
        h('button', { class: 'primary' }, p ? 'Save' : 'Add profile'),
        h('button', { class: 'quiet', type: 'button', onclick: () => showProfiles(false) }, 'Cancel'),
        p && h('button', { class: 'quiet push', type: 'button', onclick: () => cmd('signOutProfile', { id: p.id }).then((r) => !r?.kept && back()) }, 'Sign out everywhere'),
        p && !p.fixed && p.id !== 'default' && h('button', { class: 'quiet bad', type: 'button', onclick: () => cmd('dropProfile', { id: p.id }).then(back) }, 'Delete')))));
  $('drop').querySelector('input').focus();
}
async function showSketch() {
  const r = await cmd('snap');
  if (r?.error) return toast(r.error);
  const image = new Image();
  image.src = r.src;
  await new Promise((resolve, reject) => Object.assign(image, { onload: resolve, onerror: reject }));
  const canvas = h('canvas', { width: image.width, height: image.height, 'aria-label': 'Screenshot to draw on' });
  const pen = canvas.getContext('2d');
  const unit = image.width / Math.min(image.width, 1100);
  const marks = [];
  let tool = 'Box';
  let color = '#e5352b';
  const paint = (m) => {
    const { x, y, x2, y2 } = m;
    Object.assign(pen, { strokeStyle: m.color, fillStyle: m.color, lineWidth: 3.5 * unit, lineCap: 'round', lineJoin: 'round' });
    pen.beginPath();
    if (m.tool === 'Box') pen.roundRect(Math.min(x, x2), Math.min(y, y2), Math.abs(x2 - x), Math.abs(y2 - y), 6 * unit);
    if (m.tool === 'Hide') return pen.fillRect(Math.min(x, x2), Math.min(y, y2), Math.abs(x2 - x), Math.abs(y2 - y));
    if (m.tool === 'Pen') m.points.forEach(([a, b], i) => (i ? pen.lineTo(a, b) : pen.moveTo(a, b)));
    if (m.tool === 'Arrow') {
      const angle = Math.atan2(y2 - y, x2 - x);
      pen.moveTo(x, y);
      pen.lineTo(x2, y2);
      for (const turn of [2.6, -2.6]) {
        pen.moveTo(x2, y2);
        pen.lineTo(x2 + 16 * unit * Math.cos(angle + turn), y2 + 16 * unit * Math.sin(angle + turn));
      }
    }
    if (m.tool === 'Number') {
      pen.arc(x, y, 14 * unit, 0, 7);
      pen.fill();
      Object.assign(pen, { fillStyle: '#fff', font: `700 ${15 * unit}px system-ui`, textAlign: 'center', textBaseline: 'middle' });
      return pen.fillText(String(m.n), x, y + unit);
    }
    pen.stroke();
  };
  const redraw = () => {
    pen.drawImage(image, 0, 0);
    marks.forEach(paint);
  };
  const spot = (e) => {
    const b = canvas.getBoundingClientRect();
    return [((e.clientX - b.x) * canvas.width) / b.width, ((e.clientY - b.y) * canvas.height) / b.height];
  };
  canvas.onpointerdown = (e) => {
    const [x, y] = spot(e);
    const m = { tool, color: tool === 'Hide' ? '#1c1830' : color, x, y, x2: x, y2: y, points: [[x, y]], n: marks.filter((k) => k.tool === 'Number').length + 1 };
    marks.push(m);
    canvas.setPointerCapture(e.pointerId);
    canvas.onpointermove = (ev) => {
      [m.x2, m.y2] = spot(ev);
      m.points.push([m.x2, m.y2]);
      redraw();
    };
    canvas.onpointerup = () => {
      canvas.onpointermove = canvas.onpointerup = null;
      if (tool !== 'Number' && Math.hypot(m.x2 - m.x, m.y2 - m.y) < 4 * unit) marks.pop();
      redraw();
    };
    redraw();
  };
  redraw();
  const choice = (list, get, set, make) => {
    const all = list.map((v) => {
      const b = make(v);
      b.setAttribute('aria-pressed', String(get() === v));
      b.onclick = () => {
        set(v);
        all.forEach((x, i) => x.setAttribute('aria-pressed', String(list[i] === v)));
      };
      return b;
    });
    return all;
  };
  const note = field('note', { placeholder: 'What should change here?' });
  const finish = (action, text) => async () => {
    await cmd('saveSketch', { data: canvas.toDataURL('image/png'), note: note.value, action });
    if (action !== 'copy') hide();
    if (text) toast(text);
  };
  show('sketch', panel('Draw on the screenshot',
    h('div', { class: 'row' }, h('div', { class: 'seg' }, choice(['Box', 'Arrow', 'Pen', 'Number', 'Hide'], () => tool, (v) => (tool = v), (v) => h('button', { title: v === 'Hide' ? 'Cover something private' : v }, v))),
      ...choice(['#e5352b', '#5b3df5', '#0f8a55'], () => color, (v) => (color = v), (v) => { const b = h('button', { class: 'ink', 'aria-label': { '#e5352b': 'Red', '#5b3df5': 'Violet', '#0f8a55': 'Green' }[v] }); b.style.background = v; return b; }),
      h('button', { class: 'quiet', onclick: () => { marks.pop(); redraw(); } }, 'Undo')),
    canvas,
    h('div', { class: 'row' }, note, h('button', { class: 'primary', onclick: finish('send', sentText()) }, state.agents.length ? 'Send to agent' : 'Copy for agent'), h('button', { class: 'quiet', onclick: finish('copy', 'Picture copied') }, 'Copy'), h('button', { class: 'quiet', onclick: finish('save') }, 'Save'))));
}
async function showSets() {
  const list = await cmd('sets');
  show('panel', panel('Tab sets',
    h('p', { class: 'dim' }, 'Save the tabs you have open under a name, and open them all again later. Pages load only when you click their tab.'),
    h('div', { class: 'lines scroll' }, list.map((s) => h('div', { class: 'line' }, h('b', {}, s.label), h('span', { class: 'dim cut', title: s.titles.join('\n') }, `${s.n} ${s.n === 1 ? 'tab' : 'tabs'}: ${s.titles.join(', ')}`), h('button', { class: 'quiet push', onclick: () => { hide(); cmd('openSet', { label: s.label }); } }, 'Open'), h('button', { class: 'quiet', onclick: () => cmd('dropSet', { label: s.label }).then(showSets) }, 'Delete')))),
    h('form', { class: 'row', onsubmit: saver('saveSet', showSets) }, field('label', { placeholder: 'Name, such as Invoices' }), h('button', { class: 'primary' }, 'Save open tabs'), h('span', { class: 'err', role: 'alert' }))));
  $('drop').querySelector('input').focus();
}
async function showSync(view) {
  const s = view ?? (await cmd('sync'));
  const act = (name) => async (e) => {
    e.currentTarget.disabled = true;
    showSync(await cmd(name));
  };
  const time = (at) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  show('panel', panel('Sync between computers',
    h('p', { class: 'dim' }, 'Keeps bookmarks, tab sets, environments and profile names the same on all your computers, through a folder in your own cloud drive (iCloud, Google Drive, Dropbox, OneDrive). No account is needed.'),
    h('p', { class: 'dim' }, 'Passwords, sign-ins, history and private tabs stay on this computer. Anyone who can open the folder can read what is synced.'),
    s.folder && h('div', { class: 'lines' },
      h('div', { class: 'line' }, h('b', {}, 'Folder'), h('span', { class: 'dim cut', title: s.folder }, s.folder)),
      h('div', { class: 'line' }, h('b', {}, 'Last synced'), h('span', { class: 'dim' }, s.at ? time(s.at) : 'Not yet')),
      s.others.length ? s.others.map((o) => h('div', { class: 'line' }, h('b', {}, o.name), h('span', { class: 'dim' }, `Last change ${time(o.at)}`))) : h('div', { class: 'line' }, h('span', { class: 'dim' }, 'No other computer yet. Choose the same folder in Pair Browser there.'))),
    s.error && h('p', { class: 'err', role: 'alert' }, s.error),
    h('div', { class: 'row' }, s.folder ? [h('button', { class: 'primary', onclick: act('syncNow') }, 'Sync now'), h('button', { class: 'quiet', onclick: act('syncStop') }, 'Turn off')] : h('button', { class: 'primary', onclick: act('syncChoose') }, 'Choose a folder'))));
  $('drop').querySelector('.primary').focus();
}
function showPlaces() {
  show('panel', panel('Environments',
    h('p', { class: 'dim' }, 'Add the addresses your app runs at. Then open the page you are on in another environment, with the same path. Running dev servers are listed by themselves.'),
    h('div', { class: 'lines' }, places().map((p) => h('div', { class: 'line' }, h('b', {}, p.label), h('span', { class: 'dim' }, p.url), h('button', { class: 'quiet push', onclick: () => { hide(); go(p.url); } }, 'Open'), state.environments.some((e) => e.url === p.url) && h('button', { class: 'quiet', onclick: () => cmd('dropEnvironment', { url: p.url }).then(() => setTimeout(showPlaces, 200)) }, 'Remove')))),
    h('form', { class: 'row', onsubmit: saver('saveEnvironment', showPlaces) }, field('label', { placeholder: 'Name, such as Staging' }), field('url', { placeholder: 'https://staging.example.com' }), h('button', { class: 'primary' }, 'Add environment'), h('span', { class: 'err', role: 'alert' }))));
  $('drop').querySelector('input').focus();
}
async function showLogins() {
  const list = await cmd('logins');
  show('panel', panel('Saved passwords',
    h('p', { class: 'dim' }, 'Encrypted with the key store of this computer. Agents cannot read them.'),
    list.length ? h('div', { class: 'lines' }, list.map((l) => h('div', { class: 'line' }, h('b', {}, hostOf(l.origin)), h('span', { class: 'dim' }, l.user), h('button', { class: 'quiet push', onclick: () => cmd('copyLogin', l).then((ok) => toast(ok ? 'Password copied. It leaves the clipboard in 45 seconds.' : 'Not copied')) }, 'Copy password'), h('button', { class: 'quiet', onclick: (e) => { const b = e.currentTarget; if (b.dataset.sure) return cmd('dropLogin', l).then(showLogins); b.dataset.sure = '1'; b.textContent = 'Really delete?'; } }, 'Delete')))) : h('p', {}, 'None yet. Sign in to a site and Pair Browser offers to save it.'),
    h('div', { class: 'row' }, h('button', { class: 'primary', onclick: async () => { const r = await cmd('importLogins'); if (r.error) toast(r.error); else if (r.n !== null) { toast(`${r.n} passwords imported. Delete the CSV file now, it is not encrypted.`); showLogins(); } } }, 'Import from a CSV file'), h('span', { class: 'dim' }, 'In Chrome: Settings, Passwords, Export.'))));
}
function showSignIn() {
  show('panel', panel('Sign in as a test account', h('form', { class: 'row', onsubmit: async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const button = form.querySelector('button');
    button.disabled = true;
    button.textContent = 'Signing in…';
    const r = await cmd('signInAs', { account: form.account.value });
    if (!r?.error) return hide();
    button.disabled = false;
    button.textContent = 'Open';
    form.querySelector('.err').textContent = r.error;
  } }, field('account', { placeholder: 'Account', required: true }), h('button', { class: 'primary' }, 'Open'), h('span', { class: 'err', role: 'alert' }))));
  $('drop').querySelector('input').focus();
}
const when = (at) => new Intl.DateTimeFormat(undefined, Date.now() - at < 86_400_000 ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' }).format(at);
async function showHistory() {
  const lines = h('div', { class: 'lines scroll' });
  const fill = async (text) => {
    const list = await cmd('history', { text });
    lines.replaceChildren(...(list.length ? list.map((p) => {
      const line = h('div', { class: 'line' }, face(p), h('button', { class: 'open', title: p.url, onclick: () => { hide(); go(p.url); } }, h('b', {}, p.title || p.url), h('span', { class: 'dim' }, hostOf(p.url))), h('span', { class: 'dim push' }, when(p.at)), h('button', { class: 'shut', 'aria-label': 'Remove from history', title: 'Remove from history', onclick: () => { line.remove(); cmd('forget', { url: p.url }); } }, '×'));
      return line;
    }) : [h('p', { class: 'dim' }, text ? `Nothing in your history matches “${text}”.` : 'Pages you visit show up here.')]));
  };
  await fill('');
  show('panel', panel('History', field('q', { placeholder: 'Search history', oninput: (e) => fill(e.target.value) }), lines));
  $('drop').querySelector('input').focus();
}
async function showDownloads() {
  const list = await cmd('downloads');
  const size = (n) => (n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  show('panel', panel('Downloads', list.length ? h('div', { class: 'lines scroll' }, list.map((d) => h('div', { class: 'line' }, h('b', {}, d.name), h('span', { class: 'dim' }, `${size(d.size)}, ${d.from}`), h('span', { class: `pill ${{ completed: 'good', running: 'agent' }[d.state] ?? 'bad'}` }, { completed: 'Saved', running: 'Downloading' }[d.state] ?? 'Failed'), d.state === 'completed' && h('button', { class: 'quiet push', onclick: () => cmd('openDownload', { path: d.path }) }, 'Show in folder')))) : h('p', { class: 'dim' }, 'Files you download since opening the app show up here.')));
}
function drawOffer() {
  if (!state.offer) return mode === 'offer' ? show(null) : undefined;
  if (mode) return;
  const { user, host, update } = state.offer;
  const answer = (choice) => () => {
    state.offer = null;
    show(null);
    cmd('answerOffer', { choice });
  };
  show('offer', h('div', { class: 'row' }, h('b', {}, update ? `Update the password for ${host}?` : `Save the password for ${host}?`), h('span', { class: 'dim' }, user), h('button', { class: 'primary push', onclick: answer('save') }, update ? 'Update' : 'Save'), h('button', { class: 'quiet', onclick: answer('later') }, 'Not now'), h('button', { class: 'quiet', onclick: answer('never') }, 'Never for this site')));
}

function explain({ url, reason }) {
  const host = hostOf(url);
  if (reason === 'DANGEROUS') return `${host} is on a public list of sites that steal passwords or spread malware. It was not opened.`;
  if (/REFUSED/.test(reason)) return `Nothing is answering at ${host}. If this is your dev server, start it and try again.`;
  if (/NAME_NOT_RESOLVED/.test(reason)) return `There is no site called ${host}. Check the spelling of the address.`;
  if (/INTERNET_DISCONNECTED/.test(reason)) return 'This computer is offline. Check the network connection.';
  if (/CERT/.test(reason)) return `The security certificate of ${host} is not trusted, so the page was not opened.`;
  if (/TIMED_OUT/.test(reason)) return `${host} took too long to answer.`;
  if (/BLOCKED_BY_CLIENT/.test(reason)) return `${host} is blocked in config.mjs.`;
  return `${host} could not be opened.`;
}

const readable = (url) => {
  try {
    return decodeURI(url).replace(/\s/g, '%20');
  } catch {
    return url;
  }
};

function drawBar(tab) {
  if (document.activeElement !== $('url') || shown !== state.active) $('url').value = readable(tab?.url ?? '');
  document.querySelector('[data-cmd=back]').disabled = !state.canBack;
  document.querySelector('[data-cmd=forward]').disabled = !state.canForward;
  const s = tab?.server;
  $('where').hidden = !s;
  render($('where'), s, () => (s ? [h('b', { title: s.root }, s.branch ?? s.root.split('/').pop()), s.api ? `API ${s.api.replace(/^https?:\/\//, '')}` : ''] : []));
  for (const b of $('sizes').children) b.setAttribute('aria-pressed', String((state.viewport?.width ?? '') === (b.dataset.width ? +b.dataset.width : '')));
  document.body.classList.toggle('web', !state.dev);
  $('star').setAttribute('aria-pressed', String(state.starred));
  $('star').hidden = !tab?.url;
  $('pip').hidden = !tab?.sound && !state.floating;
  $('pip').setAttribute('aria-pressed', String(!!state.floating));
  render($('saved'), state.bookmarks, () => state.bookmarks.map(tile('dropBookmark')));
  render($('recent'), state.recent, () => state.recent.map(tile('forget')));
  $('marks').hidden = !state.bookmarks.length;
  $('latest').hidden = !state.recent.length;
  $('servers').hidden = !state.local.length;
  $('branches').hidden = !state.local.some((l) => l.locked);
  $('start').classList.toggle('used', state.bookmarks.length + state.recent.length > 0);
  $('connect').hidden = state.connected;
  $('failed').hidden = !state.failed || !!state.grid;
  $('start').hidden ||= !!state.grid;
  const p = state.profiles.find((x) => x.id === state.profile);
  $('profile').hidden = !!tab?.agent;
  $('profile').lastElementChild.textContent = state.profile === 'temporary' ? 'Private' : (p?.label ?? tab?.label ?? 'Default');
  $('profile').firstElementChild.replaceWith(portrait(p ?? { label: $('profile').lastElementChild.textContent, color: tab?.color }));
  document.body.classList.toggle('grid', !!state.grid);
  if (state.failed) {
    $('why').textContent = explain(state.failed);
    const danger = state.failed.reason === 'DANGEROUS';
    $('reason').textContent = danger ? '' : state.failed.reason;
    $('what').textContent = danger ? 'This site looks dangerous' : 'This page did not load';
    $('retry').hidden = danger;
    $('anyway').hidden = !danger;
  }
  $('ads').setAttribute('aria-checked', String(state.ads));
  $('ads').title = state.ads ? 'Ads are blocked. Your dev sites are left alone.' : 'Ads are shown';
  $('update').hidden = !state.update;
  if (state.update) {
    const { version, phase, percent } = state.update;
    $('update').textContent = { new: `Update to ${version}`, loading: `Downloading ${percent}%`, ready: 'Restart to update' }[phase];
    $('update').disabled = phase === 'loading';
  }
  $('rec').hidden = state.recording === null;
  $('rec').lastElementChild.textContent = `Stop, ${state.recording} ${state.recording === 1 ? 'step' : 'steps'}`;
  $('pick').setAttribute('aria-pressed', String(state.picking));
  $('pick').lastElementChild.textContent = state.picking ? 'Click an element' : 'Show agent';
  $('start').hidden = !!tab?.url || !!state.failed;
  render($('local'), state.local, () => state.local.map((l) => h('button', { class: 'tile server', onclick: () => cmd('go', { url: `http://localhost:${l.port}` }) }, h('b', {}, `localhost:${l.port}`), h('span', { title: l.root }, l.root.split(/[\\/]/).slice(-2).join('/')), l.branch && !l.root.replaceAll('\\', '/').endsWith(`/${l.branch}`) && h('span', {}, l.branch))));
}

const empty = (title, text) => [h('div', { class: 'empty' }, h('b', {}, title), text)];
const fold = (key, summary, body) => h('details', { class: 'card', open: opened.has(key), ontoggle: (e) => (e.target.open ? opened.add(key) : opened.delete(key)) }, h('summary', {}, summary), body);

function noteOf(text) {
  try {
    const data = JSON.parse(text);
    if (data && typeof data === 'object') return h('dl', { class: 'facts' }, Object.entries(data).flatMap(([k, v]) => [h('dt', {}, k), h('dd', { class: v === false ? 'err' : '' }, typeof v === 'object' ? JSON.stringify(v) : String(v))]));
  } catch {}
  return h('p', { class: 'err' }, text);
}

const pretty = (value) => {
  try {
    const data = typeof value === 'string' ? JSON.parse(value) : value;
    return data && typeof data === 'object' ? JSON.stringify(data, null, 2) : String(value);
  } catch {
    return String(value);
  }
};
const sift = h('input', { id: 'sift', 'aria-label': 'Filter requests', placeholder: 'Filter by name, path or status', spellcheck: 'false', autocomplete: 'off', oninput: () => drawPanes() });
let stored = [];
let storedFor = null;
async function loadStored(again = false) {
  const now = state.tabs.find((t) => t.id === state.active)?.url;
  if (!again && storedFor === now) return;
  storedFor = now;
  stored = (await cmd('storage')) ?? [];
  drawPanes();
}

const agentLine = () =>
  h('div', { class: 'agentline' }, h('i', { class: state.agents.length ? 'live' : '' }), h('span', {}, state.agents.length ? `${state.agents.join(', ')} connected` : 'No agent connected'),
    !state.agents.length && !state.connected && h('button', { class: 'quiet push', onclick: () => $('connect').click() }, 'Connect Claude Code'));
const sentText = () => (state.agents.length ? 'Message copied. Paste it to your agent and it reads this.' : 'Everything is copied. Paste it into any agent.');

const panes = {
  picks: {
    label: 'Notes',
    count: () => state.picks.length,
    key: () => [state.agents, state.connected, state.picks.map((p) => [p.id, p.state])],
    draw: () =>
      state.picks.length
        ? [agentLine(), ...state.picks.map((p) => {
            const comp = p.chain?.find((c) => c.at && /^[A-Z]/.test(c.name)) ?? p.chain?.find((c) => /^[A-Z]/.test(c.name));
            const sent = p.state !== 'draft';
            const note = h('textarea', { 'aria-label': 'What should change', placeholder: 'What should change here?', oninput: (e) => notes.set(p.id, e.target.value) });
            note.value = notes.get(p.id) ?? p.note;
            return h('article', { class: 'card' },
              h('header', {}, h('h2', {}, { errors: () => `${p.errors.length} errors`, steps: () => `${p.steps.length} recorded ${p.steps.length === 1 ? 'step' : 'steps'}`, sketch: () => 'Drawing' }[p.kind]?.() ?? (comp?.name ?? p.element.match(/^<([\w-]+)/)?.[1])), sent && h('span', { class: `pill ${p.state === 'received' ? 'good' : 'agent'}` }, p.state === 'received' ? 'Agent has read it' : 'Not read yet')),
              p.source && h('div', { class: 'path' }, p.source),
              p.steps && h('ol', { class: 'steps' }, p.steps.map((s) => h('li', {}, h('b', {}, s.do), ` ${s.target ? (s.target.name ?? s.target.label ?? s.target.css ?? s.target.role) : ''}`, s.value !== undefined && h('span', { class: 'dim' }, ` ${s.value}`)))),
              p.text && h('div', { class: 'dim' }, `“${p.text.slice(0, 90)}”`),
              sent ? h('p', {}, p.note) : note,
              h('div', { class: 'row' },
                !sent && h('button', { class: 'primary', onclick: () => cmd('sendPick', { id: p.id, note: note.value }).then(() => toast(sentText())) }, state.agents.length ? 'Send' : 'Copy for agent'),
                (sent || state.agents.length > 0) && h('button', { class: 'quiet', onclick: () => cmd('copyPick', { id: p.id, note: sent ? p.note : note.value }).then(() => toast('Copied')) }, 'Copy'),
                p.steps && h('button', { class: 'quiet', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; b.textContent = 'Running…'; const r = await cmd('replay', { id: p.id }); b.disabled = false; b.textContent = 'Run again'; toast(r?.error ?? `${r.done} steps done`); } }, 'Run again'),
                p.shot && h('button', { class: 'quiet', onclick: () => cmd('showShot', { id: p.id }) }, 'Screenshot'),
                h('button', { class: 'quiet push', onclick: () => cmd('dropPick', { id: p.id }) }, 'Remove')));
          })]
        : [h('div', { class: 'guide' }, h('h2', {}, 'Point, don’t describe'),
            h('ol', {}, h('li', {}, h('b', {}, 'Press Show agent'), ' and click anything on the page, such as a button that looks wrong.'), h('li', {}, h('b', {}, 'Write what should change'), ' in the box that opens.'), h('li', {}, h('b', {}, 'Send, then paste into your agent'), '. What it needs is already on your clipboard.')),
            h('p', { class: 'dim' }, 'Your agent gets your note, a picture, the styles and, for a React app running on this computer, the component with its file and line. It can go straight to the right code.'),
            agentLine(),
            h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: () => showSketch() }, 'Draw on a screenshot'), h('button', { class: 'quiet', onclick: () => cmd('record').then((r) => r?.error && toast(r.error)) }, 'Record steps')))]
  },
  issues: {
    label: 'Issues',
    bad: true,
    count: () => state.errors.length,
    key: () => state.errors.map((e) => [e.seq, e.count]),
    draw: () =>
      state.errors.length
        ? [h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => cmd('sendErrors').then(() => toast('Errors sent')) }, 'Send all'), h('button', { class: 'quiet', onclick: () => cmd('clearErrors') }, 'Clear')),
            ...state.errors.map((e) => h('article', { class: 'card' }, h('div', { class: 'row' }, h('span', { class: 'pill bad' }, e.kind), e.count > 1 && h('span', { class: 'dim' }, `×${e.count}`)), h('pre', {}, e.text)))]
        : empty('No issues', 'Console, network, GraphQL and build errors of this tab show up here.')
  },
  graphql: {
    label: 'Requests',
    count: () => 0,
    key: () => [sift.value, state.requests.map((r) => [r.seq, r.status, r.ms]), state.mocks.map((m) => [m.operation, m.mode])],
    draw: () => {
      if (!state.requests.length) return empty('No requests yet', 'GraphQL and REST calls of this tab appear here with what was sent and returned. You can also fake their response.');
      const words = sift.value.toLowerCase().split(/\s+/).filter(Boolean);
      const list = state.requests.filter((r) => words.every((w) => `${r.op} ${r.status}`.toLowerCase().includes(w)));
      return [sift, ...(list.length ? list : []).map((r) => {
        const target = r.path ? { path: r.path, method: r.method } : { operation: r.op };
        const mock = state.mocks.find((m) => (r.path ? m.path === r.path && m.method === r.method : m.operation === r.op));
        const bad = r.errors.length || r.status >= 400 || typeof r.status === 'string';
        return fold(`g${r.seq}`, [h('span', {}, r.op), mock && h('span', { class: 'pill agent' }, mock.mode), h('span', { class: `pill ${bad ? 'bad' : r.status ? 'good' : ''}` }, r.ms === undefined ? '…' : `${r.errors.length ? 'error' : (r.status ?? '')}, ${r.ms} ms`)],
          h('div', {},
            r.errors.length > 0 && h('p', { class: 'err' }, r.errors.join('; ')),
            r.url && h('div', { class: 'path' }, r.url),
            r.variables.length > 0 && h('pre', {}, pretty(r.variables.length === 1 ? r.variables[0] : r.variables)),
            r.body && h('pre', { class: 'dim' }, pretty(r.body)),
            h('div', { class: 'row' }, h('button', { class: 'quiet', title: 'Includes your cookies, share with care', onclick: () => cmd('curl', { seq: r.seq }).then((ok) => toast(ok ? 'Copied with your cookies. Share with care.' : 'This request can no longer be copied')) }, 'Copy as cURL')), h('div', { class: 'row fake' }, h('span', { class: 'dim' }, 'Fake response'), ...['error', 'empty', 'slow'].map((m) => h('button', { class: 'quiet', onclick: () => cmd('mock', { ...target, mode: mock?.mode === m ? null : m }).then(() => toast(mock?.mode === m ? 'Mock removed' : `${r.op}: ${m}. Reload to see it.`)) }, mock?.mode === m ? `Stop ${m}` : m)))));
      }), ...(list.length ? [] : [h('p', { class: 'dim' }, 'No request matches.')])];
    }
  },
  storage: {
    label: 'Storage',
    count: () => 0,
    key: () => [stored, state.tabs.find((t) => t.id === state.active)?.url],
    draw: () => {
      loadStored();
      const names = { cookie: 'Cookies', local: 'Local storage', session: 'Session storage' };
      const save = async (row, value) => {
        const r = await cmd('setStorage', { ...row, value });
        toast(r?.error ?? 'Saved. Reload if the page reads it only once.');
        loadStored(true);
      };
      return Object.entries(names).flatMap(([area, title]) => {
        const rows = stored.filter((s) => s.area === area);
        return [h('h2', { class: 'part' }, title, h('span', { class: 'n' }, String(rows.length))),
          ...rows.map((s) => {
            const box = h('textarea', { 'aria-label': `Value of ${s.key}`, spellcheck: 'false' });
            box.value = pretty(s.value);
            box.rows = Math.min(14, box.value.split('\n').length + 1);
            return fold(`s${area}${s.key}`, [h('span', {}, s.key), h('span', { class: 'dim cut' }, s.value.slice(0, 60))], h('div', {}, box, h('div', { class: 'row' },
              h('button', { class: 'primary', onclick: () => save({ area, key: s.key }, box.value === pretty(s.value) ? s.value : box.value) }, 'Save'),
              h('button', { class: 'quiet', onclick: () => navigator.clipboard.writeText(s.value).then(() => toast('Copied')) }, 'Copy'),
              h('button', { class: 'quiet push', onclick: () => cmd('dropStorage', { area, key: s.key }).then(() => loadStored(true)) }, 'Delete'))));
          }),
          h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); const f = e.currentTarget; save({ area, key: f.key.value.trim() }, f.value.value); } }, field('key', { placeholder: 'Name' }), field('value', { placeholder: 'Value' }), h('button', { class: 'quiet' }, 'Add'))];
      });
    }
  },
  tests: {
    label: 'Tests',
    count: () => 0,
    key: () => [state.progress, state.canLoadTests],
    draw: () => {
      const p = state.progress;
      if (!p && state.canLoadTests) return [...empty('Test results are not loaded', 'Your config.mjs reads them from a folder. macOS may ask for permission once.'), h('button', { class: 'primary', onclick: () => cmd('allowFolders') }, 'Load results')];
      if (!p) return empty('No test run', 'Return your test progress from config.mjs to follow it here.');
      const n = (s) => p.rows.filter((r) => r.status === s).length;
      const ok = h('i');
      const bad = h('i', { class: 'bad' });
      ok.style.width = `${(n('pass') / (p.total || 1)) * 100}%`;
      bad.style.width = `${(n('fail') / (p.total || 1)) * 100}%`;
      return [h('article', { class: 'card' }, h('header', {}, h('h2', {}, p.title), h('span', { class: `pill ${p.running ? 'agent' : ''}` }, p.running ? 'Running' : 'Finished')), h('div', { class: 'meter' }, ok, bad), h('div', { class: 'dim' }, `${n('pass')} passed, ${n('fail')} failed, ${p.total} total`)),
        ...p.rows.slice().sort((a, b) => ['running', 'fail'].includes(b.status) - ['running', 'fail'].includes(a.status)).map((r) => h('article', { class: 'card' }, h('div', { class: 'row' }, h('b', {}, r.id), h('span', { class: `pill push ${{ pass: 'good', fail: 'bad', running: 'agent' }[r.status] ?? ''}` }, r.status)), r.title && h('div', { class: 'dim' }, r.title), r.status === 'fail' && r.note && noteOf(r.note)))];
    }
  }
};

function drawPanes() {
  render($('panes'), [pane, ...Object.values(panes).map((p) => p.count())], () =>
    Object.entries(panes).map(([id, p]) => h('button', { role: 'tab', 'aria-selected': String(id === pane), onclick: () => { pane = id; if (id === 'storage') loadStored(true); draw(); } }, p.label, p.count() ? h('span', { class: `n${p.bad ? ' bad' : ''}` }, p.count() > 99 ? '99+' : String(p.count())) : '')));
  const key = JSON.stringify([pane, state.active, panes[pane].key()]);
  if (key === paneKey || (pane === 'storage' && $('pane').contains(document.activeElement) && document.activeElement.matches('textarea, input') && JSON.parse(paneKey)?.[0] === 'storage' && JSON.parse(paneKey)[1] === state.active)) return;
  const changedPane = paneKey && JSON.parse(paneKey)[0] !== pane;
  paneKey = key;
  const top = $('pane').scrollTop;
  const typing = document.activeElement === sift;
  $('pane').replaceChildren(...panes[pane].draw());
  if (typing) sift.focus();
  $('pane').scrollTop = changedPane ? 0 : top;
}

function draw() {
  if (!state) return;
  const tab = state.tabs.find((t) => t.id === state.active);
  const newest = state.picks[0]?.id ?? 0;
  const fresh = newest > lastPick && state.picks[0].state === 'draft';
  if (fresh) pane = 'picks';
  lastPick = Math.max(lastPick, newest);
  drawTabs();
  if (shown !== null && shown !== state.active && mode === 'list') hide();
  if (shown !== state.active) document.querySelector('.tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  drawBar(tab);
  shown = state.active;
  drawPanes();
  drawGrid();
  drawOffer();
  if (fresh) $('pane').querySelector('textarea')?.focus();
}

window.pair.onState((s) => {
  state = s;
  draw();
});
for (const b of document.querySelectorAll('button[aria-label]:not([title])')) b.title = b.getAttribute('aria-label');
window.pair.on('notice', (n) => toast(n.text, n.path));
$('toast').addEventListener('click', () => toast.path && cmd('showDownload'));
$('star').addEventListener('click', () => cmd('bookmark'));
const closeFind = () => {
  $('find').hidden = true;
  cmd('find', {});
};
window.pair.on('find', () => {
  $('find').hidden = false;
  $('needle').select();
});
window.pair.on('found', (f) => ($('hits').textContent = `${f.at}/${f.of}`));
$('needle').addEventListener('input', (e) => cmd('find', { text: e.target.value }));
$('find').addEventListener('submit', (e) => e.preventDefault());
$('needle').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeFind();
  if (e.key === 'Enter') cmd('find', { text: e.target.value, next: true, back: e.shiftKey });
});
$('unfind').addEventListener('click', closeFind);
for (const el of [$('url'), $('query')]) {
  el.addEventListener('input', () => suggestFor(el.value));
  el.addEventListener('blur', () => {
    items = [];
    $('answers').replaceChildren();
    if (mode === 'list') hide();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      el.value = el === $('url') ? readable(state.tabs.find((t) => t.id === state.active)?.url ?? '') : '';
      items = [];
      $('answers').replaceChildren();
    }
    if (!items.length || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    at = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    drawList();
  });
}
window.addEventListener('blur', () => input().blur());
window.pair.onFocusUrl((text) => {
  if (!text && !$('start').hidden) return $('query').focus();
  if (text) $('url').value = text;
  $('url').focus();
  if (text) suggestFor(text);
  else $('url').select();
});
$('profile').addEventListener('click', () => (mode === 'panel' ? hide() : showProfiles()));
$('branches').addEventListener('click', () => cmd('allowFolders'));
$('anyway').addEventListener('click', () => cmd('openAnyway'));
window.pair.on('panel', (name) => ({ sketch: showSketch, history: showHistory, downloads: showDownloads, sync: showSync })[name]?.());
window.pair.on('thumb', ({ id, src }) => {
  thumbs.set(id, src);
  const img = document.querySelector(`.cell[data-id="${id}"] img`);
  if (img) img.src = src;
});
document.addEventListener('keydown', (e) => e.key === 'Escape' && mode && hide());
document.body.classList.toggle('mac', window.pair.mac);
$('keys').textContent = window.pair.mac ? '⌘L' : 'Ctrl+L';
$('ads').addEventListener('click', () => cmd('ads'));
$('update').addEventListener('click', () => cmd('getUpdate').then((r) => r?.error && toast(r.error)));
$('connect').addEventListener('click', () => cmd('copyConnect').then(() => toast('Command copied. Run it in a terminal, then start a new Claude Code session.')));
document.querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', () => cmd(b.dataset.cmd)));
$('sizes').addEventListener('click', (e) => e.target.dataset.width !== undefined && cmd('viewport', { width: +e.target.dataset.width || null }));

const submit = (e) => {
  e.preventDefault();
  if (items.length) return choose(at);
  const text = input().value;
  input().blur();
  if (text.trim()) go(text);
};
$('address').addEventListener('submit', submit);
$('ask').addEventListener('submit', submit);
new ResizeObserver(sendArea).observe($('stage'));
cmd('ready');
