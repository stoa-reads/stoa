// People pages (sprint-6/specs/PEOPLE-AND-LISTS.md §1–§3, §6; scripts/people.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { parseEvidence } from '../scripts/evidence.mjs';
import { initials, monogram, peopleOf, indexPeople, hasPage, recommendedBy, byPersonIndex, peopleIndexMain, personPageMain, citeLink, peopleMode, PEOPLE, SHOW } from '../scripts/people.mjs';
import { waysItems, setPeopleWay } from '../shared/discover/discover-parts.mjs';

const j = (rows) => rows.map((r) => JSON.stringify(r)).join('\n');
const mention = (i, work, person, doc, extra = {}) => ({
  mention_id: `m${i}`, work_id: work, source_doc_id: doc, evidence_type: 'explicit_recommendation', speaker: { person_id: person },
  extraction_status: 'verified', extraction_confidence: 0.9, match: { status: 'matched' }, ...extra,
});
const doc = (id, url, date, title = 'Five Books interview') => ({ source_doc_id: id, platform: 'web', url, title, source_published: date, conversation_id: id });

function fixture() {
  const docs = [doc('d1', 'https://fivebooks.com/a', '2019-03-02'), doc('d2', 'https://example.org/list', '2021-06-01', 'Best books'), doc('d3', 'https://fivebooks.com/b', '2015-01-01')];
  const people = [
    { person_id: 'p:Q1', name: 'Ada Lovelace', slug: 'ada-lovelace' },
    { person_id: 'p:Q2', name: 'Bo Li', slug: 'bo-li' },
  ];
  const mentions = [
    mention(1, 'book-a', 'p:Q1', 'd1'), mention(2, 'book-b', 'p:Q1', 'd1'), mention(3, 'book-c', 'p:Q1', 'd2'),
    mention(4, 'book-a', 'p:Q2', 'd3'),
    // never counted: a reading, an unverified row, a book with no page, the person's own book
    mention(5, 'book-d', 'p:Q1', 'd2', { evidence_type: 'stated_reading' }),
    mention(6, 'book-e', 'p:Q1', 'd2', { extraction_status: 'pending' }),
    mention(7, 'gone', 'p:Q1', 'd2'),
    mention(8, 'own-book', 'p:Q2', 'd3'),
  ];
  const ev = parseEvidence({ mentions: j(mentions), docs: j(docs), people: j(people), shows: '' });
  return peopleOf(ev, { has: (id) => id !== 'gone', authors: (id) => (id === 'own-book' ? ['Bo Li'] : []) });
}

test('initials: first and last name, suffixes dropped', () => {
  assert.equal(initials('Patrick Collison'), 'PC');
  assert.equal(initials('Antulio Echevarria II'), 'AE');
  assert.equal(initials('Drew Gilpin Faust'), 'DF');
  assert.equal(initials('Cher'), 'C');
  assert.match(monogram('Bo Li', 32), /class="mono mono-32" aria-hidden="true"><b>BL<\/b>/);
});

test('peopleOf: only verified recommendations of books with a page, never a person’s own book', () => {
  const people = fixture();
  const ada = people.find((p) => p.slug === 'ada-lovelace');
  const bo = people.find((p) => p.slug === 'bo-li');
  assert.deepEqual(ada.books.map((b) => b.id).sort(), ['book-a', 'book-b', 'book-c']);
  assert.deepEqual(bo.books.map((b) => b.id), ['book-a']);
  assert.equal(ada.sources.length, 2);
  assert.equal(ada.sources[0].date, '2021-06-01'); // newest first
});

test('a page, a tile and a link need 3 or more verified picks', () => {
  const people = fixture();
  assert.deepEqual(indexPeople(people).map((p) => p.slug), ['ada-lovelace']);
  assert.equal(hasPage(people.find((p) => p.slug === 'bo-li')), false);
  const html = recommendedBy('book-a', byPersonIndex(people));
  assert.match(html, /<h2 class="sh" id="rb-title">Recommended by 2 people<\/h2>/);
  assert.match(html, /<a class="rb-n" href="\/people\/ada-lovelace">Ada Lovelace<\/a>/);
  assert.match(html, /<span class="rb-n">Bo Li<\/span>/); // no page, no dead link
  assert.doesNotMatch(html, /href="\/people\/bo-li"/);
  assert.match(html, /href="https:\/\/fivebooks\.com\/a" rel="noopener noreferrer">Five Books interview, 2\u00a0Mar\u00a02019/);
  assert.doesNotMatch(html, /·/);
  assert.equal(recommendedBy('nobody', byPersonIndex(people)), ''); // never "0 people"
  assert.match(recommendedBy('book-b', byPersonIndex(people)), /Recommended by 1 person</);
});

test('Recommended by: 5 rows, the rest in a closed Show all', () => {
  const docs = [doc('d1', 'https://fivebooks.com/a', '2019-03-02')];
  const people = Array.from({ length: 7 }, (_, i) => ({ person_id: `p:Q${i + 1}`, name: `Person ${i + 1}`, slug: `p-${i + 1}` }));
  const mentions = people.map((p, i) => mention(i, 'book-a', p.person_id, 'd1'));
  const list = peopleOf(parseEvidence({ mentions: j(mentions), docs: j(docs), people: j(people) }));
  const html = recommendedBy('book-a', byPersonIndex(list));
  const [head, rest] = html.split('<details');
  assert.equal(SHOW, 5);
  assert.equal(head.match(/<li>/g).length, 5);
  assert.equal(rest.match(/<li>/g).length, 2);
  assert.match(html, /<details class="rb-more"><summary>Show all 7<\/summary>/);
});

test('index and person page markup', () => {
  const people = fixture();
  const parts = { bookRow: (r) => `<li data-id="${r.id}">${r.cite}</li>`, credit: '' };
  const idx = peopleIndexMain(indexPeople(people), parts);
  assert.match(idx, /<h1 id="pp-t">People<\/h1>/);
  // No tech practitioner in the fixture: the plain lede, which only names founders once they lead (Juno, #687).
  assert.match(idx, /<p class="pp-lede">The books they recommend, with where they said it\.<\/p>/);
  assert.match(idx, /<a class="pp-tile" href="\/people\/ada-lovelace">.*Ada Lovelace.*3 books/);
  assert.doesNotMatch(idx, /<img/); // monograms, never photos
  const ada = people.find((p) => p.slug === 'ada-lovelace');
  const rows = ada.books.map((b) => ({ row: { id: b.id }, cite: citeLink(b.cites[0]) }));
  const page = personPageMain(ada, rows, parts);
  assert.match(page, /3\u00a0books recommended, from\u00a02\u00a0sources/);
  assert.match(page, /<a class="pp-cite" href="https:\/\/fivebooks\.com\/a">Five Books interview, 2019/);
  assert.match(page, /<h2 id="pp-s">Sources<\/h2>/);
});

test('the switch: on by default, overridable per build', () => {
  assert.equal(PEOPLE, 'on');
  assert.equal(peopleMode({}), 'on');
  assert.equal(peopleMode({ STOA_PEOPLE: 'off' }), 'off');
  assert.equal(peopleMode({ STOA_PEOPLE: 'preview' }), 'preview');
  assert.equal(peopleMode({ STOA_PEOPLE: 'bogus' }), 'on');
});

test('the menus’ Ways in gains People last only when the switch says so', () => {
  setPeopleWay(false);
  assert.ok(!waysItems(null, true).some((w) => w.href === '/people'));
  setPeopleWay(true);
  assert.equal(waysItems(null, true).at(-1).href, '/people');
  assert.ok(!waysItems(null).some((w) => w.href === '/people')); // Home's tiles stay as they are
  setPeopleWay(false);
});

test('the build: /people is linked from the menu and each linked person page exists', { skip: !existsSync(new URL('../site/people/index.html', import.meta.url)) }, () => {
  const idx = readFileSync(new URL('../site/people/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(idx, /name="robots"/);
  for (const [, slug] of idx.matchAll(/href="\/people\/([a-z0-9-]+)"/g)) assert.ok(existsSync(new URL(`../site/people/${slug}/index.html`, import.meta.url)), slug);
  assert.match(readFileSync(new URL('../site/index.html', import.meta.url), 'utf8'), /href="\/people"/);
});

test('a recommender with no slug still counts on the book page, as plain text', () => {
  const docs = [doc('d1', 'https://fivebooks.com/a', '2019-03-02')];
  const people = [{ person_id: 'p:Q9', name: 'No Slug' }];
  const list = peopleOf(parseEvidence({ mentions: j([mention(1, 'book-a', 'p:Q9', 'd1')]), docs: j(docs), people: j(people) }));
  const html = recommendedBy('book-a', byPersonIndex(list), { elsewhere: () => '/by/x' });
  assert.match(html, /<span class="rb-n">No Slug<\/span>/);
  assert.deepEqual(indexPeople(list), []);
});

test('People pages preload the 600 face their row titles use (Vera B, VB-71)', { skip: !existsSync(new URL('../site/people/index.html', import.meta.url)) }, () => {
  for (const f of ['../site/people/index.html', '../site/people/drew-gilpin-faust/index.html'])
    if (existsSync(new URL(f, import.meta.url))) assert.match(readFileSync(new URL(f, import.meta.url), 'utf8'), /<link rel="preload" href="\/fonts\/public-sans-latin-600-normal\.woff2" as="font" type="font\/woff2" crossorigin \/>/, f);
});

test('a held show’s guests stay off People and Recommended by (Lenny’s Podcast, Theo)', () => {
  const docs = [{ ...doc('d1', 'https://www.lennyspodcast.com/a', '2024-03-02', 'Episode'), show_id: 'show:lennys-podcast' }, doc('d2', 'https://fivebooks.com/b', '2019-01-01')];
  const people = [{ person_id: 'p:Q1', name: 'Guest One', slug: 'guest-one' }, { person_id: 'p:Q2', name: 'Other Two', slug: 'other-two' }];
  const shows = JSON.stringify({ show_id: 'show:lennys-podcast', name: "Lenny's Podcast" });
  const ev = parseEvidence({ mentions: j([mention(1, 'book-a', 'p:Q1', 'd1'), mention(2, 'book-a', 'p:Q2', 'd2')]), docs: j(docs), people: j(people), shows });
  const list = peopleOf(ev);
  assert.deepEqual(list.map((p) => p.slug), ['other-two']);
  assert.match(recommendedBy('book-a', byPersonIndex(list)), /Recommended by 1 person</);
  assert.deepEqual(peopleOf(ev, { hold: new Set() }).map((p) => p.slug).sort(), ['guest-one', 'other-two']);
});

test('namesById: each book\'s verified recommenders, the lead name first: tech, then most picks, then name (Juno, #687)', async () => {
  const { namesById } = await import('../scripts/people.mjs');
  const c = (id) => ({ id, cites: [{ published: '2020-01-01' }] });
  const m = namesById([
    { name: 'Ann', books: [c('x'), c('y')] },
    { name: 'Bob', books: [c('x')] },
    { name: 'Cy', books: [c('x')] },
    { name: 'Dee', group: 'founder', books: [c('y')] },
  ]);
  assert.deepEqual(m.get('x'), ['Ann', 'Bob', 'Cy'], 'most picks first, then name');
  assert.deepEqual(m.get('y'), ['Dee', 'Ann'], 'a tech practitioner leads');
  assert.equal(m.has('z'), false);
});

test('tech practitioners first: Theo’s group orders the index; the role line shows as written', async () => {
  const { indexPeople, peopleIndexMain, personPageMain, recommendedBy, byPersonIndex } = await import('../scripts/people.mjs');
  const bk = (n) => Array.from({ length: n }, (_, i) => ({ id: `b${i}`, cites: [{ url: `https://s/${i}`, published: '2024-01-01', type: 'recommendation' }] }));
  const people = [
    { key: 'h', slug: 'historian', name: 'Hal Historian', role: null, group: 'academic', books: bk(9), sources: [] },
    { key: 'f', slug: 'founder', name: 'Fay Founder', role: 'Co-founder, Acme', group: 'founder', books: bk(3), sources: [] },
    { key: 'n', slug: 'nobody', name: 'Ned None', role: null, group: null, books: bk(5), sources: [] },
  ];
  assert.deepEqual(indexPeople(people).map((p) => p.slug), ['founder', 'historian', 'nobody'], 'tech first, then most picks');
  const idx = peopleIndexMain(indexPeople(people), { credit: '' });
  assert.match(idx, /Fay Founder<\/span><span class="pp-tr">Co-founder<\/span>/, 'a tile shows the first whole clause (Juno, #687)');
  assert.match(idx, /3 people, with tech builders first\./);
  assert.match(idx, /The books founders, operators, engineers and investors recommend, with where they said it\./);
  assert.doesNotMatch(idx.split('Hal Historian')[1].split('</li>')[0], /pp-tr/, 'no role, no line');
  assert.match(personPageMain(people[1], [], { bookRow: () => '', credit: '' }), /<h1 id="pp-t">Fay Founder<\/h1>\s*<p class="pp-role">Co-founder, Acme<\/p>/);
  assert.match(recommendedBy('b0', byPersonIndex(people)), /Fay Founder<\/a><p class="rb-r">Co-founder<\/p>/);
  assert.match(peopleIndexMain(indexPeople([people[0]]), { credit: '' }), /1 person, most picks first\./, 'no tech practitioner yet: the old order line');
  assert.match(peopleIndexMain(indexPeople(Array.from({ length: 1012 }, () => people[0])), { credit: '' }), /1,012 people, most picks first\./, 'counts read with a comma');
});

test('a tile or row shows a whole clause of the role, never cut mid-phrase; the short role on file wins (Juno, #687)', async () => {
  const { shortRole } = await import('../scripts/people.mjs');
  assert.equal(shortRole({ role: 'American entrepreneur, investor, and software engineer' }), 'American entrepreneur');
  assert.equal(shortRole({ role: 'Chief Executive Officer and Founder - Example Co' }), 'Chief Executive Officer and Founder');
  assert.equal(shortRole({ role: 'Founder – CEO' }), 'Founder');
  assert.equal(shortRole({ role: 'American non-profit businessman' }), 'American non-profit businessman', 'a hyphen inside a word is not a break');
  // A comma inside brackets is not a break (Juno, Dec 9 audit).
  assert.equal(shortRole({ role: 'SaaS founder (KISSmetrics, Crazy Egg), investor' }), 'SaaS founder (KISSmetrics, Crazy Egg)');
  assert.equal(shortRole({ role: 'SaaS founder (KISSmetrics, Crazy Egg)' }), 'SaaS founder (KISSmetrics, Crazy Egg)');
  assert.equal(shortRole({ role: 'Investor, writer', roleShort: 'Investor' }), 'Investor');
  assert.equal(shortRole({ role: null }), null);
});

test('Recommended by lists tech-group people first, then newest source (Juno, #693)', () => {
  const docs = [doc('d1', 'https://fivebooks.com/a', '2019-03-02'), doc('d2', 'https://example.org/b', '2024-05-01')];
  const people = [
    { person_id: 'p:Q1', name: 'Mark Writer', slug: 'mark-writer', group: 'writer' },
    { person_id: 'p:Q2', name: 'Fay Founder', slug: 'fay-founder', group: 'founder' },
  ];
  const mentions = [mention(0, 'book-a', 'p:Q1', 'd2'), mention(1, 'book-a', 'p:Q2', 'd1')];
  const list = peopleOf(parseEvidence({ mentions: j(mentions), docs: j(docs), people: j(people) }));
  const html = recommendedBy('book-a', byPersonIndex(list));
  assert.ok(html.indexOf('Fay Founder') < html.indexOf('Mark Writer'), 'the founder leads though her source is older');
});

test('lead flag (Juno, Nov 24): lead:yes first (tech first), then tech, then the rest; lead:no last', async () => {
  const { namesById, leadTier } = await import('../scripts/people.mjs');
  const c = (id) => ({ id, cites: [{ published: '2020-01-01' }] });
  const many = (n) => [c('x'), ...Array.from({ length: n - 1 }, (_, i) => c(`o${i}`))];
  const m = namesById([
    { name: 'Guest', group: 'founder', lead: 'no', books: many(1) },
    { name: 'Writer', group: 'writer', books: many(9) },
    { name: 'Cal', group: 'academic', lead: 'yes', books: many(4) },
    { name: 'Dan', group: 'founder', books: many(1) },
    { name: 'Sam', group: 'founder', lead: 'yes', books: many(2) },
  ]);
  assert.deepEqual(m.get('x'), ['Sam', 'Cal', 'Dan', 'Writer', 'Guest']);
  assert.equal(leadTier({ group: 'writer', lead: 'no' }), 3);
  assert.equal(namesById([{ name: 'Guest', lead: 'no', books: [c('y')] }]).get('y')[0], 'Guest', 'still leads when alone');
});

test('oneOffLeads: a checked page card led by an unflagged one-pick person is caught; lead:yes and two picks pass', async () => {
  const { oneOffLeads, LEAD_CHECKED } = await import('../scripts/people.mjs');
  const b = (n) => Array.from({ length: n }, (_, i) => ({ id: `b${i}` }));
  const people = [{ name: "Dan O'Neil", books: b(1) }, { name: 'Sam', lead: 'yes', books: b(1) }, { name: 'Ann', books: b(2) }, { name: 'Guest', lead: 'no', books: b(1) }];
  const html = '<li data-proof="Recommended by Dan O&#39;Neil and 2 more"></li><li data-proof="Recommended by Sam"></li><li data-proof="Recommended by Ann and Dan O&#39;Neil"></li><li data-proof="Recommended by Guest"></li>';
  assert.deepEqual(oneOffLeads([['site/index.html', html]], people), [{ path: 'site/index.html', name: "Dan O'Neil", picks: 1 }]);
  assert.ok(LEAD_CHECKED('site/_home/03.txt') && LEAD_CHECKED('site/best/tech-picks/index.html') && !LEAD_CHECKED('site/best/top/index.html'));
});
