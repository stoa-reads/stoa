// UX row 5 (PLAN §5): the homepage's "See all N books" counts distinct works, built from the catalog.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from '../scripts/books.mjs';
import { OLD_ONLY } from './mode.mjs';

const searchOnly = new Set(readFileSync(new URL('../data/catalog/works.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((w) => w.shelf === false).map((w) => w.id));

test('"All N books" on the home page is every distinct work behind /books: picks plus shelved catalog works, each once', { skip: OLD_ONLY }, () => {
  const { files } = build();
  const n = Number(files['site/index.html'].match(/href="\/books">All ([\d,]+) books </)[1].replace(/,/g, ''));
  const picks = new Set(JSON.parse(files['site/books.json']).topics.flatMap((t) => t.books.map((b) => b.id)));
  assert.ok(picks.size >= 50 && picks.size < 200, `picks ${picks.size}`);
  const catalogIds = Object.keys(files).map((f) => f.match(/^site\/book\/([^/]+)\/index\.html$/)?.[1]).filter((id) => id && !searchOnly.has(id));
  assert.ok(searchOnly.size > 0, 'search-only works keep their pages but are not counted (Sage, #161)');
  assert.equal(n, new Set([...catalogIds, ...picks]).size, 'distinct ids across picks and catalog (Vera, #147)');
  assert.equal(n, catalogIds.length + picks.size, 'no id is both a pick and a catalog page');
  assert.ok(n > 1000);
});
