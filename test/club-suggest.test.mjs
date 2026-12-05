// Suggest to a club from My Shelf and the book page (Juno's spec).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { suggestLabel, possessive } from '../shared/library/club-suggest.js';
import { comClubSuggest } from '../site/my-clubs.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const code = (p) => read(p).replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');

test('the row names the club when there is one, never "my club"', () => {
  assert.equal(suggestLabel([{ club: 'Porch' }]), 'Suggest to Porch');
  assert.equal(suggestLabel([{ club: 'Porch' }, { club: 'Night Owls' }]), 'Suggest to a club');
  assert.equal(possessive('Night Owls'), 'Night Owls’');
  assert.equal(possessive('Porch'), 'Porch’s');
  for (const f of ['shared/library/club-suggest.js', 'site/my-clubs.js']) assert.doesNotMatch(code(f), /my club/i, f);
});

test('My Shelf’s sheet: the row comes right after Open book page, only when the host passes clubSuggest', () => {
  const lib = read('shared/library/library.js');
  const open = lib.indexOf("'Open book page')));");
  const row = lib.indexOf('clubSuggestRow(fresh, site.clubSuggest, clubList, { body })');
  const moves = lib.indexOf('for (const [key, label] of actionsFor(fresh.shelf');
  assert.ok(open > 0 && row > open && moves > row, 'Open book page, then Suggest, then the shelf moves');
  assert.match(read('shared/library/club-suggest.js'), /if \(!clubs \|\| !Array\.isArray\(list\) \|\| !list\.length\) return null;/, 'no club, no row');
  assert.match(read('site/my-books.js'), /site\.clubSuggest = suggestTo/);
});

test('the picker: 44px rows with tile and name; a club holding the book is disabled, with a check, not hidden', () => {
  const js = read('shared/library/club-suggest.js');
  assert.match(js, /disabled: has \|\| null/);
  assert.match(js, /`On \$\{possessive\(c\.club\)\} shelf`/);
  assert.match(js, /'‹ Back'/);
  const css = read('shared/library/library.css');
  assert.match(css, /\.lib-club-pick \{[^}]*min-height: 2\.75rem;/);
  const page = read('site/my-clubs.js');
  assert.match(page, /onShelfMark\(doc, b, c\)/, 'the book page picker marks them too');
  assert.match(read('site/css/gallery.css'), /\.mc-c \{[^}]*gap: var\(--s2\);/);
});

test('comClubSuggest sends only the book’s own details, on the reader’s own membership', async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
    if (url.startsWith('/api/me/suggest/where')) return { ok: true, status: 200, json: async () => ({ memberIds: ['m2'] }) };
    return { ok: true, status: 201, json: async () => ({ bookId: 'b1', club: 'Porch' }) };
  };
  const api = comClubSuggest(Promise.resolve([{ memberId: 'm1', club: 'Porch' }]), fetcher);
  assert.deepEqual(await api.list(), [{ memberId: 'm1', club: 'Porch' }]);
  const book = { title: 'Seeing Like a State', authors: ['James C. Scott'], isbn: '9780300078152', rating: 5, note: 'private', shelf: 'read' };
  assert.deepEqual([...(await api.where(book))], ['m2']);
  assert.equal(calls[0].url, '/api/me/suggest/where?title=Seeing%20Like%20a%20State');
  await api.send(book, { memberId: 'm1', club: 'Porch' });
  assert.deepEqual(calls[1], { url: '/api/me/suggest', method: 'POST', body: { memberId: 'm1', book: { title: 'Seeing Like a State', authors: ['James C. Scott'], isbn: '9780300078152' } } });
  await api.undo({ memberId: 'm1' }, 'b1');
  assert.deepEqual(calls[2], { url: '/api/me/suggest/b1', method: 'DELETE', body: { memberId: 'm1' } });
});
