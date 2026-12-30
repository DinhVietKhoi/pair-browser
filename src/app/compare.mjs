import { writeFile } from 'node:fs/promises';
import { nativeImage } from 'electron';
import { safePath } from './config.mjs';

export async function compare(before, after) {
  const [a, b] = [before, after].map((p) => nativeImage.createFromPath(safePath(p)));
  if (a.isEmpty() || b.isEmpty()) throw new Error('could not read one of the images');
  const [sa, sb] = [a.getSize(1), b.getSize(1)];
  const width = Math.min(sa.width, sb.width);
  const height = Math.min(sa.height, sb.height);
  const [pa, pb] = [a.toBitmap(), b.toBitmap()];
  const out = Buffer.alloc(width * height * 4);
  let changed = 0;
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * sa.width + x) * 4;
      const j = (y * sb.width + x) * 4;
      const o = (y * width + x) * 4;
      const diff = Math.abs(pa[i] - pb[j]) + Math.abs(pa[i + 1] - pb[j + 1]) + Math.abs(pa[i + 2] - pb[j + 2]);
      if (diff > 30) {
        changed++;
        [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
        out.set([60, 40, 230, 255], o);
      } else for (let k = 0; k < 3; k++) out[o + k] = 170 + pb[j + k] / 3;
      out[o + 3] = 255;
    }
  }
  const path = safePath(after).replace(/\.png$/i, '-diff.png');
  if (changed) await writeFile(path, nativeImage.createFromBitmap(out, { width, height }).toPNG());
  return {
    changedPercent: +((changed / (width * height)) * 100).toFixed(3),
    ...(changed && { area: { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }, diff: path }),
    ...((sa.width !== sb.width || sa.height !== sb.height) && { note: `sizes differ: ${sa.width}×${sa.height} and ${sb.width}×${sb.height}, compared the shared area only` })
  };
}

const near = (a, b) => {
  if (a === b) return true;
  const [x, y] = [a, b].map((v) => String(v).match(/^(?:[\d.]+px )?#([\da-f]{6})(.*)$/i));
  if (!x || !y || x[2] !== y[2] || a.split('#')[0] !== b.split('#')[0]) return false;
  return [0, 2, 4].reduce((n, i) => n + Math.abs(parseInt(x[1].slice(i, i + 2), 16) - parseInt(y[1].slice(i, i + 2), 16)), 0) <= 6;
};

export function compareRoles(a, b) {
  const lines = [];
  for (const [role, one] of Object.entries(a.roles)) {
    const two = b.roles[role];
    if (!two) continue;
    const off = Object.keys(one.look).filter((k) => !near(one.look[k], two.look[k])).map((k) => `${k} ${one.look[k]} → ${two.look[k]}`);
    if (off.length) lines.push({ n: off.length + 1, text: `${role} (${one.count} and ${two.count}, such as "${two.name}"): ${off.join('; ')}` });
  }
  const gaps = Object.keys(a.spacing).filter((k) => b.spacing[k] !== undefined && Math.abs(a.spacing[k] - b.spacing[k]) > 1).map((k) => `${k} ${a.spacing[k]}px → ${b.spacing[k]}px`);
  if (gaps.length) lines.push({ n: gaps.length + 1, text: `spacing: ${gaps.join('; ')}` });
  const only = (x, y) => Object.keys(x.roles).filter((r) => !y.roles[r]).map((r) => `${r} ×${x.roles[r].count}`);
  const out = lines.sort((x, y) => y.n - x.n).map((l) => l.text);
  const [first, second] = [only(a, b), only(b, a)];
  if (first.length) out.push(`only on the first page: ${first.join(', ')}`);
  if (second.length) out.push(`only on the second page: ${second.join(', ')}`);
  return { same: Object.keys(a.roles).filter((r) => b.roles[r]).length - lines.filter((l) => !l.text.startsWith('spacing')).length, lines: out };
}
