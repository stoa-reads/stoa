// The home page (web sprint WS-7, IA §3): positioning, search, recent books, this year's prize lists,
// the promoted subjects and one account line, all from the build.
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { build } from '../scripts/books.mjs';
import { curl } from '../site/typo.js';
import { prizeWorks, prizeYear, recentWorks, standingLine, readRanking, HOME_SUBJECTS, HOME_SUBJECT_MIN, HOME_TRIES } from '../scripts/home.mjs';
import { OLD_ONLY } from './mode.mjs';

const { files } = build();
const home = files['site/index.html'];
const main = home.slice(home.indexOf('<!-- books:home -->'), home.indexOf('<!-- /books:home -->'));

test('home: one line of positioning, then a plain search form that works without scripts', { skip: OLD_ONLY }, () => {
  assert.match(main, /<h1 id="title">Where great minds meet\.<\/h1>/);
  assert.match(main, /<form class="home-search" action="\/search" method="get" role="search">/);
  assert.match(main, /<input id="home-q" type="search" name="q"/);
  for (const q of HOME_TRIES) assert.ok(main.includes(`href="/search?q=${encodeURIComponent(q)}"`), q);
  // The hero field is the page's search, so the header doesn't carry a second one (as on /search).
  assert.match(home, /<header class="site-header no-search">/);
  assert.ok(!home.includes('class="header-search"'));
});

test('home: no club brochure, no ranking claim, no hand-picked claim for the whole list', () => {
  for (const gone of ['read together', 'data-sayings', 'id="tour"', 'data-ask']) assert.ok(!home.includes(gone), gone);
  assert.doesNotMatch(main, /ranked by Stoa|picked by hand|best|must-read|#1/i);
  assert.doesNotMatch(main, /Pulitzer/, 'no Pulitzer line until it has a primary cite (Theo §2, DR-29)');
});

test('home: recent nonfiction is the newest six out by the as-of date, linked to their pages', { skip: OLD_ONLY }, () => {
  const cards = [...main.matchAll(/<li class="card[^"]*">\s*<a class="card-link" href="([^"]+)">/g)].map((m) => m[1]);
  assert.equal(cards.length, 6);
  for (const href of cards) assert.ok(files[`site${href}/index.html`], `${href} has a page`);
  assert.match(main, /href="\/books\/new">All recent books/);
});

test('home: the prize slot states a fact per book and links each line to the prize', { skip: OLD_ONLY }, () => {
  const rows = [...main.matchAll(/<li class="row">[\s\S]*?<\/li>/g)].map((m) => m[0]);
  assert.ok(rows.length >= 3 && rows.length <= 5, `${rows.length} rows`);
  const year = main.match(/winning, a (\d{4}) nonfiction prize/)?.[1];
  assert.ok(year, 'the note names the prize year');
  for (const r of rows) assert.match(r, new RegExp(`<p class="row-proof"><a href="https?://[^"]+">(Winner of|Shortlisted for|Finalist for) the ${year} `));
  const w = (recognition) => ({ id: 'x', title: 'X', first: { year: 2025, month: 5 }, recognition });
  const at = '2026-11-03';
  assert.equal(prizeWorks([w([{ prize: 'P', year: 2026, status: 'longlist', url: 'u' }])], at).length, 0, 'a longlist does not count');
  assert.equal(prizeWorks([w([{ prize: 'P', year: 2025, status: 'winner', url: 'u' }])], at).length, 0, 'last year does not count');
  assert.equal(prizeWorks([w([{ prize: 'P', year: 2026, status: 'winner' }])], at).length, 0, 'a line needs its source link');
  assert.equal(prizeWorks([w([{ prize: 'Pulitzer Prize for History', year: 2026, status: 'winner', url: 'u' }])], at).length, 0);
  assert.equal(prizeWorks([w([{ prize: 'P', year: 2026, status: 'shortlist', url: 'u' }])], at).length, 1);
  // January to March reads last year's prizes: the new year has no shortlists yet.
  assert.equal(prizeYear('2027-01-01'), 2026);
  assert.equal(prizeYear('2027-03-31'), 2026);
  assert.equal(prizeYear('2027-04-01'), 2027);
  assert.equal(prizeWorks([w([{ prize: 'P', year: 2026, status: 'winner', url: 'u' }])], '2027-01-01').length, 1);
});

test('home: recent works never include a book still to come', () => {
  const ws = [
    { title: 'Out', first: { year: 2026, month: 10, date: '2026-10-01' } },
    { title: 'Later', first: { year: 2026, month: 12, date: '2026-12-01' } },
    { title: 'Due', first: { year: 2026, month: 9 }, due: { year: 2026, month: 12 } },
  ];
  assert.deepEqual(recentWorks(ws, '2026-11-03').map((w) => w.title), ['Out']);
});

test('home: subjects with 20+ shelved books, in Theo\'s order with his glosses and counts, and an honest account line', { skip: OLD_ONLY }, () => {
  const shown = [...main.matchAll(/<a href="\/books\/([a-z-]+)"><span class="subject-name">[^<]+<\/span><span class="subject-count">([\d,]+) books?<\/span>/g)]
    .map((m) => [m[1], Number(m[2].replace(/,/g, ''))]);
  assert.ok(shown.length >= 7, 'at least the first seven');
  const order = HOME_SUBJECTS.map(([id]) => id);
  assert.deepEqual(shown.map(([id]) => id), order.filter((id) => shown.some(([s]) => s === id)), "Theo's order");
  for (const [id, n] of shown) {
    assert.ok(n >= HOME_SUBJECT_MIN, `${id} has ${n}`);
    assert.ok(main.includes(`<p>${HOME_SUBJECTS.find(([s]) => s === id)[1]}</p>`), id);
  }
  assert.match(main, /<span class="subject-count">[\d,]+ books<\/span>/);
  assert.match(main, /<a class="button secondary" href="\/start">Create an account<\/a>/);
  assert.match(main, /href="\/for-you"/); // one site (R3-39)
});

test('home: a quiet Save on each recent card that the app can save, named for its book', () => {
  // Only books the app can save get one (inApp; every public book once app-books.json ships, #152).
  const all = (main.match(/class="card-save"/g) || []).length;
  const named = [...main.matchAll(/<a class="card-save" href="\/save\/[^?"]+\?from=\/" aria-label="Save [^"]+">/g)].length;
  assert.equal(named, all);
  assert.ok(all <= 6);
});

test('home: every card and prize row has its ranking slot, and the page says how much is ranked', { skip: OLD_ONLY }, () => {
  const ranking = readRanking();
  assert.ok(ranking, 'the export ships with the site');
  const cards = [...main.matchAll(/<li class="card[^"]*">[\s\S]*?<\/li>/g)].map((m) => m[0]);
  const rows = [...main.matchAll(/<li class="row">[\s\S]*?<\/li>/g)].map((m) => m[0]);
  // A ranked work with no card line yet has no slot (standingLine's contract, as on /search); every other card has one.
  for (const c of [...cards, ...rows]) {
    const id = c.match(/href="\/book\/([^"/]+)"/)?.[1];
    if (id && standingLine({ id }, ranking) === '') assert.doesNotMatch(c, /find-standing/, id);
    else assert.match(c, /<p class="find-standing">(Ranked on: [^<]+|Not yet ranked)<\/p>/, c.slice(0, 120));
  }
  // Each card and row carries the line the export gives its own book (the home picks change with the catalog).
  for (const c of [...cards, ...rows]) {
    const id = c.match(/href="\/book\/([^"/]+)"/)?.[1];
    if (!id) continue;
    const line = standingLine({ id }, ranking);
    // The page curls apostrophes (Women's reads Women’s), so compare against the curled line.
    if (line) assert.ok(c.includes(`<p class="find-standing">${curl(line)}</p>`), `${id}: ${line}`);
  }
  assert.equal(standingLine({ id: 'to-overthrow-the-world-mcmeekin' }, { works: { 'to-overthrow-the-world-mcmeekin': { order: 1, basis: [{ kind: 'prize', award_id: 'Hayek Book Prize|2026', result: 'won' }] } } }), 'Ranked on: Won the Hayek Book Prize 2026', "Juno's case");
  const ranked = Object.values(ranking.works).filter((e) => Number.isInteger(e.order) && e.order >= 1).length;
  const m = main.match(/<p class="find-coverage">Ranked so far: ([\d,]+) of ([\d,]+) books<\/p>/);
  assert.ok(m, 'one coverage line');
  assert.equal((main.match(/class="find-coverage"/g) || []).length, 1);
  assert.ok(Number(m[1].replace(/,/g, '')) <= ranked);
  assert.equal(m[2], main.match(/href="\/books">All ([\d,]+) books /)[1], 'the same total as "All N books"');
  // No export: no slot and no coverage line. A ranked work with no card line gets none either.
  assert.equal(standingLine({ id: 'x' }, null), '');
  assert.equal(standingLine({ id: 'x' }, { works: {} }), 'Not yet ranked');
  assert.equal(standingLine({ id: 'x' }, { works: { x: { order: 3, basis: [] } } }), '');
  assert.equal(standingLine({ id: 'x' }, { works: { x: { order: 3, basis: [{ kind: 'recommendation', name: 'A B' }] } } }), 'Ranked on: Recommended by A B');
});

test('home: a search-only book never reaches Recent, the prize slot or the count (Sage, #161)', { skip: OLD_ONLY }, () => {
  const works = readFileSync(new URL('../data/catalog/works.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const searchOnly = works.filter((w) => w.shelf === false);
  assert.ok(searchOnly.length > 0, 'the catalog has search-only works to check against');
  for (const w of searchOnly) assert.ok(!main.includes(`href="/book/${w.id}"`), `${w.id} is search-only and must not be on home`);
  const all = Number(main.match(/All ([\d,]+) books/)[1].replace(/,/g, ''));
  const ranked = main.match(/Ranked so far: [\d,]+ of ([\d,]+) books/);
  if (ranked) assert.equal(Number(ranked[1].replace(/,/g, '')), all);
});
