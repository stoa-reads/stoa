// More like this: the book page's neighbours from
// more-like.json, each with a why line the page writes from its own data, never guessed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { whyLine, moreLikeRows, genreLabels, MORE_LIKE_SHOW, MORE_LIKE_MIN } from '../scripts/more-like.mjs';

const labels = genreLabels({ genres: [{ id: 'history', label: 'History', subs: [['world', 'World history']] }] });
const names = (slug) => ({ 'colin-calloway': 'Colin Calloway', 'francis-fukuyama': 'Francis Fukuyama' })[slug] || '';

test('why lines come from real data, and an unnamed reason shows no line', () => {
  assert.equal(whyLine(['b', 0.4, 'shared_recommender', { person: 'colin-calloway' }], {}, { names }), 'Also recommended by Colin Calloway');
  assert.equal(whyLine(['b', 0.4, 'shared_recommender', { person: 'nobody-on-file' }], {}, { names }), '');
  assert.equal(whyLine(['b', 0.7, 'same_author'], { by: 'Nicholas Ostler and Someone' }), 'Also by Nicholas Ostler');
  assert.equal(whyLine(['b', 0.5, 'same_sub', { sub: 'history/world' }], {}, { labels }), 'Also in World history');
  // A one-word sub-genre label is a fragment off its page: the genre's label takes its place (Juno on #736).
  const terse = genreLabels({ genres: [{ id: 'history', label: 'History', subs: [['world', 'World']] }] });
  assert.equal(whyLine(['b', 0.5, 'same_sub', { sub: 'history/world' }], {}, { labels: terse }), 'Also in History');
  assert.equal(whyLine(['b', 0.6, 'same_genre', { genre: 'history' }], {}, { labels }), 'Also in History');
  assert.equal(whyLine(['b', 0.6, 'same_genre', { genre: 'unknown' }], {}, { labels }), '');
  assert.equal(whyLine(['b', 'judged', 'judged'], {}, { names, labels }), '');
});

test('a name too long for a tile falls back to the filed surname, then to no line', () => {
  const fits = (l) => l.length <= 30;
  const surnames = new Map([['Francis Fukuyama', 'Fukuyama']]);
  const e = ['b', 0.4, 'shared_recommender', { person: 'francis-fukuyama' }];
  assert.equal(whyLine(e, {}, { names, surnames, fits }), 'Also recommended by Fukuyama');
  assert.equal(whyLine(e, {}, { names, fits }), '');
});

test('rows: best first, page book and repeats left out, one book per author, page author once', () => {
  const ml = { books: { a: [['a', 1, 'judged'], ['b', 'judged', 'judged'], ['c', 0.7, 'same_author'], ['d', 0.6, 'same_author'], ['e', 0.5, 'same_sub', { sub: 'history/world' }], ['f', 0.5, 'same_sub', { sub: 'history/world' }], ['g', 0.4, 'same_genre', { genre: 'history' }], ['h', 0.3, 'same_genre', { genre: 'history' }], ['x', 0.2, 'judged']] } };
  const by = { b: 'Ann One', c: 'Page Author', d: 'Page Author', e: 'Bo Two', f: 'Bo Two', g: 'Cy Three', h: 'Di Four', x: 'Ed Five' };
  const work = (id) => (id === 'x' ? null : { id, by: by[id] });
  const rows = moreLikeRows('a', ml, work, { by: 'Page Author', labels });
  assert.deepEqual(rows.map((r) => r.id), ['b', 'c', 'e', 'g', 'h']);
  assert.deepEqual(rows.map((r) => r.why), ['', 'Also by Page Author', 'Also in World history', 'Also in History', 'Also in History']);
  assert.equal(MORE_LIKE_SHOW, 6);
});

test('fewer than 3 that can show: no block', () => {
  assert.equal(MORE_LIKE_MIN, 3);
  const ml = { books: { a: [['b', 1, 'judged'], ['c', 1, 'judged'], ['d', 1, 'judged']] } };
  assert.deepEqual(moreLikeRows('a', ml, (id) => (id === 'd' ? null : { id, by: id })), []);
  assert.equal(moreLikeRows('a', ml, (id) => ({ id, by: id })).length, 3);
  assert.deepEqual(moreLikeRows('zz', ml, () => ({})), []);
});

test('a card links to More like this only when its book has a block', async () => {
  const { setMoreLike, bookCard, bookActs, moreLikeLink } = await import('../scripts/gallery.mjs');
  setMoreLike((id) => id === 'yes');
  assert.match(bookCard({ id: 'yes', href: '/book/yes', title: 'A', by: 'B', saveHref: '/s' }), /<a class="ml-a" href="\/book\/yes#more-like">More like this<\/a><\/div><\/li>$/);
  assert.doesNotMatch(bookCard({ id: 'no', href: '/book/no', title: 'A', by: 'B', saveHref: '/s' }), /ml-a/);
  assert.match(bookActs({ id: 'yes', path: '/book/yes', title: 'A' }), /href="\/book\/yes#more-like"/);
  assert.equal(moreLikeLink({ id: 'yes' }), '');
  setMoreLike(null);
  assert.equal(moreLikeLink({ id: 'yes', href: '/book/yes' }), '');
});

test('the block is "More like this", at #more-like, and each tile is the one card: its proof, then its why', async () => {
  const { bookMain } = await import('../scripts/gallery.mjs');
  const card = (id, why) => ({ id, href: `/book/${id}`, title: `T ${id}`, by: `A ${id}`, coverSrc: null, proof: 'Recommended by A Person', why, moreLike: true });
  const html = bookMain({ id: 'x', path: '/book/x', title: 'X', line: 'S', similar: [card('a', 'Also in History'), card('b', ''), card('c', 'Also by A c')] });
  assert.match(html, /<section class="w sec sim" id="more-like" data-more-like aria-labelledby="sim-title">/);
  assert.match(html, /<h2 id="sim-title">More like this<\/h2>/);
  const tiles = html.split('<li class="card" ').slice(1);
  assert.match(tiles[0], /<p class="tr">[^]*Recommended by A Person[^]*<\/p><p class="rs">Also in History<\/p><\/div>/);
  assert.doesNotMatch(tiles[1], /class="rs"/, 'a judged pair: no why, the proof stays');
  assert.match(tiles[1], /Recommended by A Person/);
});

test('a why line naming only people already in the proof line is dropped from the card (Juno on #738)', async () => {
  const { bookCard, whyRepeatsProof } = await import('../scripts/gallery.mjs');
  assert.equal(whyRepeatsProof('Also recommended by Will Larson', 'Recommended by Ken Norton and Will Larson'), true);
  assert.equal(whyRepeatsProof('Also recommended by Larson', 'Recommended by Ken Norton and Will Larson'), true);
  assert.equal(whyRepeatsProof('Also recommended by Shane Parrish', 'Recommended by Ken Norton'), false);
  assert.equal(whyRepeatsProof('Also in Founders and startups', 'Recommended by Ken Norton'), false);
  const card = bookCard({ id: 'x', href: '/book/x/', title: 'X', by: 'A', why: 'Also recommended by Will Larson', proof: 'Recommended by Ken Norton and Will Larson' });
  assert.doesNotMatch(card, /Also recommended by/);
});
