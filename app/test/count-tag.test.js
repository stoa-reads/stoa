import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (f) => readFile(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('heading counts go through countTag, so screen readers hear "Members, 5" and not "Members5"', async () => {
  const ui = await read('ui.js');
  assert.match(
    ui,
    /export const countTag = \(n\) => h\('span', \{ class: 'count' \}, h\('span', \{ class: 'sr-only' \}, ', '\), String\(n\)\)/,
  );
  for (const f of ['app.js', 'gatherings.js', 'pitches.js', 'shelf.js', 'talk.js', 'wall.js'])
    assert.doesNotMatch(await read(f), /h\('span', \{ class: 'count' \}/, f);
});
