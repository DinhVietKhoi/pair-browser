import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { after, before, test } from 'node:test';
import { openWindow, skip, wait, whole } from './open-window.mjs';

let ui, cmd, painted, picture, stop, pid;
before(async () => {
  if (!skip) ({ ui, cmd, painted, picture, stop, pid } = await openWindow({ port: +(process.env.PAIR_MANY_PORT ?? 9385), profiles: [], tabs: Array.from({ length: 20 }, (_, i) => [`/n${i + 1}`]) }));
});
after(() => stop?.());
const awake = () => ui('state.tabs.filter((t) => !t.asleep).length');

test('twenty tabs fit in pages of nine', { skip }, async () => {
  await cmd('grid');
  await wait(2500);
  assert.deepEqual(await ui('[state.pages, state.page, state.grid.length]'), [3, 0, 9]);
  whole(await painted('page-1', '.cell .view'), 9);
  assert.equal(await awake(), 9);
  await ui("document.querySelector('#pager [data-step=\"1\"]').click()");
  await wait(2500);
  assert.deepEqual(await ui('[state.page, state.grid.length]'), [1, 9]);
  whole(await painted('page-2', '.cell .view'), 9);
  await cmd('gridPage', { at: 2 });
  await wait(1500);
  whole(await painted('page-3', '.cell .view'), 2);
  await cmd('close', { id: await ui('state.active') });
  await wait(500);
  assert.equal(await ui('state.grid.length'), 1);
});

test('the light grid runs one page and shows pictures of the rest', { skip }, async () => {
  await cmd('gridPage', { at: 0 });
  await cmd('light', { on: true });
  await wait(7000);
  assert.equal(await ui('state.tabs.filter((t) => t.still).length'), 8);
  whole(await painted('light', '.cell .view'), 9);
  await cmd('sleepNow');
  await wait(2500);
  assert.equal(await awake(), 1);
  whole(await painted('light-asleep', '.cell .view'), 9);
  const third = await ui('state.grid[2]');
  await ui(`document.querySelector('.cell[data-id="${third}"] .still').click()`);
  await wait(1500);
  assert.equal(await ui('state.active'), third);
  assert.equal(await ui(`!!document.querySelector('.cell[data-id="${third}"] .still')`), false);
  whole(await painted('light-used', '.cell .view'), 9);
  await cmd('gridPage', { at: 1 });
  await wait(1200);
  await picture('light-page-2');
});

test('a tab that must keep running does not sleep', { skip }, async () => {
  await cmd('light', { on: false });
  await cmd('grid');
  const id = await ui("state.tabs.find((t) => t.asleep).id");
  await cmd('keep', { id });
  await wait(800);
  await cmd('sleepNow');
  await wait(1500);
  await cmd('sleepNow');
  await wait(500);
  assert.equal(await ui(`!!state.tabs.find((t) => t.id === ${JSON.stringify(id)}).asleep`), false);
  assert.equal(await awake(), 2);
});

test('a hidden window never takes the keyboard', { skip: skip || (process.platform !== 'darwin' && 'asks macOS which app is in front') }, async () => {
  await cmd('new');
  await wait(500);
  assert.doesNotMatch(execSync('lsappinfo info -only pid $(lsappinfo front)').toString(), new RegExp(`\\b${pid}\\b`));
});
