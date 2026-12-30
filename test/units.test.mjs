import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { calc, cleanUrl, siteSearch } from '../src/app/find.mjs';
import { isGuarded } from '../src/app/dev-servers.mjs';
import { merge } from '../src/app/merge.mjs';

test('sums typed in the address bar', () => {
  for (const [text, want] of [['12*3.5', '42'], ['(1+2)*3', '9'], ['0.1+0.2', '0.3'], ['2^-1', '0.5'], ['-2^2', '-4'], ['1,250,000*8/100', '100000'], ['10 % 4', '2'], ['1/0', null], ['2+', null], ['(1+2', null], ['3000', null], ['10.0.0.1', null], ['a+b', null]]) assert.equal(calc(text), want, text);
});

test('folders that macOS asks about are known', { skip: process.platform === 'win32' }, () => {
  for (const [path, want] of [['/Users/a/Desktop/app', true], ['/Users/a/Desktop', true], ['/Users/a/Documents/x', true], ['/Users/a/Library/CloudStorage/Drive/x', true], ['/Volumes/disk/x', true], ['/Users/a/code/app', false], ['/Users/a/Desktops/app', false], ['/Users/b/Desktop/app', false]]) assert.equal(isGuarded(path, '/Users/a'), want, path);
});

test('links lose tracking and keep the rest', () => {
  assert.equal(cleanUrl('https://a.com/p?id=1&utm_source=x&fbclid=2#top'), 'https://a.com/p?id=1#top');
  assert.equal(cleanUrl('https://youtu.be/abc?si=zz&t=10'), 'https://youtu.be/abc?t=10');
  assert.equal(cleanUrl('https://a.com/p?si=1&q=a%20b'), 'https://a.com/p?si=1&q=a%20b');
});

test('search on one site', () => {
  assert.equal(siteSearch('@yt mèo con')[0].url, 'https://www.youtube.com/results?search_query=m%C3%A8o%20con');
  assert.ok(siteSearch('@').length > 5);
  assert.deepEqual(siteSearch('me@site.com'), []);
});

const computer = () => {
  const c = { local: {}, meta: undefined };
  c.sync = (now, ...others) => {
    const r = merge({ local: c.local, meta: c.meta, others: others.map((o) => o.meta ?? {}), now, first: !c.meta });
    Object.assign(c, { local: { ...r.values }, meta: r.meta });
  };
  return c;
};

test('two computers end up with the same items', () => {
  const a = computer();
  const b = computer();
  a.local = { x: 'x', y: 'y' };
  b.local = { z: 'z' };
  a.sync(100);
  b.sync(110, a);
  a.sync(120, b);
  assert.deepEqual(Object.keys(a.local).sort(), ['x', 'y', 'z']);
  delete a.local.x;
  b.local.y = 'edited on b';
  a.sync(200, b);
  b.sync(210, a);
  a.sync(220, b);
  assert.deepEqual(a.local, b.local);
  assert.deepEqual(a.local, { y: 'edited on b', z: 'z' });
  a.local.y = 'first';
  b.local.y = 'second';
  a.sync(300, b);
  b.sync(301, a);
  a.sync(302, b);
  assert.equal(a.local.y, 'second');
  assert.equal(b.local.y, 'second');
});

test('a slow clock does not undo an edit', () => {
  const a = computer();
  const b = computer();
  a.local = { x: 'old' };
  a.sync(10);
  a.local.x = 'from a';
  a.sync(9000);
  b.sync(50, a);
  b.local.x = 'from b';
  b.sync(60, a);
  a.sync(9001, b);
  assert.equal(a.local.x, 'from b');
});

test('joining never deletes what this computer already has, and an emptied file is restored', () => {
  const a = computer();
  a.local = { x: 'x' };
  a.sync(10);
  a.local = {};
  a.sync(20);
  const b = computer();
  b.local = { x: 'mine' };
  b.sync(30, a);
  assert.deepEqual(b.local, { x: 'mine' });
  a.sync(40, b);
  assert.deepEqual(a.local, { x: 'mine' });
  const c = computer();
  c.local = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [n, n]));
  c.sync(10);
  c.local = {};
  c.sync(20);
  assert.equal(Object.keys(c.local).length, 5);
});

test('download links in the introduction point at this version', () => {
  const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
  const { version } = JSON.parse(read('package.json'));
  for (const name of ['README.md', 'README.vi.md']) {
    const links = [...read(name).matchAll(/releases\/download\/v([\d.]+)\/Pair-Browser-([\d.]+)-([\w.-]+)/g)];
    assert.deepEqual([...new Set(links.map((l) => l[3]))].sort(), ['linux-amd64.deb', 'linux-x86_64.AppImage', 'mac-arm64.dmg', 'mac-x64.dmg', 'win-x64.exe'], name);
    for (const l of links) assert.deepEqual([l[1], l[2]], [version, version], name);
  }
});
