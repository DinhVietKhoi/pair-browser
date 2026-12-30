import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const VAR = /\{\{\s*([\w.-]+)\s*\}\}/g;
const good = (name) => {
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,79}$/u.test(name) || name.includes('..')) throw new Error('a flow name may only hold letters, digits, spaces and _ . -');
  return name;
};
const walk = (value, change) =>
  typeof value === 'string' ? change(value) : Array.isArray(value) ? value.map((v) => walk(v, change)) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, change)])) : value;

export const variablesOf = (flow) => {
  const names = new Set();
  walk([flow.start, flow.steps], (s) => {
    for (const [, name] of s.matchAll(VAR)) names.add(name);
    return s;
  });
  return [...names];
};

export function filled(flow, vars = {}) {
  const missing = variablesOf(flow).filter((n) => vars[n] === undefined);
  if (missing.length) throw new Error(`the flow needs vars: ${missing.join(', ')}`);
  return walk({ start: flow.start, steps: flow.steps }, (s) => s.replace(VAR, (_, n) => String(vars[n])));
}

export function flowStore(root) {
  const folder = (project) => join(root, good(project.replace(/[^\p{L}\p{N}_.-]/gu, '_')));
  const all = async (project) => {
    const names = (await readdir(folder(project)).catch(() => [])).filter((f) => f.endsWith('.json')).sort();
    return Promise.all(names.map(async (f) => ({ name: f.slice(0, -5), ...JSON.parse(await readFile(join(folder(project), f), 'utf8')) })));
  };
  return {
    all,
    async read(project, name) {
      const text = await readFile(join(folder(project), `${good(name)}.json`), 'utf8').catch(() => null);
      if (text) return JSON.parse(text);
      const known = (await all(project)).map((f) => f.name);
      throw new Error(`no flow "${name}" for ${project}${known.length ? `, saved: ${known.join(', ')}` : ', none is saved yet'}`);
    },
    async owners(name) {
      const found = [];
      for (const d of await readdir(root, { withFileTypes: true }).catch(() => [])) if (d.isDirectory() && (await readdir(join(root, d.name))).includes(`${good(name)}.json`)) found.push(d.name);
      return found;
    },
    async save(project, name, flow) {
      const path = join(folder(project), `${good(name)}.json`);
      await mkdir(folder(project), { recursive: true });
      await writeFile(path, JSON.stringify(flow, null, 2));
      return path;
    }
  };
}

export function withoutSecretValues(steps) {
  let n = 0;
  let m = 0;
  return steps.map(({ secret, unsure, ...s }) => {
    if ((!secret && !unsure) || /^\{\{.+\}\}$/.test(String(s.value))) return s;
    if (!secret) return { ...s, value: `{{value${++m}}}` };
    n++;
    return { ...s, value: n === 1 ? '{{password}}' : `{{secret${n}}}` };
  });
}

const said = (t) => (!t ? '' : typeof t === 'string' ? ` ${t}` : ` ${t.role ?? ''} "${t.name ?? t.label ?? t.placeholder ?? t.text ?? t.css ?? t.ref ?? ''}"`.replace('  ', ' '));
export const stepText = (s) => `${s.do}${said(s.target)}`;
