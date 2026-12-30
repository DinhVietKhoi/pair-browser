import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openWindow, skip, wait, whole } from './open-window.mjs';

const TIMES = +(process.env.PAIR_TIMES ?? 3);
let ui, cmd, onWindow, picture, painted, isPage, base, stop;
before(async () => {
  if (!skip) ({ ui, cmd, onWindow, picture, painted, isPage, base, stop } = await openWindow({ port: +(process.env.PAIR_TEST_PORT ?? 9377), profiles: ['a', 'b', 'c'], tabs: [['/one'], ['/two', 'a'], ['/three', 'b'], ['/four', 'c']] }));
});
after(() => stop?.());

test('every page of the grid is really painted, also after sleep and a new window size', { skip }, async () => {
  await cmd('grid', { by: 'profiles' });
  await wait(2000);
  whole(await painted('grid', '.cell .view'), 4);
  for (const [width, height] of [[1300, 800], [1800, 1000]]) {
    await onWindow(`win.setSize(${width}, ${height})`);
    await wait(700);
    whole(await painted(`grid-${width}`, '.cell .view'), 4);
    for (let i = 0; i < TIMES; i++) {
      await cmd('grid');
      await cmd('sleepNow');
      await wait(500);
      assert.ok((await onWindow('win.contentView.children.length')) <= 3, 'tabs did not go to sleep');
      await cmd('grid', { by: 'profiles' });
      await wait(1400);
      whole(await painted(`grid-${width}-woken`, '.cell .view'), 4);
    }
  }
});

test('pinned tools show in the bar', { skip }, async () => {
  for (const id of ['grid', 'light', 'ads', 'pip', 'devtools']) await cmd('pinTool', { id, on: true });
  await wait(400);
  assert.equal(await ui("document.querySelectorAll('#pins button').length"), 5);
  await picture('pins');
});

test('the bookmarks bar keeps one row and the page moves below it', { skip }, async () => {
  const top = () => ui("$('stage').getBoundingClientRect().top");
  const before = await top();
  await cmd('bookmark');
  await wait(500);
  assert.equal(await top(), before + 32);
  await ui("state.shelf = Array.from({ length: 30 }, (_, i) => ({ url: `https://example.com/${i}`, title: `Saved page number ${i}` })); drawShelf(); 0");
  const box = await ui("(() => { const all = [...document.querySelectorAll('#shelf > div button')]; const seen = all.filter((b) => b.style.visibility !== 'hidden'); return { all: all.length, seen: seen.length, tops: new Set(seen.map((b) => b.offsetTop)).size, more: !$('shelf').lastElementChild.hidden }; })()");
  assert.ok(box.all === 30 && box.seen > 2 && box.seen < 30 && box.tops === 1 && box.more, JSON.stringify(box));
  await picture('shelf');
  await cmd('bookmark');
  await wait(500);
  assert.equal(await top(), before);
});

test('panels float over the page and leave it in place', { skip }, async () => {
  for (const [name, open] of [['settings', "showSettings('General')"], ['agents', "showSettings('Agents')"], ['menu', 'showMenu()'], ['tools', 'showTools()'], ['profiles', 'showProfiles(false)'], ['history', 'showHistory()']]) {
    for (const grid of [true, false]) {
      if ((await ui('!!state.grid')) !== grid) await cmd('grid', grid ? { by: 'profiles' } : {});
      await wait(600);
      await ui(`Promise.resolve(${open}).then(() => 0)`);
      await wait(500);
      const box = await ui(`(() => { const b = $('drop').getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
      const at = await picture(`${name}${grid ? '-grid' : ''}`);
      assert.ok(!isPage(at(box[0] + 9, box[1] + 9)), `${name} is under the page`);
      const [w, h] = await ui('[innerWidth, innerHeight]');
      const low = at(Math.round(w * 0.3), h - 40);
      assert.ok(low[2] > low[0] + 25 || low[1] > low[0] + 25, `the page is not behind ${name}: ${low}`);
      await ui(`$('veil').dispatchEvent(new PointerEvent('pointerdown')); 0`);
      await wait(400);
      assert.equal(await ui('mode'), null);
      whole(await painted(`${name}-closed`, grid ? '.cell .view' : '#stage'), grid ? 4 : 1);
    }
  }
});

test('leaving the grid keeps the page that was used last', { skip }, async () => {
  await cmd('grid', { by: 'profiles' });
  await wait(800);
  const id = await ui("state.tabs.find((t) => t.url.endsWith('/four')).id");
  await onWindow(`win.contentView.children.find((v) => v.webContents?.getURL().endsWith('/four')).webContents.emit('focus')`);
  await wait(300);
  await cmd('grid');
  await wait(600);
  assert.equal(await ui('state.active'), id);
  assert.ok(await ui("$('start').hidden && state.tabs.some((t) => t.id === state.active)"));
  whole(await painted('left-by-focus', '#stage'), 1);
});

test('a new tab opens inside the cell of its profile', { skip }, async () => {
  if (!(await ui('!!state.grid'))) await cmd('grid', { by: 'profiles' });
  await wait(600);
  await cmd('new', { profile: 'b' });
  await wait(900);
  assert.equal(await ui('state.grid?.length'), 4);
  assert.equal(await ui("document.activeElement.closest('.cell')?.querySelector('header b').textContent"), 'Person b');
  await picture('new-tab');
  await ui(`(() => { const i = document.activeElement; i.value = ${JSON.stringify(`${base}/five`)}; i.form.requestSubmit(); })()`);
  await wait(1200);
  assert.ok(await ui("state.tabs.some((t) => t.url.endsWith('/five') && t.profile === 'b' && state.grid.includes(t.id))"));
  whole(await painted('new-tab-open', '.cell .view'), 4);
  await cmd('setting', { name: 'theme', value: 'dark' });
  await ui("showSettings('General').then(() => 0)");
  await wait(600);
  await picture('dark');
});

test('the grid brings the profiles together, and leaving it goes back to one', { skip }, async () => {
  await cmd('setting', { name: 'theme', value: 'light' });
  await ui('hide()');
  await cmd('grid', { by: 'profiles' });
  await wait(300);
  if (await ui('!!state.grid')) await cmd('grid');
  await wait(500);
  await cmd('switchProfile', { id: 'a' });
  await wait(700);
  assert.ok(await ui("state.tabs.every((t) => t.profile === 'a')"));
  await picture('switched');
  await ui(`state = { ...state, connected: true, sessions: [{ id: 'x', name: 'Claude', title: 'Checkout page', folder: 'shop', status: 'busy', since: 1798081005644, used: true, tabs: 0 }, { id: 'y', name: 'Claude', title: 'review-diff', helper: true, folder: 'shop', status: 'idle', since: 1798091005644, tabs: 0 }] }; showSettings('Agents').then(() => 0)`);
  await wait(500);
  await picture('agent-names');
  await ui('hide()');
  await cmd('grid', { by: 'profiles' });
  await wait(2000);
  assert.equal(await ui('state.grid.length'), 4);
  assert.ok(await ui("$('start').hidden && !$('grid').hidden && document.querySelectorAll('.cell').length === 4"), 'the grid is not covered by the start page');
  await picture('together');
  await cmd('grid');
  await wait(2000);
  assert.ok(await ui("state.tabs.length > 0 && state.tabs.every((t) => t.profile === 'a')"));
  await picture('left-grid');
});
