(() => {
  const open = document.getElementById('__pair_reader');
  if (open) {
    open.remove();
    document.documentElement.style.overflow = '';
    return 'closed';
  }
  const size = (el) => [...el.querySelectorAll('p, li, blockquote, pre')].reduce((n, p) => n + (p.closest('nav, aside, footer, form') ? 0 : p.textContent.trim().length), 0);
  const direct = (el) => [...el.children].reduce((n, c) => n + (c.matches('p, blockquote, pre, ul, ol') ? c.textContent.trim().length : 0), 0);
  const named = [...document.querySelectorAll('article, [role=main], main, [itemprop=articleBody]')].sort((a, b) => size(b) - size(a))[0];
  const dense = [...document.querySelectorAll('div, section, article, main, td')].sort((a, b) => direct(b) - direct(a))[0];
  const source = named && size(named) > 600 ? named : dense;
  if (!source || size(source) < 400) return 'none';
  const KEEP = new Set('P H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE CODE A IMG FIGURE FIGCAPTION EM STRONG B I BR HR TABLE THEAD TBODY TR TH TD SUP SUB'.split(' '));
  const SKIP = 'script, style, noscript, template, nav, aside, footer, form, button, input, select, textarea, iframe, svg, dialog, [hidden], [aria-hidden=true]';
  const copy = (from, to) => {
    for (const n of from.childNodes) {
      if (n.nodeType === 3) to.append(n.data);
      if (n.nodeType !== 1 || n.matches(SKIP) || getComputedStyle(n).display === 'none') continue;
      if (!KEEP.has(n.tagName)) {
        copy(n, to);
        continue;
      }
      const e = document.createElement(n.tagName);
      if (n.tagName === 'A' && /^https?:/.test(n.href)) e.href = n.href;
      if (n.tagName === 'IMG') {
        const src = n.currentSrc || n.src;
        if (!/^(https?|data):/.test(src) || n.width < 80) continue;
        e.src = src;
        e.alt = n.alt;
      }
      copy(n, e);
      to.append(e);
    }
  };
  const host = document.createElement('div');
  host.id = '__pair_reader';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483646;color-scheme:light dark';
  const root = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`:host{display:block}main{height:100%;overflow:auto;background:light-dark(#fbf7f0,#1b1722);color:light-dark(#2b2320,#e9e3f3);font:19px/1.7 ui-serif,'Noto Serif','Times New Roman',serif}article{max-width:42em;margin:0 auto;padding:56px 24px 120px;overflow-wrap:anywhere}h1{font-size:1.8em;line-height:1.25;margin:0 0 .3em}h2,h3,h4{line-height:1.35;margin:1.6em 0 .4em}img{max-width:100%;height:auto;border-radius:8px}a{color:light-dark(#5b3df5,#b3a2ff)}pre{overflow:auto;padding:14px;border-radius:8px;background:light-dark(#0000000d,#ffffff12);font:14px/1.6 ui-monospace,Menlo,Consolas,monospace}blockquote{margin:1em 0;padding:.2em 1.2em;background:light-dark(#0000000a,#ffffff0d);border-radius:8px}small{color:light-dark(#6b5f58,#a99fbd);font:14px system-ui}table{border-collapse:collapse;display:block;overflow:auto}td,th{border:1px solid #8885;padding:4px 10px}`);
  root.adoptedStyleSheets = [sheet];
  const main = document.createElement('main');
  main.tabIndex = -1;
  const article = document.createElement('article');
  const title = document.createElement('h1');
  title.textContent = document.querySelector('h1')?.textContent.trim() || document.title;
  const info = document.createElement('small');
  copy(source, article);
  for (const h of article.querySelectorAll('h1')) if (h.textContent.trim() === title.textContent) h.remove();
  info.textContent = `${location.host}, about ${Math.max(1, Math.round(article.textContent.split(/\s+/).length / 220))} min`;
  article.prepend(title, info);
  main.append(article);
  root.append(main);
  document.documentElement.append(host);
  document.documentElement.style.overflow = 'hidden';
  main.focus();
  return 'open';
})();
