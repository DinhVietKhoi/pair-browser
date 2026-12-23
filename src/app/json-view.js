(() => {
  const pre = document.querySelector('pre');
  if (!/json/.test(document.contentType) || !pre || pre.textContent.length > 5_000_000) return;
  let data;
  try {
    data = JSON.parse(pre.textContent);
  } catch {
    return;
  }
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const row = (name, v, depth) => {
    const label = name === null ? [] : [el('b', '', name), ': '];
    if (v === null || typeof v !== 'object') {
      const d = el('div');
      const link = typeof v === 'string' && /^https?:\/\/\S+$/.test(v);
      const value = el(link ? 'a' : 'span', v === null ? 'null' : typeof v, JSON.stringify(v));
      if (link) value.href = v;
      d.append(...label, value);
      return d;
    }
    const keys = Object.keys(v);
    const d = el('details');
    const s = el('summary');
    s.append(...label, el('i', '', Array.isArray(v) ? `[${keys.length}]` : `{${keys.length}}`));
    d.append(s);
    const grow = (from) => {
      for (const k of keys.slice(from, from + 200)) d.append(row(k, v[k], depth + 1));
      if (from + 200 >= keys.length) return;
      const more = el('button', '', `Show ${Math.min(200, keys.length - from - 200)} more`);
      more.onclick = () => {
        more.remove();
        grow(from + 200);
      };
      d.append(more);
    };
    d.addEventListener('toggle', () => d.open && d.children.length === 1 && grow(0));
    if (depth < 2) {
      d.open = true;
      grow(0);
    }
    return d;
  };
  const css = new CSSStyleSheet();
  css.replaceSync(`:root{color-scheme:light dark}body{font:13px/1.65 ui-monospace,Menlo,Consolas,monospace;margin:16px}details>*:not(summary),div div{margin-left:20px}summary{cursor:pointer}b{color:light-dark(#5b3df5,#9d86ff);font-weight:500}i{color:light-dark(#625c7c,#a49dbf);font-style:normal}.string{color:light-dark(#0f7a4b,#4fd394)}.number{color:light-dark(#b84e2e,#ec8d6d)}.boolean,.null{color:light-dark(#c4203b,#ff7d8f)}span,a{overflow-wrap:anywhere}button{margin:4px 20px}`);
  document.adoptedStyleSheets = [css];
  const raw = el('button', '', 'Raw');
  const tree = row(null, data, 0);
  pre.hidden = true;
  raw.style.margin = '0 0 10px';
  raw.onclick = () => {
    pre.hidden = !pre.hidden;
    tree.hidden = !tree.hidden;
    raw.textContent = tree.hidden ? 'Tree' : 'Raw';
  };
  document.body.prepend(raw, tree);
})();
