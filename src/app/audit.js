(() => {
  const lib = window.__pair;
  const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  const known = new Map();
  const rgba = (value) => {
    if (!known.has(value)) {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = '#000';
      pen.fillStyle = value;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      known.set(value, [r, g, b, a / 255]);
    }
    return known.get(value);
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
  const light = (c) => {
    const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const canvas = () => {
    const root = getComputedStyle(document.documentElement);
    const scheme = root.colorScheme === 'normal' ? (document.querySelector('meta[name="color-scheme"]')?.content ?? '') : root.colorScheme;
    const base = /dark/.test(scheme) && (!/light/.test(scheme) || matchMedia('(prefers-color-scheme: dark)').matches) ? [18, 18, 18] : [255, 255, 255];
    return rgba(root.backgroundColor)[3] ? base : over(rgba(getComputedStyle(document.body).backgroundColor), base);
  };
  const parentOf = (el) => el.assignedSlot ?? el.parentElement ?? el.getRootNode().host ?? null;
  const coloursOf = (el) => {
    const layers = [];
    let shown = 1;
    for (let n = el; n; n = parentOf(n)) {
      const s = getComputedStyle(n);
      if (s.backgroundImage !== 'none' || s.mixBlendMode !== 'normal' || s.filter !== 'none' || s.backdropFilter !== 'none') return null;
      shown *= Number(s.opacity);
      const c = rgba(s.backgroundColor);
      if (c[3]) layers.push(c);
      if (c[3] === 1) break;
      if (s.position === 'absolute' || s.position === 'fixed') return null;
    }
    const back = layers.reverse().reduce((under, top) => over(top, under), canvas());
    const text = rgba(getComputedStyle(el).color);
    return { back, text: over([...text.slice(0, 3), text[3] * shown], back) };
  };
  const inView = (r) => r.width > 0 && r.height > 0;
  const off = (el) => el.closest('[disabled], [aria-disabled="true"], [inert], [aria-hidden="true"], .ant-select-disabled');
  const line = (el) => lib.describe(el);
  const capped = (list, n = 12) => (list.length > n ? [...list.slice(0, n), `… ${list.length - n} more`] : list);

  const ground = () => {
    const seen = new Map();
    for (const x of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const y of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const el = document.elementFromPoint(innerWidth * x, innerHeight * y);
      const c = el && coloursOf(el);
      if (c) seen.set(hex(c.back), (seen.get(hex(c.back)) ?? 0) + 1);
    }
    return [...seen].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'unknown';
  };
  const scan = () => {
    const all = [...document.querySelectorAll('body *')].filter((e) => !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(e.tagName) && !e.closest('svg') && !e.id.startsWith('__pair') && lib.visible(e));
    const pale = new Map();
    let unsure = 0;
    const cut = [];
    for (const el of all) {
      const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
      if (!text) continue;
      const s = getComputedStyle(el);
      if (s.textOverflow === 'ellipsis' && s.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1 && !el.closest('[title]:not([title=""]), [aria-label]')) cut.push({ el, text: `${line(el)} shows ${el.clientWidth} of ${el.scrollWidth} px` });
      if (off(el)) continue;
      const c = coloursOf(el);
      if (!c) {
        unsure++;
        continue;
      }
      const size = parseFloat(s.fontSize);
      const need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
      const got = ratio(c.text, c.back);
      if (got >= need - 0.005) continue;
      const key = `${hex(c.text)} on ${hex(c.back)}`;
      const seen = pale.get(key) ?? { el, ratio: Math.floor(got * 100) / 100, needs: need, colours: key, count: 0, example: line(el) };
      seen.count++;
      pale.set(key, seen);
    }
    const controls = all.filter((e) => e.matches('a[href], button, input, textarea, select, [role="button"], [role="link"], [role="tab"], [role="switch"], [role="checkbox"], [role="menuitem"], [role="combobox"]') && !off(e));
    const root = document.documentElement;
    const wide = root.scrollWidth - root.clientWidth;
    const held = (el) => {
      for (let n = parentOf(el); n && n !== document.body; n = parentOf(n)) if (getComputedStyle(n).overflowX !== 'visible') return true;
      return false;
    };
    const past = wide > 1 ? all.filter((e) => e.getBoundingClientRect().right > root.clientWidth + 1 && !held(e)) : [];
    return {
      all, cut, unsure, wide,
      pale: [...pale.values()].sort((a, b) => a.ratio - b.ratio),
      nameless: controls.filter((e) => !lib.nameOf(e) && !controls.some((c) => c !== e && e.contains(c))),
      past: past.filter((e) => ![...e.children].some((c) => past.includes(c)))
    };
  };
  const tagOf = (e) => e.outerHTML.split('>')[0].slice(0, 160) + '>';
  const run = () => {
    const { pale, nameless, cut, wide, past, unsure } = scan();
    return {
      low_contrast: capped(pale.map(({ el: _el, ...p }) => p)),
      no_name: capped(nameless.map(tagOf)),
      cut_text: capped(cut.map((c) => c.text)),
      ...(wide > 1 && { sideways_scroll: { px: wide, caused_by: capped(past.map(line), 5) } }),
      background: ground(),
      ...(unsure && { text_not_judged: unsure })
    };
  };

  const plain = (el) => (lib.nameOf(el) ? line(el).replace(/^\[e\d+\] /, '') : tagOf(el));
  const refOf = (el) => line(el).match(/^\[(e\d+)\]/)[1];
  const clippedIn = (all) => {
    const styles = new Map();
    const styleOf = (n) => styles.get(n) ?? (styles.set(n, getComputedStyle(n)), styles.get(n));
    const out = [];
    const range = document.createRange();
    for (const el of all) {
      const texts = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
      if (!texts.length || el.closest('[aria-hidden="true"], select, textarea')) continue;
      range.setStart(texts[0], 0);
      range.setEnd(texts.at(-1), texts.at(-1).length);
      const r = range.getBoundingClientRect();
      if (!inView(r)) continue;
      const slack = parseFloat(styleOf(el).fontSize) * 0.3;
      let [x, y] = [0, 0];
      for (let n = el; n && n !== document.body; n = parentOf(n)) {
        const s = styleOf(n);
        const b = n.getBoundingClientRect();
        if (n.matches('button, [role="button"], .ant-tag, th, td') && (r.right > b.right + 2 || r.left < b.left - 2) && s.overflowX === 'visible') x = Math.round(Math.max(r.right - b.right, b.left - r.left));
        if (/auto|scroll/.test(s.overflowX + s.overflowY)) break;
        const hidesX = /hidden|clip/.test(s.overflowX);
        const hidesY = /hidden|clip/.test(s.overflowY);
        if ((hidesX || hidesY) && b.width > 3 && b.height > 3) {
          if (s.textOverflow === 'ellipsis' || (s.webkitLineClamp && s.webkitLineClamp !== 'none')) break;
          const seen = r.left < b.right - 2 && r.right > b.left + 2 && r.top < b.bottom - 2 && r.bottom > b.top + 2;
          if (!seen) break;
          if (hidesX && (r.right > b.right + 2 || r.left < b.left - 2)) x = Math.round(Math.max(r.right - b.right, b.left - r.left));
          if (hidesY && (r.bottom > b.bottom + slack || r.top < b.top - slack)) y = Math.round(Math.max(r.bottom - b.bottom, b.top - r.top));
        }
        if (x || y || s.position === 'fixed') break;
      }
      if (x || y) out.push({ kind: 'clipped', ref: refOf(el), text: `${plain(el)} loses ${x ? `${x}px at the side` : `${y}px in height`}`, key: `${el.tagName} ${el.className} ${x ? 'x' : 'y'}` });
    }
    return out;
  };
  const crooked = () => {
    const out = [];
    const tables = [...document.querySelectorAll('.ant-table-wrapper, table, [role="table"], [role="grid"]')].filter((t) => lib.visible(t) && !t.parentElement.closest('.ant-table-wrapper, table'));
    const align = (c) => ({ start: 'left', '-webkit-center': 'center', '-webkit-auto': 'left', end: 'right', justify: 'left' })[getComputedStyle(c).textAlign] ?? getComputedStyle(c).textAlign;
    for (const t of tables) {
      const rows = [...t.querySelectorAll('tr, [role="row"]')].filter((r) => lib.visible(r) && r.closest('table, [role="table"], [role="grid"]')).map((r) => [...r.children].filter((c) => c.getBoundingClientRect().width > 1));
      const sizes = rows.map((r) => r.length).sort((a, b) => a - b);
      const n = sizes[Math.floor(sizes.length / 2)];
      const like = rows.filter((r) => r.length === n && r.every((c) => (c.colSpan ?? 1) === 1 && (c.rowSpan ?? 1) === 1));
      if (n < 2 || like.length < 2) continue;
      const head = like.find((r) => r.every((c) => c.matches('th, [role="columnheader"]')));
      const body = like.filter((r) => r !== head && !r.every((c) => c.matches('th, [role="columnheader"]')));
      if (!body.length) continue;
      const title = (i) => lib.nameOf(head?.[i] ?? body[0][i]).slice(0, 40) || `column ${i + 1}`;
      for (let i = 0; i < n; i++) {
        const lefts = body.map((r) => Math.round(r[i].getBoundingClientRect().left));
        const usual = [...lefts].sort((a, b) => lefts.filter((x) => x === b).length - lefts.filter((x) => x === a).length)[0];
        const off = body.findIndex((r) => Math.abs(r[i].getBoundingClientRect().left - usual) > 2);
        const top = head && head[i].getBoundingClientRect().left - usual;
        if (off >= 0) out.push({ kind: 'misaligned', ref: refOf(body[off][i]), text: `"${title(i)}": row ${off + 1} is ${Math.abs(Math.round(body[off][i].getBoundingClientRect().left - usual))}px off the other rows`, key: `rows ${title(i)}` });
        else if (head && Math.abs(top) > 2) out.push({ kind: 'misaligned', ref: refOf(head[i]), text: `"${title(i)}": the heading is ${Math.abs(Math.round(top))}px off its column`, key: `head ${title(i)}` });
        else if (head && lib.nameOf(head[i]) && body[0][i].innerText.trim()) {
          const [a, b] = [align(head[i]), align(body[0][i])];
          if (a !== b) out.push({ kind: 'misaligned', ref: refOf(head[i]), text: `"${title(i)}": the heading is aligned ${a}, its cells ${b}`, key: `align ${a} ${b}` });
          continue;
        }
        if (out.length && out.at(-1).key.endsWith(title(i))) break;
      }
    }
    return out;
  };
  const find = () => {
    const { all, pale, nameless, cut, wide, past } = scan();
    const issues = [];
    if (wide > 1) issues.push({ kind: 'sideways', ref: past[0] && refOf(past[0]), text: `${wide}px wider than the screen${past.length ? `, caused by ${past.slice(0, 3).map(plain).join(' and ')}` : ''}`, key: past[0] ? `${past[0].tagName} ${past[0].id} ${past[0].className}` : 'page' });
    issues.push(...clippedIn(all), ...crooked());
    for (const p of pale) issues.push({ kind: 'contrast', ref: refOf(p.el), count: p.count, text: `${p.colours} is ${p.ratio}, needs ${p.needs}, such as ${plain(p.el)}`, key: `${p.el.tagName} ${p.colours.replace(/\d/g, (d) => 'ghijklmnop'[d])}` });
    for (const e of document.images) if (e.complete && !e.naturalWidth && (e.currentSrc || e.getAttribute('src')) && lib.visible(e)) issues.push({ kind: 'picture', ref: refOf(e), text: (e.currentSrc || e.src).slice(0, 160) });
    for (const c of cut) issues.push({ kind: 'cut', ref: refOf(c.el), text: c.text.replace(/^\[e\d+\] /, ''), key: `${c.el.tagName} ${c.el.className}` });
    for (const e of nameless) issues.push({ kind: 'nameless', ref: refOf(e), text: tagOf(e) });
    const groups = new Map();
    for (const i of issues) {
      const id = `${i.kind}|${i.key ?? i.text}`;
      const g = groups.get(id);
      if (g) g.count += i.count ?? 1;
      else groups.set(id, { ...i, count: i.count ?? 1 });
    }
    const words = document.body.innerText.trim();
    const bare = !words && !document.querySelector('img, svg, canvas, video, iframe, input, button');
    return { issues: [...groups.values()].slice(0, 60), background: ground(), blank: bare ? 'the page shows nothing' : null };
  };
  const loadingSign = () => all('[aria-busy="true"], [role="progressbar"], progress, .ant-spin-spinning, .ant-skeleton, [class*="skeleton" i], [class*="spinner" i], [class*="loading" i], [class*="loader" i], [class*="shimmer" i], [class*="animate-pulse"], [class*="animate-spin"]') || /loading|please wait|đang tải/i.test(document.body.innerText);
  const all = (css) => [...document.querySelectorAll(css)].some(lib.visible);
  const tellsFailure = () => all('[role="alert"], .ant-result, .ant-alert, .ant-message-notice, .ant-notification-notice') || lib.toasts().total > 0 || /error|fail|wrong|try again|could ?n.t|unable|unavailable|lỗi|thử lại|không (thể|tải|lấy)|thất bại|sự cố/i.test(document.body.innerText);

  const native = (el) => el.matches('input[type=checkbox], input[type=radio], input[type=file], input[type=range]');
  const looks = (el) => {
    const parts = [];
    const beside = native(el) && el.parentElement ? [...el.parentElement.children].filter((c) => c !== el) : [];
    const up = [];
    for (let n = el; n && n !== document.body && up.length < 4; n = parentOf(n)) up.push(n);
    for (const [i, n] of [...up, ...beside].entries()) {
      const s = getComputedStyle(n);
      const ring = s.outlineStyle === 'none' || !parseFloat(s.outlineWidth) || !rgba(s.outlineColor)[3] ? '' : `${s.outlineWidth} ${s.outlineColor}`;
      parts.push([ring, s.boxShadow, s.borderColor, s.backgroundColor, s.textDecorationLine, s.opacity, i ? '' : s.color].join('|'));
    }
    return parts.join('\n');
  };
  const shown = (el) => {
    let o = 1;
    for (let n = native(el) && el.parentElement ? el.parentElement : el; n; n = parentOf(n)) o *= Number(getComputedStyle(n).opacity);
    return o > 0.1 && inView(el.getBoundingClientRect());
  };
  let last = null;
  const deep = () => {
    let e = document.activeElement;
    while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
    return e === document.body || e === document.documentElement ? null : e;
  };
  const order = [];
  const focus = () => {
    const missing = [];
    if (last?.el.isConnected && !last.el.contains(deep()) && last.look === looks(last.el)) missing.push(last.name);
    const el = deep();
    if (!el || order.includes(el)) {
      last = null;
      return { end: !!el || order.length > 0, missing };
    }
    order.push(el);
    last = { el, look: looks(el), name: line(el) };
    return { missing, ...(!shown(el) && el.tagName !== 'IFRAME' && { unseen: last.name }) };
  };
  return { run, find, focus, loadingSign, tellsFailure };
})()
