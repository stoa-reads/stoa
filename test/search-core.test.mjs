// WS-13: the app vendors site/search-core.js and site/refine.js (SEARCH-API.md), so neither may touch the
// page or the network: no document, window, fetch, location or storage. search.js re-exports the core.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (f) => readFileSync(new URL(`../site/${f}`, import.meta.url), 'utf8').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');

test('search-core.js and refine.js are pure: no DOM, window, network or storage', () => {
  for (const f of ['search-core.js', 'refine.js', 'index-rows.js']) {
    const code = src(f);
    for (const banned of ['document', 'window', 'fetch(', 'location', 'localStorage', 'sessionStorage', 'navigator', 'XMLHttpRequest'])
      assert.ok(!code.includes(banned), `${f} uses ${banned}`);
    for (const m of code.matchAll(/^import .* from '([^']+)'/gm)) assert.ok(['./index-rows.js'].includes(m[1]), `${f} imports ${m[1]}`);
  }
});

test('search.js re-exports every core export unchanged', async () => {
  const core = await import('../site/search-core.js');
  const page = await import('../site/search.js');
  for (const [k, v] of Object.entries(core)) assert.equal(page[k], v, k);
});
