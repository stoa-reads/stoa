// The book page's rail on the like lists (SPEC-LIST-PAGES §2.4): the same six as the book's like page, each with its
// stored reason, and no "See all".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { likePicks } from '../scripts/list-pages.mjs';
import { bookMain } from '../scripts/gallery.mjs';
import { tileProofInfo } from '../scripts/tile-proof.mjs';
import { GALLERY_ONLY } from './mode.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const rowOf = (id) => (id === 'gone' ? null : { id });

test('likePicks: the list’s order, at most show, never the book, a repeat, a book with no page or no reason; under min, none', () => {
  const like = { show: 3, min: 2, books: { x: [['x', 1, 'r'], ['a', 1, 'ra'], ['a', 1, 'ra'], ['gone', 1, 'r'], ['b', 1, ''], ['c', 1, 'rc'], ['d', 1, 'rd'], ['e', 1, 're']] } };
  assert.deepEqual(likePicks(like, 'x', rowOf).map((p) => [p.row.id, p.reason]), [['a', 'ra'], ['c', 'rc'], ['d', 'rd']]);
  assert.deepEqual(likePicks({ ...like, books: { x: [['a', 1, 'ra']] } }, 'x', rowOf), []);
  assert.deepEqual(likePicks(null, 'x', rowOf), []);
});

test('six tiles scroll as a rail; five or fewer sit as a row; a reason is a plain line, never the proof dot', () => {
  const card = (id) => ({ id, href: `/book/${id}`, title: `T ${id}`, by: `A ${id}`, coverSrc: null, reason: 'Also in history' });
  const six = bookMain({ id: 'x', path: '/book/x', title: 'X', line: 'S', similar: ['a', 'b', 'c', 'd', 'e', 'f'].map(card) });
  assert.match(six, /<section class="w sec sim" aria-labelledby="sim-title" data-rail>/);
  assert.match(six, /<ul class="rail" role="list">/);
  const three = bookMain({ id: 'x', path: '/book/x', title: 'X', line: 'S', similar: ['a', 'b', 'c'].map(card) });
  assert.match(three, /<ul class="rail few" role="list">/);
  assert.match(three, /<div class="pf"><p class="rs">Also in history<\/p><\/div>/);
  assert.doesNotMatch(three, /class="tr"/);
});

test('a prize reason takes the prize’s short name on a tile', () => {
  assert.equal(tileProofInfo('Also recognized by the National Book Award for Nonfiction').text, 'Also recognized by the National Book Award');
});

test('every book page with a like list shows its like page’s picks, in order, with their reasons, and no See all', { skip: GALLERY_ONLY }, () => {
  const { ids } = JSON.parse(read('site/lists/liked.json'));
  let checked = 0;
  let reasons = 0;
  let engine = 0;
  for (const id of ids) {
    const page = JSON.parse(read(`site/like/${id}/rows.json`));
    const path = `site${page.seed.path}/index.html`;
    if (!existsSync(new URL(`../${path}`, import.meta.url))) continue;
    const html = read(path);
    // More like this takes the block where its neighbours render: test/more-like.test.mjs.
    if (html.includes('data-more-like')) {
      engine++;
      continue;
    }
    const sec = html.slice(html.indexOf('id="sim-title"'), html.indexOf('</section>', html.indexOf('id="sim-title"')));
    assert.ok(html.includes('id="sim-title"'), id);
    const cards = sec.split('<li class="card" ').slice(1);
    assert.deepEqual(cards.map((c) => c.match(/^data-book-id="([^"]+)"/)[1]), page.rows.map((r) => r.id), id);
    const un = (x) => x.replace(/’/g, "'").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    for (const [i, c] of cards.entries()) {
      const proof = c.includes('<p class="tr">');
      const rs = c.match(/<p class="rs">([^<]*)<\/p>/)?.[1];
      assert.ok(!(proof && rs), `${id}: a proof stands alone`);
      if (rs) assert.equal(un(tileProofInfo(page.rows[i].why).text), un(rs), id);
      if (rs) reasons++;
    }
    assert.doesNotMatch(sec.slice(0, sec.indexOf('<ul')), /See all/, id);
    checked++;
  }
  assert.ok(checked + engine > 600, `book pages checked: ${checked}, with More like this: ${engine}`);
  assert.ok(reasons > 200, `reasons shown: ${reasons}`); // fewer since More like this took most book pages (engine 58)
});
