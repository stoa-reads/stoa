// List pages phase 2, search (SPEC-LIST-PAGES §2.1, §3): Discover's "A book you liked" field, a like page's "Start
// from another book", and the search sheet's Lists group. The field and the group read two small build files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { likeResults, readLiked } from '../site/like-find.js';
import { peopleIn, spelledAs } from '../site/search-sheet.js';
import { check } from '../shared/collections/collections.mjs';
import { GALLERY_ONLY } from './mode.mjs';

const at = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => readFileSync(at(p), 'utf8');
const book = (id) => ({ id, title: `T ${id}: a subtitle`, path: `/book/${id}` });

test('the field lists books with a list first, in the order found, then at most two without one, never twice', () => {
  const liked = readLiked({ ids: ['b', 'd', 'e', 7] });
  assert.deepEqual([...liked], ['b', 'd', 'e']);
  const got = likeResults(['a', 'b', 'c', 'b', 'd', 'x', 'e', 'y'].map(book), liked);
  assert.deepEqual(got.listed.map((b) => b.id), ['b', 'd', 'e']);
  assert.deepEqual(got.plain.map((b) => b.id), ['a', 'c']);
  assert.deepEqual(likeResults(['b', 'd', 'e'].map(book), liked, 2).listed.map((b) => b.id), ['b', 'd']);
  assert.equal(readLiked(null).size, 0);
});

test('Lists names a person only when every word typed is in the name', () => {
  const people = [{ href: '/list/ken-norton', name: 'Ken Norton', n: 44 }, { href: 'https://x.example/', name: 'Ken Evil', n: 5 }];
  assert.deepEqual(peopleIn('ken norton', people), [{ href: '/list/ken-norton', label: 'Ken Norton', meta: 'Recommendations', n: 44 }]);
  assert.equal(peopleIn('nort', people).length, 1); // four letters may start a name word
  assert.equal(peopleIn('nor', people).length, 0); // three must be the whole word
  assert.equal(peopleIn('norton leadership', people).length, 0);
  assert.equal(peopleIn('ken', people).length, 1); // an address off the site is never drawn
  assert.equal(peopleIn('', people).length, 0);
});

test('the build writes the books with a list and the people, and both match the pages', { skip: GALLERY_ONLY }, () => {
  const { ids } = JSON.parse(read('site/lists/liked.json'));
  assert.ok(ids.length > 600, `books with a list: ${ids.length}`);
  for (const id of ids) {
    const page = check(JSON.parse(read(`site/like/${id}/rows.json`)));
    assert.ok(page.rows.length >= 3, id);
    assert.doesNotMatch(read(`site/like/${id}/index.html`), /noindex/, id);
  }
  const { people } = JSON.parse(read('site/lists/people.json'));
  assert.ok(people.length >= 1);
  for (const p of people.filter((x) => x.kind !== 'person')) {
    assert.match(p.href, /^\/list\/[a-z0-9-]+$/);
    assert.ok(existsSync(at(`site${p.href}/index.html`)), p.href);
    assert.equal(p.n, check(JSON.parse(read(`site${p.href}/rows.json`))).n);
  }
  // F1 (UX audit Nov 28): every person with a page, after the lists, each with their page's count and first picks.
  const persons = people.filter((x) => x.kind === 'person');
  assert.ok(persons.length > 500, `people: ${persons.length}`);
  assert.ok(people.findIndex((x) => x.kind === 'person') >= people.length - persons.length, 'the lists come first');
  for (const p of persons) {
    assert.match(p.href, /^\/people\/[a-z0-9-]+$/);
    assert.ok(existsSync(at(`site${p.href}/index.html`)), p.href);
    const html = read(`site${p.href}/index.html`);
    assert.ok(html.includes(`>${p.n.toLocaleString('en-US')}\u00a0${p.n === 1 ? 'book' : 'books'} recommended,`), p.href);
    assert.ok(p.picks.length >= 1 && p.picks.length <= 3, p.href);
    for (const id of p.picks) assert.ok(html.includes(`/book/${id}`) || html.includes(`/${id}"`), `${p.href} ${id}`);
  }
  assert.ok(persons.some((p) => p.name === 'Derek Sivers'), 'the audit’s own example');
  // One row per person (Juno on #728): no list shares a person's name.
  const names = new Set(persons.map((p) => p.name.toLowerCase()));
  assert.deepEqual(people.filter((x) => x.kind !== 'person' && names.has(x.name.toLowerCase())), []);
});

test('Discover has the "A book you liked" field, which searches /browse with no script; a like page starts from another book there', { skip: GALLERY_ONLY }, () => {
  const html = read('site/discover/index.html');
  const sec = html.slice(html.indexOf('<section class="dz-s dh-sec" id="liked"'));
  // Links first; the field opens behind "Start from another book", as on a like page (UX-05).
  assert.match(sec, /^<section class="dz-s dh-sec" id="liked" aria-labelledby="dz-l"><h2 class="sh" id="dz-l">If you liked<\/h2><ul class="lp-liked">[^]*?<\/ul><details class="lp-more"><summary>Start from another book<\/summary><form class="lp-find" action="\/browse" role="search"/);
  assert.match(sec, /<label class="vh" for="lpq">A book you liked<\/label><span class="lp-row"><input id="lpq" class="lp-q" type="search" name="q" placeholder="A book you liked"/);
  assert.match(sec, /<button class="lp-x" type="reset" aria-label="Clear">/); // the search bar's clear, not the browser's
  assert.match(sec, /<script type="module" src="\/like-find.js"><\/script>/);
  assert.equal(read('site/like-find.js'), read('shared/discover/like-find.js'));
  // "Open its page" stays inline in its sentence, its tap area 44 px through padding (15 px type: 17 + 2 × 14), never split (Vera, Juno on #499).
  assert.match(read('site/css/reading-room.css'), /\n\.lp-fn a\{padding-block:14px;white-space:nowrap;/);
  for (const id of ['1491', 'the-power-broker']) assert.match(read(`site/like/${id}/index.html`), /<p class="lp-src lp-from"><a href="\/discover#liked">Start from another book<\/a><\/p>/, id);
});

test('a person’s link must be a path on this site: never a protocol-relative //host or /\\host (Forge)', () => {
  const people = [{ name: 'Naval Ravikant', href: '//evil.example/naval' }, { name: 'Naval Ravikant', href: '/\\evil.example/naval' }, { name: 'Naval Ravikant', href: '/recommends/naval' }];
  assert.deepEqual(peopleIn('naval', people).map((p) => p.href), ['/recommends/naval']);
});

test('spelling is a fallback: a query that names a person or a list keeps the typed words only (Rhea, ken norton; F1)', () => {
  const people = [{ name: 'Ken Norton', href: '/list/ken-norton', n: 44 }, { name: 'Marcus Aurelius', href: '/recommends/marcus' }];
  const got = (meant) => ({ books: [{ id: 'genius-at-play' }], authors: [{ name: 'Siobhan Roberts' }], strong: true, meant, readLine: '' });
  // 1. "ken norton": Ken Norton's list, no Genius at Play (a "ken horton" hit) and no line.
  const exact = spelledAs('Ken  Norton', peopleIn('Ken  Norton', people), got('ken horton'));
  assert.equal(exact.line, '');
  assert.deepEqual([exact.got.books, exact.got.authors, exact.got.strong], [[], [], false]);
  // 2. F1 (Juno, Nov 28): a query that matches a person in part is never corrected either ("ken nort", "derek sivers").
  const partial = spelledAs('ken nort', peopleIn('ken nort', people), got('ken horton'));
  assert.deepEqual([partial.line, partial.got.books.length], ['', 0]);
  // 3. A query that names nobody still corrects, and says so ("ken hortn" is no one's name).
  const fixed = spelledAs('ken hortn', peopleIn('ken hortn', people), got('ken horton'));
  assert.equal(fixed.line, 'Showing results for ken horton');
  assert.equal(fixed.got.books.length, 1);
  // No correction: the ask's read line, or nothing.
  assert.equal(spelledAs('grief', [], { ...got(''), readLine: 'Searching for grief' }).line, 'Searching for grief');
  const src = readFileSync(new URL('../shared/discover/search-sheet.js', import.meta.url), 'utf8');
  assert.match(src, /const \{ got, line \} = spelledAs\(q, named, raw\);/);
});

test('F1: a person leads a list, an exact name leads a partial one, and a person row carries their role, count and picks', () => {
  const people = [
    { name: 'Ken Norton', href: '/list/ken-norton', n: 44 },
    { name: 'Ken Norton', href: '/people/ken-norton', kind: 'person', role: 'Executive Coach for Product Leaders', n: 27, picks: ['a', 'b', 'c', 'd'] },
    { name: 'Derek Sivers', href: '/people/derek-sivers', kind: 'person', n: 47, picks: ['x', 7] },
    { name: 'Derek Thompson', href: '/people/derek-thompson', kind: 'person', n: 3, picks: [] },
  ];
  assert.deepEqual(peopleIn('ken norton', people), [
    { href: '/people/ken-norton', label: 'Ken Norton', meta: 'Executive Coach for Product Leaders', n: 27, kind: 'person', picks: ['a', 'b', 'c'] },
    // Beside his person row the list shows no count: never 27 and 44 side by side (Juno, Nov 28).
    { href: '/list/ken-norton', label: 'Ken Norton', meta: 'Recommendations', n: undefined },
  ]);
  // No role: the name alone, never a filler line (Juno on #728). Only string ids are picks.
  assert.deepEqual(peopleIn('derek sivers', people), [{ href: '/people/derek-sivers', label: 'Derek Sivers', meta: '', n: 47, kind: 'person', picks: ['x'] }]);
  assert.deepEqual(peopleIn('derek', people).map((r) => r.href), ['/people/derek-sivers', '/people/derek-thompson']);
  // A corrected spelling never replaces a name (the audit's "derek divers").
  const got = { books: [{ id: 'divers' }], authors: [], strong: true, meant: 'derek divers', readLine: '' };
  assert.deepEqual(spelledAs('derek sivers', peopleIn('derek sivers', people), got), { got: { ...got, books: [], authors: [], strong: false, meant: '' }, line: '' });
});

test('F1: the sheet draws People first, then Picks by {name}, and /browse searches a name as typed with the person on top', () => {
  const src = readFileSync(new URL('../shared/discover/search-sheet.js', import.meta.url), 'utf8');
  assert.match(src, /groups\.push\(group\('ss-gp', 'People', \[rowsOf\('ss-gl', named\.map\(\(r\) => goRow\(r, q\)\)\)\]\)\);\n      if \(picks\.length\) groups\.push\(group\('ss-gk', `Picks by \$\{person\.label\}`/);
  assert.ok(src.indexOf("'People'") < src.indexOf("'Top result'"), 'People before Top result');
  assert.match(src, /await sheetBooks\(ids\)\.catch\(\(\) => \[\]\)/);
  const page = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.match(page, /plain: asWords === q \|\| named\.length > 0/);
  assert.match(page, /el\('h2', 'sh rs-ph', `Picks by \$\{person\.label\}`\)/);
  assert.match(page, /`See all \$\{person\.n\.toLocaleString\('en-US'\)\} picks`/);
  assert.match(page, /amazonFor\(state4 === 'error' \|\| !q \|\| person \? '' :/);
  assert.match(page, /noMatch\(state4 === 'nothing' && !person \? q : '', a\);/);
  assert.match(page, /if \(q && !person\) title\.after\(el\('p', 'rs-ql', headLine\)\);/);
});

test('F1: a person row carries the /people tile’s monogram at 40 px, the same initials, in the sheet and on /browse', async () => {
  const { initials } = await import('../scripts/people.mjs');
  const { initials: sheetInitials } = await import('../site/search-sheet.js');
  for (const n of ['Patrick Collison', 'Antulio Echevarria II', 'Cher', 'Derek Sivers', 'José Ortega y Gasset']) assert.equal(sheetInitials(n), initials(n), n);
  const src = readFileSync(new URL('../shared/discover/search-sheet.js', import.meta.url), 'utf8');
  assert.match(src, /if \(r\.kind === 'person'\) a\.append\(monoTile\(r\.label, a\.ownerDocument\)\);/);
  assert.match(readFileSync(new URL('../site/search.js', import.meta.url), 'utf8'), /if \(r\.kind === 'person'\) link\.append\(monoTile\(r\.label, document\)\);/);
  assert.match(readFileSync(new URL('../shared/discover/menu.css', import.meta.url), 'utf8'), /\.mono\.mono-40\{display:inline-grid;place-items:center;flex:none;width:40px;height:40px;/);
});

test('F1: under Picks by {name} the proof line leads with the searched person; other lines are kept (Juno)', async () => {
  const { miniDocument } = await import('../scripts/mini-dom.mjs');
  globalThis.document = miniDocument({ app: '' });
  const { leadWith } = await import('../site/search.js');
  delete globalThis.document;
  const who = 'Derek Sivers';
  assert.equal(leadWith('Recommended by Ken Norton and 11 more', who), 'Recommended by Derek Sivers and 11 more');
  assert.equal(leadWith('Recommended by Derek Sivers and 11 more', who), 'Recommended by Derek Sivers and 11 more');
  assert.equal(leadWith('Recommended by Ken Norton and Derek Sivers', who), 'Recommended by Derek Sivers and Ken Norton');
  assert.equal(leadWith('Recommended by Ken Norton and Tim Ferriss', who), 'Recommended by Derek Sivers, Ken Norton and Tim Ferriss');
  assert.equal(leadWith('Recommended by Ken Norton', who), 'Recommended by Derek Sivers and Ken Norton');
  assert.equal(leadWith('Recommended by Derek Sivers', who), 'Recommended by Derek Sivers');
  assert.equal(leadWith('Won the National Book Award for Nonfiction, 2011', who), 'Won the National Book Award for Nonfiction, 2011');
  assert.equal(leadWith('', who), '');
  assert.equal(leadWith('Recommended by Ken Norton and 11 more', ''), 'Recommended by Ken Norton and 11 more');
  assert.match(readFileSync(new URL('../site/search.js', import.meta.url), 'utf8'), /trustText: leadWith\(trustAt\(c, by\.get\(id\)\.i\), who\)/);
});
