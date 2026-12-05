// The /books cards once said "9 books" for History while 600 catalog books sat behind the
// card. A card counts every book behind it; a catalog-only subject with enough works gets a card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build, CARD_MIN, readOverlay } from '../scripts/books.mjs';
import { parseCatalog } from '../scripts/catalog.mjs';
import { OLD_ONLY } from './mode.mjs';

test('each /books card counts the picks plus the catalog works filed under that subject', { skip: OLD_ONLY }, () => {
  const { files } = build();
  const html = files['site/books/index.html'];
  const cards = [...html.matchAll(/class="topic-card" href="\/books\/([a-z-]+)">[\s\S]*?topic-count">([^<]+)</g)].map((m) => ({ id: m[1], count: m[2] }));
  assert.ok(cards.length >= 12);
  const history = cards.find((c) => c.id === 'history');
  const n = Number(history.count.match(/^([\d,]+) books/)[1].replace(/,/g, ''));
  assert.ok(n > 100, `history card says "${history.count}"`);
  assert.ok(cards.some((c) => c.id === 'society'), 'a catalog subject with enough works gets its own card');
  for (const c of cards) assert.ok(files[`site/books/${c.id}/index.html`], `card links to a built page: ${c.id}`);
  assert.ok(CARD_MIN >= 10);
  // Each card counts distinct works: picks and catalog works never share an id (catalog.mjs sets a
  // pick's own catalog row aside).
  const sum = cards.reduce((n, c) => n + Number(c.count.replace(/[^\d]/g, '')), 0);
  assert.ok(sum > 1000, `cards ${sum}`);
  // The lede leads with the quality claim, not the count (Juno; MISSION.md).
  assert.match(html, /<p class="lede">Nonfiction worth your time, by subject\. Most shelves start with hand-picked books and a line on why each matters/, 'Society has no picks, so not "Every shelf"');
  assert.doesNotMatch(html.match(/<p class="lede">[^<]*/)[0], /\d/);
});

test('no pick is counted twice: a pick\'s catalog row is set aside, and no catalog work repeats a pick by title and author (Sage, #129)', { skip: OLD_ONLY }, () => {
  const overlay = readOverlay();
  const { files } = build();
  const picks = JSON.parse(files['site/books.json']).topics.flatMap((t) => t.books);
  const ids = new Set(picks.map((b) => b.id));
  const { works } = parseCatalog(overlay.catalog, ids);
  const norm = (s) => String(s).toLowerCase().split(':')[0].replace(/^(the|a|an) /, '').replace(/[^a-z0-9]/g, '');
  const last = (a) => norm(String(a).split(/,| and /)[0].trim().split(' ').pop());
  const pickKeys = new Set(picks.map((b) => `${norm(b.title)}|${last(b.author)}`));
  const twice = works.filter((w) => ids.has(w.id) || pickKeys.has(`${norm(w.title)}|${last(w.authors[0]?.name || '')}`)).map((w) => w.id);
  assert.deepEqual(twice, []);
  assert.match(files['site/books/index.html'], /<meta name="description" content="Nonfiction worth your time, by subject\. Most shelves start with hand-picked books/);
});
