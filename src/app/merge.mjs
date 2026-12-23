const text = (v) => JSON.stringify(v ?? null);
const newer = (a, b) => a.t > b.t || (a.t === b.t && text(a) > text(b));

export function merge({ local, meta = {}, others = [], now, first = false }) {
  const next = new Map(Object.entries(meta));
  const mine = new Map(Object.entries(local));
  const live = [...next].filter(([, e]) => !e.gone);
  const lost = live.filter(([k]) => !mine.has(k));
  const wiped = !mine.size && lost.length >= 5;
  for (const [key, v] of mine) {
    const old = next.get(key);
    if (!old || old.gone || text(old.v) !== text(v)) next.set(key, { v, t: first ? 1 : Math.max(now, (old?.t ?? 0) + 1) });
  }
  if (!wiped) for (const [key, old] of lost) next.set(key, { gone: true, t: Math.max(now, old.t + 1) });
  for (const other of others)
    for (const [key, e] of Object.entries(other)) {
      const cur = next.get(key);
      if (first && e.gone && cur && !cur.gone) next.set(key, { ...cur, t: Math.max(now, e.t + 1, cur.t) });
      else if (!cur || newer(e, cur)) next.set(key, e);
    }
  return { meta: Object.fromEntries(next), values: Object.fromEntries([...next].filter(([, e]) => !e.gone).map(([k, e]) => [k, e.v])) };
}
