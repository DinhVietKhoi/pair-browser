export const HARD = ['empty', 'long_text', 'many_rows', 'missing_fields'];
const PRIVATE = /(^|[^a-z])(me|who_?am_?i|viewer|session|auth|login|token|refresh|permissions?|config|settings?|features?|flags?|locale|i18n|translations?)([^a-z]|$)/i;
const words = (name) => name.replace(/([a-z\d])([A-Z])/g, '$1_$2');
export const aboutUser = (name) => PRIVATE.test(words(name));

const FIXED = /^(id|_id|uuid|slug|code|type|status|state|kind|role|locale|currency|cursor|__typename)$|(_id|Id|_at|At|_url|Url|_type|Type|_status|Status|_code|Code)$/;
const TOKEN = /^([a-z]+|[\w-]*\d[\w-]*|[A-Z][A-Z\d_]+|[a-z]+(_[a-z\d]+)+|#[\da-f]{3,8}|https?:\/\/\S+|[^\s@]+@[^\s@]+|\d{4}-\d\d-\d\d.*|data:.*)$/;
const TAIL = ' Nguyễn Thị Hoàng Phương Uyên và Cộng sự Trách nhiệm Hữu hạn Một thành viên with a very long name that does not end where a designer hoped it would';
const COUNT = /count|total/i;
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

export function emptied(value, key = '') {
  if (Array.isArray(value)) return [];
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, emptied(v, k)]));
  return typeof value === 'number' && COUNT.test(key) ? 0 : value;
}

function lengthened(value, key = '') {
  if (Array.isArray(value)) return value.map((v) => lengthened(v, key));
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, lengthened(v, k)]));
  return typeof value === 'string' && value && !FIXED.test(key) && !TOKEN.test(value) ? value + TAIL : value;
}

const renamed = (value, n) => {
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => {
    if (!/^(_?id|uuid|key)$/i.test(k)) return [k, v];
    if (typeof v === 'number') return [k, v + n * 1_000_000];
    if (typeof v !== 'string') return [k, v];
    return [k, /^[\da-f]{8}-/i.test(v) ? n.toString(16).padStart(8, '0') + v.slice(8) : `${v}-${n}`];
  }));
};
function multiplied(value, rows) {
  if (Array.isArray(value)) {
    if (!value.some(isObject)) return value;
    return Array.from({ length: Math.max(rows, value.length) }, (_, i) => (i < value.length ? value[i] : renamed(value[i % value.length], Math.floor(i / value.length))));
  }
  if (!isObject(value)) return value;
  const grown = Object.values(value).some((v) => Array.isArray(v) && v.some(isObject) && v.length < rows);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v === 'number' && COUNT.test(k) && grown ? Math.max(v, rows) : multiplied(v, rows)]));
}

function thinned(value, blank) {
  if (Array.isArray(value)) return value.map((v) => thinned(v, blank));
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([k, v]) => {
    if (v && typeof v === 'object') return [[k, thinned(v, blank)]];
    if (FIXED.test(k) || COUNT.test(k) || typeof v === 'boolean') return [[k, v]];
    return blank ? [[k, null]] : [];
  }));
}

export function harden(json, mode, { rows = 60, graphql = false } = {}) {
  if (mode === 'empty') return emptied(json);
  if (mode === 'long_text') return lengthened(json);
  if (mode === 'many_rows') return multiplied(json, rows);
  if (mode === 'missing_fields') return thinned(json, graphql);
  return json;
}
