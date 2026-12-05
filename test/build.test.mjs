// Cloudflare Workers Builds runs `npm ci && npm run books`. npm ci refuses to run without a
// package-lock.json that matches package.json, so these guard the deploy, not the pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));

test('package-lock.json exists and pins the same wrangler as package.json', () => {
  assert.ok(existsSync(new URL('../package-lock.json', import.meta.url)), 'npm ci needs package-lock.json');
  const pkg = read('package.json');
  const lock = read('package-lock.json');
  assert.deepEqual(lock.packages[''].devDependencies, pkg.devDependencies);
  assert.equal(lock.packages['node_modules/wrangler'].version, pkg.devDependencies.wrangler);
});

test('npm run books needs no installed packages (the build has no network-dependent step)', () => {
  const books = read('package.json').scripts.books;
  // A heap flag is allowed (books.mjs peaks near Node's default heap, Forge Nov 15; 5120 since v2 ranked 2,458 books, Rhea Nov 22; 6144 for 4,687 Five Books mentions, Forge Nov 22, peak RSS 5,102 MB); nothing else, and no packages.
  for (const step of books.split('&&')) assert.match(step.trim(), /^node (--max-old-space-size=\d+ )?scripts\/[\w-]+\.mjs$/);
  assert.match(books, /node --max-old-space-size=6144 scripts\/books\.mjs/);
});

test('the search index is dated by the catalog as-of date, not the clock, so builds repeat', async () => {
  const { build } = await import('../scripts/index.mjs');
  const { readOverlay } = await import('../scripts/books.mjs');
  const asOf = readOverlay().asOf;
  if (!asOf) return; // no catalog yet: nothing to pin
  assert.equal(JSON.parse(build()['search-index.json']).built, asOf);
});
