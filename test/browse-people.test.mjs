// Browse split from Discover: Browse is its own header link, with Books (/browse) and People
// (/browse/people) tabs; People is /people's tiles with a name field, a Role filter and a sort.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { siteHeader } from '../shared/discover/site-header.mjs';
import { searchField } from '../shared/discover/discover-parts.mjs';
import { browseTabs } from '../scripts/gallery-browse.mjs';
import * as S from '../scripts/browse-people.mjs';
import * as C from '../site/browse-people.js';
import { miniDocument } from '../scripts/mini-dom.mjs';

const site = (f) => new URL(`../site/${f}`, import.meta.url);
const built = existsSync(site('browse/people/index.html'));
const read = (f) => readFileSync(site(f), 'utf8');

// The header's own links; the bottom bar (nav.nb, #748) after it marks its tab separately (barTab).
const barTab = (html) => (html.match(/<a class="nb-a" href="([^"]+)"[^>]*aria-current="page">[\s\S]*?<span>([^<]+)<\/span>/) || []).slice(1).reverse().join(' ');
const current = (html) => [...html.split('<nav class="nb"')[0].matchAll(/<a [^>]*href="([^"]+)"[^>]*aria-current="page"[^>]*>([^<]*)</g)].map((m) => `${m[2]} ${m[1]}`);

test('the header: Browse is its own link after Discover, on wide screens and in the phone menu', () => {
  const h = siteHeader({ current: '' });
  assert.match(h, /aria-label="Discover menu">[\s\S]*?<\/span><a href="\/browse">Browse<\/a>/);
  assert.match(h, /<a class="pm-a" href="\/discover">Discover<\/a>\n\s*<details class="pm-d"><summary>Genres<\/summary>[\s\S]*?<\/details>\n\s*<a class="pm-a" href="\/browse">Browse<\/a>/);
});

test('the header marks Browse on Browse, and Discover (not Browse) on Discover, People and Best of', () => {
  assert.deepEqual(current(siteHeader({ current: 'browse' })), ['Browse /browse', 'Browse /browse']);
  // /discover, /people and /best pass 'list': Discover on a wide screen and the phone's top-bar Discover, as before.
  assert.deepEqual(current(siteHeader({ current: 'list' })), ['Discover /discover', 'Discover /discover', 'Discover /discover']);
  assert.deepEqual(current(siteHeader({ current: 'under' })), ['Discover /discover', 'Discover /discover']);
  assert.equal(barTab(siteHeader({ current: 'browse' })), 'Browse /browse');
  for (const c of ['list', 'under']) assert.equal(barTab(siteHeader({ current: c })), 'Discover /discover', c);
  for (const c of ['browse', 'list', 'discover', 'nf']) assert.match(siteHeader({ current: c }), /<header class="hd hd-noq">/, c);
  assert.match(siteHeader({ current: 'under' }), /<header class="hd">/);
});

test('the tabs: Books and People, plain links that carry a typed query', () => {
  assert.equal(browseTabs('books'), '<nav class="bw-tabs" aria-label="Browse"><a href="/browse" data-carry-q aria-current="page">Books</a><a href="/browse/people" data-carry-q>People</a></nav>');
  assert.match(browseTabs('people'), /<a href="\/browse\/people" data-carry-q aria-current="page">People<\/a>/);
  assert.match(read('browse-q.js'), /closest\('a\[data-carry-q\]'\)/);
});

test('the People field is its own: its words, and data-own so the books search sheet never opens on it', () => {
  const f = searchField({ id: 'q', icon: '', label: 'Search people', placeholders: S.PEOPLE_PLACEHOLDERS, own: true });
  assert.match(f, /placeholder="Search people by name or role" data-placeholders="Search people by name or role\|Search people" data-own /);
  assert.doesNotMatch(searchField({ id: 'q', icon: '' }), /data-own/);
  assert.match(read('search-field.js'), /input\.hasAttribute\?\.\('data-own'\)\) return;/);
});

test('the build and the script share labels, and draw one tile the same way (/people\'s .pp-tile)', () => {
  assert.deepEqual(C.ROLE_LABELS, S.ROLE_LABELS);
  assert.deepEqual(C.PEOPLE_SORTS, S.PEOPLE_SORTS);
  globalThis.document = miniDocument({ app: '' });
  try {
    for (const p of [
      { href: '/people/derek-sivers', name: 'Derek Sivers', role: 'Started CD Baby', n: 47 },
      { href: '/people/cher', name: 'Cher', n: 1 },
      { href: '/people/x', name: 'Antulio Echevarria II', role: 'A & B <c>', n: 1200 },
    ])
      assert.equal(C.tile(document, p).outerHTML, S.personTile(p));
  } finally {
    delete globalThis.document;
  }
});

const PEOPLE = [
  { name: 'Derek Sivers', role: 'Started CD Baby', group: 'founder', n: 47 },
  { name: 'Ken Norton', role: 'Executive Coach for Product Leaders', group: 'product', n: 27 },
  { name: 'Marc Andreessen', role: 'American entrepreneur', group: 'investor', n: 8 },
  { name: 'Ryan Holiday', role: 'American writer', group: 'writer', n: 62 },
  { name: 'Émile Zola', role: 'Novelist', n: 3 },
];

test('filter: each word starts a word of the name or role; roles keep any picked; sorts', () => {
  const names = (st) => C.filterPeople(PEOPLE, { q: '', roles: [], sort: 'stoa', ...st }).map((p) => p.name);
  assert.deepEqual(names({}), PEOPLE.map((p) => p.name), 'builders first is the order given');
  assert.deepEqual(names({ q: 'derek' }), ['Derek Sivers']);
  assert.deepEqual(names({ q: 'ken n' }), ['Ken Norton']);
  assert.deepEqual(names({ q: 'american' }), ['Marc Andreessen', 'Ryan Holiday']);
  assert.deepEqual(names({ q: 'emile' }), ['Émile Zola'], 'accents fold');
  assert.deepEqual(names({ q: 'ivers' }), [], 'a word must start a word');
  assert.deepEqual(names({ roles: ['investor', 'founder'] }), ['Derek Sivers', 'Marc Andreessen']);
  assert.deepEqual(names({ sort: 'picks' }), ['Ryan Holiday', 'Derek Sivers', 'Ken Norton', 'Marc Andreessen', 'Émile Zola']);
  assert.deepEqual(names({ sort: 'az' }), ['Derek Sivers', 'Émile Zola', 'Ken Norton', 'Marc Andreessen', 'Ryan Holiday']);
});

test('the address: defaults left out, unknown values dropped, a round trip keeps the state', () => {
  assert.equal(C.writeState({ q: '', roles: [], sort: 'stoa' }), '');
  assert.equal(C.writeState({ q: 'ken n', roles: ['founder', 'investor'], sort: 'picks' }), '?q=ken+n&role=founder,investor&sort=picks');
  assert.deepEqual(C.readState(new URLSearchParams('?q=ken+n&role=founder,investor&sort=picks')), { q: 'ken n', roles: ['founder', 'investor'], sort: 'picks' });
  assert.deepEqual(C.readState(new URLSearchParams('?role=wizard,founder,founder&sort=best')), { q: '', roles: ['founder'], sort: 'stoa' });
});

test('the heading says what is shown', () => {
  assert.equal(C.headFor({ q: '', roles: [] }, 1058, 1058), 'All people');
  assert.equal(C.headFor({ q: 'ken', roles: [] }, 3, 1058), '3 people for “ken”');
  assert.equal(C.headFor({ q: 'derek', roles: [] }, 1, 1058), '1 person for “derek”');
  assert.equal(C.headFor({ q: 'zzz', roles: [] }, 0, 1058), 'No people for “zzz”');
  assert.equal(C.headFor({ q: '', roles: ['founder'] }, 120, 1058), '120 founders');
  assert.equal(C.headFor({ q: '', roles: ['founder'] }, 1, 1058), '1 founder');
  assert.equal(C.headFor({ q: '', roles: ['founder', 'investor'] }, 140, 1058), '140 people');
});

test('built: /browse has the tabs above its bar, Books current', { skip: !built && 'no build' }, () => {
  const h = read('browse/index.html');
  assert.match(h, /<nav class="bw-tabs" aria-label="Browse"><a href="\/browse" data-carry-q aria-current="page">Books<\/a>[\s\S]*?<\/nav>\n\s*<form class="big-q sf" role="search" action="\/browse"/);
  assert.deepEqual(current(h).filter((x) => x.startsWith('Browse ')), ['Browse /browse', 'Browse /browse']);
  assert.ok(!current(h).some((x) => x.startsWith('Discover ')), 'Discover is not marked on Browse');
});

test('built: /discover keeps its own page, no tabs, Discover marked', { skip: !built && 'no build' }, () => {
  const h = read('discover/index.html');
  assert.doesNotMatch(h, /bw-tabs/);
  assert.ok(current(h).includes('Discover /discover'));
  assert.ok(!current(h).some((x) => x.startsWith('Browse ')));
});

test('built: /browse/people, noindex, People current, the first 48 people as /people orders them, its script', { skip: !built && 'no build' }, () => {
  const h = read('browse/people/index.html');
  const j = JSON.parse(read('lists/people.json')).people.filter((p) => p.kind === 'person');
  assert.match(h, /<meta name="robots" content="noindex" \/>/);
  assert.match(h, /<script type="module" src="\/browse-people.js"><\/script>/);
  assert.match(h, /<a href="\/browse\/people" data-carry-q aria-current="page">People<\/a>/);
  assert.match(h, /data-own /);
  const tiles = [...h.matchAll(/<a class="pp-tile" href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tiles, j.slice(0, S.PEOPLE_FIRST).map((p) => p.href));
  const groups = new Set(j.map((p) => p.group).filter(Boolean));
  assert.ok(groups.size >= 5 && [...groups].every((g) => Object.hasOwn(S.ROLE_LABELS, g)), 'people carry their register group, one the Role filter knows');
  assert.ok(Buffer.byteLength(h) < 100 * 1024, 'under 100 KB');
});

test('one route to People on a phone: the menu has Browse, not a second People row (Juno, #747)', () => {
  assert.doesNotMatch(siteHeader({ current: '' }), /<a class="pm-a" href="\/people">/);
});

test('tech builders get a People page from one cited pick; everyone else from three', async () => {
  const { hasPage } = await import('../scripts/people.mjs');
  const p = (group, n) => ({ slug: 'x', group, books: Array(n).fill('b') });
  for (const g of ['founder', 'operator', 'engineer', 'product', 'investor']) assert.ok(hasPage(p(g, 1)), g);
  for (const g of ['writer', 'academic', 'other', undefined]) {
    assert.ok(!hasPage(p(g, 2)), String(g));
    assert.ok(hasPage(p(g, 3)), String(g));
  }
  assert.ok(!hasPage({ group: 'founder', books: ['b'] }), 'no slug, no page');
});
