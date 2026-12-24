import '../ui/lang.js';
import { config } from './config.mjs';
import { store } from './daily.mjs';

export const COLORS = ['#d9482b', '#0f8a5f', '#2f6fed', '#b7791f', '#c2388f', '#0e8fa3', '#7a5af8', '#5f6b7a'];
export const own = store('profiles', []);
export const places = store('environments', []);

const prefs = store('profile-prefs', { start: 'default', looks: {} });

const looked = (p) => ({ ...p, ...prefs.get().looks[p.id] });
export const allProfiles = () => [
  looked({ id: 'default', label: 'Default', partition: 'persist:user', color: null }),
  ...config.profiles.map((p, i) => looked({ id: p.id, label: p.label, url: p.url, isPrivate: !!p.private, partition: `persist:${p.id}`, color: COLORS[i % COLORS.length], fixed: true })),
  ...own.get().map((p) => ({ ...p, partition: `persist:p-${p.id}` }))
];
export const profileOf = (partition) => allProfiles().find((p) => p.partition === partition);
export const startProfile = () => allProfiles().find((p) => p.id === prefs.get().start) ?? allProfiles()[0];
export function startWith(id) {
  if (allProfiles().some((p) => p.id === id)) prefs.set({ ...prefs.get(), start: id });
}
export function saveProfile({ id, label, isPrivate, color }) {
  const name = String(label ?? '').trim().slice(0, 40);
  if (!name) return { error: L('Give the profile a name.') };
  const now = allProfiles();
  if (id && !now.some((p) => p.id === id)) return { error: L('This profile was deleted.') };
  if (now.some((p) => p.id !== id && p.label.toLowerCase() === name.toLowerCase())) return { error: L`There is already a profile called ${name}.` };
  const list = own.get();
  const mine = !id || list.some((p) => p.id === id);
  const kept = id ? now.find((p) => p.id === id).color : COLORS[(list.length + config.profiles.length) % COLORS.length];
  const look = { label: name, color: COLORS.includes(color) ? color : kept };
  if (!mine) {
    prefs.set({ ...prefs.get(), looks: { ...prefs.get().looks, [id]: look } });
    return { id };
  }
  const next = { id: id ?? Date.now().toString(36), ...look, isPrivate: !!isPrivate };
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
    return { error: L('That is not a web address.') };
  }
  places.set([...places.get().filter((e) => e.url !== origin), { label: String(label ?? '').trim().slice(0, 40) || new URL(origin).host, url: origin }]);
  return {};
}
export const dropEnvironment = (url) => places.set(places.get().filter((e) => e.url !== url));
