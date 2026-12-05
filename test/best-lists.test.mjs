// Best of lists (scripts/best-lists.mjs): short ranked lists in place of open-ended
// views, tech and business first, shelf books with a counted proof only, capped, and never shown below their minimum.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { bestLists, LISTS, BEST_LIST_MAX, SHORT_PAGES, TOPIC_MIN, TOPIC_MAX } from '../scripts/best-lists.mjs';
import { check, bestMain, bestIndexMain } from '../shared/collections/collections.mjs';
import { setLists, waysItems, getLists, WAYS } from '../shared/discover/discover-parts.mjs';

const tr = (text) => ({ text, ev: true });
const row = (i, o = {}) => ({ id: `b-${i}`, order: i, year: 2001, tech: 0, recommenders: 1, pages: null, shelf: true, trust: tr(`Recommended by P${i}, and 2 more`), plainTrust: tr(`Recommended by P${i}`), techTrust: null, ...o });

test('every list takes shelf books only, in argmax order unless it sorts, capped at BEST_LIST_MAX', () => {
  const rows = Array.from({ length: 60 }, (_, i) => row(i + 1, { shelf: i % 7 !== 0 }));
  const top = bestLists(rows).find((l) => l.slug === 'top');
  assert.equal(top.n, BEST_LIST_MAX);
  assert.ok(top.rows.every((r) => r.shelf));
  assert.deepEqual(top.rows.map((r) => r.order), [...top.rows.map((r) => r.order)].sort((a, b) => a - b));
  // The list shows the proof line alone (a row's tile has two lines); the book page lists the rest.
  assert.equal(top.rows[0].trust.text, 'Recommended by P2');
});

test('a list below its minimum is left out, never padded', () => {
  const rows = Array.from({ length: 30 }, (_, i) => row(i + 1, { pages: i < 5 ? 120 : 400 }));
  const slugs = bestLists(rows).map((l) => l.slug);
  assert.ok(slugs.includes('top'));
  assert.ok(!slugs.includes('short-reads'), 'five short books is under the minimum');
  assert.ok(!slugs.includes('tech-picks') && !slugs.includes('business'));
});

test('Recommended in tech sorts by tech recommenders and names them in its proof line', () => {
  const rows = Array.from({ length: 20 }, (_, i) => row(i + 1, { tech: i % 3, techTrust: i % 3 ? tr(`Recommended by Founder ${i}`) : null }));
  const t = bestLists(rows).find((l) => l.slug === 'tech-picks');
  assert.ok(t.rows.every((r) => r.tech >= 1));
  assert.deepEqual(t.rows.map((r) => r.tech), [...t.rows.map((r) => r.tech)].sort((a, b) => b - a));
  assert.ok(t.rows.every((r) => /^Recommended by Founder/.test(r.trust.text)));
});

test('Business and Technology pick by genre; Short and essential puts tech picks first', () => {
  const genre = (r) => (r.order % 2 ? 'strategy' : 'ai-and-computing');
  const rows = Array.from({ length: 40 }, (_, i) => row(i + 1, { pages: 200, tech: i === 30 ? 1 : 0 }));
  const lists = bestLists(rows, { genreOf: (id) => genre(rows.find((r) => r.id === id)) });
  assert.ok(lists.find((l) => l.slug === 'business').rows.every((r) => r.order % 2));
  assert.ok(lists.find((l) => l.slug === 'technology').rows.every((r) => !(r.order % 2)));
  const short = lists.find((l) => l.slug === 'short-reads');
  assert.equal(short.rows[0].order, 31, 'the tech pick leads');
  assert.ok(short.rows.every((r) => r.pages < SHORT_PAGES));
});

test('a named list’s rows.json passes check() and draws its own lede, how-we-choose and sibling links', () => {
  const page = { v: 1, kind: 'best', slug: 'business', title: 'The best business books', lede: 'Lede.', how: 'books in Business.', as_of: '2026-11-22', rows: [], others: [{ year: 2026, n: 17 }], lists: [{ slug: 'business', label: 'Best of business' }, { slug: 'top', label: 'Stoa’s top 40' }] };
  check(page);
  const html = bestMain(page, { bookRow: () => '' });
  assert.match(html, /<p class="best-lede">Lede\.<\/p>/);
  assert.match(html, /How we choose: books in Business\. Nothing is paid for or hand-picked\./);
  assert.match(html, /<a href="\/best\/top">Stoa’s top 40<\/a><a href="\/best\/2026">Best of 2026<\/a>/);
  assert.doesNotMatch(html, /href="\/best\/business"/, 'no link to itself');
  assert.throws(() => check({ ...page, slug: '2026' }), /bad best header/);
  assert.throws(() => check({ ...page, lede: undefined }), /bad best header/);
});

test('Ways in becomes the lists once the build sets them, and the classic six without', () => {
  const before = waysItems(null).map((w) => w.href);
  assert.deepEqual(before, WAYS.filter((w) => w.href).map((w) => w.href));
  setLists(LISTS.map((l) => ({ ...l, n: 20 })));
  try {
    const hrefs = waysItems(null).map((w) => w.href);
    assert.deepEqual(hrefs.slice(0, 2), ['/best/tech-picks', '/best/business'], 'tech and business first');
    assert.ok(!hrefs.includes('/collection/prizes') && !hrefs.includes('/discover?ranked=1'));
    assert.ok(hrefs.includes('/collection/modern-stoic-path'));
    assert.equal(getLists().length, LISTS.length);
  } finally {
    setLists(null);
  }
});

test('the built lists: shelf books with a proof, each under the page budget, linked from Ways in', { skip: !existsSync(new URL('../site/best/top/rows.json', import.meta.url)) }, () => {
  const rank = JSON.parse(readFileSync(new URL('../data/rank/ranking.json', import.meta.url), 'utf8')).works;
  for (const l of LISTS) {
    const url = new URL(`../site/best/${l.slug}/rows.json`, import.meta.url);
    if (!existsSync(url)) continue;
    const j = check(JSON.parse(readFileSync(url, 'utf8')));
    assert.ok(j.rows.length >= l.min && j.rows.length <= BEST_LIST_MAX, l.slug);
    for (const r of j.rows) assert.ok(r.proof && rank[r.id]?.basis?.length, `${l.slug}: ${r.id}`);
    const html = readFileSync(new URL(`../site/best/${l.slug}/index.html`, import.meta.url));
    assert.ok(html.length <= 100 * 1024, `${l.slug} is over 100 KB`);
  }
});

test('the whole set leans to tech readers: every list puts tech picks first, the bar unchanged', () => {
  const rows = Array.from({ length: 60 }, (_, i) => row(i + 1, { tech: i % 5 === 4 ? 1 : 0, recommenders: 3, pages: 120, year: 2021 }));
  const genreOf = () => 'startups';
  for (const l of bestLists(rows, { genreOf })) {
    const t = l.rows.map((r) => r.tech >= 1);
    assert.equal(t.indexOf(false) === -1 ? t.length : t.indexOf(false), t.filter(Boolean).length, `${l.slug}: tech picks lead`);
    assert.ok(l.rows.every((r) => rows.includes(rows.find((x) => x.id === r.id))), `${l.slug}: only rows that qualified`);
  }
});

test('Ways in: Investing takes Short and essential’s tile once it qualifies, so Home keeps 8 tiles (discovery lists, Nov 23)', async () => {
  const { setLists, waysItems } = await import('../shared/discover/discover-parts.mjs');
  const l = (slug) => ({ slug, label: slug, gloss: '', n: 20 });
  const base = ['tech-picks', 'business', 'technology', 'top', '2020s', 'short-reads'].map(l);
  try {
    setLists(base);
    assert.ok(waysItems(null).some((w) => w.href === '/best/short-reads'), 'without Investing, Short and essential stays');
    setLists([...base, l('investing')]);
    const hrefs = waysItems(null).map((w) => w.href);
    assert.ok(hrefs.includes('/best/investing'));
    assert.ok(!hrefs.includes('/best/short-reads'), 'Investing takes its tile');
    assert.equal(hrefs.length, 7, 'six lists plus the Stoic path, Best of the year left out here');
  } finally {
    setLists(null);
  }
});

// Topic lists (more, more specific Ways in): shelf books by sub-genre, TOPIC_MIN to TOPIC_MAX.
test('topic lists take their sub-genres, cap at TOPIC_MAX and stay out below TOPIC_MIN', () => {
  const subs = { 'founders-and-startups': 30, 'habits-and-productivity': TOPIC_MIN - 1 };
  const rows = []; const sub = {};
  for (const [s, n] of Object.entries(subs)) for (let i = 0; i < n; i++) { const r = row(rows.length + 1); rows.push(r); sub[r.id] = s; }
  const lists = bestLists(rows, { subOf: (id) => sub[id] || null });
  const company = lists.find((l) => l.slug === 'building-a-company');
  assert.equal(company.group, 'topic');
  assert.equal(company.n, TOPIC_MAX);
  assert.ok(company.rows.every((r) => sub[r.id] === 'founders-and-startups'));
  assert.ok(!lists.some((l) => l.slug === 'focus-and-habits'), 'one under the minimum is left out');
  assert.ok(lists.filter((l) => l.slug !== 'building-a-company').every((l) => l.group === 'main'));
});

test('a narrow topic that ships takes its books out of the broader one', () => {
  const rows = []; const sub = {};
  const add = (s, n) => { for (let i = 0; i < n; i++) { const r = row(rows.length + 1); rows.push(r); sub[r.id] = s; } };
  add('negotiation', TOPIC_MIN); add('leading-and-managing', TOPIC_MIN);
  const lists = bestLists(rows, { subOf: (id) => sub[id] || null });
  const neg = lists.find((l) => l.slug === 'negotiation');
  const lead = lists.find((l) => l.slug === 'leading-and-persuading');
  assert.equal(neg.n, TOPIC_MIN);
  assert.ok(lead.rows.every((r) => sub[r.id] === 'leading-and-managing'), 'negotiation books left the parent');
  // Below the minimum, negotiation stays folded into the parent.
  const fewer = rows.filter((r) => sub[r.id] !== 'negotiation' || r.order < rows.find((x) => sub[x.id] === 'negotiation').order + 2);
  const folded = bestLists(fewer, { subOf: (id) => sub[id] || null });
  assert.ok(!folded.some((l) => l.slug === 'negotiation'));
  assert.ok(folded.find((l) => l.slug === 'leading-and-persuading').rows.some((r) => sub[r.id] === 'negotiation'));
});

test('the /best index lists each group, years as a compact grid with a full accessible name', () => {
  const html = bestIndexMain([
    { title: 'By topic', items: [{ href: '/best/negotiation', label: 'Negotiation', gloss: 'Getting to a deal.', n: 9 }] },
    { title: 'By year', items: [{ href: '/best/2019', label: 'Best of 2019', short: '2019', n: 1 }] },
  ]);
  assert.match(html, /<h1 id="best-t">All lists<\/h1>/);
  assert.match(html, /<ul class="best-idx">.*Negotiation.*9 books.*Getting to a deal\./s);
  assert.match(html, /<ul class="best-idx bi-years"><li><a href="\/best\/2019" aria-label="Best of 2019, 1 book">2019<\/a>/);
});
