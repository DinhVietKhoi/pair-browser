const hostOf = (url) => {
  try {
    const u = new URL(url);
    return /^(https?|wss?):$/.test(u.protocol) ? u.hostname.toLowerCase().replace(/\.+$/, '') : null;
  } catch {
    return null;
  }
};
const matches = (host, rule) => (rule instanceof RegExp ? host.search(rule) >= 0 : rule.startsWith('*.') ? host.endsWith(rule.slice(1)) : host === rule);

const SECRET = '(?:pass(?:word|wd)?|pwd|secret|client_?secret|api_?key|(?:access|refresh|id|session|auth|csrf|xsrf)?_?token|verifier|signature|sig|x-amz-(?:signature|credential|security-token))';
const IN_URL = new RegExp(`([?&#]${SECRET}=)[^&#\\s"']+`, 'gi');
const IN_JSON = new RegExp(`(\\\\*"${SECRET}\\\\*"\\s*:\\s*\\\\*")[^"\\\\]+`, 'gi');
const IS_SECRET = new RegExp(`^${SECRET}$`, 'i');
const LONG = /([?&#](?:code|state|key)=)[^&#\s"']{16,}/gi;

const DROP = new RegExp(`([?&#])(?:${SECRET}=[^&#]*|(?:code|state|key)=[^&#]{16,})(&|(?=#|$))`, 'gi');

export function withoutSecrets(url) {
  let now = url;
  for (let last = null; last !== now; ) {
    last = now;
    now = now.replace(DROP, (_all, before, after) => (after ? before : ''));
  }
  return now;
}

export function createPolicy({ agentHosts, blockedHosts, redact: extra = [] }) {
  const isBlocked = (url) => {
    const host = hostOf(url);
    return !!host && blockedHosts.some((r) => (typeof r === 'function' ? r(host) : matches(host, r)));
  };
  const agentMayOpen = (url) => {
    const host = hostOf(url);
    return !!host && /^https?:/.test(url) && !isBlocked(url) && agentHosts.some((r) => matches(host, r));
  };
  const redact = (value) => {
    if (typeof value === 'string') {
      const text = value
        .replace(/eyJ[\w-]+(?:\.|%2E)[\w-]+(?:(?:\.|%2E)[\w-]*)?/gi, '[token]')
        .replace(IN_URL, '$1[hidden]')
        .replace(LONG, '$1[hidden]')
        .replace(IN_JSON, '$1[hidden]')
        .replace(/\b(Basic|Bearer) [\w+/=.~-]{8,}/g, '$1 [hidden]');
      return extra.reduce((t, r) => t.replace(r instanceof RegExp && !r.global ? new RegExp(r, `${r.flags}g`) : r, '[hidden]'), text);
    }
    if (Array.isArray(value)) return value.map(redact);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v === 'string' && IS_SECRET.test(k) ? '[hidden]' : redact(v)]));
    return value;
  };
  return { isBlocked, agentMayOpen, redact };
}
