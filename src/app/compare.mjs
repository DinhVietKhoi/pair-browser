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
