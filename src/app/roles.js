(() => {
  const lib = window.__pair;
  const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  const colour = (value) => {
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = '#000';
    pen.fillStyle = value;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return a < 8 ? 'none' : `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}${a < 250 ? ` ${Math.round((a / 255) * 100)}%` : ''}`;
  };
  const shell = (el) => {
    for (let n = el, i = 0; n && i < 4; n = n.parentElement, i++) if (parseFloat(getComputedStyle(n).borderTopWidth) > 0) return n;
    return el;
  };
  const px = (v) => Math.round(parseFloat(v) * 10) / 10 || 0;
  const TAG = /(^|[-_\s])(tag|badge|chip|pill)([-_\s]|$)/i;
  const all = [...document.querySelectorAll('body *')].filter((e) => !e.closest('svg, #__pair_cursor, #__pair_overlay') && lib.visible(e));
  const groups = new Map();
  const put = (role, el, box = el) => {
    const s = getComputedStyle(el);
    const o = getComputedStyle(box);
    const r = box.getBoundingClientRect();
    if (!groups.has(role)) groups.set(role, []);
    groups.get(role).push({
      name: lib.nameOf(el).slice(0, 40), r,
      look: {
        font: `${px(s.fontSize)}px`, weight: s.fontWeight, family: s.fontFamily.split(',')[0].replace(/["']/g, ''), colour: colour(s.color), background: colour(o.backgroundColor),
        height: `${Math.round(r.height)}px`, padding: `${px(o.paddingTop)}/${px(o.paddingLeft)}px`, radius: `${px(o.borderTopLeftRadius)}px`,
        border: px(o.borderTopWidth) ? `${px(o.borderTopWidth)}px ${colour(o.borderTopColor)}` : 'none'
      }
    });
  };
  for (const el of all) {
    const role = el.getAttribute('role');
    const level = el.tagName.match(/^H([1-6])$/)?.[1] ?? (role === 'heading' && (el.getAttribute('aria-level') ?? '2'));
    if (level) put(`heading ${level}`, el);
    else if (role === 'tab') put('tab', el);
    else if (el.matches('button, [role=button], input[type=submit], input[type=button]')) {
      const filled = colour(getComputedStyle(el).backgroundColor);
      put(!el.innerText?.trim() && !el.value ? 'icon button' : filled !== 'none' && filled !== '#ffffff' && !el.matches(':disabled') ? 'filled button' : el.matches(':disabled') ? 'disabled button' : 'plain button', el);
    } else if (el.matches('textarea')) put('text area', el, shell(el));
    else if (el.matches('select, [role=combobox]')) put('select', el, shell(el));
    else if (el.matches('input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=hidden])')) put('field', el, shell(el));
    else if (el.matches('th, [role=columnheader]')) put('table header', el);
    else if (el.matches('td, [role=cell], [role=gridcell]')) el.innerText?.trim() && put('table cell', el);
    else if (el.matches('label')) put('label', el);
    else if (typeof el.className === 'string' && TAG.test(el.className) && el.innerText?.trim() && el.innerText.length < 40 && ![...el.querySelectorAll('*')].some((c) => typeof c.className === 'string' && TAG.test(c.className))) put('tag', el);
    else if (el.matches('a[href]') && el.innerText?.trim()) put('link', el);
  }
  const common = (list) => {
    const n = new Map();
    for (const v of list) n.set(v, (n.get(v) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  const roles = Object.fromEntries([...groups].map(([role, list]) => [role, { count: list.length, name: list[0].name, look: Object.fromEntries(Object.keys(list[0].look).map((k) => [k, common(list.map((x) => x.look[k]))])) }]));
  const boxes = (re) => [...groups].filter(([role]) => re.test(role)).flatMap(([, l]) => l.map((x) => x.r));
  const below = (list) => {
    const sorted = [...list].sort((a, b) => a.top - b.top);
    return common(sorted.slice(1).map((r, i) => (Math.abs(r.left - sorted[i].left) < 2 ? Math.round(r.top - sorted[i].bottom) : -1)).filter((g) => g > 0 && g < 200));
  };
  const beside = (list) => {
    const sorted = [...list].sort((a, b) => a.top - b.top || a.left - b.left);
    return common(sorted.slice(1).map((r, i) => (Math.abs(r.top - sorted[i].top) < 4 ? Math.round(r.left - sorted[i].right) : -1)).filter((g) => g >= 0 && g < 100));
  };
  const title = boxes(/^heading/)[0];
  const next = title && boxes(/button|field|select|table|tab|text area/).filter((r) => r.top >= title.bottom - 1).sort((a, b) => a.top - b.top)[0];
  const spacing = {
    'page title from the left': title && Math.round(title.left + scrollX), 'page title from the top': title && Math.round(title.top + scrollY),
    'title to content': title && next && Math.round(next.top - title.bottom), 'between fields': below(boxes(/^(field|select|text area)$/)), 'between buttons': beside(boxes(/button$/)),
    'table row height': common(boxes(/^table cell$/).map((r) => Math.round(r.height)))
  };
  return { roles, spacing: Object.fromEntries(Object.entries(spacing).filter(([, v]) => v !== undefined && v !== null && v !== false)), width: innerWidth };
})()
