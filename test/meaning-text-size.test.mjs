// Forge's size budget for the meaning-search texts (SRE on #660, raised Nov 22). Since stoa app #669 a search request
// reads only the build's hash list from D1; this file is parsed and hashed by the scheduled embedding job alone (and
// once per new build before the job records it), and no page fetches it. 8 MB keeps that job's parse well inside
// its CPU limit and far under the 25 MiB asset cap. Past 8 MB, shard it rather than raise this again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { GALLERY_ONLY } from './mode.mjs';

const file = new URL('../site/search/meaning-text.json', import.meta.url);

test('site/search/meaning-text.json stays under its 8,000,000-byte budget (Forge, #660, raised after app #669)', { skip: GALLERY_ONLY }, () => {
  assert.ok(existsSync(file), 'built');
  const size = statSync(file).size;
  assert.ok(size <= 8_000_000, `meaning-text.json is ${size.toLocaleString('en-US')} bytes; shard it (see the comment above) rather than raise the budget`);
});
