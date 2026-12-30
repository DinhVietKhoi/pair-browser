(() => {
  if (window.__pair) return;
  const byRef = new Map();
  const refs = new WeakMap();
  let next = 1;
  const refOf = (el) => {
    if (!refs.has(el)) {
      const id = 'e' + next++;
      refs.set(el, id);
      byRef.set(id, new WeakRef(el));
    }
    return refs.get(el);
  };
  const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
  const visible = (el) => {
    if (!el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    return el.checkVisibility ? el.checkVisibility({ visibilityProperty: true, opacityProperty: false }) : true;
  };
  const TEXT_INPUT = new Set(['text', 'search', 'email', 'password', 'tel', 'url', 'number', '']);
  const roleOf = (el) => {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit;
    const tag = el.tagName;
    if (tag === 'A') return el.hasAttribute('href') ? 'link' : null;
    if (tag === 'BUTTON' || tag === 'SUMMARY') return 'button';
    if (tag === 'TEXTAREA') return 'textbox';
    if (tag === 'SELECT') return 'combobox';
    if (tag === 'IMG') return 'img';
    if (/^H[1-6]$/.test(tag)) return 'heading';
    if (tag === 'INPUT') {
      const t = el.type;
      if (t === 'hidden') return null;
      if (t === 'checkbox' || t === 'radio') return t;
      if (t === 'submit' || t === 'button' || t === 'reset') return 'button';
      return TEXT_INPUT.has(t) ? 'textbox' : t;
    }
    return el.isContentEditable && !el.parentElement?.isContentEditable ? 'textbox' : null;
  };
  const nameOf = (el) => {
    const aria = clean(el.getAttribute('aria-label'));
    if (aria) return aria;
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = clean(by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' '));
      if (t) return t;
    }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) {
      const label = el.labels?.[0] ?? el.closest('.ant-form-item')?.querySelector('label');
      const t = clean(label?.innerText) || clean(el.placeholder);
      if (t) return t;
      const select = el.closest('.ant-select');
      if (select) return clean(select.querySelector('[class*="placeholder"]')?.textContent);
      return el.type === 'submit' || el.type === 'button' ? clean(el.value) : clean(el.name);
    }
    const text = clean(el.innerText);
    if (text) return text;
    const inner = el.querySelector('[aria-label], img[alt], title');
    return clean(el.title || inner?.getAttribute('aria-label') || inner?.getAttribute('alt') || inner?.textContent);
  };
  const INTERACTIVE = new Set(['button', 'link', 'textbox', 'combobox', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'option', 'slider', 'spinbutton', 'searchbox', 'treeitem', 'menuitemcheckbox', 'menuitemradio']);
  const disabled = (el) => !!(el.disabled || el.getAttribute('aria-disabled') === 'true' || el.closest('fieldset[disabled]') || el.closest('.ant-select-disabled'));
  const valueOf = (el) => {
    if (el.type === 'password') return el.value ? '[hidden]' : '';
    const select = el.closest?.('.ant-select');
    if (select && el.getAttribute('role') === 'combobox') {
      const items = [...select.querySelectorAll('.ant-select-selection-item, .ant-select-content-value, .ant-select-content-has-value')];
      const chosen = [...new Set(items.map((i) => clean(i.title || i.textContent)).filter(Boolean))].join(', ');
      return chosen || el.value || '';
    }
    if (el.tagName === 'SELECT') return clean(el.selectedOptions[0]?.textContent);
    return 'value' in el && el.tagName !== 'BUTTON' && el.tagName !== 'LI' ? String(el.value) : el.isContentEditable ? clean(el.innerText) : '';
  };
  const cut = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);
  const describe = (el) => {
    const role = roleOf(el) ?? el.tagName.toLowerCase();
    let line = `[${refOf(el)}] ${role} "${cut(nameOf(el), 100)}"`;
    if (['textbox', 'combobox', 'searchbox', 'spinbutton'].includes(role)) line += ` = "${cut(valueOf(el), 120)}"`;
    if (el.checked || el.getAttribute('aria-checked') === 'true') line += ' (checked)';
    if (el.getAttribute('aria-selected') === 'true') line += ' (selected)';
    if (el.getAttribute('aria-expanded') === 'true') line += ' (expanded)';
    if (disabled(el)) line += ' (disabled)';
    return line;
  };
  const cellText = (cell) => {
    const controls = [...cell.querySelectorAll('button, a[href], input, [role="button"], [role="switch"]')].filter(visible);
    const text = cut(clean(cell.innerText), 80);
    if (!controls.length) return text;
    const parts = controls.slice(0, 5).map((c) => `[${refOf(c)}] ${cut(nameOf(c) || (roleOf(c) ?? 'button'), 40)}`);
    const covered = controls.length === 1 && clean(controls[0].innerText) === clean(cell.innerText);
    return covered || !text ? parts.join(' ') : `${text} {${parts.join(' ')}}`;
  };
  const snapshot = ({ root, maxChars = 6000, maxRows = 10 } = {}) => {
    const base = root ? resolveOne(root) : document.body;
    const lines = [];
    const walk = (node) => {
      if (node.nodeType === 3) {
        const t = clean(node.textContent);
        if (t && visible(node.parentElement)) lines.push(cut(t, 200));
        return;
      }
      if (node.nodeType !== 1 || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(node.tagName) || node.id === '__pair_overlay' || node.id === '__pair_cursor') return;
      if (node.getAttribute('aria-hidden') === 'true' && !node.querySelector('input,button')) return;
      if (node.tagName === 'svg') return;
      if (!visible(node) && getComputedStyle(node).display !== 'contents') {
        if (getComputedStyle(node).display === 'none') return;
        for (const c of node.childNodes) if (c.nodeType === 1) walk(c);
        return;
      }
      if (node.classList.contains('ant-table-wrapper')) {
        const heads = [...node.querySelectorAll('thead th')].map((h) => clean(h.innerText)).filter(Boolean);
        const rows = [...node.querySelectorAll('tbody tr.ant-table-row, .ant-table-tbody-virtual .ant-table-row')].filter(visible);
        lines.push(`table: ${[...new Set(heads)].join(' | ')}`);
        rows.slice(0, maxRows).forEach((r) => lines.push('  - ' + [...r.children].map(cellText).join(' | ')));
        if (rows.length > maxRows) lines.push(`  … ${rows.length - maxRows} more rows on this page`);
        if (!rows.length) lines.push('  (no rows) ' + clean(node.querySelector('.ant-empty')?.innerText));
        const pager = node.querySelector('.ant-pagination');
        if (pager) walk(pager);
        return;
      }
      const role = roleOf(node);
      if (role === 'heading') return void lines.push(`# ${cut(clean(node.innerText), 150)}`);
      if (INTERACTIVE.has(role)) {
        lines.push(describe(node));
        if (role !== 'combobox' && node.querySelector('button, input, a[href]')) for (const c of node.children) walk(c);
        return;
      }
      if (role === 'img') return void (clean(node.alt) && lines.push(`img "${cut(clean(node.alt), 80)}"`));
      if (role === 'dialog') lines.push(`dialog "${cut(nameOf(node).slice(0, 80), 80)}":`);
      const inline = node.childElementCount > 0 && !node.querySelector('button, a[href], input, textarea, select, img, table, h1, h2, h3, h4, [role], [contenteditable], div, p, li');
      if (inline || !node.childElementCount) {
        const t = clean(node.innerText);
        if (t) lines.push(cut(t, 200));
        return;
      }
      for (const c of node.childNodes) walk(c);
    };
    walk(base);
    const out = [];
    for (const l of lines) if (l !== out[out.length - 1]) out.push(l);
    let text = out.join('\n');
    if (text.length > maxChars) text = text.slice(0, text.lastIndexOf('\n', maxChars)) + `\n… truncated, pass root to read one area`;
    return { url: location.href, title: document.title, text };
  };
  const matches = (value, wanted, exact) => {
    const a = clean(value).toLowerCase();
    const b = clean(wanted).toLowerCase();
    return exact ? a === b : a.includes(b);
  };
  const rank = (els, get, wanted) => {
    const exact = els.filter((e) => matches(get(e), wanted, true));
    return exact.length ? exact : els.filter((e) => matches(get(e), wanted, false));
  };
  const deepest = (els) => els.filter((e) => !els.some((o) => o !== e && e.contains(o)));
  function resolveAll(target) {
    const t = typeof target === 'string' ? (/^e\d+$/.test(target) ? { ref: target } : { css: target }) : target;
    if (t.ref) {
      const el = byRef.get(t.ref)?.deref();
      if (!el?.isConnected) throw new Error(`ref ${t.ref} is gone from the page, take a new snapshot`);
      return [el];
    }
    const scope = t.within ? resolveOne(t.within) : document;
    let list;
    if (t.css) list = [...scope.querySelectorAll(t.css)];
    else if (t.role) list = [...scope.querySelectorAll('*')].filter((e) => roleOf(e) === t.role);
    else if (t.label) list = rank([...scope.querySelectorAll('input, textarea, select, [contenteditable="true"]')], nameOf, t.label);
    else if (t.placeholder) {
      const own = rank([...scope.querySelectorAll('input, textarea')], (e) => e.placeholder, t.placeholder);
      list = own.length ? own : rank([...scope.querySelectorAll('.ant-select')], (e) => e.querySelector('[class*="placeholder"]')?.textContent, t.placeholder);
    } else if (t.text) list = deepest(rank([...scope.querySelectorAll('body *, *')].filter((e) => !/^(SCRIPT|STYLE|HTML|BODY|HEAD)$/.test(e.tagName)), (e) => e.innerText ?? '', t.text));
    else throw new Error('target needs one of: ref, role + name, label, placeholder, text, css');
    if (t.name) list = rank(list, nameOf, t.name);
    const shown = list.filter((e) => visible(e) || e.closest('.ant-select, .ant-checkbox-wrapper, .ant-radio-wrapper, .ant-radio-button-wrapper, .ant-upload'));
    return shown.length ? shown : list;
  }
  const pairsOf = (s) => {
    const t = clean(s).toLowerCase();
    return new Set(Array.from({ length: Math.max(t.length - 1, 0) }, (_, i) => t.slice(i, i + 2)));
  };
  const alike = (a, b) => {
    const [x, y] = [pairsOf(a), pairsOf(b)];
    return x.size && y.size ? (2 * [...x].filter((p) => y.has(p)).length) / (x.size + y.size) : 0;
  };
  function closest(target) {
    const wanted = typeof target === 'object' && (target.name ?? target.label ?? target.placeholder ?? target.text);
    if (!wanted) return '';
    const best = [...document.querySelectorAll('a[href], button, input, textarea, select, summary, [role], [contenteditable="true"]')]
      .slice(0, 3000)
      .filter((e) => INTERACTIVE.has(roleOf(e)) && visible(e))
      .map((e) => ({ e, score: Math.max(alike(nameOf(e).slice(0, 200), wanted), alike(e.placeholder ?? '', wanted)) }))
      .filter((x) => x.score > 0.35)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    return best.length ? `. Closest on the page: ${best.map(({ e }) => cut(describe(e), 100) + (e.placeholder && clean(e.placeholder) !== nameOf(e) ? ` placeholder "${cut(clean(e.placeholder), 60)}"` : '')).join(' ; ')}` : '';
  }
  function resolveOne(target) {
    const list = resolveAll(target);
    const nth = typeof target === 'object' ? target.nth : undefined;
    if (!list.length) throw new Error(`element not found${closest(target)}`);
    if (nth === undefined && list.length > 1) throw new Error(`${list.length} elements match, add nth or within: ${list.slice(0, 5).map((e) => cut(describe(e), 80)).join(' ; ')}`);
    const el = list.at(nth ?? 0);
    if (!el) throw new Error(`only ${list.length} elements match`);
    return el;
  }
  const hitBox = (el) => {
    if (visible(el) && !(el.matches('input') && el.closest('.ant-select'))) return el;
    return el.closest('.ant-select, .ant-checkbox-wrapper, .ant-radio-wrapper, .ant-radio-button-wrapper, .ant-upload') ?? el;
  };
  const point = async (target, { allowDisabled } = {}) => {
    const el = resolveOne(target);
    const box = hitBox(el);
    if (!visible(box)) throw new Error('element is hidden');
    if (!allowDisabled && disabled(el)) throw new Error('element is disabled');
    const inView = (r) => r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
    if (!inView(box.getBoundingClientRect())) box.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const a = box.getBoundingClientRect();
    await new Promise((r) => setTimeout(r, 50));
    const b = box.getBoundingClientRect();
    if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.width - b.width) > 1) throw new Error('element is moving');
    const x = (Math.max(b.left, 0) + Math.min(b.right, innerWidth)) / 2;
    const y = (Math.max(b.top, 0) + Math.min(b.bottom, innerHeight)) / 2;
    const hit = document.elementFromPoint(x, y);
    if (!hit || !(box.contains(hit) || hit.contains(box) || hit.closest('label')?.control === el)) throw new Error(`covered by ${hit ? cut(hit.outerHTML.split('>')[0] + '>', 120) : 'the viewport edge'}`);
    return { x, y, what: describe(el) };
  };
  const dropPoint = (target) => {
    const r = hitBox(resolveOne(target)).getBoundingClientRect();
    const x = (Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2;
    const y = (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight || r.bottom < 0 || r.top > innerHeight) throw new Error('the place to drop on is off screen, make the viewport taller');
    return { x, y };
  };
  const fileInput = (target) => {
    const el = resolveOne(target);
    const input = el.matches('input[type=file]') ? el : (el.querySelector('input[type=file]') ?? el.closest('label, .ant-upload')?.querySelector('input[type=file]') ?? (el.control?.type === 'file' ? el.control : null));
    if (input?.disabled) throw new Error('element is disabled');
    return input;
  };
  const focusForFill = (target) => {
    let el = resolveOne(target);
    if (!/^(INPUT|TEXTAREA)$/.test(el.tagName) && !el.isContentEditable) el = el.querySelector('input, textarea, [contenteditable="true"]') ?? el;
    if (el.readOnly) throw new Error('field is read-only');
    el.focus();
    if (el.select) el.select();
    else getSelection().selectAllChildren(el);
    return { value: 'value' in el ? el.value : el.innerText, active: document.activeElement === el };
  };
  const readValue = (target) => {
    let el = resolveOne(target);
    if (!('value' in el) && !el.isContentEditable) el = el.querySelector('input, textarea, [contenteditable="true"]') ?? el;
    return el.type === 'password' ? '[hidden]' : 'value' in el ? el.value : el.innerText;
  };
  const selectInfo = (target) => {
    const el = resolveOne(target);
    if (el.tagName === 'SELECT') return { native: true };
    const box = el.closest('.ant-select') ?? el.querySelector('.ant-select');
    if (!box) throw new Error('not a select field');
    const input = box.querySelector('input');
    return { native: false, open: box.classList.contains('ant-select-open'), searchable: !!input && !input.readOnly && getComputedStyle(input).opacity !== '0', ref: refOf(input ?? box) };
  };
  const nativeSelect = (target, value) => {
    const el = resolveOne(target);
    const o = [...el.options].find((x) => clean(x.textContent) === clean(value) || x.value === value);
    if (!o) throw new Error(`no option "${value}"`);
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, o.value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const options = () => [...document.querySelectorAll('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option, .ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-tree-node-content-wrapper, .ant-cascader-dropdown:not(.ant-select-dropdown-hidden) .ant-cascader-menu-item')].filter(visible);
  const option = (value) => {
    const all = options();
    const found = rank(all, (o) => o.title || o.innerText, value);
    const list = found.length ? found : rank(all, (o) => o.innerText, value);
    if (!list.length) return { ref: null, seen: all.slice(0, 12).map((o) => cut(clean(o.innerText), 60)) };
    return { ref: refOf(list[0]) };
  };
  const toasts = [];
  const seenToast = new WeakSet();
  let changedAt = performance.now();
  const start = () => {
    new MutationObserver(() => {
      changedAt = performance.now();
      document.querySelectorAll('.ant-message-notice, .ant-notification-notice').forEach((n) => {
        const t = clean(n.innerText);
        if (!t || seenToast.has(n)) return;
        seenToast.add(n);
        toasts.push(`${n.querySelector('.anticon')?.getAttribute('aria-label') ?? 'message'}: ${t}`);
      });
    }).observe(document, { childList: true, subtree: true, characterData: true });
  };
  start();
  const ending = (a) => {
    if (a.playState !== 'running' || !(a.timeline instanceof DocumentTimeline) || !a.effect?.target || !visible(a.effect.target) || a.effect.target.getRootNode().host?.id === '__pair_cursor') return false;
    const left = (a.effect.getComputedTiming().endTime - (a.currentTime ?? 0)) / (a.playbackRate || 1);
    return left > 0 && left < 1500;
  };
  const lasting = ({ target, to, typing }) => {
    const keep = (t) => {
      const ref = typeof t === 'string' ? /^e\d+$/.test(t) : t?.ref;
      if (ref) return targetOf(resolveOne(t));
      return t?.within && /^e\d+$/.test(t.within) ? targetOf(resolveOne(t)) : t;
    };
    const el = !typing ? null : target === undefined ? document.activeElement : resolveAll(target)[0];
    const field = el && (el.matches('input, textarea, [contenteditable="true"]') ? el : el.querySelector('input, textarea'));
    return { ...(target !== undefined && { target: keep(target) }), ...(to !== undefined && { to: keep(to) }), ...(field && isSecret(field) && { secret: true }), ...(typing && !field && { unsure: true }) };
  };
  const status = () => ({
    ready: document.readyState !== 'loading' && !!document.body && document.body.innerText.trim().length > 0,
    controls: document.querySelectorAll('button, a[href], input, textarea, select, [role="button"]').length,
    busy: [...document.querySelectorAll('.ant-spin-spinning, .ant-skeleton-active, .ant-btn-loading, [aria-busy="true"]')].some(visible),
    moving: document.getAnimations().some(ending),
    quietMs: performance.now() - changedAt
  });
  const fiberName = (t) => (typeof t === 'string' ? t : t?.displayName || t?.name || t?.render?.displayName || t?.render?.name || t?.type?.displayName || t?.type?.name || null);
  const chainOf = (el) => {
    let node = el;
    let key;
    while (node && !(key = Object.keys(node).find((k) => k.startsWith('__reactFiber$')))) node = node.parentElement;
    const chain = [];
    for (let f = node?.[key]; f && chain.length < 14; f = f._debugOwner) {
      const frames = String(f._debugStack?.stack ?? '').split('\n').map((l) => l.match(/(https?:\/\/[^\s)]+):(\d+):(\d+)/)).filter(Boolean);
      const own = frames.find((m) => !/node_modules|\/@id\/|\/@vite\//.test(m[1]));
      chain.push({ name: fiberName(f.type) ?? f.name ?? '?', frame: own ? { url: own[1], line: +own[2], column: +own[3] } : null });
    }
    return chain;
  };
  const STYLE = ['color', 'background-color', 'font-size', 'font-weight', 'line-height', 'padding', 'margin', 'border', 'border-radius', 'display', 'gap', 'width', 'height'];
  const inspectEl = (el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      ref: refOf(el),
      element: cut((el.type === 'password' ? el.outerHTML.replace(/\svalue="[^"]*"/, '') : el.outerHTML).split('>')[0] + '>', 400),
      text: cut(clean(el.innerText), 200),
      box: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
      style: Object.fromEntries(STYLE.map((k) => [k, s.getPropertyValue(k)])),
      chain: chainOf(el)
    };
  };
  let stopPick = null;
  const pick = (on) => {
    stopPick?.();
    if (!on) return;
    const box = document.createElement('div');
    box.id = '__pair_overlay';
    box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #2f6fed;background:rgba(47,111,237,.12);border-radius:3px;display:none';
    const tag = document.createElement('div');
    tag.style.cssText = 'position:absolute;left:-2px;top:100%;margin-top:4px;background:#1f2937;color:#fff;font:12px/1.4 -apple-system,sans-serif;padding:2px 6px;border-radius:4px;white-space:nowrap';
    box.append(tag);
    document.documentElement.append(box);
    let current = null;
    const move = (e) => {
      current = document.elementFromPoint(e.clientX, e.clientY);
      if (!current) return;
      const r = current.getBoundingClientRect();
      Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      const owner = chainOf(current).find((c) => /^[A-Z]/.test(c.name));
      tag.textContent = `${owner?.name ?? current.tagName.toLowerCase()} · ${Math.round(r.width)}×${Math.round(r.height)}`;
    };
    const block = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const click = (e) => {
      block(e);
      const el = document.elementFromPoint(e.clientX, e.clientY);
      stopPick();
      if (el) window.__pairPicked(JSON.stringify(inspectEl(el)));
    };
    const key = (e) => {
      if (e.key !== 'Escape') return;
      block(e);
      stopPick();
      window.__pairPicked('null');
    };
    const guarded = ['pointerdown', 'mousedown', 'pointerup', 'mouseup'];
    addEventListener('mousemove', move, true);
    guarded.forEach((n) => addEventListener(n, block, true));
    addEventListener('click', click, true);
    addEventListener('keydown', key, true);
    stopPick = () => {
      box.remove();
      removeEventListener('mousemove', move, true);
      guarded.forEach((n) => removeEventListener(n, block, true));
      removeEventListener('click', click, true);
      removeEventListener('keydown', key, true);
      stopPick = null;
    };
  };
  const CLICKABLE = ['button', 'a[href]', 'input', 'textarea', 'select', 'summary', ...[...INTERACTIVE].map((r) => `[role=${r}]`)].join();
  const wasSecret = new WeakSet();
  const isSecret = (el) => {
    if (el.type === 'password') wasSecret.add(el);
    return wasSecret.has(el) || /password|one-time-code|^cc-/.test(el.autocomplete ?? '') || /passw|passcode|otp|cvv|cvc|card.?num|api.?key|secret|token/i.test(`${el.name} ${el.id} ${el.placeholder} ${el.getAttribute('aria-label')}`);
  };
  const targetOf = (el) => {
    const role = roleOf(el);
    const name = el.isContentEditable ? clean(el.getAttribute('aria-label')) : nameOf(el);
    const css = el.id && !/\d{3,}|:|^rc_/.test(el.id) ? `#${CSS.escape(el.id)}` : null;
    const tries = [role && name && name.length < 80 && { role, name }, name && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && { label: name }, css && { css }];
    for (const t of tries.filter(Boolean)) if (only(t, el)) return t;
    const base = role && name && name.length < 80 ? { role, name } : role ? { role } : { css: el.tagName.toLowerCase() };
    const nth = resolveAll(base).indexOf(el);
    return nth >= 0 ? { ...base, nth } : { css: el.tagName.toLowerCase(), nth: [...document.querySelectorAll(el.tagName)].indexOf(el) };
  };
  const only = (t, el) => {
    const list = resolveAll(t);
    return list.length === 1 && list[0] === el;
  };
  let stopRecord = null;
  const record = (on) => {
    stopRecord?.();
    if (!on) return;
    let box = null;
    document.querySelectorAll('input[type=password]').forEach((el) => wasSecret.add(el));
    const seen = (e) => e.target.type === 'password' && wasSecret.add(e.target);
    const send = (step) => window.__pairStep(JSON.stringify(step));
    const click = (e) => {
      if (!e.isTrusted) return;
      const hit = e.composedPath()[0];
      const option = hit.closest?.('.ant-select-item-option');
      if (option && box) return send({ do: 'select', target: box, value: clean(option.title || option.innerText) });
      const select = hit.closest?.('.ant-select');
      if (select) return (box = targetOf(select.querySelector('input') ?? select));
      const label = hit.closest?.('label');
      if (label?.control && !label.control.contains(hit) && !hit.closest('button, a[href]')) return;
      const el = hit.closest?.(CLICKABLE) ?? hit;
      if (el.matches('textarea, select, [contenteditable=true]') || (el.matches('input') && TEXT_INPUT.has(el.type))) return;
      send({ do: 'click', target: targetOf(el) });
    };
    const input = (e) => {
      const el = e.composedPath()[0];
      if (!e.isTrusted || el.closest?.('.ant-select') || /^(checkbox|radio|file)$/.test(el.type)) return;
      if (el.tagName === 'SELECT') return send({ do: 'select', target: targetOf(el), value: clean(el.selectedOptions[0]?.text) });
      const value = el.isContentEditable ? el.innerText : el.value;
      send({ do: 'fill', target: targetOf(el), value: !el.isContentEditable && isSecret(el) ? '[hidden]' : value });
    };
    const key = (e) => {
      if (e.isTrusted && !e.isComposing && ['Enter', 'Escape'].includes(e.key) && !(e.key === 'Enter' && e.target.matches?.('textarea, button, a[href]')) && !e.target.closest?.('.ant-select')) send({ do: 'press', value: e.key });
    };
    addEventListener('focusin', seen, true);
    addEventListener('click', click, true);
    addEventListener('input', input, true);
    addEventListener('keydown', key, true);
    stopRecord = () => {
      removeEventListener('focusin', seen, true);
      removeEventListener('click', click, true);
      removeEventListener('input', input, true);
      removeEventListener('keydown', key, true);
      stopRecord = null;
    };
  };
  const overlay = () => ['vite-error-overlay', 'vite-plugin-checker-error-overlay'].flatMap((n) => [...document.querySelectorAll(n)]).map((o) => cut(clean([...(o.shadowRoot?.children ?? [])].filter((c) => c.tagName !== 'STYLE').map((c) => c.innerText).join(' ')), 1500)).filter(Boolean);
  let pointer = null;
  const cursor = ({ x, y, name, click = false, glide = true }) => {
    if (!pointer?.host.isConnected) {
      const host = document.createElement('div');
      host.id = '__pair_cursor';
      host.setAttribute('aria-hidden', 'true');
      host.style.cssText = 'position:fixed;inset:0;z-index:2147483646;pointer-events:none;contain:strict';
      const root = host.attachShadow({ mode: 'closed' });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`
        #at { position: absolute; left: 0; top: 0; }
        #at.glide { transition: transform .26s cubic-bezier(.3, .7, .2, 1); }
        svg { display: block; width: 26px; height: 26px; margin: -3px 0 0 -4px; filter: drop-shadow(0 2px 3px #0005); }
        b { position: absolute; left: 19px; top: 20px; padding: 2px 9px 3px; border-radius: 4px 11px 11px 11px; background: #d97757; color: #2a1613; font: 600 12px/1.4 -apple-system, sans-serif; white-space: nowrap; }
        b.left { left: auto; right: 6px; border-radius: 11px 4px 11px 11px; }
        b.up { top: auto; bottom: 26px; }
        i { position: absolute; left: -18px; top: -18px; width: 36px; height: 36px; border-radius: 50%; border: 3px solid #d97757; opacity: 0; box-sizing: border-box; }
        i.go { animation: ring .45s ease-out; }
        @keyframes ring { from { transform: scale(.2); opacity: 1; } to { transform: scale(1.3); opacity: 0; } }
        @media (prefers-reduced-motion: reduce) { #at.glide { transition: none; } i.go { animation: none; } }`);
      root.adoptedStyleSheets = [sheet];
      const at = document.createElement('div');
      at.id = 'at';
      const ring = document.createElement('i');
      const label = document.createElement('b');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 26 26');
      const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      for (const [k, v] of Object.entries({ d: 'M4 3l6.2 19 3.6-7.6 8-3z', fill: '#d97757', stroke: '#fff', 'stroke-width': '2', 'stroke-linejoin': 'round' })) arrow.setAttribute(k, v);
      svg.append(arrow);
      at.append(ring, svg, label);
      root.append(at);
      document.documentElement.append(host);
      pointer = { host, at, ring, label };
    }
    pointer.label.textContent = name;
    pointer.label.className = `${x > innerWidth - 120 ? 'left' : ''} ${y > innerHeight - 60 ? 'up' : ''}`;
    pointer.at.className = glide ? 'glide' : '';
    pointer.at.style.transform = `translate(${x}px, ${y}px)`;
    if (click) {
      pointer.ring.className = '';
      void pointer.ring.offsetWidth;
      pointer.ring.className = 'go';
    }
  };
  const hideCursor = (hidden) => {
    if (pointer) pointer.host.style.display = hidden ? 'none' : '';
  };
  const read = (target) => {
    const list = resolveAll(target).filter(visible);
    if (!list.length || (typeof target === 'object' && target.nth !== undefined)) return snapshot({ root: refOf(resolveOne(target)), maxChars: 4000, maxRows: 30 }).text;
    if (list.length === 1) return snapshot({ root: refOf(list[0]), maxChars: 4000, maxRows: 30 }).text;
    const lines = list.slice(0, 40).map((e) => (e.type === 'password' ? '[hidden]' : cut(clean(e.innerText) || valueOf(e) || nameOf(e), 200)));
    return `${list.length} elements:\n${lines.join('\n')}${list.length > 40 ? `\n… ${list.length - 40} more` : ''}`;
  };
  window.__pair = {
    read, describe, nameOf, visible, lasting,
    cursor, hideCursor,
    overlay,
    snapshot, point, dropPoint, fileInput, focusForFill, readValue, selectInfo, nativeSelect, option, status, pick, record,
    toasts: (from = 0) => ({ list: toasts.slice(from), total: toasts.length }),
    inspect: (target) => inspectEl(resolveOne(target)),
    box: (target) => { const el = resolveOne(target); el.scrollIntoView({ block: 'nearest', behavior: 'instant' }); const r = el.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; },
    exists: (target) => { try { return resolveAll(target).filter(visible).length; } catch { return 0; } },
    scroll: (target, dy) => { const el = target ? resolveOne(target) : document.scrollingElement; if (dy === undefined) el.scrollIntoView({ block: 'center', behavior: 'instant' }); else el.scrollBy(0, dy); }
  };
})();
