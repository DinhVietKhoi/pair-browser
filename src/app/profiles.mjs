import { config } from './config.mjs';
import { store } from './daily.mjs';

const COLORS = ['#d9482b', '#0f8a5f', '#2f6fed', '#b7791f', '#c2388f', '#0e8fa3', '#7a5af8', '#5f6b7a'];
export const own = store('profiles', []);
export const places = store('environments', []);

export const DEFAULT = { id: 'default', label: 'Default', partition: 'persist:user', color: null };
export const allProfiles = () => [
  DEFAULT,
  ...config.profiles.map((p, i) => ({ id: p.id, label: p.label, url: p.url, isPrivate: !!p.private, partition: `persist:${p.id}`, color: COLORS[i % COLORS.length], fixed: true })),
  ...own.get().map((p) => ({ ...p, partition: `persist:p-${p.id}` }))
];
export function saveProfile({ id, label, isPrivate, color }) {
  const name = String(label ?? '').trim().slice(0, 40);
  if (!name) return { error: 'Give the profile a name.' };
  if (allProfiles().some((p) => p.id !== id && p.label.toLowerCase() === name.toLowerCase())) return { error: `There is already a profile called ${name}.` };
  const list = own.get();
  const next = { id: id ?? `${Date.now().toString(36)}`, label: name, isPrivate: !!isPrivate, color: COLORS.includes(color) ? color : COLORS[(list.length + config.profiles.length) % COLORS.length] };
  own.set(id ? list.map((p) => (p.id === id ? next : p)) : [...list, next]);
  return { id: next.id };
}
export const dropProfile = (id) => own.set(own.get().filter((p) => p.id !== id));

export const environments = () => [...(config.environments ?? []), ...places.get()];
export function saveEnvironment({ label, url }) {
  let origin;
  try {
    origin = new URL(/^https?:\/\//.test(url) ? url : `${/^(localhost|127\.)/.test(url) ? 'http' : 'https'}://${url}`).origin;
  } catch {
    return { error: 'That is not a web address.' };
  }
  places.set([...places.get().filter((e) => e.url !== origin), { label: String(label ?? '').trim().slice(0, 40) || new URL(origin).host, url: origin }]);
  return {};
}
export const dropEnvironment = (url) => places.set(places.get().filter((e) => e.url !== url));
