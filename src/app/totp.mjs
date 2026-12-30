import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const bytes = (secret) => {
  const bits = [...secret.toUpperCase().replace(/[\s=-]/g, '')].map((c) => {
    const at = ABC.indexOf(c);
    if (at < 0) throw new Error('the 2FA key is not valid base32');
    return at.toString(2).padStart(5, '0');
  }).join('');
  if (bits.length < 40) throw new Error('the 2FA key is empty or too short');
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
};

export function keyFrom(source) {
  if (typeof source !== 'string' || !source) throw new Error('no 2FA key: pass "env:NAME" or "file:~/path"');
  let text = source;
  if (source.startsWith('env:')) text = process.env[source.slice(4)] ?? '';
  if (source.startsWith('file:')) text = readFileSync(source.slice(5).replace(/^~(?=[\\/])/, homedir()), 'utf8');
  text = text.trim();
  if (!text) throw new Error(`the 2FA key in ${source.startsWith('env:') ? source : 'the file'} is empty`);
  if (!text.startsWith('otpauth:')) return { secret: text };
  const q = new URL(text).searchParams;
  return { secret: q.get('secret') ?? '', digits: Number(q.get('digits') ?? 6), period: Number(q.get('period') ?? 30), algorithm: (q.get('algorithm') ?? 'sha1').toLowerCase() };
}

export function codeAt({ secret, digits = 6, period = 30, algorithm = 'sha1' }, now = Date.now()) {
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / period)));
  const mac = createHmac(algorithm, bytes(secret)).update(count).digest();
  const at = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}

export async function totp(source) {
  const key = keyFrom(source);
  const left = (key.period ?? 30) * 1000 - (Date.now() % ((key.period ?? 30) * 1000));
  if (left < 3000) await new Promise((r) => setTimeout(r, left + 100));
  return codeAt(key);
}
