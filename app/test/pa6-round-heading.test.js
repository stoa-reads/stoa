import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../public/rounds.js', import.meta.url), 'utf8');

test('PA6: the round name is the h2 and the format is a p.eyebrow, unless audit-2 is held', () => {
  const fn = src.slice(src.indexOf('export const roundHeading'), src.indexOf('/** The round on Home'));
  assert.match(fn, /audit2Held\(\)\s*\?\s*\[h\('h2', \{\}, 'This round: your own pick'\)/);
  assert.match(fn, /h\('p', \{ class: 'eyebrow' \}, 'This round: your own pick'\), h\('h2', \{ class: 'round-theme' \}, theme\)/);
  assert.match(fn, /h\('p', \{ class: 'eyebrow' \}, 'This round'\), h\('h2', \{\}, 'Your own pick'\)/);
  assert.match(src, /\.\.\.roundHeading\(r\.theme\)/);
});
