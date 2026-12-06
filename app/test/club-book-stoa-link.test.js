import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';
import { stoaIdOf } from '../src/books.js';
import { stoaBookHref } from '../public/stoa-link.js';

// the owner 12:46Z Dec 1: on a club's book page, the cover and title open the book's own stoareads.com page.
const add = async (who, book) => (await who('POST', '/api/books', book)).body.book;

test('a club book carries its stoareads.com id when Stoa has the book', async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  const americana = await add(org, {
    title: 'Americana: A 400-Year History of American Capitalism',
    authors: ['Bhu Srinivasan'],
  });
  assert.equal(americana.stoaId, 'americana-srinivasan');
  assert.equal((await org('GET', `/api/books/${americana.id}`)).body.book.stoaId, 'americana-srinivasan');
  // A book Stoa doesn't have gets no id, so its page shows no link.
  const mine = await add(org, { title: 'Minutes of the Allotment Society', authors: ['Nobody Atall'] });
  assert.equal(mine.stoaId, null);
});

test("a linked pick's own id wins, and a bad authors field doesn't break the page", () => {
  assert.equal(stoaIdOf({ pick_id: 'americana-srinivasan', title: 'x', authors: '[]' }), 'americana-srinivasan');
  assert.equal(stoaIdOf({ title: 'Americana', authors: 'not json' }), null);
});

test('the link goes to the site, relative in one-site mode, and nowhere without a site', () => {
  const book = { stoaId: 'americana-srinivasan' };
  assert.equal(stoaBookHref(book, {}, '/clubs/x'), '/book/americana-srinivasan/');
  assert.equal(stoaBookHref(book, { site: 'https://stoareads.com' }, ''), 'https://stoareads.com/book/americana-srinivasan/');
  assert.equal(stoaBookHref(book, {}, ''), null);
  assert.equal(stoaBookHref({ stoaId: null }, { site: 'https://stoareads.com' }, ''), null);
});

test('the hero wraps the cover and the title in that link, and only when there is one', () => {
  const src = readFileSync(new URL('../public/shelf.js', import.meta.url), 'utf8');
  assert.match(src, /stoaPage\s*\?\s*h\('a', \{ href: stoaPage, class: 'book-hero-cover'/);
  assert.match(src, /stoaPage \? heroLink\(heroTitle\(book\.title\), stoaPage\) : heroTitle\(book\.title\)/);
});
