// site/app-books.json: the books the app may save by id (Wren, web sprint G1; DR-3). It must hold
// exactly the books with a public page — the search index's id set — and nothing the app shouldn't show.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const read = (p) => JSON.parse(readFileSync(join(site, p), 'utf8'));

test('app-books.json has one row per public book page, sorted by id, in the agreed shape', () => {
  const a = read('app-books.json');
  const core = read('search-index.json');
  assert.equal(a.v, 1);
  assert.equal(a.built, core.built);
  assert.equal(a.count, a.rows.length);
  assert.equal(a.count, core.count, 'the same number of books as the search index');
  const ids = a.rows.map((r) => r[0]);
  assert.deepEqual(ids, [...ids].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)), 'sorted by id');
  assert.equal(new Set(ids).size, ids.length, 'no id twice');
  const byId = Object.assign({}, ...readdirSync(join(site, 'search/id')).map((f) => read(`search/id/${f}`).id));
  assert.deepEqual(new Set(ids), new Set(Object.keys(byId)), 'exactly the search index ids');
  for (const r of a.rows) {
    assert.equal(r.length, 4, r[0]);
    const [id, title, authors, year] = r;
    assert.match(id, /^[a-z0-9-]+$/, id);
    assert.ok(typeof title === 'string' && title.length, id);
    assert.ok(Array.isArray(authors) && authors.every((x) => typeof x === 'string' && x.length), id);
    assert.ok(year === null || Number.isInteger(year), id);
  }
});

test('every catalog book in app-books.json has its page at /book/<id>', () => {
  const picks = new Set(read('scope.json').topics.flatMap((t) => t.books.map((b) => b.id)));
  for (const [id] of read('app-books.json').rows) if (!picks.has(id)) statSync(join(site, 'book', id, 'index.html'));
});
