export const STRIP = 40;

const holds = (box, p) => p.x >= box.x && p.x < box.x + box.width && p.y >= box.y && p.y < box.y + box.height;
const between = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));
const nearest = (point, areas) => {
  const off = (a) => Math.hypot(point.x - between(point.x, a.x, a.x + a.width), point.y - between(point.y, a.y, a.y + a.height));
  return areas.reduce((best, a) => (off(a) < off(best) ? a : best));
};

export function targetAt(point, windows) {
  const top = windows.filter((w) => !w.minimized && holds(w.bounds, point)).sort((a, b) => b.used - a.used)[0];
  return top && point.y < top.content.y + STRIP ? top : null;
}

export function fitBounds(bounds, areas) {
  const reachable = areas.some((a) => bounds.x + bounds.width > a.x + 100 && bounds.x < a.x + a.width - 100 && bounds.y >= a.y - 10 && bounds.y < a.y + a.height - STRIP);
  if (reachable) return bounds;
  const area = nearest(bounds, areas);
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return { x: between(bounds.x, area.x, area.x + area.width - width), y: between(bounds.y, area.y, area.y + area.height - height), width, height };
}

export function placeAt(point, grab, size, areas) {
  const area = nearest(point, areas);
  const width = Math.min(size.width, area.width);
  const height = Math.min(size.height, area.height);
  return { x: Math.round(point.x - grab.x), y: Math.round(between(point.y - grab.y, area.y, area.y + area.height - STRIP)), width, height };
}
