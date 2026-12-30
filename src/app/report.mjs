import '../ui/lang.js';
import { readFile, writeFile } from 'node:fs/promises';
import { nativeImage } from 'electron';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
async function image(path, width) {
  const data = await readFile(path).catch(() => null);
  if (!data) return '';
  const full = nativeImage.createFromBuffer(data);
  if (full.isEmpty()) return '';
  const small = full.getSize().width > width ? full.resize({ width, quality: 'best' }) : full;
  return `data:image/jpeg;base64,${small.toJPEG(82).toString('base64')}`;
}

const CSS = `:root{color-scheme:light dark;--bg:#fff;--soft:#f4f4f6;--ink:#1b1b21;--dim:#5a5a66;--line:#d9d9e0;--good:#0f6b3f;--bad:#b3261e}
@media(prefers-color-scheme:dark){:root{--bg:#17171c;--soft:#222229;--ink:#ececf1;--dim:#a9a9b6;--line:#3a3a45;--good:#6fd3a0;--bad:#ff9a92}}
*{box-sizing:border-box}body{margin:0;padding:28px clamp(16px,4vw,56px);background:var(--bg);color:var(--ink);font:15px/1.6 system-ui,sans-serif}
h1{font-size:26px;line-height:1.25;margin:0 0 4px}h2{font-size:18px;margin:0;overflow-wrap:anywhere}.dim{color:var(--dim)}.sum{display:flex;flex-wrap:wrap;gap:10px 28px;margin:18px 0 26px;font-size:18px;font-weight:600}
.good{color:var(--good)}.bad{color:var(--bad)}nav{margin-bottom:28px;border:1px solid var(--line);border-radius:10px;overflow:hidden}nav a{display:flex;gap:14px;padding:9px 14px;color:inherit;text-decoration:none}nav a+a{border-top:1px solid var(--line)}nav a:hover{background:var(--soft)}nav b{flex:0 0 64px}
section{padding:22px 0;border-top:1px solid var(--line)}header{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline}ol{padding-left:22px;margin:12px 0}li{margin:0 0 12px;overflow-wrap:anywhere}li img{display:block;margin-top:8px}
img{max-width:100%;border:1px solid var(--line);border-radius:8px}.shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:16px;align-items:start}figure{margin:0}figure img{max-height:560px}figcaption{color:var(--dim);font-size:13px}`;

export async function writeReport(path, { title, results }) {
  const passed = results.filter((r) => r.ok).length;
  const word = (r) => `<b class="${r.ok ? 'good' : 'bad'}">${r.ok ? L('Passed') : L('Did not pass')}</b>`;
  const sections = await Promise.all(
    results.map(async (r, i) => {
      const items = await Promise.all(r.items.map(async (x) => {
        const src = x.shot && (await image(x.shot, 1000));
        return `<li>${x.kind ? `<b>${esc(L(x.kind))}</b>` : ''}${esc(x.text)}${src ? `<img alt="${esc(L('Where the problem is'))}" src="${src}">` : ''}</li>`;
      }));
      const shots = await Promise.all(r.pictures.slice(0, 8).map(async (p) => {
        const src = await image(p.path, 900);
        return src && `<figure><img alt="${esc(p.label)}" src="${src}"><figcaption>${esc(p.label)}</figcaption></figure>`;
      }));
      return `<section id="r${i}"><header><h2>${esc(r.name)}</h2>${word(r)}</header><div class="dim">${esc(r.about)}</div>${items.length ? `<ol>${items.join('')}</ol>` : ''}<div class="shots">${shots.join('')}</div></section>`;
    })
  );
  const html = `<!doctype html><html lang="${globalThis.pairLang === 'vi' ? 'vi' : 'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><style>${CSS}</style><h1>${esc(title)}</h1><div class="dim">${esc(new Date().toLocaleString(globalThis.pairLang === 'vi' ? 'vi-VN' : 'en-GB'))}</div><div class="sum"><span class="good">${passed} ${L('Passed').toLowerCase()}</span><span class="${results.length - passed ? 'bad' : 'dim'}">${results.length - passed} ${L('Did not pass').toLowerCase()}</span></div><nav>${results.map((r, i) => `<a href="#r${i}">${word(r)}<span>${esc(r.name)}</span></a>`).join('')}</nav>${sections.join('')}</html>`;
  await writeFile(path, html);
  return { path, passed, failed: results.length - passed };
}
