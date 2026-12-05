// Gallery Collection and Prize pages (WS-19, DESIGN-C §4.2 and §4.5).
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../scripts/books.mjs';
import { COLLECTIONS, prizeSlug, prizesOf, STATUS, familyOf } from '../scripts/gallery-collection.mjs';

const on = build(undefined, undefined, undefined, { gallery: true });
// Only the addresses of the Gallery-off build are kept, so it can be freed before the next build starts: three whole
// builds held at once ran this file out of heap at 7.9k works (Theo, Forge, wide net W3d).
const offPaths = Object.keys(build(undefined, undefined, undefined, { gallery: false }).files);
// / is Discover (Reading Room); the Gallery Home is its rollback, STOA_READING_ROOM=0.
const rollback = build(undefined, undefined, undefined, { gallery: true, readingRoom: false }).files['site/index.html'];
const main = (p) => p.slice(p.indexOf('<main'), p.indexOf('</main>'));
const paths = Object.keys(on.files);

test('collection and prize pages are built only with the flag on', () => {
  assert.ok(!offPaths.some((p) => /^site\/(collection|prize)\//.test(p)));
  for (const c of COLLECTIONS) assert.ok(on.files[`site/collection/${c.id}/index.html`], c.id);
});

test('each collection opens with its reason and a count of only what it shows; no book without a cover', () => {
  for (const c of COLLECTIONS) {
    const m = main(on.files[`site/collection/${c.id}/index.html`]);
    assert.ok(m.includes(`<h1 id="title">${c.label}</h1><p class="lede">${c.reason.replace(/'/g, '&#39;')}</p>`), c.id);
    assert.ok(!m.includes('class="crumbs"'), `${c.id}: no breadcrumb (SPEC-SHELL §1)`);
    assert.ok(!m.includes('cov-none'), c.id);
    const n = Number(m.match(/<p class="count(?:-l)?"[^>]*>([\d,]+) books?(?: in \d+ stages)?(?:<\/p>|<span)/)[1].replace(/,/g, ''));
    const pages = paths.filter((p) => p.startsWith(`site/collection/${c.id}/`) && !p.includes('/f/'));
    const rows = pages.reduce((k, p) => k + (main(on.files[p]).match(/<li class="row(?: row-rk)?">/g) || []).length, 0); // ranked rows carry their place
    assert.equal(rows, n, c.id);
  }
  assert.match(main(on.files['site/collection/long-reads/index.html']), /<p class="rule">Books of more than 400 pages\.<\/p>/);
});

test('hand collections are rows with why lines and no refine bar; rule collections have one', () => {
  for (const id of ['picks', 'start-here', 'the-stoics']) {
    const m = main(on.files[`site/collection/${id}/index.html`]);
    assert.ok(m.includes('class="row-why"') && !m.includes('rf-open'), id);
  }
  assert.ok(main(on.files['site/collection/long-reads/index.html']).includes('rf-open'));
  // Start here: at most one book a subject.
  assert.ok((main(on.files['site/collection/start-here/index.html']).match(/<li class="row(?: row-rk)?">/g) || []).length <= 12);
});

test('Prizes lists every prize with its count, each linked to its page', () => {
  const m = main(on.files['site/collection/prizes/index.html']);
  const menu = m.slice(m.indexOf('prize-menu-title'));
  // A slash in a prize name is a break point, so a long name wraps inside its tile at 320 (Vera on #497).
  assert.match(menu, /Biography\/<wbr>Autobiography/);
  const links = [...menu.matchAll(/<a href="\/prize\/([a-z0-9-]+)">(?:[^<]|<wbr>)+<span>(\d+) books?<\/span>/g)];
  assert.equal(links.length, (menu.match(/<li>/g) || []).length);
  for (const [, slug, n] of links) {
    const page = on.files[`site/prize/${slug}/index.html`];
    assert.ok(page, slug);
    assert.match(page, new RegExp(`<p class="count-l">${n} books? on Stoa</p>`));
  }
});

test('prize pages group by year, newest first, with the status as text and an official list each year', () => {
  const m = main(on.files['site/prize/nbcc-award-biography/index.html']);
  const years = [...m.matchAll(/<h2 id="y-(\d{4})">/g)].map((x) => Number(x[1]));
  assert.ok(years.length >= 2);
  assert.deepEqual(years, [...years].sort((a, b) => b - a));
  assert.equal((m.match(/>Official list</g) || []).length, years.length);
  assert.ok(/<p class="row-meta st">(Won|Finalist|Shortlisted|Longlisted), \d{4}<\/p>/.test(m), "the status under the byline (Juno N1-4)");
  assert.ok(!m.includes('NBCC Award, Biography 20') || !m.includes('class="rank"'), 'the slot never repeats the same prize');
  assert.ok(m.includes('Other NBCC Award categories'));
});

test('prizesOf: one row per book and year, winners first, longlists kept as text, rows without a url left out', () => {
  const w = (id, rec) => ({ id, title: id, recognition: rec });
  const p = prizesOf([
    w('b', [{ prize: 'X Prize', year: 2024, status: 'shortlist', url: 'https://x.org/2024' }]),
    w('a', [{ prize: 'X Prize', year: 2024, status: 'winner', url: 'https://x.org/2024' }, { prize: 'X Prize', year: 2024, status: 'winner', url: 'https://x.org/2024' }]),
    w('c', [{ prize: 'X Prize', year: 2025, status: 'longlist', url: 'https://x.org/2025' }]),
    w('d', [{ prize: 'X Prize', year: 2023, status: 'winner', url: '' }]),
  ]);
  assert.equal(p.length, 1);
  assert.equal(p[0].n, 3);
  assert.deepEqual(p[0].years.map((y) => y.year), [2025, 2024]);
  assert.deepEqual(p[0].years[1].rows.map((r) => r.id), ['a', 'b']);
  assert.equal(STATUS.longlist, 'Longlisted');
  assert.equal(prizeSlug("Women's Prize for Non-Fiction"), 'womens-prize-for-non-fiction');
  assert.equal(prizeSlug('Los Angeles Times Book Prize, Science & Technology'), 'los-angeles-times-book-prize-science-and-technology');
  assert.equal(familyOf('NBCC Award, Biography'), 'NBCC Award');
  assert.equal(familyOf('Stella Prize'), null);
});

test('the rollback Home shows the collection cards, and the menu and "All picks" link to the collections; Discover links Start here and the prizes', () => {
  const rr = on.files['site/index.html'];
  for (const c of ['start-here', 'prizes']) assert.ok(rr.includes(`href="/collection/${c}"`), c);
  const home = rollback;
  const m = main(home);
  for (const c of COLLECTIONS) assert.ok(m.includes(`<a class="coll" href="/collection/${c.id}">`), c.id);
  assert.ok(m.includes('<a class="lnk" href="/collection/picks">All picks</a>'));
  assert.ok(home.includes('href="/collection/prizes"'));
  assert.ok(!m.includes('cov-none'));
});

test('A modern Stoic path: 5 stages in order, 18 books, Start here on Meditations, Truman with its why (WS-22, DESIGN-C §4.2a)', async () => {
  const { collectionStages } = await import('../scripts/books.mjs');
  const html = on.files['site/collection/modern-stoic-path/index.html'];
  assert.ok(html, 'built');
  assert.match(html, /<p class="count-l">18 books in 5 stages<\/p>/);
  assert.deepEqual([...html.matchAll(/<h2 id="stage-(\d)"><span class="step">\1<\/span> ([^<]+)<\/h2>/g)].map((m) => m[2]), ['The Stoics', 'Deciding', 'Attention', 'Leading', 'Craft']);
  assert.equal((html.match(/<li class="row">/g) || []).length, 18);
  assert.match(html, /<p class="row-kick">Start here<\/p><a class="row-t" href="\/book\/meditations">/);
  assert.equal((html.match(/row-kick/g) || []).length, 1);
  assert.match(html, /href="\/book\/truman-mccullough">Truman<\/a>[\s\S]*?<p class="row-why">An ordinary man facing some of the hardest decisions of the century\.<\/p>/);
  assert.ok(!/class="(facets|lst-bar|pager)"/.test(html), 'no refine bar, sort or pager');
  assert.ok(!html.includes('the-obstacle-is-the-way'), 'never a search-only book');
  assert.ok(!html.includes('Not yet ranked'), 'path rows show the slot only when it says what a book was ranked on (Juno)');
  assert.ok(!html.includes('Ranked on:'), 'the proof line alone, never "Ranked on:" (Vera)');
  assert.match(html, /<p class="row-why">[^<]*<\/p><p class="tr"><span>Recommended by [^<]+/, 'why before the proof line (names, or a count where they do not fit: Juno, #687)');
  const { stages } = collectionStages('modern-stoic-path');
  assert.equal(stages.flatMap((s) => s.ids).length, 18);
  assert.equal((html.match(/<a class="sv-s" href="\/save\//g) || []).length, 18, 'every row saves in Stoa, Team of Rivals (a BOOKS-SITE.md pick) too');
  // The Gallery's Collections menu went with its navy header (WS-52a: one Reading Room header on every page).
  assert.match(rollback, /href="\/collection\/modern-stoic-path">A modern Stoic path</, 'rollback /: in the Collections menu');
  assert.match(on.files['site/index.html'], /href="\/collection\/modern-stoic-path"/, 'Discover links the path');
});

test('a path\'s Stage lines are read in order, with its own why lines (DESIGN-C §4.2a)', async () => {
  const { collectionStages } = await import('../scripts/books.mjs');
  const text = '## x | X\nStage: One | Line one. | a, b\nStage: Two | Line two. | c\nWhy: c | Because.\nBooks: a, b, c\n';
  assert.deepEqual(collectionStages('x', text), { stages: [{ name: 'One', line: 'Line one.', ids: ['a', 'b'] }, { name: 'Two', line: 'Line two.', ids: ['c'] }], whys: { c: 'Because.' } });
  assert.equal(collectionStages('y', text), null);
});

test('a BOOKS-SITE.md pick saves in Stoa like any pick: the app finds it in its copy of app-books.json (G1)', () => {
  const page = on.files['site/book/team-of-rivals/index.html'];
  assert.match(page, /<a class="btn" href="\/save\/team-of-rivals\?from=[^"]*" aria-label="Want to read Team of Rivals">/);
  assert.ok(!page.includes('find-keep'), 'no Keep on this device');
  assert.ok(JSON.parse(readFileSync(new URL('../site/app-books.json', import.meta.url), 'utf8')).rows.some((r) => r[0] === 'team-of-rivals'), 'in the list the app saves from');
});
