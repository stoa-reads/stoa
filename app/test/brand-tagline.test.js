import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanOverrides, mergeBrand } from '../src/brand.js';

test('#299: the default tagline is empty, an organizer may clear theirs, and a stored one is left as it is', () => {
  const defaults = JSON.parse(readFileSync(new URL('../brand/brand.json', import.meta.url), 'utf8'));
  assert.equal(defaults.tagline, '');
  assert.equal(mergeBrand({}).tagline, '');
  assert.deepEqual(cleanOverrides({ tagline: '' }), { tagline: '' });
  // What a club already stored is shown as stored, the old default included (Atlas, Nov 11).
  assert.equal(mergeBrand({ tagline: 'A porch for your book club' }).tagline, 'A porch for your book club');
  assert.throws(() => cleanOverrides({ tagline: 5 }), /Tagline/);
});
