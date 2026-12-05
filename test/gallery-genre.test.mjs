// Genre and sub-genre pages (SPEC-GENRES-SWITCH §3): which pages there are, what each lists, and that the build
// writes them beside the subject pages without touching one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { genrePlan, genreSlug, readGenreMap, KEPT, MIN_BOOKS, FEW_AT } from '../scripts/gallery-genre.mjs';
import { readGenres } from '../scripts/genres.mjs';
import { subjectMain, subjectStates, subjectPath, PICKS_HEAD, RETIRED } from '../scripts/gallery-subject.mjs';

const GENRES = [
  { id: 'startups', label: 'Startups and entrepreneurship', subs: [['founders', 'Founders'], ['scaling', 'Scaling']] },
  { id: 'history', label: 'History', subs: [['ancient', 'Ancient'], ['modern', 'Modern']] },
  { id: 'religion', label: 'Religion and spirituality', subs: [['faith', 'Faith']] },
];
const rowsOf = (n, prefix) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, title: `T ${prefix}${i}`, by: 'A', year: 2000 + i, path: `/book/${prefix}${i}`, coverSrc: 'https://covers.example/x.jpg', order: i + 1 }));
const fixture = () => {
  const rows = [...rowsOf(7, 's'), ...rowsOf(6, 'h'), ...rowsOf(4, 'r')];
  const map = new Map(rows.map((r) => [r.id, r.id[0] === 's' ? { genre: 'startups', sub: Number(r.id.slice(1)) < 5 ? 'founders' : 'scaling' } : r.id[0] === 'h' ? { genre: 'history', sub: 'ancient' } : { genre: 'religion', sub: 'faith' }]));
  return { rows, map };
};

test('a new genre gets its page and a page for each sub-genre with five books or more', () => {
  const { rows, map } = fixture();
  const plan = genrePlan(GENRES, map, rows, { kept: new Set(['history']) });
  assert.deepEqual(plan.map((p) => p.slug), ['startups', 'startups/founders', 'history/ancient']);
  const [genre, sub] = plan;
  assert.equal(genre.rows.length, 7);
  assert.deepEqual(genre.subs, [
    { label: 'All', href: '/subject/startups', n: 7, current: true },
    { label: 'Founders', href: '/subject/startups/founders', n: 5, current: false },
  ]);
  assert.deepEqual(sub.parent, { label: 'Startups and entrepreneurship', short: 'Startups', href: '/subject/startups' }, 'links use the tile short name (R3-2)');
  assert.equal(sub.subs[1].current, true);
  // Scaling holds two books and Religion four: no page, and no link to either anywhere.
  const links = plan.flatMap((p) => [...p.subs, ...p.others].map((l) => l.href));
  assert.ok(!links.some((h) => /scaling|religion/.test(h)));
});

test('a genre at an old subject address keeps that page: only its sub-genres are built, and "All" carries no count', () => {
  const { rows, map } = fixture();
  const plan = genrePlan(GENRES, map, rows, { kept: new Set(['history']) });
  const sub = plan.find((p) => p.slug === 'history/ancient');
  assert.equal(sub.own, false);
  assert.deepEqual(sub.subs[0], { label: 'All', href: '/subject/history', n: null, current: false });
  assert.ok(plan.find((p) => p.slug === 'startups').others.some((o) => o.href === '/subject/history'));
});

test('the page: "in <genre>" over a sub-genre, the sub-genre line with the current one as text, Stoa\'s picks over the list', () => {
  const { rows, map } = fixture();
  const p = genrePlan(GENRES, map, rows, { kept: new Set(['history']) })[1];
  const states = subjectStates(p.rows);
  const listing = states.get(subjectPath('_', {}));
  const html = subjectMain({ s: { id: p.slug, slug: p.slug, label: p.label, parent: p.parent, subs: p.subs, fewAt: FEW_AT, listHead: PICKS_HEAD, othersLabel: 'Other genres' }, all: listing.rows, listing, page: 1, has: () => true, others: p.others });
  assert.match(html, /<p class="g-in">in <a href="\/subject\/startups">Startups<\/a><\/p><h1 id="title">Founders<\/h1>/, 'the short name in links; only the genre page\'s own H1 keeps the full name (R3-2)');
  assert.match(html, /<strong aria-current="page">Founders <span class="n">5<\/span><\/strong>/);
  assert.match(html, /<a href="\/subject\/startups">All <span class="n">7<\/span><\/a>/);
  assert.match(html, /<h2 class="part-h">Stoa’s picks<\/h2><div class="lst-bar">/);
  assert.match(html, /Other genres/);
  // Five books: under FEW_AT, so no refine tools.
  assert.doesNotMatch(html, /rf-open|class="facets"/);
});

test('a subject page is unchanged by the genre options', () => {
  const rows = rowsOf(9, 'x');
  const states = subjectStates(rows);
  const listing = states.get(subjectPath('_', {}));
  const html = subjectMain({ s: { id: 'history', label: 'History', gloss: 'G.' }, all: listing.rows, listing, page: 1, has: () => true, others: [{ id: 'science', label: 'Science' }] });
  assert.match(html, /<h2 class="vh">History books<\/h2>/);
  assert.match(html, /Other subjects<\/h2><\/div><ul class="subj" role="list"><li><a href="\/subject\/science">/);
  assert.doesNotMatch(html, /g-in|g-subs|part-h/);
});

test('the built site: every planned page exists, old subject pages stay, and no link leads to a missing genre page', { skip: !existsSync(new URL('../site/subject/history/index.html', import.meta.url)) }, () => {
  const cfg = readGenres();
  const map = readGenreMap();
  assert.ok(map.size > 2000);
  const site = (p) => new URL(`../site${p}/index.html`, import.meta.url);
  for (const slug of KEPT) if (!RETIRED[slug]) assert.ok(existsSync(site(`/subject/${slug}`)), `old subject page ${slug}`);
  for (const slug of Object.keys(RETIRED)) assert.ok(!existsSync(site(`/subject/${slug}`)), `retired subject page ${slug} (G3)`);
  const built = cfg.genres.filter((g) => existsSync(site(`/subject/${genreSlug(g.id)}`)));
  assert.ok(built.some((g) => !KEPT.has(genreSlug(g.id))), 'at least one new genre page is built');
  // The natural heirs keep the old address (Atlas, Nov 12).
  assert.equal(genreSlug('strategy'), 'business');
  assert.equal(genreSlug('ai-and-computing'), 'technology');
  assert.ok(!existsSync(site('/subject/strategy')) && !existsSync(site('/subject/ai-and-computing')));
  for (const g of built) {
    const html = readFileSync(site(`/subject/${genreSlug(g.id)}`), 'utf8');
    for (const [, href, n] of html.matchAll(/<a href="(\/subject\/[^"#]+)">[^<]*<span class="n">([\d,]+)<\/span>/g)) {
      assert.ok(existsSync(site(href)), `${href} is linked from ${g.id}`);
      assert.ok(Number(n.replace(/,/g, '')) >= MIN_BOOKS, `${href} lists ${n}`);
    }
    if (!KEPT.has(genreSlug(g.id))) for (const [, href] of html.matchAll(/<ul class="subj" role="list">(.*?)<\/ul>/gs)) for (const [, h] of href.matchAll(/href="([^"]+)"/g)) assert.ok(existsSync(site(h)), `${h} in Other genres`);
  }
});

test('"More in <genre>" follows the picks in the engine\'s order, and a genre with no picks leads with it', () => {
  const { rows, map } = fixture();
  const more = { religion: rowsOf(2, 'q').map((r) => ({ ...r, ranked: true })), startups: [{ id: 'm1', title: 'M1', by: 'B', year: 1990, path: '/book/m1', order: 0 }, { id: 'm0', title: 'M0', by: 'B', year: 2020, path: '/book/m0', order: 7, ranked: true }] };
  for (const id of ['m0', 'm1']) map.set(id, { genre: 'startups', sub: 'founders' });
  for (const id of ['q0', 'q1']) map.set(id, { genre: 'religion', sub: 'faith' });
  // Religion: four picks and two more make six, so it now has a page; its line says the ranked ones come first.
  const plan = genrePlan(GENRES, map, rows, { kept: new Set(['history']), more });
  assert.deepEqual(plan.map((p) => p.slug), ['startups', 'startups/founders', 'history/ancient', 'religion', 'religion/faith']);
  const render = (p) => {
    const picks = p.rows.filter((r) => !r.more);
    const states = subjectStates(picks);
    const listing = states.get(subjectPath('_', {})) || { state: {}, rows: [] };
    return subjectMain({ s: { id: p.slug, slug: p.slug, label: p.label, subs: p.subs, fewAt: FEW_AT, listHead: PICKS_HEAD, more: p.rows.filter((r) => r.more) }, all: listing.rows, listing, page: 1, has: () => true });
  };
  const html = render(plan[0]);
  assert.ok(html.indexOf('Stoa’s picks') < html.indexOf('More in Startups and entrepreneurship'));
  // The engine's order, never re-sorted: M1 (unranked, older) stays ahead of M0 because the list says so.
  const tail = html.slice(html.indexOf('id="more-title"'));
  assert.ok(tail.indexOf('/book/m1') < tail.indexOf('/book/m0'));
  assert.match(tail, /Not yet on Stoa’s shelf\. Ranked books first, then newest first\./);
  assert.doesNotMatch(tail, /ranked<\/h2>|best/i);
  // No picks at all: no picks heading, no count bar, the page leads with "More in".
  const bare = render({ ...plan[3], rows: plan[3].rows.filter((r) => r.more) });
  assert.doesNotMatch(bare, /Stoa’s picks|class="lst-bar"/);
  assert.match(bare, /More in Religion and spirituality<\/h2><p class="part-n">Not yet on Stoa’s shelf\. Ranked books first/);
  const unranked = render({ ...plan[3], rows: plan[3].rows.filter((r) => r.more).map((r) => ({ ...r, ranked: false })) });
  assert.match(unranked, /Not yet on Stoa’s shelf\. Newest first\./);
});

test("the shared genre list matches Theo's genres.json: order, labels, short names, tiles, the lead eight", async () => {
  const { readFileSync } = await import('node:fs');
  const { GENRES, LEAD } = await import('../shared/discover/genres.mjs');
  const data = JSON.parse(readFileSync(new URL('../data/catalog/genres.json', import.meta.url), 'utf8')).genres;
  assert.deepEqual(GENRES.map(({ id, label, short, tile }) => ({ id, label, short, tile })), data.map(({ id, label, short, tile }) => ({ id, label, short, tile })));
  assert.deepEqual(LEAD.map((g) => g.id), data.filter((g) => g.lead).map((g) => g.id));
});
