const $ = (id) => document.getElementById(id);
globalThis.pairLang = new URLSearchParams(location.search).get('lang') ?? 'en';
document.documentElement.lang = globalThis.pairLang;
if (globalThis.pairLang !== 'en') {
  for (const el of document.querySelectorAll('[title], [aria-label], [placeholder]')) for (const name of ['title', 'aria-label', 'placeholder']) if (el.hasAttribute(name)) el.setAttribute(name, L(el.getAttribute(name)));
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) texts.currentNode.data = texts.currentNode.data.replace(/\S(?:.*\S)?/, (text) => L(text));
}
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
  $('toast').textContent = path ? L`${text}. Click to show.` : text;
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
  el.replaceChildren(...build().filter(Boolean));
}

let dragging = null;
let swallow = false;
function startDrag(e, el, what) {
  if (e.button || e.target.closest('.shut') || el.closest('.team') || (what.group && !state.tearable)) return;
  const x0 = e.clientX;
  const y0 = e.clientY;
  const all = [...document.querySelectorAll('#tabs > .tab')];
  const boxes = all.map((n) => n.getBoundingClientRect());
  const from = all.indexOf(el);
  const step = what.group ? 0 : boxes[from].width + 4;
  const whole = state.tearable && (what.group ? !!state.profiles.find((p) => p.id === what.group)?.alone : state.alone);
  let to = from;
  let torn = false;
  const tear = (phase) => cmd('drag', { phase, ...what });
  const unsort = () => {
    for (const n of all) n.style.transform = '';
    to = from;
  };
  const move = (ev) => {
    const dx = ev.clientX - x0;
    const away = state.tearable && (Math.abs(ev.clientY - y0) > 40 || ev.clientX < 0 || ev.clientX > innerWidth || ev.clientY < 0);
    if (!dragging) {
      if (!away && !(whole && Math.hypot(dx, ev.clientY - y0) >= 5) && (what.group || Math.abs(dx) < 5)) return;
      dragging = what.group ?? what.id;
      el.setPointerCapture(ev.pointerId);
      el.classList.add('held');
      $('tabs').classList.add('sorting');
      if (whole) tear('start');
    }
    if (whole) return tear('move');
    if (away !== torn) {
      torn = away;
      el.classList.toggle('torn', torn);
      if (torn) unsort();
      tear(torn ? 'start' : 'cancel');
    }
    if (torn) return tear('move');
    if (what.group) return;
    const x = Math.min(Math.max(boxes[from].x + dx, boxes[0].x), boxes.at(-1).right - boxes[from].width);
    el.style.transform = `translateX(${x - boxes[from].x}px)`;
    const mid = x + boxes[from].width / 2;
    to = boxes.filter((b, i) => i !== from && b.x + b.width / 2 < mid).length;
    all.forEach((n, i) => {
      if (i !== from) n.style.transform = i > from && i <= to ? `translateX(${-step}px)` : i < from && i >= to ? `translateX(${step}px)` : '';
    });
  };
  const stop = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', abort);
    window.removeEventListener('keydown', escape, true);
    if (!dragging) return false;
    dragging = null;
    swallow = true;
    el.classList.remove('held', 'torn');
    $('tabs').classList.remove('sorting');
    return true;
  };
  const redraw = () => {
    once.delete($('tabs'));
    drawTabs();
  };
  const end = () => {
    const held = stop();
    setTimeout(() => (swallow = false));
    if (!held) return;
    if (whole || torn) {
      redraw();
      return tear('drop');
    }
    if (what.group) return redraw();
    const mine = byProfile().flatMap((g) => g.list);
    const [moved] = mine.splice(from, 1);
    const before = mine[to]?.id ?? null;
    mine.splice(to, 0, moved);
    state.tabs = [...mine, ...state.tabs.filter((x) => x.agent)];
    redraw();
    if (to !== from) cmd('move', { id: moved.id, before });
  };
  const abort = () => {
    if (!stop()) return;
    window.addEventListener('pointerup', () => setTimeout(() => (swallow = false)), { once: true });
    redraw();
    if (whole || torn) tear('cancel');
  };
  const escape = (ev) => {
    if (ev.key !== 'Escape' || !dragging) return;
    ev.stopPropagation();
    abort();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', abort);
  window.addEventListener('keydown', escape, true);
}

window.dropMark = (x, group) => {
  for (const n of document.querySelectorAll('.takes')) n.classList.remove('takes');
  $('dropmark').hidden = true;
  if (x === null) return null;
  const same = group === 'temporary' ? [] : [...document.querySelectorAll('#tabs > .tab')].filter((n) => n.dataset.group === (group ?? ''));
  if (!same.length) {
    const chip = [...document.querySelectorAll('#tabs > .bunch')].find((n) => n.dataset.group === group);
    (chip ?? $('tabs')).classList.add('takes');
    return null;
  }
  const next = same.find((n) => {
    const b = n.getBoundingClientRect();
    return x < b.x + b.width / 2;
  });
  const b = (next ?? same.at(-1)).getBoundingClientRect();
  Object.assign($('dropmark').style, { left: `${next ? b.x - 3 : b.right + 1}px`, top: `${b.y}px`, height: `${b.height}px` });
  $('dropmark').hidden = false;
  return next?.dataset.id ?? null;
};
const hostOf = (url) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
};
const face = (p) => (p.icon ? h('img', { class: 'fav', src: p.icon, alt: '' }) : h('span', { class: 'letter', 'aria-hidden': 'true' }, hostOf(p.url).slice(0, 1).toUpperCase()));
const tile = (drop) => (p) => h('div', { class: 'tile', title: p.url }, h('button', { class: 'open', onclick: () => cmd('go', { url: p.url, mark: p.mark }) }, face(p), h('span', {}, h('b', {}, p.title || hostOf(p.url)), h('span', { class: 'dim' }, hostOf(p.url)))), h('button', { class: 'shut', 'aria-label': L`Remove ${p.title}`, title: L('Remove'), onclick: () => cmd(drop, { url: p.url, mark: p.mark }) }, '×'));

const folded = new Map();
const isFolded = (g, size) => folded.get(g) ?? size > 3;

function drawTab(t) {
  const mark = t.icon && !t.agent && !t.loading ? h('img', { class: 'fav', src: t.icon, alt: '', title: t.asleep ? L('Asleep, click to load') : t.label }) : h('span', { class: `who${t.agent ? ' agent' : ''}${t.loading ? ' busy' : ''}`, title: t.asleep ? L('Asleep, click to load') : t.label });
  const el = h('div', { class: `tab${t.id === state.active ? ' on' : ''}${t.asleep ? ' asleep' : ''}${t.pinned ? ' pinned' : ''}${state.grid?.includes(t.id) ? ' shown' : ''}`, oncontextmenu: (e) => { e.preventDefault(); cmd('tabMenu', { id: t.id }); }, onauxclick: (e) => e.button === 1 && cmd('close', { id: t.id }), onpointerdown: (e) => startDrag(e, el, { id: t.id }), 'data-id': t.id, 'data-group': t.profile ?? '' },
    mark,
    h('button', { class: 'name', role: 'tab', 'aria-selected': String(t.id === state.active), title: L`${t.title}\n${t.label}\n${window.pair.mac ? '⌘' : 'Ctrl'}-click to add to the grid`, onclick: (e) => !swallow && cmd(e.metaKey || e.ctrlKey ? 'gridToggle' : 'activate', { id: t.id }) }, t.url ? t.title || t.url : L('New tab')),
    t.sound && h('button', { class: 'shut', 'aria-label': t.sound === 'on' ? L('Mute tab') : L('Unmute tab'), title: t.sound === 'on' ? L('Mute tab') : L('Unmute tab'), onclick: () => cmd('mute', { id: t.id }) }, t.sound === 'on' ? '♪' : '♪̸'),
    h('button', { class: 'shut', 'aria-label': L('Close tab'), onclick: () => cmd('close', { id: t.id }) }, '×'));
  if (t.color) el.style.setProperty('--tint', t.color);
  el.classList.toggle('mixed', !!t.color && new Set(state.tabs.filter((x) => !x.agent).map((x) => x.label)).size > 1);
  return el;
}

function byProfile() {
  const own = state.tabs.filter((t) => !t.agent);
  return [
    { list: own.filter((t) => !state.profiles.some((p) => p.id === t.profile)) },
    ...state.profiles.map((p) => ({ p, list: own.filter((t) => t.profile === p.id) }))
  ].filter((g) => g.list.length || g.p?.tabs);
}
function bunch({ p, list }) {
  const open = list.length > 0;
  const el = h('button', { class: `bunch${open ? ' open' : ''}`, 'data-group': p.id, 'aria-expanded': String(open), title: open ? L`Tabs of ${p.label}, open the list of profiles` : L`Show the tabs of ${p.label}`, onclick: () => !swallow && (open ? showProfiles() : cmd('showProfile', { id: p.id })), onpointerdown: (e) => startDrag(e, el, { group: p.id }), oncontextmenu: (e) => { e.preventDefault(); cmd('groupMenu', { id: p.id }); } }, h('span', { class: 'cut' }, p.label), h('span', { class: 'many' }, String(open ? list.length : p.tabs)));
  if (p.color) el.style.setProperty('--tint', p.color);
  return el;
}

function drawTabs() {
  if (dragging) return;
  const people = !!state.grid && state.gridBy === 'profiles';
  render($('tabs'), [people, state.profile, state.profiles.map((p) => [p.id, p.label, p.color, p.tabs]), state.windows.length, state.active, state.grid, [...folded], new Set(state.tabs.filter((t) => !t.agent).map((t) => t.label)).size > 1, state.tabs.map((t) => [t.id, t.title, t.url, t.agent, t.loading, t.label, t.asleep, t.icon, t.sound, t.color, t.pinned, t.errors > 0])], () => {
    const groups = Map.groupBy(state.tabs.filter((t) => t.agent), (t) => t.group);
    const own = byProfile().filter((g) => !(people && g.p));
    const several = own.length > 1;
    const now = people ? null : own.find((g) => g.list.length && (g.p?.id ?? 'temporary') === state.profile) ?? own.findLast((g) => g.list.length);
    const plus = () => h('button', { class: 'add', 'aria-label': L('New tab'), title: window.pair.mac ? '⌘T' : 'Ctrl+T', onclick: () => cmd('new', {}) }, '+');
    return [
      ...own.flatMap((g) => [(several || state.windows.length > 0) && g.p && bunch(g), ...g.list.map(drawTab), g === now && plus()]),
      !people && !now && plus(),
      ...[...groups].map(([g, list]) => {
        const shut = isFolded(g, list.length);
        const bad = list.filter((t) => t.errors).length;
        return h('div', { class: 'team' },
          h('button', { class: 'chip', 'aria-expanded': String(!shut), title: `${list[0].agent}\n${shut ? L('Show these tabs') : L('Fold these tabs')}`, onclick: () => { folded.set(g, !shut); drawTabs(); } }, h('span', { class: 'cut' }, list[0].agent), ` ${list.length}`, bad > 0 && h('span', { class: 'n bad' }, L`${bad} with errors`)),
          h('button', { class: 'chip', title: L('Watch all of them side by side'), onclick: () => cmd('grid', { ids: list.map((t) => t.id) }) }, L('Watch')),
          ...list.filter((t) => !shut || t.id === state.active).map(drawTab));
      })
    ];
  });
}

const thumbs = new Map();
let freshen = false;
const fresh = (t) =>
  h('form', { class: 'fresh', onsubmit: (e) => {
    e.preventDefault();
    const url = e.currentTarget.querySelector('input').value.trim();
    if (url) cmd('activate', { id: t.id }).then(() => cmd('go', { url }));
  } },
    h('input', { 'aria-label': L`Search or open as ${t.label}`, placeholder: L`Search or open an address as ${t.label}`, spellcheck: 'false', autocomplete: 'off', onfocus: () => state.active !== t.id && cmd('activate', { id: t.id }) }),
    h('div', { class: 'often' }, [...new Map([...state.bookmarks, ...state.recent].map((p) => [p.url, p])).values()].slice(0, 6).map((p) => h('button', { type: 'button', title: p.url, onclick: () => cmd('activate', { id: t.id }).then(() => cmd('go', { url: p.url, mark: p.mark })) }, face(p), h('span', {}, p.title || hostOf(p.url))))));

const still = (t) =>
  h('button', { class: 'still', 'aria-label': L`Use ${t.title || hostOf(t.url)}`, onclick: () => cmd('activate', { id: t.id }) },
    h('img', { alt: '', src: thumbs.get(t.id) ?? 'data:,' }),
    !thumbs.has(t.id) && h('span', { class: 'nap' }, face(t), h('b', {}, t.title || hostOf(t.url)), h('span', { class: 'dim' }, L('Asleep, click to open'))),
    thumbs.has(t.id) && h('span', { class: 'pill' }, t.asleep ? L('Asleep') : L('Paused view')));

function drawGrid() {
  $('grid').hidden = !state.grid;
  $('ungrid').hidden = !state.grid || state.single;
  $('gridby').hidden = !state.grid || state.single || state.profiles.length < 2;
  $('pager').hidden = !(state.pages > 1);
  $('pageno').textContent = `${state.page + 1} / ${state.pages}`;
  $('pager').firstElementChild.disabled = state.page === 0;
  $('pager').lastElementChild.disabled = state.page >= state.pages - 1;
  for (const b of $('gridby').children) b.setAttribute('aria-pressed', String(b.dataset.by === state.gridBy));
  for (const id of thumbs.keys()) if (!state.tabs.some((t) => t.id === id)) thumbs.delete(id);
  if (!state.grid) return;
  const n = state.grid.length;
  const typing = document.activeElement?.closest?.('.fresh') && { id: document.activeElement.closest('.cell').dataset.id, value: document.activeElement.value, at: document.activeElement.selectionStart };
  const list = state.grid.map((id) => state.tabs.find((t) => t.id === id)).filter(Boolean);
  const sized = n > 1 && n < 5 && list.every((t) => t.size);
  $('grid').style.gridTemplateColumns = sized ? list.map((t) => `minmax(0, ${Math.max(t.size, 480)}fr)`).join(' ') : `repeat(${n <= 1 ? 1 : n === 3 ? 3 : n <= 4 ? 2 : 3}, minmax(0, 1fr))`;
  const people = state.gridBy === 'profiles';
  const mates = (t) => state.tabs.filter((x) => x.profile && x.profile === t.profile);
  const strip = (t) => {
    const p = state.profiles.find((x) => x.id === t.profile);
    return h('header', { class: 'who-row' }, portrait(p), h('b', {}, p.label),
      h('div', { class: 'mates', role: 'tablist', 'aria-label': L`Tabs of ${p.label}` }, mates(t).map((x) => h('div', { class: `mate${x.id === t.id ? ' on' : ''}` },
        h('button', { role: 'tab', 'aria-selected': String(x.id === t.id), title: x.title || x.url || L('New tab'), onclick: () => cmd('activate', { id: x.id }), onauxclick: (e) => e.button === 1 && cmd('close', { id: x.id }) }, x.url && face(x), h('span', {}, x.url ? x.title || hostOf(x.url) : L('New tab'))),
        x.id === t.id && h('button', { class: 'shut', 'aria-label': L`Close ${x.title || 'tab'}`, title: L('Close tab'), onclick: () => cmd('close', { id: x.id }) }, '×')))),
      h('button', { class: 'shut', 'aria-label': L`New tab as ${p.label}`, title: L`New tab as ${p.label}`, onclick: () => cmd('new', { profile: p.id }) }, '+'),
      h('button', { class: 'quiet', title: L('Leave the grid and show only this tab'), onclick: () => cmd('grid').then(() => cmd('activate', { id: t.id })) }, L('Open')));
  };
  const at = document.querySelector('.view.full');
  const spot = at && { id: at.closest('.cell').dataset.id, top: at.scrollTop, left: at.scrollLeft };
  render($('grid'), [state.active, state.single, state.gridBy, people && [state.profiles.map((p) => [p.id, p.label, p.color, p.account?.photo]), state.tabs.map((t) => [t.id, t.title, t.url, t.profile, t.icon])], list.map((t) => [t.id, t.title, t.label, t.errors, t.failed, t.agent, t.url, t.size, t.tall, t.still, t.asleep, t.keep, thumbs.has(t.id)])], () =>
    list.map((t) => {
      const el = h('section', { class: `cell${t.id === state.active ? ' on' : ''}`, 'data-id': t.id },
        people && t.profile ? strip(t) : h('header', {}, h('i', {}), h('b', { title: t.url }, t.title || L('New tab')), h('span', { class: t.size ? 'dim size' : 'dim' }, t.size ? `${t.size} px` : t.agent ? `${t.agent}, ${t.label}` : t.label), t.errors > 0 && h('span', { class: 'pill bad' }, `${t.errors} ${t.errors === 1 ? L('error') : L('errors')}`),
          h('button', { class: 'quiet push', hidden: state.single, onclick: () => cmd('grid').then(() => cmd('activate', { id: t.id })) }, L('Open')),
          h('button', { class: 'shut', 'aria-label': L('Remove from grid'), title: L('Remove from grid'), onclick: () => cmd('gridToggle', { id: t.id }) }, '×')),
        h('div', { class: `view${t.live && n === 1 ? ' full' : ''}${t.url && !t.failed && !t.live && !t.asleep && !t.still ? ' page' : ''}` }, t.failed ? h('p', { class: 'dim' }, L('This page did not load.')) : !t.url ? fresh(t) : t.still || t.asleep ? still(t) : t.live ? h('img', { class: 'live', alt: L`Live view of ${t.title}`, src: thumbs.get(t.id) ?? 'data:,' }) : ''));
      if (t.color) el.style.setProperty('--tint', t.color);
      if (t.size && t.tall) {
        el.style.setProperty('--wide', `${t.size}px`);
        el.style.setProperty('--tall', `${t.tall}px`);
      }
      return el;
    }));
  const box = (id) => document.querySelector(`.cell[data-id="${id}"] .fresh input`);
  if (freshen && box(state.active)) {
    freshen = false;
    box(state.active).focus();
  } else if (typing && box(typing.id) && document.activeElement !== box(typing.id)) {
    box(typing.id).value = typing.value ?? '';
    box(typing.id).focus();
    box(typing.id).setSelectionRange(typing.at, typing.at);
  }
  const now = spot && document.querySelector(`.cell[data-id="${spot.id}"] .view.full`);
  if (now && now !== at) now.scrollTo(spot.left, spot.top);
  for (const el of document.querySelectorAll('.mate.on')) el.parentElement.scrollLeft = el.offsetLeft - el.parentElement.offsetLeft - 40;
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
let floating = false;
const painted = () => Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), new Promise((r) => setTimeout(r, 80))]);
function float(on) {
  if (on === floating) return;
  floating = on;
  if (on) {
    document.body.classList.add('float');
    painted().then(() => floating && cmd('float', { on: true }));
  } else cmd('float', { on: false }).then(() => floating || document.body.classList.remove('float'));
}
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
  const inline = next === 'offer';
  const dialog = /^(panel|sketch)/.test(next ?? '') && !/menu|people|translation/.test(next);
  $('veil').hidden = !next || inline;
  $('veil').className = dialog ? 'dim' : '';
  $('drop').setAttribute('role', dialog || next === 'panel people' ? 'dialog' : 'group');
  $('drop').style.top = '';
  $('drop').style.left = next === 'panel people' ? `${Math.max(10, Math.min($('profile').getBoundingClientRect().left, innerWidth - $('drop').offsetWidth - 10))}px` : '';
  float(!!next && !inline);
  shifted = inline ? $('drop').offsetHeight : 0;
  $('grid').style.transform = shifted ? `translateY(${shifted}px)` : '';
  cmd('drop', { height: shifted });
}
const hide = () => {
  if (mode) show(null);
  if (state?.offer) drawOffer();
};

const actions = (picked) => {
  const tab = state.tabs.find((t) => t.id === state.active);
  const web = !!tab?.url && !tab.agent;
  const key = (mac, other) => (window.pair.mac ? mac : other);
  const list = {
    'This page': web ? [
      [L('Desktop, tablet and phone side by side'), 'sizes'],
      [L('Show an element to the agent'), 'pick', {}, key('⌘⇧E', 'Ctrl+Shift+E')],
      [state.recording === null ? L('Record what I do as steps') : L('Stop recording'), 'record'],
      [L('Draw on a screenshot'), () => showSketch(), null, key('⌘⇧S', 'Ctrl+Shift+S')],
      [L('React components and profiler'), 'react'],
      [L('Reading view'), 'reader'],
      [L('Translate with Google'), 'translate'],
      ...(picked ? [[L('Translate the selected text'), 'translateSelection']] : []),
      [L('Picture in picture'), 'pip'],
      [L('Toggle light / dark'), 'theme'],
      [L('Copy link without tracking'), 'copyClean'],
      [L('Save as PDF'), 'pdf'],
      [state.starred ? L('Remove bookmark') : L('Add bookmark'), 'bookmark', {}, key('⌘D', 'Ctrl+D')]
    ] : [],
    'Open as': web ? state.profiles.filter((p) => p.id !== state.profile).map((p) => [p.label, 'openAs', { profile: p.id }]) : [],
    'Open on': web ? places().filter((p) => originOf(p.url) !== originOf(tab.url)).map((p) => [p.label, 'openOn', { url: p.url }]) : [],
    Network: web ? [state.speed && [L('Normal'), 'speed', { speed: null }], [L('Slow'), 'speed', { speed: 'slow' }], [L('Average mobile'), 'speed', { speed: 'fast' }], [L('Offline'), 'speed', { speed: 'offline' }]] : [],
    'Video speed': web ? [1, 1.25, 1.5, 1.75, 2].map((rate) => [`${rate}×`, 'playback', { rate }]) : [],
    'Search with': state.engines.filter((e) => e.id !== state.engine).map((e) => [e.name, 'engine', { id: e.id }]),
    Tabs: [
      [state.grid && !state.single ? L('Leave the grid') : L('Show side by side'), 'grid', {}, key('⌘⇧G', 'Ctrl+Shift+G')],
      state.profiles.length > 1 && [L('Show profiles side by side'), 'grid', { by: 'profiles' }],
      [L('New private tab'), 'privateTab', {}, key('⌘⇧N', 'Ctrl+Shift+N')],
      [tab?.pinned ? L('Unpin this tab') : L('Pin this tab'), 'pin'],
      state.detachable && tab && !tab.agent && [L('Move to New Window'), 'moveTo'],
      ...(tab && !tab.agent ? state.windows.map((w) => [L`Move to Window: ${w.title}`, 'moveTo', { window: w.id }]) : []),
      ...(state.movable && state.profiles.some((p) => p.id === state.profile && p.tabs && !p.alone) ? [[L('Move Group to New Window'), 'moveGroup', { id: state.profile }]] : []),
      ...(state.movable && state.profiles.some((p) => p.id === state.profile && p.tabs) ? state.windows.map((w) => [L`Move Group to Window: ${w.title}`, 'moveGroup', { id: state.profile, window: w.id }]) : []),
      [L('Put background tabs to sleep'), 'sleepNow'],
      [state.light ? L('Turn off the light grid') : L('Turn on the light grid'), 'light'],
      tab?.url && !tab.agent && [tab.keep ? L('Let this tab sleep') : L('Keep this tab running in the background'), 'keep'],
      [L('Close duplicate tabs'), 'tidy'],
      [L('Saved tab sets'), () => showSets()]
    ],
    Manage: [
      [L('Settings'), () => showSettings(), null, key('⌘,', 'Ctrl+,')],
      [L('Sync between computers'), () => showSync()],
      [L('Profiles'), () => showProfiles()],
      [L('Environments'), () => showPlaces()],
      [L('Saved passwords'), () => showLogins()],
      [L('History'), () => showHistory(), null, key('⌘Y', 'Ctrl+H')],
      [L('Downloads'), () => showDownloads(), null, key('⌘J', 'Ctrl+J')],
      state.canSignIn && [L('Sign in as a test account'), () => showSignIn()],
      [L('Connect a coding agent'), () => showSettings('Agents')]
    ]
  };
  return Object.entries(list).flatMap(([kind, rows]) => rows.filter(Boolean).map(([title, run, args, sub]) => ({ kind: L(kind), title, sub, run: typeof run === 'function' ? run : () => cmd(run, args ?? {}).then((r) => r?.error && toast(r.error)) })));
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
    const picked = await cmd('selection');
    if (turn !== suggestFor.turn) return;
    items = actions(picked).filter((a) => words.every((w) => `${a.kind} ${a.title}`.toLowerCase().includes(w)));
  } else if (!q) items = [];
  else {
    const [found, extra] = await Promise.all([cmd('suggest', { text: q }), cmd('assist', { text: q })]);
    if (turn !== suggestFor.turn) return;
    const sites = extra.sites.map((s) => ({ kind: L('Search on'), title: s.title, sub: s.site, fill: s.fill, run: () => go(s.url) }));
    items = [
      ...(q.startsWith('@') ? sites : []),
      !(sites[0]?.fill && q.startsWith('@')) && { kind: /^\S+\.\S{2,}$|^\d{4,5}|^localhost|^https?:/.test(q) ? L('Open') : L('Search'), title: q, sub: '', run: () => go(q) },
      ...(extra.sum ? [{ kind: L('Result'), title: extra.sum, sub: L('Copy the result'), run: () => cmd('copyText', { text: extra.sum }).then(() => toast(L`Copied ${extra.sum}`)) }] : []),
      ...found.map((f) => (f.tab ? { kind: 'Tab', title: f.title || f.url, sub: `${hostOf(f.url)}, ${f.label}`, run: () => cmd('activate', { id: f.tab }) } : { kind: L('Visited'), title: f.title || f.url, sub: f.url, run: () => go(f.url) })),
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
const panel = (title, ...rest) => h('div', { class: 'panel' }, h('header', {}, h('h2', {}, title), h('button', { class: 'shut', 'aria-label': L('Close'), title: L('Close'), onclick: hide }, '×')), ...rest);
function showTranslation({ text, x, y, top }) {
  const said = h('p', { class: 'said', 'aria-live': 'polite' });
  const from = h('p', { class: 'dim' });
  const actions = h('div', { class: 'row' });
  const action = (label, onclick) => h('button', { class: 'soft', type: 'button', onclick }, label);
  const open = (target) => action(L('Open in Google Translate'), () => cmd('translateOpen', { text, target }).then(hide));
  const place = () => {
    const box = $('drop');
    box.style.left = `${Math.max(10, Math.min(x, innerWidth - box.offsetWidth - 10))}px`;
    box.style.top = `${Math.max(10, y + box.offsetHeight <= innerHeight - 10 ? y : top - box.offsetHeight - 8)}px`;
  };
  const ask = async () => {
    said.textContent = L('Translating…');
    from.textContent = '';
    actions.replaceChildren();
    place();
    const r = (await cmd('translateText', { text }).catch(() => null)) ?? { error: 'failed' };
    if (!said.isConnected) return;
    const fallback = window.pairLang === 'vi' ? 'vi' : 'en';
    if (r.error === 'long') said.textContent = L`The selection is too long, the limit is ${r.limit} characters. Select less text.`;
    else if (r.error) {
      said.textContent = L('Could not translate. Check the connection and try again.');
      actions.replaceChildren(action(L('Try again'), ask), open(fallback));
    } else {
      said.textContent = r.text;
      let language = r.source;
      try {
        language = new Intl.DisplayNames([fallback], { type: 'language' }).of(r.source) ?? r.source;
      } catch {}
      from.textContent = ['', 'auto', 'undefined'].includes(r.source) ? '' : L`From ${language}`;
      actions.replaceChildren(action(L('Copy'), () => cmd('copyText', { text: r.text }).then(() => toast(L('Copied')))), open(r.target));
    }
    place();
  };
  show('panel translation', panel(L('Translation'), from, said, actions));
  ask();
}
window.pair.on('translate', showTranslation);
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
const signedInAs = (p) => (p.account ? (p.account.email ?? L('Signed in to Google')) : L('Not signed in to Google'));

function showProfiles(fresh = true) {
  const tab = state.tabs.find((t) => t.id === state.active);
  const row = (p) => h('div', { class: `line person${p.id === state.profile ? ' here' : ''}` },
    h('button', { class: 'open', title: p.id === state.profile ? L('You are using this profile') : L`Switch to ${p.label}`, onclick: () => { hide(); if (p.id !== state.profile) cmd('switchProfile', { id: p.id }); } },
      portrait(p),
      h('span', { class: 'names' }, h('b', {}, p.label), h('span', { class: 'dim' }, signedInAs(p)))),
    p.isPrivate && h('span', { class: 'pill' }, L('Hidden from agents')),
    p.id === state.profile ? h('span', { class: 'pill good' }, L('In use')) : p.tabs > 0 && h('span', { class: 'dim' }, `${p.tabs} ${p.tabs === 1 ? 'tab' : 'tabs'}`),
    tab?.url && !tab.agent && p.id !== state.profile && h('button', { class: 'quiet', title: L`Open ${hostOf(tab.url)} as ${p.label}`, onclick: () => { hide(); cmd('openAs', { profile: p.id }); } }, L('Open this page')),
    h('button', { class: 'quiet', onclick: () => { hide(); cmd('googleAccount', { id: p.id }); } }, p.account ? L('Account') : L('Sign in')),
    h('button', { class: 'quiet', 'aria-label': L`Edit ${p.label}`, onclick: () => editProfile(p) }, L('Edit')));
  show('panel people', panel(L('Profiles'),
    h('p', { class: 'dim' }, L('Each profile keeps its own sign-ins, so you can be several people on one site at once.')),
    h('div', { class: 'lines' }, state.profiles.map(row)),
    h('div', { class: 'row' },
      h('button', { class: 'primary', onclick: () => editProfile() }, L('Add a profile')))));
  if (fresh) cmd('accounts').then(() => setTimeout(() => $('drop').querySelector('.person') && showProfiles(false), 200));
}

function editProfile(p) {
  const free = state.colors.find((c) => !state.profiles.some((x) => x.color === c)) ?? state.colors[0];
  const chosen = p?.color ?? (p ? null : free);
  const back = () => setTimeout(showProfiles, 200);
  show('panel people', panel(p ? L`Edit ${p.label}` : L('Add a profile'),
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
      h('label', { class: 'field' }, h('span', {}, L('Name')), field('label', { placeholder: L('Such as Work or Manager'), value: p?.label ?? '', maxlength: '40', required: true })),
      h('fieldset', { class: 'field' }, h('legend', {}, L('Color')), h('div', { class: 'row' }, state.colors.map((c, i) => paint(h('input', { type: 'radio', name: 'color', value: c, class: 'swatch', checked: c === chosen, 'aria-label': L`Color ${i + 1}` }), c)))),
      !p?.fixed && p?.id !== 'default' && h('label', { class: 'row' }, h('input', { type: 'checkbox', name: 'isPrivate', checked: !!p?.isPrivate }), L('Hide its tabs from agents')),
      !p?.start && h('label', { class: 'row' }, h('input', { type: 'checkbox', name: 'start' }), L('Use it for links opened from other apps and for the first tab')),
      !p && h('label', { class: 'row' }, h('input', { type: 'checkbox', name: 'google', checked: true }), L('Sign in to Google next')),
      h('p', { class: 'err', role: 'alert' }),
      h('div', { class: 'row' },
        h('button', { class: 'primary' }, p ? L('Save') : L('Add profile')),
        h('button', { class: 'quiet', type: 'button', onclick: () => showProfiles(false) }, L('Cancel')),
        p && h('button', { class: 'quiet push', type: 'button', onclick: () => cmd('signOutProfile', { id: p.id }).then((r) => !r?.kept && back()) }, L('Sign out everywhere')),
        p && !p.fixed && p.id !== 'default' && h('button', { class: 'quiet bad', type: 'button', onclick: () => cmd('dropProfile', { id: p.id }).then(back) }, L('Delete'))))));
  $('drop').querySelector('input').focus();
}
async function showSketch() {
  const r = await cmd('snap');
  if (r?.error) return toast(r.error);
  const image = new Image();
  image.src = r.src;
  await new Promise((resolve, reject) => Object.assign(image, { onload: resolve, onerror: reject }));
  const canvas = h('canvas', { width: image.width, height: image.height, 'aria-label': L('Screenshot to draw on') });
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
  const note = field('note', { placeholder: L('What should change here?') });
  const finish = (action, text) => async () => {
    await cmd('saveSketch', { data: canvas.toDataURL('image/png'), note: note.value, action });
    if (action !== 'copy') hide();
    if (text) toast(text);
  };
  show('sketch', panel(L('Draw on the screenshot'),
    h('div', { class: 'row' }, h('div', { class: 'seg' }, choice(['Box', 'Arrow', 'Pen', 'Number', 'Hide'], () => tool, (v) => (tool = v), (v) => h('button', { title: v === 'Hide' ? L('Cover something private') : L(v) }, L(v)))),
      ...choice(['#e5352b', '#5b3df5', '#0f8a55'], () => color, (v) => (color = v), (v) => { const b = h('button', { class: 'ink', 'aria-label': { '#e5352b': L('Red'), '#5b3df5': L('Violet'), '#0f8a55': L('Green') }[v] }); b.style.background = v; return b; }),
      h('button', { class: 'quiet', onclick: () => { marks.pop(); redraw(); } }, L('Undo'))),
    canvas,
    h('div', { class: 'row' }, note, h('button', { class: 'primary', onclick: finish('send', sentText()) }, state.agents.length ? L('Send to agent') : L('Copy for agent')), h('button', { class: 'quiet', onclick: finish('copy', L('Picture copied')) }, L('Copy')), h('button', { class: 'quiet', onclick: finish('save') }, L('Save')))));
}
async function showSets() {
  const list = await cmd('sets');
  show('panel', panel(L('Tab sets'),
    h('p', { class: 'dim' }, L('Save the tabs you have open under a name, and open them all again later. Pages load only when you click their tab.')),
    h('div', { class: 'lines scroll' }, list.map((s) => h('div', { class: 'line' }, h('b', {}, s.label), h('span', { class: 'dim cut', title: s.titles.join('\n') }, `${s.n} ${s.n === 1 ? 'tab' : 'tabs'}: ${s.titles.join(', ')}`), h('button', { class: 'quiet push', onclick: () => { hide(); cmd('openSet', { label: s.label }); } }, L('Open')), h('button', { class: 'quiet', onclick: () => cmd('dropSet', { label: s.label }).then(showSets) }, L('Delete'))))),
    h('form', { class: 'row', onsubmit: saver('saveSet', showSets) }, field('label', { placeholder: L('Name, such as Invoices') }), h('button', { class: 'primary' }, L('Save open tabs')), h('span', { class: 'err', role: 'alert' }))));
  $('drop').querySelector('input').focus();
}
async function showSync(view) {
  const s = view ?? (await cmd('sync'));
  const act = (name) => async (e) => {
    e.currentTarget.disabled = true;
    showSync(await cmd(name));
  };
  const time = (at) => new Date(at).toLocaleString(globalThis.pairLang === 'vi' ? 'vi' : [], { dateStyle: 'medium', timeStyle: 'short' });
  show('panel', panel(L('Sync between computers'),
    h('p', { class: 'dim' }, L('Keeps bookmarks, tab sets, environments and profile names the same on all your computers, through a folder in your own cloud drive (iCloud, Google Drive, Dropbox, OneDrive). No account is needed.')),
    h('p', { class: 'dim' }, L('Passwords, sign-ins, history and private tabs stay on this computer. Anyone who can open the folder can read what is synced.')),
    s.folder && h('div', { class: 'lines' },
      h('div', { class: 'line' }, h('b', {}, L('Folder')), h('span', { class: 'dim cut', title: s.folder }, s.folder)),
      h('div', { class: 'line' }, h('b', {}, L('Last synced')), h('span', { class: 'dim' }, s.at ? time(s.at) : L('Not yet'))),
      s.others.length ? s.others.map((o) => h('div', { class: 'line' }, h('b', {}, o.name), h('span', { class: 'dim' }, L`Last change ${time(o.at)}`))) : h('div', { class: 'line' }, h('span', { class: 'dim' }, L('No other computer yet. Choose the same folder in Pair Browser there.')))),
    s.error && h('p', { class: 'err', role: 'alert' }, s.error),
    h('div', { class: 'row' }, s.folder ? [h('button', { class: 'primary', onclick: act('syncNow') }, L('Sync now')), h('button', { class: 'quiet', onclick: act('syncStop') }, L('Turn off'))] : h('button', { class: 'primary', onclick: act('syncChoose') }, L('Choose a folder')))));
  $('drop').querySelector('.primary').focus();
}
function showPlaces() {
  show('panel', panel(L('Environments'),
    h('p', { class: 'dim' }, L('Add the addresses your app runs at. Then open the page you are on in another environment, with the same path. Running dev servers are listed by themselves.')),
    h('div', { class: 'lines' }, places().map((p) => h('div', { class: 'line' }, h('b', {}, p.label), h('span', { class: 'dim' }, p.url), h('button', { class: 'quiet push', onclick: () => { hide(); go(p.url); } }, L('Open')), state.environments.some((e) => e.url === p.url) && h('button', { class: 'quiet', onclick: () => cmd('dropEnvironment', { url: p.url }).then(() => setTimeout(showPlaces, 200)) }, L('Remove'))))),
    h('form', { class: 'row', onsubmit: saver('saveEnvironment', showPlaces) }, field('label', { placeholder: L('Name, such as Staging') }), field('url', { placeholder: 'https://staging.example.com' }), h('button', { class: 'primary' }, L('Add environment')), h('span', { class: 'err', role: 'alert' }))));
  $('drop').querySelector('input').focus();
}
async function showLogins() {
  const list = await cmd('logins');
  show('panel', panel(L('Saved passwords'),
    h('p', { class: 'dim' }, L('Encrypted with the key store of this computer. Agents cannot read them.')),
    list.length ? h('div', { class: 'lines' }, list.map((l) => h('div', { class: 'line' }, h('b', {}, hostOf(l.origin)), h('span', { class: 'dim' }, l.user), h('button', { class: 'quiet push', onclick: () => cmd('copyLogin', l).then((ok) => toast(ok ? L('Password copied. It leaves the clipboard in 45 seconds.') : L('Not copied'))) }, L('Copy password')), h('button', { class: 'quiet', onclick: (e) => { const b = e.currentTarget; if (b.dataset.sure) return cmd('dropLogin', l).then(showLogins); b.dataset.sure = '1'; b.textContent = L('Really delete?'); } }, L('Delete'))))) : h('p', {}, L('None yet. Sign in to a site and Pair Browser offers to save it.')),
    h('div', { class: 'row' }, h('button', { class: 'primary', onclick: async () => { const r = await cmd('importLogins'); if (r.error) toast(r.error); else if (r.n !== null) { toast(L`${r.n} passwords imported. Delete the CSV file now, it is not encrypted.`); showLogins(); } } }, L('Import from a CSV file')), h('span', { class: 'dim' }, L('In Chrome: Settings, Passwords, Export.')))));
}
function showSignIn() {
  show('panel', panel(L('Sign in as a test account'), h('form', { class: 'row', onsubmit: async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const button = form.querySelector('button');
    button.disabled = true;
    button.textContent = L('Signing in…');
    const r = await cmd('signInAs', { account: form.account.value });
    if (!r?.error) return hide();
    button.disabled = false;
    button.textContent = L('Open');
    form.querySelector('.err').textContent = r.error;
  } }, field('account', { placeholder: L('Account'), required: true }), h('button', { class: 'primary' }, L('Open')), h('span', { class: 'err', role: 'alert' }))));
  $('drop').querySelector('input').focus();
}
const when = (at) => new Intl.DateTimeFormat(globalThis.pairLang === 'vi' ? 'vi' : undefined, Date.now() - at < 86_400_000 ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' }).format(at);
async function showHistory() {
  const lines = h('div', { class: 'lines scroll' });
  const fill = async (text) => {
    const list = await cmd('history', { text });
    lines.replaceChildren(...(list.length ? list.map((p) => {
      const line = h('div', { class: 'line' }, face(p), h('button', { class: 'open', title: p.url, onclick: () => { hide(); go(p.url); } }, h('b', {}, p.title || p.url), h('span', { class: 'dim' }, hostOf(p.url))), h('span', { class: 'dim push' }, when(p.at)), h('button', { class: 'shut', 'aria-label': L('Remove from history'), title: L('Remove from history'), onclick: () => { line.remove(); cmd('forget', { url: p.url }); } }, '×'));
      return line;
    }) : [h('p', { class: 'dim' }, text ? L`Nothing in your history matches “${text}”.` : L('Pages you visit show up here.'))]));
  };
  await fill('');
  show('panel', panel(L('History'), field('q', { placeholder: L('Search history'), oninput: (e) => fill(e.target.value) }), lines));
  $('drop').querySelector('input').focus();
}
async function showDownloads() {
  const list = await cmd('downloads');
  const size = (n) => (n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  show('panel', panel(L('Downloads'), list.length ? h('div', { class: 'lines scroll' }, list.map((d) => h('div', { class: 'line' }, h('b', {}, d.name), h('span', { class: 'dim' }, `${size(d.size)}, ${d.from}`), h('span', { class: `pill ${{ completed: 'good', running: 'agent' }[d.state] ?? 'bad'}` }, { completed: L('Saved'), running: L('Downloading') }[d.state] ?? L('Failed')), d.state === 'completed' && h('button', { class: 'quiet push', onclick: () => cmd('openDownload', { path: d.path }) }, L('Show in folder'))))) : h('p', { class: 'dim' }, L('Files you download since opening the app show up here.'))));
}
const ICONS = {
  agent: 'M4 4l5 12 2-5 5-2z',
  grid: 'M3 3.500h5.800V9H3zM11.200 3.500H17V9h-5.800zM3 11.500h5.800V17H3zM11.200 11.500H17V17h-5.800z',
  people: 'M7.500 4a2.700 2.700 0 1 0 0 5.400 2.700 2.700 0 0 0 0-5.400zM2.500 16c.4-3 2.300-4.500 5-4.500s4.600 1.500 5 4.500M12.500 4.300a2.600 2.600 0 0 1 0 4.900M14.500 11.900c1.700.6 2.700 2 3 4.100',
  leaf: 'M4 16c0-8 4-12 12.500-12.500C17 12 13 16 7 15.500M4 17c1-4 4-7 8-9',
  shield: 'M10 2.800l6 2.200v4.500c0 3.700-2.400 6.300-6 7.700-3.600-1.400-6-4-6-7.700V5zM7.500 9.800l1.800 1.800 3.300-3.500',
  panel: 'M3 4h14v12H3zM12 4v12',
  half: 'M10 3.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM10 3.500v13M12.500 5v10',
  code: 'M7 6l-4 4 4 4M13 6l4 4-4 4',
  read: 'M3 4.5h5.5A1.5 1.5 0 0 1 10 6v10a1.5 1.5 0 0 0-1.5-1.5H3zM17 4.5h-5.5A1.5 1.5 0 0 0 10 6v10a1.5 1.5 0 0 1 1.5-1.5H17z',
  words: 'M3 5h8M7 3v2M4.5 11c2.5-.8 4-3 4.5-6M5 7.500c.8 1.700 2.300 3 4.500 3.500M10.500 17l3-8 3 8M11.500 14.500h4',
  pip: 'M3 5h14v10H3zM11 10.500h4V13h-4z',
  pdf: 'M5 2.500h6.500L15 6v11.500H5zM11.500 2.500V6H15M8 11h4M8 14h4',
  pin: 'M7 3h6M8 3v5l-2.500 3.500h9L12 8V3M10 11.500V17',
  print: 'M6 7V3h8v4M6 14H3.500V7h13v7H14M6 11.500h8V17H6z',
  camera: 'M3 6.500h3L7.500 4.500h5L14 6.500h3v9H3zM10 8.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',
  rec: 'M10 3.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM10 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  pen: 'M4 16l.8-3.300L13.500 4l2.500 2.500-8.700 8.700zM12 5.500L14.500 8',
  parts: 'M10 3l6 3.500v7L10 17l-6-3.500v-7zM4 6.500l6 3.500 6-3.500M10 10v7',
  drop: 'M10 3s5 5.200 5 8.700a5 5 0 0 1-10 0C5 8.200 10 3 10 3z',
  again: 'M15.500 10a5.500 5.500 0 1 1-1.800-4.100M15.500 3v3.500H12',
  bin: 'M4 6h12M8 6V4h4v2M5.500 6l.7 10.500h7.600L14.500 6M8.500 9v5M11.500 9v5',
  out: 'M8 4.500H4.500v11h11V12M11.500 3.500h5v5M16 4l-7 7',
  back: 'M4 8h8a4 4 0 0 1 0 8H8M7 5L4 8l3 3',
  moon: 'M15.500 12A6.500 6.500 0 0 1 8 4.500 6.500 6.500 0 1 0 15.500 12z',
  clock: 'M10 3.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM10 6.500V10l2.500 1.500',
  down: 'M10 3.500V12M6.500 9l3.500 3.500L13.500 9M4 16h12',
  lock: 'M5 9h10v7.500H5zM7 9V6.500a3 3 0 0 1 6 0V9',
  sync: 'M4 8.500A6 6 0 0 1 15 7M15 3.500V7h-3.500M16 11.500A6 6 0 0 1 5 13M5 16.500V13h3.500',
  gear: 'M10 7.200a2.800 2.800 0 1 0 0 5.600 2.800 2.800 0 0 0 0-5.600zM10 2.800v2M10 15.200v2M2.800 10h2M15.200 10h2M4.900 4.900l1.400 1.400M13.700 13.700l1.400 1.400M15.100 4.900l-1.400 1.400M6.300 13.700l-1.400 1.400'
};
const glyph = (name) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
};
const told = (r) => r?.error && toast(r.error);
function showMenu() {
  const tab = state.tabs.find((t) => t.id === state.active);
  const web = /^https?:/.test(tab?.url ?? '') && !tab.agent;
  const key = (mac, other) => (window.pair.mac ? mac : other);
  const run = (name, args) => () => cmd(name, args).then(told);
  const tool = (name) => run('tool', { name });
  const groups = [
    [L('This page'), [
      ['read', L('Reading view'), run('reader'), '', !web],
      ['words', L('Translate'), run('translate'), '', !web],
      ['pip', L('Picture in picture'), run('pip'), '', !web],
      ['pdf', L('Save as PDF'), run('pdf'), '', !web],
      ['print', L('Print'), tool('print'), '', !web],
      ['out', L('Open in system browser'), tool('outside'), '', !web],
      ['bin', L('Clear data of this site'), tool('forgetSite'), '', !web]
    ]],
    [L('Build and test'), [
      ['camera', L('Full-page screenshot'), tool('fullShot'), '', !web],
      ['pen', L('Draw on a screenshot'), () => showSketch(), key('⇧⌘S', 'Ctrl+Shift+S'), !web],
      ['rec', state.recording === null ? L('Record steps') : L('Stop recording'), run('record'), '', !web],
      ['parts', L('React components'), run('react'), '', !web],
      ['drop', L('Pick a color'), tool('color'), '', !web],
      ['again', L('Reload without cache'), tool('fresh'), '', !web],
      ['agent', L('Coding agents'), () => showSettings('Agents')]
    ]],
    [L('Browser'), [
      ['back', L('Reopen closed tab'), run('reopen'), key('⇧⌘T', 'Ctrl+Shift+T')],
      ['moon', L('Sleep background tabs'), run('sleepNow')],
      ['clock', L('History'), () => showHistory(), key('⌘Y', 'Ctrl+H')],
      ['down', L('Downloads'), () => showDownloads(), key('⌘J', 'Ctrl+J')],
      ['lock', L('Saved passwords'), () => showLogins()],
      ['sync', L('Sync computers'), () => showSync()],
      ['gear', L('Settings'), () => showSettings(), key('⌘,', 'Ctrl+,')]
    ]]
  ];
  const menu = h('div', { class: 'menu', role: 'menu', 'aria-label': L('Menu'), onkeydown: (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    const side = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step && !side) return;
    e.preventDefault();
    const columns = [...menu.children].map((c) => [...c.querySelectorAll('button:not(:disabled)')]).filter((c) => c.length);
    const x = columns.findIndex((c) => c.includes(document.activeElement));
    const y = columns[x]?.indexOf(document.activeElement) ?? 0;
    const column = columns[(x + (side ?? 0) + columns.length) % columns.length] ?? columns[0];
    column[side ? Math.min(y, column.length - 1) : (y + step + column.length) % column.length].focus();
  } }, groups.map(([title, rows]) => h('div', { role: 'group', 'aria-label': title }, h('h3', {}, title), rows.map(([icon, label, act, keys, disabled]) =>
    h('button', { role: 'menuitem', disabled, onclick: () => { hide(); act(); } }, glyph(icon), h('span', {}, label), keys && h('kbd', {}, keys))))));
  show('panel menu', menu);
  menu.querySelector('button:not(:disabled)')?.focus({ focusVisible: false });
}

function toolList() {
  const tab = state.tabs.find((t) => t.id === state.active);
  const web = /^https?:/.test(tab?.url ?? '') && !tab.agent;
  const key = (mac, other) => (window.pair.mac ? mac : other);
  const run = (name, args) => () => {
    if (mode) hide();
    cmd(name, args).then(told);
  };
  const people = !!state.grid && state.gridBy === 'profiles';
  return [
    { id: 'grid', icon: 'grid', title: L('Grid'), about: L('See several tabs side by side in one window.'), on: !!state.grid && !state.single, act: run('grid'), keys: key('⇧⌘G', 'Ctrl+Shift+G') },
    state.profiles.length > 1 && { id: 'people', icon: 'people', title: L('Grid of profiles'), about: L('One page of every profile side by side.'), on: people, act: run('grid', people ? {} : { by: 'profiles' }) },
    { id: 'light', icon: 'leaf', title: L('Light grid'), about: L('Only the page you use runs. The others rest as pictures to save memory. Click one to wake it.'), on: !!state.light, act: () => cmd('light') },
    { id: 'ads', icon: 'shield', title: L('Block ads'), about: L('Hides ads and trackers. The page reloads. Your dev sites are left alone.'), on: !!state.ads, act: () => cmd('ads') },
    { id: 'pip', icon: 'pip', title: L('Picture in picture'), about: L('The video floats above other windows while you do something else.'), text: state.floating ? L('Stop') : L('Start'), act: run('pip'), disabled: !web },
    { id: 'side', icon: 'panel', title: L('Side panel'), about: L('Notes, errors, requests and storage of a dev page, on the right.'), on: !!state.side, act: () => cmd('setting', { name: 'side', value: !state.side }) },
    { id: 'theme', icon: 'half', title: L('Light or dark page'), about: L('Switches the theme of a dev page to check both.'), text: L('Switch'), act: run('theme'), disabled: !web || !state.dev },
    { id: 'devtools', icon: 'code', title: L('DevTools'), about: L('Inspect elements, console and network, like in Chrome.'), text: L('Open'), act: run('devtools'), disabled: !web, keys: key('⌥⌘I', 'Ctrl+Shift+I') }
  ].filter(Boolean);
}
const actNow = (id) => toolList().find((t) => t.id === id)?.act();
function drawPins() {
  const list = toolList().filter((t) => state.pins.includes(t.id));
  $('pins').hidden = !list.length;
  render($('pins'), list.map(({ id, title, on, disabled }) => [id, title, on, disabled]), () => list.map((t) => h('button', { class: 'icon', 'data-tool': t.id, 'aria-label': t.title, title: `${t.title}\n${t.about}`, ...(t.on !== undefined && { 'aria-pressed': String(t.on) }), disabled: t.disabled, onclick: () => actNow(t.id) }, glyph(t.icon))));
}
function showTools() {
  const pin = (t) => h('button', { class: 'icon pin', 'aria-label': L`Pin ${t.title} to the bar`, title: L('Pin to the bar'), 'aria-pressed': String(state.pins.includes(t.id)), onclick: (e) => {
    const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
    e.currentTarget.setAttribute('aria-pressed', String(on));
    cmd('pinTool', { id: t.id, on });
  } }, glyph('pin'));
  const control = (t) => t.on === undefined
    ? h('button', { class: 'soft', 'aria-label': t.title, disabled: t.disabled, onclick: () => actNow(t.id) }, t.text)
    : h('input', { type: 'checkbox', role: 'switch', class: 'switch', 'aria-label': t.title, checked: t.on, onchange: () => actNow(t.id) });
  show('panel tools', panel(L('Tools'),
    h('p', { class: 'dim' }, L('Pin a tool to keep its icon in the bar.')),
    toolList().map((t) => h('div', { class: 'option' }, glyph(t.icon), h('div', {}, h('span', {}, h('b', {}, t.title), t.keys && h('kbd', {}, t.keys)), h('span', { class: 'dim' }, t.about)), control(t), pin(t)))));
}

let section = 'General';
const nameOf = (a) => a.title || a.name;
const sessionList = () =>
  state.sessions.length
    ? state.sessions.map((a) => {
      const first = state.tabs.find((t) => t.group === a.id);
      const hour = a.since && new Date(a.since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return h('div', { class: 'agentline session' }, h('i', { class: a.status === 'idle' ? 'rest' : 'live' }),
        h('div', {}, h('b', { title: nameOf(a) }, nameOf(a)),
          h('span', { class: 'dim' }, [a.title && a.name, a.helper && L('helper agent'), a.folder && L`in ${a.folder}`, hour && L`since ${hour}`, a.status === 'busy' ? L('working') : a.status === 'idle' && L('waiting for you')].filter(Boolean).join(' · '))),
        first ? h('button', { class: 'quiet push', onclick: () => { hide(); cmd('activate', { id: first.id }); } }, a.tabs === 1 ? L('Show its tab') : L`Show its ${a.tabs} tabs`) : h('span', { class: 'push dim' }, a.used ? L('No tab open') : L('Not using the browser')));
    })
    : h('div', { class: 'agentline' }, h('i', {}), h('span', {}, L('No agent is connected. One that is set up appears here when its session starts.')));

async function showSettings(open = section) {
  section = open;
  const [s, found] = await Promise.all([cmd('settings'), cmd('browsers')]);
  const row = (title, about, control) => h('div', { class: 'option' }, h('div', {}, h('b', {}, title), about && h('span', { class: 'dim' }, about)), control);
  const flip = (label, checked, act) => h('input', { type: 'checkbox', role: 'switch', class: 'switch', 'aria-label': label, checked, onchange: (e) => act(e.currentTarget.checked) });
  const choice = (label, value, options, act) => {
    const el = h('select', { 'aria-label': label, onchange: (e) => act(e.currentTarget.value) }, options.map(([v, text]) => h('option', { value: v, selected: String(v) === String(value) }, text)));
    return el;
  };
  const set = (name) => (value) => cmd('setting', { name, value });
  const button = (text, act) => h('button', { class: 'soft', onclick: act }, text);
  const folder = h('span', { class: 'dim path' }, s.downloads);
  const copy = (kind, said) => () => cmd('copyConnect', { kind }).then(() => toast(said));
  const here = h('div', { class: 'here', id: 'here' }, sessionList());
  const answer = h('span', { class: 'dim', role: 'status' }, s.update ? L`Version ${s.update} is available` : '');
  const pages = {
    General: [
      row(L('Language'), L('The language of menus and buttons. Websites are not changed.'), choice(L('Language'), s.lang, [['system', L('Same as system')], ['en', 'English'], ['vi', 'Tiếng Việt']], set('lang'))),
      row(L('Appearance'), L('Also tells websites which one you prefer.'), choice(L('Appearance'), s.theme, [['system', L('Same as system')], ['light', L('Light')], ['dark', L('Dark')]], set('theme'))),
      row(L('Translate icon on selected text'), L('Shows a button next to what you select. Nothing is sent until you click it.'), flip(L('Translate icon on selected text'), s.selectionIcon, set('selectionIcon'))),
      row(L('Search with'), L('Used by the address bar and the start page.'), choice(L('Search with'), s.engine, state.engines.map((e) => [e.id, e.name]), (id) => cmd('engine', { id }))),
      row(L('Default browser'), s.isDefault ? L('Links from other apps open here.') : L('Open links from other apps here.'), s.isDefault ? h('span', { class: 'pill good' }, L('In use')) : s.canBeDefault && button(L('Make default'), () => cmd('makeDefault').then(() => setTimeout(() => mode === 'panel settings' && showSettings(), 1500)))),
      h('div', { class: 'option' }, h('div', {}, h('b', {}, L('Downloads folder')), folder), button(L('Change'), () => cmd('downloadsTo').then((path) => (folder.textContent = path)))),
      row(L('Sync bookmarks'), L('Keeps bookmarks, tab sets and profile names the same on all your computers.'), button(L('Set up'), () => showSync())),
      found.length > 0 && row(L('Bring bookmarks from'), L('Copies them. The other browser is not changed.'), h('div', { class: 'row' }, found.map((name) => button(name, () => cmd('importBookmarks', { name })))))
    ],
    Tabs: [
      row(L('Bookmarks bar'), L('Shows bookmarks under the address bar.'), flip(L('Bookmarks bar'), s.shelf, set('shelf'))),
      row(L('Reopen tabs at start'), L('Continue where you left off.'), flip(L('Reopen tabs at start'), s.restore, set('restore'))),
      row(L('Sleep unused tabs'), L('Frees memory. A tab wakes up when you go back to it.'), choice(L('Sleep unused tabs'), s.sleep, [[5, L('After 5 minutes')], [10, L('After 10 minutes')], [30, L('After 30 minutes')], [60, L('After 1 hour')], [0, L('Never')]], (v) => set('sleep')(Number(v)))),
      row(L('Light grid'), L('Only the page you use runs in the grid. The others are pictures until you click them.'), flip(L('Light grid'), s.light, (on) => cmd('light', { on }))),
      row(L('Pause video in background tabs'), L('Off: they keep playing, also with sound.'), flip(L('Pause video in background tabs'), s.pauseMedia, set('pauseMedia')))
    ],
    Privacy: [
      row(L('Block ads and trackers'), L('The page reloads when you change this.'), flip(L('Block ads and trackers'), s.ads, () => cmd('ads'))),
      row(L('Offer to save passwords'), L('Kept encrypted on this computer. Agents cannot read them.'), flip(L('Offer to save passwords'), s.offer, set('offer'))),
      row(L('Saved passwords'), null, button(L('Open'), () => showLogins())),
      row(L('Browsing history'), L('Bookmarks, sign-ins and open tabs are kept.'), button(L('Clear'), () => cmd('clearHistory')))
    ],
    Agents: [
      here,
      h('div', { class: 'option ask' }, h('div', {}, h('b', {}, L('Let your agent connect itself')), h('span', { class: 'dim' }, L('Paste this message in its chat. It works with any agent that supports MCP.'))), h('button', { class: 'primary', onclick: copy('message', L('Message copied. Paste it in the chat of your agent.')) }, L('Copy message'))),
      h('div', { class: 'option tall' }, h('div', {}, h('b', {}, L('Or connect it by hand')), h('span', { class: 'dim' }, L('Copies a command to run once in a terminal. Other copies the settings for the MCP file of any other agent, such as ~/.cursor/mcp.json.'))),
        h('div', { class: 'picks' }, [['claude', 'Claude Code'], ['codex', 'Codex'], ['gemini', 'Gemini CLI'], ['vscode', 'VS Code'], ['json', 'Cursor'], ['json', L('Other')]].map(([kind, name]) => button(name, copy(kind, kind === 'json' ? L('Settings copied. Paste them in the MCP file of your agent.') : L('Command copied. Run it in a terminal, then start a new session.')))))),
      row(L('Working rules'), L('Every agent gets the same rules when it connects. Copy them for an agent that ignores them.'), button(L('Copy rules'), copy('guide', L('Rules copied. Paste them in AGENTS.md or the rules file of your agent.')))),
      row(L('Sites agents may open'), L`${s.agentHosts.join(', ')}. Change it in config.mjs, then restart.`, button(L('Open folder'), () => cmd('openData')))
    ],
    About: [
      h('div', { class: 'about' }, h('img', { src: '../../assets/mascot.svg', alt: '' }), h('div', {}, h('b', {}, `Pair Browser ${s.version}`), h('span', { class: 'dim' }, `Chromium ${s.chromium}`))),
      h('div', { class: 'option' }, h('div', {}, h('b', {}, L('Updates')), answer), button(L('Check for updates'), async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        answer.textContent = L('Checking…');
        const r = await cmd('checkUpdate');
        answer.textContent = r.error ?? (r.version ? L`Version ${r.version} is available` : L('You have the latest version'));
        b.disabled = false;
        if (r.version) b.replaceWith(h('button', { class: 'primary', onclick: () => { hide(); cmd('getUpdate').then(told); } }, L`Update to ${r.version}`));
      })),
      row(L('What changed'), L('Notes for every version, on GitHub.'), button(L('Open'), () => cmd('releases')))
    ]
  };
  const body = h('div', { class: 'options', role: 'tabpanel', 'aria-label': L(section) }, pages[section]);
  show('panel settings', panel(L('Settings'), h('div', { class: 'split' },
    h('div', { class: 'side', role: 'tablist', 'aria-label': L('Settings') }, Object.keys(pages).map((name) => h('button', { role: 'tab', 'aria-selected': String(name === section), onclick: () => showSettings(name) }, L(name)))),
    body)));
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
  show('offer', h('div', { class: 'row' }, h('b', {}, update ? L`Update the password for ${host}?` : L`Save the password for ${host}?`), h('span', { class: 'dim' }, user), h('button', { class: 'primary push', onclick: answer('save') }, update ? L('Update') : L('Save')), h('button', { class: 'quiet', onclick: answer('later') }, L('Not now')), h('button', { class: 'quiet', onclick: answer('never') }, L('Never for this site'))));
}

function explain({ url, reason }) {
  const host = hostOf(url);
  if (reason === 'DANGEROUS') return L`${host} is on a public list of sites that steal passwords or spread malware. It was not opened.`;
  if (/REFUSED/.test(reason)) return L`Nothing is answering at ${host}. If this is your dev server, start it and try again.`;
  if (/NAME_NOT_RESOLVED/.test(reason)) return L`There is no site called ${host}. Check the spelling of the address.`;
  if (/INTERNET_DISCONNECTED/.test(reason)) return L('This computer is offline. Check the network connection.');
  if (/CERT/.test(reason)) return L`The security certificate of ${host} is not trusted, so the page was not opened.`;
  if (/TIMED_OUT/.test(reason)) return L`${host} took too long to answer.`;
  if (/BLOCKED_BY_CLIENT/.test(reason)) return L`${host} is blocked in config.mjs.`;
  return L`${host} could not be opened.`;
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
  document.body.classList.toggle('noside', !state.side);
  render($('saved'), state.bookmarks, () => state.bookmarks.map(tile('dropBookmark')));
  render($('recent'), state.recent, () => state.recent.map(tile('forget')));
  drawShelf();
  $('marks').hidden = !state.bookmarks.length;
  $('latest').hidden = !state.recent.length;
  $('servers').hidden = !state.local.length;
  $('branches').hidden = !state.local.some((l) => l.locked);
  $('start').classList.toggle('used', state.bookmarks.length + state.recent.length > 0);
  $('connect').hidden = state.connected;
  const n = state.sessions.length;
  $('agents').hidden = !n && !state.connected;
  $('agents').classList.toggle('live', n > 0);
  const using = state.sessions.filter((a) => a.used || a.tabs);
  $('agents').lastChild.textContent = using.length > 1 ? L`${using.length} agents` : using[0] ? nameOf(using[0]) : n ? L('Agent ready') : L('No agent');
  $('agents').title = n ? L`Connected: ${state.sessions.map((a) => [nameOf(a), a.folder].filter(Boolean).join(L(' in '))).join(', ')}` : L('No agent is connected');
  $('agents').setAttribute('aria-label', $('agents').title);
  if ($('here')) render($('here'), state.sessions, sessionList);
  drawPins();
  $('failed').hidden = !state.failed || !!state.grid;
  $('start').hidden = !!tab?.url || !!state.failed || !!state.grid;
  $('stage').classList.toggle('paged', !!state.grid || ($('start').hidden && $('failed').hidden));
  const p = state.profiles.find((x) => x.id === state.profile);
  $('profile').hidden = !!tab?.agent;
  $('profile').lastElementChild.textContent = state.profile === 'temporary' ? L('Private') : (p?.label ?? tab?.label ?? 'Default');
  $('profile').firstElementChild.replaceWith(portrait(p ?? { label: $('profile').lastElementChild.textContent, color: tab?.color }));
  document.body.classList.toggle('grid', !!state.grid && !state.single);
  if (state.failed) {
    $('why').textContent = explain(state.failed);
    const danger = state.failed.reason === 'DANGEROUS';
    $('reason').textContent = danger ? '' : state.failed.reason;
    $('what').textContent = danger ? L('This site looks dangerous') : L('This page did not load');
    $('retry').hidden = danger;
    $('anyway').hidden = !danger;
  }
  $('update').hidden = !state.update;
  if (state.update) {
    const { version, phase, percent } = state.update;
    $('update').textContent = { new: L`Update to ${version}`, loading: L`Downloading ${percent}%`, ready: L('Restart to update') }[phase];
    $('update').disabled = phase === 'loading';
  }
  $('rec').hidden = state.recording === null;
  $('rec').lastElementChild.textContent = L`Stop, ${state.recording} ${state.recording === 1 ? L('step') : L('steps')}`;
  $('pick').setAttribute('aria-pressed', String(state.picking));
  $('pick').lastElementChild.textContent = state.picking ? L('Click an element') : L('Show agent');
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
const sift = h('input', { id: 'sift', 'aria-label': L('Filter requests'), placeholder: L('Filter by name, path or status'), spellcheck: 'false', autocomplete: 'off', oninput: () => drawPanes() });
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
  h('div', { class: 'agentline' }, h('i', { class: state.agents.length ? 'live' : '' }), h('span', {}, state.agents.length ? L`${state.agents.join(', ')} connected` : L('No agent connected')),
    !state.agents.length && h('button', { class: 'quiet push', onclick: () => showSettings('Agents') }, L('Connect an agent')));
const sentText = () => (state.agents.length ? L('Message copied. Paste it to your agent and it reads this.') : L('Everything is copied. Paste it into any agent.'));

const panes = {
  picks: {
    label: L('Notes'),
    count: () => state.picks.length,
    key: () => [state.agents, state.connected, state.picks.map((p) => [p.id, p.state])],
    draw: () =>
      state.picks.length
        ? [agentLine(), ...state.picks.map((p) => {
            const comp = p.chain?.find((c) => c.at && /^[A-Z]/.test(c.name)) ?? p.chain?.find((c) => /^[A-Z]/.test(c.name));
            const sent = p.state !== 'draft';
            const note = h('textarea', { 'aria-label': L('What should change'), placeholder: L('What should change here?'), oninput: (e) => notes.set(p.id, e.target.value) });
            note.value = notes.get(p.id) ?? p.note;
            return h('article', { class: 'card' },
              h('header', {}, h('h2', {}, { errors: () => L`${p.errors.length} errors`, steps: () => L`${p.steps.length} recorded ${p.steps.length === 1 ? L('step') : L('steps')}`, sketch: () => L('Drawing') }[p.kind]?.() ?? (comp?.name ?? p.element.match(/^<([\w-]+)/)?.[1])), sent && h('span', { class: `pill ${p.state === 'received' ? 'good' : 'agent'}` }, p.state === 'received' ? L('Agent has read it') : L('Not read yet'))),
              p.source && h('div', { class: 'path' }, p.source),
              p.steps && h('ol', { class: L('steps') }, p.steps.map((s) => h('li', {}, h('b', {}, s.do), ` ${s.target ? (s.target.name ?? s.target.label ?? s.target.css ?? s.target.role) : ''}`, s.value !== undefined && h('span', { class: 'dim' }, ` ${s.value}`)))),
              p.text && h('div', { class: 'dim' }, `“${p.text.slice(0, 90)}”`),
              sent ? h('p', {}, p.note) : note,
              h('div', { class: 'row' },
                !sent && h('button', { class: 'primary', onclick: () => cmd('sendPick', { id: p.id, note: note.value }).then(() => toast(sentText())) }, state.agents.length ? L('Send') : L('Copy for agent')),
                (sent || state.agents.length > 0) && h('button', { class: 'quiet', onclick: () => cmd('copyPick', { id: p.id, note: sent ? p.note : note.value }).then(() => toast(L('Copied'))) }, L('Copy')),
                p.steps && h('button', { class: 'quiet', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; b.textContent = L('Running…'); const r = await cmd('replay', { id: p.id }); b.disabled = false; b.textContent = L('Run again'); toast(r?.error ?? L`${r.done} steps done`); } }, L('Run again')),
                p.shot && h('button', { class: 'quiet', onclick: () => cmd('showShot', { id: p.id }) }, L('Screenshot')),
                h('button', { class: 'quiet push', onclick: () => cmd('dropPick', { id: p.id }) }, L('Remove'))));
          })]
        : [h('div', { class: 'guide' }, h('h2', {}, L('Point, don’t describe')),
            h('ol', {}, h('li', {}, h('b', {}, L('Press Show agent')), L(' and click anything on the page, such as a button that looks wrong.')), h('li', {}, h('b', {}, L('Write what should change')), L(' in the box that opens.')), h('li', {}, h('b', {}, L('Send, then paste into your agent')), L('. What it needs is already on your clipboard.'))),
            h('p', { class: 'dim' }, L('Your agent gets your note, a picture, the styles and, for a React app running on this computer, the component with its file and line. It can go straight to the right code.')),
            agentLine(),
            h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: () => showSketch() }, L('Draw on a screenshot')), h('button', { class: 'quiet', onclick: () => cmd('record').then((r) => r?.error && toast(r.error)) }, L('Record steps'))))]
  },
  issues: {
    label: L('Issues'),
    bad: true,
    count: () => state.errors.length,
    key: () => state.errors.map((e) => [e.seq, e.count]),
    draw: () =>
      state.errors.length
        ? [h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => cmd('sendErrors').then(() => toast(L('Errors sent'))) }, L('Send all')), h('button', { class: 'quiet', onclick: () => cmd('clearErrors') }, L('Clear'))),
            ...state.errors.map((e) => h('article', { class: 'card' }, h('div', { class: 'row' }, h('span', { class: 'pill bad' }, e.kind), e.count > 1 && h('span', { class: 'dim' }, `×${e.count}`)), h('pre', {}, e.text)))]
        : empty(L('No issues'), L('Console, network, GraphQL and build errors of this tab show up here.'))
  },
  graphql: {
    label: L('Requests'),
    count: () => 0,
    key: () => [sift.value, state.requests.map((r) => [r.seq, r.status, r.ms]), state.mocks.map((m) => [m.operation, m.mode])],
    draw: () => {
      if (!state.requests.length) return empty(L('No requests yet'), L('GraphQL and REST calls of this tab appear here with what was sent and returned. You can also fake their response.'));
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
            h('div', { class: 'row' }, h('button', { class: 'quiet', title: L('Includes your cookies, share with care'), onclick: () => cmd('curl', { seq: r.seq }).then((ok) => toast(ok ? L('Copied with your cookies. Share with care.') : L('This request can no longer be copied'))) }, L('Copy as cURL'))), h('div', { class: 'row fake' }, h('span', { class: 'dim' }, L('Fake response')), ...['error', 'empty', 'slow'].map((m) => h('button', { class: 'quiet', onclick: () => cmd('mock', { ...target, mode: mock?.mode === m ? null : m }).then(() => toast(mock?.mode === m ? L('Mock removed') : L`${r.op}: ${m}. Reload to see it.`)) }, mock?.mode === m ? L`Stop ${m}` : m)))));
      }), ...(list.length ? [] : [h('p', { class: 'dim' }, L('No request matches.'))])];
    }
  },
  storage: {
    label: L('Storage'),
    count: () => 0,
    key: () => [stored, state.tabs.find((t) => t.id === state.active)?.url],
    draw: () => {
      loadStored();
      const names = { cookie: L('Cookies'), local: 'Local storage', session: 'Session storage' };
      const save = async (row, value) => {
        const r = await cmd('setStorage', { ...row, value });
        toast(r?.error ?? L('Saved. Reload if the page reads it only once.'));
        loadStored(true);
      };
      return Object.entries(names).flatMap(([area, title]) => {
        const rows = stored.filter((s) => s.area === area);
        return [h('h2', { class: 'part' }, title, h('span', { class: 'n' }, String(rows.length))),
          ...rows.map((s) => {
            const box = h('textarea', { 'aria-label': L`Value of ${s.key}`, spellcheck: 'false' });
            box.value = pretty(s.value);
            box.rows = Math.min(14, box.value.split('\n').length + 1);
            return fold(`s${area}${s.key}`, [h('span', {}, s.key), h('span', { class: 'dim cut' }, s.value.slice(0, 60))], h('div', {}, box, h('div', { class: 'row' },
              h('button', { class: 'primary', onclick: () => save({ area, key: s.key }, box.value === pretty(s.value) ? s.value : box.value) }, L('Save')),
              h('button', { class: 'quiet', onclick: () => navigator.clipboard.writeText(s.value).then(() => toast(L('Copied'))) }, L('Copy')),
              h('button', { class: 'quiet push', onclick: () => cmd('dropStorage', { area, key: s.key }).then(() => loadStored(true)) }, L('Delete')))));
          }),
          h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); const f = e.currentTarget; save({ area, key: f.key.value.trim() }, f.value.value); } }, field('key', { placeholder: L('Name') }), field('value', { placeholder: L('Value') }), h('button', { class: 'quiet' }, L('Add')))];
      });
    }
  },
  tests: {
    label: L('Tests'),
    count: () => 0,
    key: () => [state.progress, state.canLoadTests],
    draw: () => {
      const p = state.progress;
      if (!p && state.canLoadTests) return [...empty(L('Test results are not loaded'), L('Your config.mjs reads them from a folder. macOS may ask for permission once.')), h('button', { class: 'primary', onclick: () => cmd('allowFolders') }, L('Load results'))];
      if (!p) return empty(L('No test run'), L('Return your test progress from config.mjs to follow it here.'));
      const n = (s) => p.rows.filter((r) => r.status === s).length;
      const ok = h('i');
      const bad = h('i', { class: 'bad' });
      ok.style.width = `${(n('pass') / (p.total || 1)) * 100}%`;
      bad.style.width = `${(n('fail') / (p.total || 1)) * 100}%`;
      return [h('article', { class: 'card' }, h('header', {}, h('h2', {}, p.title), h('span', { class: `pill ${p.running ? 'agent' : ''}` }, p.running ? L('Running') : L('Finished'))), h('div', { class: 'meter' }, ok, bad), h('div', { class: 'dim' }, L`${n('pass')} passed, ${n('fail')} failed, ${p.total} total`)),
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

function drawShelf() {
  const [list, more] = $('shelf').children;
  $('shelf').hidden = !state.shelf.length;
  render(list, state.shelf, () => state.shelf.map((p) => h('button', {
    title: `${p.title || hostOf(p.url)}\n${p.url}`, oncontextmenu: (e) => { e.preventDefault(); cmd('bookmarkMenu', { url: p.url, mark: p.mark }); },
    onclick: (e) => cmd(e.metaKey || e.ctrlKey ? 'openNew' : 'go', { url: p.url, mark: p.mark }), onauxclick: (e) => e.button === 1 && cmd('openNew', { url: p.url, mark: p.mark })
  }, face(p), h('span', {}, p.title || hostOf(p.url)))));
  if (!state.shelf.length) return;
  more.hidden = false;
  const fits = [...list.children].filter((b) => {
    const seen = b.offsetTop < 10;
    b.style.visibility = seen ? '' : 'hidden';
    return seen;
  }).length;
  more.hidden = fits === list.children.length && state.shelf.length < 40;
  more.onclick = () => cmd('allBookmarks', { from: fits });
}
window.addEventListener('resize', () => state && drawShelf());
const TIGHT = ['tight-1', 'tight-2', 'tight-3', 'tight-4', 'tight-5'];
function fitBar() {
  const bar = document.querySelector('.bar');
  document.body.classList.remove(...TIGHT);
  for (const level of TIGHT) {
    if (bar.scrollWidth <= bar.clientWidth) return;
    document.body.classList.add(level);
  }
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
  fitBar();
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
let firstClick = false;
$('url').addEventListener('pointerdown', (e) => (firstClick = !e.button && document.activeElement !== $('url')));
$('url').addEventListener('mousedown', (e) => e.detail === 2 && $('url').setSelectionRange(0, 0));
$('url').addEventListener('click', () => {
  const untouched = $('url').value === readable(state.tabs.find((t) => t.id === state.active)?.url ?? '');
  if (firstClick && untouched && $('url').selectionStart === $('url').selectionEnd) $('url').select();
  firstClick = false;
});
$('url').addEventListener('focus', () => firstClick && $('url').setSelectionRange(0, 0));
window.pair.onFocusUrl((text) => {
  if (text === 'cell') return void (freshen = true);
  if (!text && !$('start').hidden) return $('query').focus();
  if (text) $('url').value = text;
  $('url').focus();
  if (text) suggestFor(text);
  else $('url').select();
});
$('profile').addEventListener('click', () => (mode === 'panel people' ? hide() : showProfiles()));
$('veil').addEventListener('pointerdown', () => hide());
$('branches').addEventListener('click', () => cmd('allowFolders'));
$('anyway').addEventListener('click', () => cmd('openAnyway'));
window.pair.on('panel', (name) => ({ sketch: showSketch, history: showHistory, downloads: showDownloads, sync: showSync, settings: showSettings })[name]?.());
window.pair.on('thumb', ({ id, src }) => {
  thumbs.set(id, src);
  const img = document.querySelector(`.cell[data-id="${id}"] :is(.view, .still) > img`);
  if (img?.parentElement.querySelector('.nap')) {
    thumbs.set(id, src);
    return draw();
  }
  if (img) img.src = src;
});
document.addEventListener('keydown', (e) => e.key === 'Escape' && mode && hide());
document.body.classList.toggle('mac', window.pair.mac);
$('keys').textContent = window.pair.mac ? '⌘L' : 'Ctrl+L';
$('tools').addEventListener('click', () => (mode === 'panel tools' ? hide() : showTools()));
$('shut-side').addEventListener('click', () => cmd('setting', { name: 'side', value: false }));
$('update').addEventListener('click', () => cmd('getUpdate').then((r) => r?.error && toast(r.error)));
$('more').addEventListener('click', () => (mode === 'panel menu' ? hide() : showMenu()));
$('connect').addEventListener('click', () => showSettings('Agents'));
$('agents').addEventListener('click', () => (mode === 'panel settings' ? hide() : showSettings('Agents')));
document.querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', () => cmd(b.dataset.cmd)));
$('pager').addEventListener('click', (e) => e.target.dataset.step && cmd('gridPage', { at: state.page + Number(e.target.dataset.step) }));
$('gridby').addEventListener('click', (e) => e.target.dataset.by && e.target.dataset.by !== state.gridBy && cmd('grid', { by: e.target.dataset.by }));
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
new ResizeObserver(fitBar).observe(document.querySelector('.bar'));
cmd('ready');
