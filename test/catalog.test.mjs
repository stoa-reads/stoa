// PLAN.md row 2: the catalog tier in the loader. Done when a 2,500-record fixture builds with 0 errors
// and no thin catalog page is offered to search engines. Records follow ingest/SCHEMA.md (Ledger).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build, readOverlay, firstPublished, recognitionLine } from '../scripts/books.mjs';
import { defaultRecognitionLine } from '../scripts/row.mjs';
import { parseCatalog, problem, indexable, quoteProblem, CATALOG_SUBJECTS, oneRowEach, readCatalog } from '../scripts/catalog.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { OLD_ONLY } from './mode.mjs';

const SUBJECTS = [...CATALOG_SUBJECTS];

/** A synthetic but schema-true work. Deterministic, so the test never flakes. */
function work(i, extra = {}) {
  const year = 1900 + (i % 127);
  return {
    id: `fixture-work-${i}`,
    key: `ol:OL${1000000 + i}W`,
    title: `A History of Thing ${i}`,
    subtitle: i % 3 ? null : `How thing ${i} changed everything`,
    authors: [{ name: `Author ${i % 900}`, ol: `OL${i}A`, wd: null }],
    first_published: { year, date: i % 2 ? `${year}-0${(i % 9) + 1}` : String(year), approx: false, source: 'Open Library work', level: 'work' },
    languages: ['eng'],
    subjects: { home: SUBJECTS[i % SUBJECTS.length], also: [], sub: null, raw: ['History'] },
    facets: { places: [], times: [], people: [] },
    ids: { ol_work: `OL${1000000 + i}W`, isbn13: [`978000000${String(i).padStart(4, '0')}`] },
    editions: [{ key: `OL${i}M`, isbn13: [], publisher: 'Fixture Press', date: `${year + 20}`, format: 'Paperback', pages: 300, cover_id: null, language: 'eng' }],
    cover: i % 4 ? { source: 'openlibrary', id: 100000 + i } : null,
    classification: { votes: { history: 3 }, rule_version: 'test' },
    provenance: [{ source: 'openlibrary', dataset: 'ol_dump_works', record: `/works/OL${1000000 + i}W`, source_modified: '2026-10-01', fields: ['title'] }],
    signal: { readers: 123456 },
    first_ingested: '2026-11-03',
    last_changed: '2026-11-03',
    ...extra,
  };
}

const jsonl = (records) => records.map((r) => JSON.stringify(r)).join('\n') + '\n';
const withCatalog = (text) => build(undefined, undefined, { ...readOverlay(), catalog: text });

test('row 2: a 2,500-work fixture builds with 0 errors, inside the budgets', { skip: OLD_ONLY }, () => {
  const records = Array.from({ length: 2500 }, (_, i) =>
    work(i, i % 50 === 0 ? { description: { text: 'A short, sourced description of the book.', source: 'Open Library', url: `https://openlibrary.org/works/OL${1000000 + i}W` } } : {}),
  );
  const t0 = Date.now();
  const { files, catalog } = withCatalog(jsonl(records));
  const ms = Date.now() - t0;
  assert.equal(catalog.rejected.length, 0, JSON.stringify(catalog.rejected.slice(0, 3)));
  assert.equal(catalog.works.length, 2500);
  const pages = Object.keys(files).filter((p) => p.startsWith('site/book/'));
  assert.equal(pages.length, 2500);
  assert.ok(ms < 30000, `build took ${ms} ms (budget 30 s at 5k, Forge SCALE.md)`);
  for (const p of pages) {
    const html = files[p];
    assert.ok(Buffer.byteLength(html) <= 100 * 1024, `${p} is over 100 KB`);
    assert.ok(!html.includes('signal') && !html.includes('123456'), `${p} leaks the ranking signal`);
    assert.ok(!html.includes('rule_version'), `${p} leaks classification`);
  }
  // Thin pages: noindex unless a sourced description, recognition, or a pick (PLAN §3).
  const indexed = pages.filter((p) => !files[p].includes('<meta name="robots" content="noindex"'));
  assert.equal(indexed.length, 50);
  assert.ok(indexed.every((p) => files[p].includes('Description from <a href="https://openlibrary.org/works/')));
});

test('a catalog page says when the WORK was first published, never an edition date as "published"', { skip: OLD_ONLY }, () => {
  const w = work(7, { first_published: { year: 2006, date: '2006-04', approx: false, source: 'Open Library work', level: 'work' }, editions: [{ key: 'OL1M', isbn13: ['9780691170817'], publisher: 'Princeton University Press', date: '2016-04-05', format: 'Paperback', pages: 544, cover_id: null, language: 'eng' }] });
  const { files } = withCatalog(jsonl([w]));
  const html = files['site/book/fixture-work-7/index.html'];
  assert.ok(html.includes('<p class="book-first">First published Apr 2006</p>'));
  assert.ok(!/published[^<]{0,20}2016/i.test(html), 'edition year shown as published');
  assert.ok(html.includes('<summary>Editions (1)</summary>') && html.includes('Princeton University Press, 2016, Paperback<span class="ed-isbn">ISBN 9780691170817</span>'));
  assert.ok(html.includes('"datePublished":"2006-04"'));
  assert.ok(html.includes('<link rel="canonical" href="https://stoareads.com/book/fixture-work-7" />'));
  assert.equal(firstPublished({ first_published: { year: -350, date: null } }), '350 BCE');
});

test('catalog pages show nothing that cannot work: Save (the app knows every public book, app#183) but no Read, no questions, no why line', () => {
  const { files } = withCatalog(jsonl([work(1)]));
  const html = files['site/book/fixture-work-1/index.html'];
  assert.ok(html.includes('href="/save/fixture-work-1?from=/book/fixture-work-1"'));
  assert.ok(!html.includes('href="/read/'));
  assert.ok(!html.includes('Talk about it') && !html.includes('class="book-why"'));
  assert.ok(!html.includes('>Stoa pick<'), 'no Stoa pick label');
  // The Gallery page dropped the line (Juno #278); the rollback page keeps its own.
  assert.equal(html.includes('Catalog details, not a Stoa pick.'), process.env.STOA_GALLERY === '0');
});

test('bad lines are set aside with a reason, and the rest still build', () => {
  const good = work(1);
  const lines = [
    JSON.stringify(good),
    '{not json',
    JSON.stringify(work(2, { id: 'Bad Id!' })),
    JSON.stringify(work(3, { authors: [] })),
    JSON.stringify(work(4, { first_published: null })),
    JSON.stringify(work(5, { subjects: { home: 'novels', also: [] } })),
    JSON.stringify(work(6, { provenance: [] })),
    JSON.stringify(work(7, { description: { text: 'x '.repeat(61), source: 'OL', url: 'https://openlibrary.org/x' } })),
    JSON.stringify(work(8, { recognition: [{ prize: 'Baillie Gifford Prize', year: 2026, status: 'popular', url: 'https://example.org' }] })),
    JSON.stringify(work(9, { first_published: { year: 2020, date: '2019-05' } })),
    JSON.stringify({ ...good }), // duplicate id
    JSON.stringify(work(11, { key: good.key })), // a second id for the same work
    JSON.stringify(work(10, { hidden: { reason: 'fiction', at: '2026-11-03', rule_version: 'x' } })),
  ].join('\n');
  const { works, rejected } = parseCatalog(lines);
  assert.deepEqual(works.map((w) => w.id), ['fixture-work-1']);
  assert.deepEqual(rejected.map((r) => r.reason), ['not-json', 'bad-id', 'no-author', 'no-first-published', 'unknown-subject', 'no-provenance', 'description-too-long', 'bad-recognition', 'bad-first-published', 'duplicate-id', 'duplicate-key']);
  assert.equal(rejected[0].line, 2);
  assert.ok(!('signal' in works[0]) && !('classification' in works[0]));
});

test('a pick line rides on the existing pick page; a catalog line may not take a pick id', { skip: OLD_ONLY }, () => {
  const picks = new Set(['spqr']);
  const { works, picks: matched, rejected } = parseCatalog(jsonl([work(1, { id: 'spqr', pick: true }), work(3, { id: 'not-a-pick', pick: true })]), picks);
  assert.equal(works.length, 0);
  assert.deepEqual(Object.keys(matched), ['spqr']);
  assert.deepEqual(rejected.map((r) => r.reason), ['pick-unknown']);
  assert.deepEqual(parseCatalog(jsonl([work(2, { id: 'spqr' })]), picks).rejected.map((r) => r.reason), ['id-taken-by-pick']);
  const { files } = withCatalog(jsonl([work(1, { id: 'spqr', pick: true })]));
  assert.ok(!files['site/book/spqr/index.html'], 'a pick never gets a second page');
});

test('indexable: description, recognition or pick, nothing else', () => {
  assert.equal(indexable(work(1)), false);
  assert.equal(indexable(work(1, { pick: true })), true);
  assert.equal(indexable(work(1, { recognition: [{ prize: 'Wolfson History Prize', year: 2026, status: 'shortlist', url: 'https://wolfsonhistoryprize.org.uk/', checked: 'Nov 2026' }] })), true);
  // POLICY §6: a recognition-sourced work keyed by its prize page; it still needs a sourced first-publication year.
  assert.equal(problem(work(1, { key: 'prize:baillie-gifford-2026-some-book' })), null);
  assert.equal(problem(work(1, { key: 'prize:' })), 'bad-key');
  assert.equal(problem(work(1, { key: 'prize:x', first_published: null })), 'no-first-published');
  assert.equal(problem(work(1, { recognition: [{ prize: 'Wolfson History Prize', year: 2026, status: 'shortlist', url: 'https://wolfsonhistoryprize.org.uk/', checked: 'Nov 2026' }] })), null);
});

test('a sourced quote counts toward indexable only with Stoa\'s own content, through the one validator (Atlas, Forge, Nov 13)', () => {
  const quote = { id: 'w1', kind: 'quote', source: 'publisher', text: 'A practical guide to the conversations we avoid.', url: 'https://www.penguinrandomhouse.com/books/331191/', label: 'From the publisher' };
  // The quote alone, or own content alone, is not enough.
  assert.equal(indexable(work(1), { quote }), false);
  assert.equal(indexable(work(1), { own: true }), false);
  assert.equal(indexable(work(1), { quote, own: true }), true);
  // Search-only works never index, whatever they carry.
  assert.equal(indexable(work(1, { shelf: false }), { quote, own: true }), false);
  // The same validator as a work's own description (a source, an https page), with the publisher-quote length:
  // back-cover copy of up to 120 words. A work's own description keeps its 60.
  assert.equal(indexable(work(1), { quote: { ...quote, url: 'http://example.com/' }, own: true }), false);
  assert.equal(indexable(work(1), { quote: { ...quote, source: ' ' }, own: true }), false);
  assert.equal(indexable(work(1), { quote: { ...quote, text: Array(120).fill('word').join(' ') }, own: true }), true);
  assert.equal(indexable(work(1), { quote: { ...quote, text: Array(121).fill('word').join(' ') }, own: true }), false);
  assert.equal(quoteProblem(quote), null);
  assert.equal(quoteProblem({ ...quote, text: Array(61).fill('word').join(' ') }), 'description-too-long');
  assert.equal(quoteProblem({ ...quote, url: '' }), 'bad-description');
  assert.equal(problem(work(1, { description: { ...quote, text: Array(61).fill('word').join(' ') } })), 'description-too-long');
});

test('Read next on a catalog page only says "Same author", and only when it is true', { skip: OLD_ONLY }, () => {
  const a = work(1, { authors: [{ name: 'Mary Beard', ol: null, wd: null }] });
  const b = work(2, { authors: [{ name: 'Mary Beard', ol: null, wd: null }] });
  const c = work(3);
  const { files } = withCatalog(jsonl([a, b, c]));
  assert.ok(files['site/book/fixture-work-1/index.html'].includes('<a href="/book/fixture-work-2">A History of Thing 2</a> <span class="read-next-why">Same author,'));
  assert.ok(!files['site/book/fixture-work-3/index.html'].includes('Read next'));
});

test('with no catalog data, the build is exactly what it was', { skip: OLD_ONLY }, () => {
  const { files, catalog } = build(undefined, undefined, { ...readOverlay(), catalog: '' });
  assert.equal(catalog.works.length, 0);
  assert.ok(!Object.keys(files).some((p) => p.startsWith('site/book/')));
});

test('recognition lines use PLAN row 5 wording; a book page title names no year unless two share a name (UX-11)', () => {
  assert.equal(recognitionLine({ prize: 'Baillie Gifford Prize', year: 2026, status: 'winner', checked: 'Nov 2026' }), 'Winner of the 2026 Baillie Gifford Prize');
  assert.equal(recognitionLine({ prize: 'Baillie Gifford Prize', year: 2026, status: 'shortlist', checked: 'Nov 2026' }), 'Shortlisted for the 2026 Baillie Gifford Prize (as of Nov 2026)');
  const { files } = withCatalog(jsonl([work(1, { first_published: { year: -399, date: null, approx: true, source: 'x', level: 'work' } })]));
  assert.ok(files['site/book/fixture-work-1/index.html'].includes('<title>A History of Thing 1 by Author 1, StoaReads</title>'));
});

test('asOf is the newest real run date in data/catalog/runs, never the clock', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { readAsOf } = await import('../scripts/catalog.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'asof-'));
  assert.equal(readAsOf(dir), null);
  mkdirSync(join(dir, 'runs'));
  writeFileSync(join(dir, 'runs', 'a.json'), JSON.stringify({ today: '2026-11-02' }));
  writeFileSync(join(dir, 'runs', 'b.json'), JSON.stringify({ today: '2026-11-03' }));
  writeFileSync(join(dir, 'runs', 'c.json'), JSON.stringify({ today: '2026-12-01', dry_run: true }));
  writeFileSync(join(dir, 'runs', 'd.json'), '{half');
  assert.equal(readAsOf(dir), '2026-11-03');
});

test('stale pruning keeps paged folders: only index.html files the build no longer makes go', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { staleUnder } = await import('../scripts/books.mjs');
  const base = mkdtempSync(join(tmpdir(), 'stale-'));
  for (const p of ['site/books/history/index.html', 'site/books/history/page/2/index.html', 'site/books/history/page/9/index.html', 'site/book/gone/index.html']) {
    mkdirSync(join(base, p, '..'), { recursive: true });
    writeFileSync(join(base, p), '');
  }
  const files = { 'site/books/history/index.html': '', 'site/books/history/page/2/index.html': '' };
  assert.deepEqual(staleUnder(['site/books', 'site/book'], files, base).sort(), ['site/book/gone/index.html', 'site/books/history/page/9/index.html']);
});

test('row 7: settled lists drop "as of"; the prize line is the link, ordered winner first; Sources say what they support', { skip: OLD_ONLY }, () => {
  assert.equal(recognitionLine({ prize: 'FT Business Book of the Year', year: 2006, status: 'shortlist', checked: 'Nov 2026' }), 'Shortlisted for the 2006 FT Business Book of the Year');
  assert.equal(recognitionLine({ prize: 'Baillie Gifford Prize', year: 2025, status: 'longlist', checked: 'Nov 2026' }), 'Longlisted for the 2025 Baillie Gifford Prize (as of Nov 2026)');
  const w = work(5, {
    last_changed: '2026-11-03',
    provenance: [{ source: 'openlibrary', record: '/works/OL1000005W', fields: ['title', 'authors', 'first_published', 'editions'] }],
    recognition: [
      { prize: 'Longprize', year: 2026, status: 'longlist', url: 'https://example.org/l', checked: 'Nov 2026' },
      { prize: 'Winprize', year: 2020, status: 'winner', url: 'https://example.org/w', checked: 'Nov 2026' },
    ],
  });

  const html = withCatalog(jsonl([w])).files['site/book/fixture-work-5/index.html'];
  assert.ok(html.includes('<h2 id="recog-title">Recognition</h2>'));
  assert.ok(html.indexOf('Winner of the 2020 Winprize') < html.indexOf('Longlisted for the 2026 Longprize'));
  assert.ok(html.includes('<a href="https://example.org/w">Winner of the 2020 Winprize<span aria-hidden="true">&nbsp;↗</span></a>'));
  assert.ok(!html.includes('>Source<'));
  assert.ok(html.includes('Open Library<span aria-hidden="true">&nbsp;↗</span></a><span class="book-src-what">: title, author, dates, editions</span>'));
  assert.ok(html.includes('Updated Nov 2026. Catalog details, not a Stoa pick.'));
  // Keep follows Recognition; More on and Editions come after it.
  assert.ok(html.indexOf('recog-title') < html.indexOf('class="book-extra"'));
});

test("Juno's as-of rule (#571): only a pending result says 'as of', written the house way", () => {
  const k = { prize: 'Kirkus Prize for Nonfiction', year: 2026, status: 'finalist', checked: '2026-11-14' };
  // result_date after the check: still pending
  assert.equal(recognitionLine({ ...k, result_date: '2026-11-20' }), 'Finalist for the 2026 Kirkus Prize for Nonfiction (as of Nov 14, 2026)');
  // result_date passed: final, no qualifier, even for a recent year
  assert.equal(recognitionLine({ ...k, year: 2025, result_date: '2025-10-22' }), 'Finalist for the 2025 Kirkus Prize for Nonfiction');
  // no result_date: the year fallback (checked year or the one before is pending; older is final)
  assert.equal(recognitionLine({ ...k, year: 2025 }), 'Finalist for the 2025 Kirkus Prize for Nonfiction (as of Nov 14, 2026)');
  assert.equal(recognitionLine({ ...k, year: 2023 }), 'Finalist for the 2023 Kirkus Prize for Nonfiction');
  // a winner never carries it
  assert.equal(recognitionLine({ ...k, status: 'winner', result_date: '2026-11-20' }), 'Winner of the 2026 Kirkus Prize for Nonfiction');
  // the list rows (row.mjs) say the same as the book page
  assert.equal(defaultRecognitionLine({ ...k, result_date: '2026-11-20' }), recognitionLine({ ...k, result_date: '2026-11-20' }));
});

test('D-S2-6: data/catalog/PUBLISH limits the published catalog to the subjects that passed QA', async () => {
  const { onlySubjects, readPublish } = await import('../scripts/catalog.mjs');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const a = work(1, { subjects: { home: 'history', also: ['science'], sub: null, raw: [] } });
  const b = work(2, { subjects: { home: 'science', also: [], sub: null, raw: [] } });
  const text = jsonl([a, b]) + 'not json\n';
  assert.equal(onlySubjects(text, null), text, 'no list: every subject');
  const kept = onlySubjects(text, new Set(['history'])).trim().split('\n');
  assert.equal(kept.length, 2, 'history work and the unparsable line (set aside later by parseCatalog)');
  assert.deepEqual(JSON.parse(kept[0]).subjects.also, [], 'an unpublished also-subject is dropped');
  assert.equal(onlySubjects(text, new Set()).trim(), 'not json', 'an empty list publishes no works');
  const dir = mkdtempSync(join(tmpdir(), 'publish-'));
  assert.equal(readPublish(dir), null);
  writeFileSync(join(dir, 'PUBLISH'), '# passed QA 18:45\nhistory\n\nscience # sample 2\n');
  assert.deepEqual([...readPublish(dir)].sort(), ['history', 'science']);
  writeFileSync(join(dir, 'PUBLISH'), '*\n');
  assert.equal(readPublish(dir), null);
  // Built: no science page from history's also-subject when science isn't published.
  const { files } = withCatalog(onlySubjects(jsonl([a]), new Set(['history'])));
  assert.ok(files['site/book/fixture-work-1/index.html'] && !files['site/books/science/f/12m/index.html']);
});

test('fail closed (Sage, #100): once data/catalog/works.jsonl has works, data/catalog/PUBLISH must exist', async () => {
  const { existsSync, readFileSync } = await import('node:fs');
  const dir = new URL('../data/catalog/', import.meta.url);
  const works = new URL('works.jsonl', dir);
  if (!existsSync(works) || !readFileSync(works, 'utf8').trim()) return;
  assert.ok(existsSync(new URL('PUBLISH', dir)), 'data/catalog/PUBLISH lists the subjects that passed QA ("*" for all)');
});

test('needs_check (SCHEMA.md, Atlas): no first-publication date on the page, rows, JSON-LD, search or New; era BCE reads "300 BCE"', { skip: OLD_ONLY }, async () => {
  const { shownFirst } = await import('../scripts/catalog.mjs');
  assert.deepEqual(shownFirst({ year: 2026, date: '2026', level: 'edition', source: 'x', needs_check: 'single-edition-year' }), { year: null, date: null, level: 'unchecked', source: 'x', needs_check: 'single-edition-year' });
  assert.equal(shownFirst({ year: 300, date: null, era: 'BCE', level: 'work', source: 'x' }).year, -300);
  const flagged = work(1, { first_published: { year: 2026, date: '2026-03', approx: false, source: 'x', level: 'work', needs_check: 'single-edition-year' }, subjects: { home: 'history', also: [], sub: null, raw: [] } });
  const fresh = work(2, { first_published: { year: 2026, date: '2026-04', approx: false, source: 'x', level: 'work' }, subjects: { home: 'history', also: [], sub: null, raw: [] } });
  const old = work(3, { first_published: { year: 300, date: null, era: 'BCE', approx: false, source: 'x', level: 'work' } });
  const { files } = build(undefined, undefined, { ...readOverlay(), catalog: jsonl([flagged, fresh, old]), asOf: '2026-11-03' });
  const page = files['site/book/fixture-work-1/index.html'];
  assert.ok(!page.includes('book-first') && !page.includes('First published') && !page.includes('datePublished') && !/\(2026\)<\/title>/.test(page), 'no date on the page or in Book data');
  const history = files['site/books/history/index.html'];
  const row = history.slice(history.indexOf('href="/book/fixture-work-1"'), history.indexOf('</li>', history.indexOf('href="/book/fixture-work-1"')));
  assert.ok(row && !row.includes('2026'), 'no date on its row');
  const recent = files['site/books/history/f/12m/index.html'] || '';
  assert.ok(recent.includes('fixture-work-2') && !recent.includes('fixture-work-1'), 'never in Last 12 months');
  for (const [p, html] of Object.entries(files)) if (p.startsWith('site/books/new/')) assert.ok(!html.includes('/book/fixture-work-1"'), `${p}: never New`);
  // Search (index.mjs) reads works through parseCatalog, so it gets the hidden date too.
  assert.equal(parseCatalog(jsonl([flagged])).works[0].first_published.year, null, 'search shows no year');
  assert.ok(files['site/book/fixture-work-3/index.html'].includes('First published 300 BCE'));
  assert.ok(!files['site/book/fixture-work-3/index.html'].includes('datePublished'), 'no datePublished for a BCE work (Sage)');
});

test('Sage C1/C2/S2 (Wren regress 17:16): edition-level works show no year; Read next at most 3; marketing subtitles dropped', { skip: OLD_ONLY }, async () => {
  const { plainSubtitle } = await import('../scripts/catalog.mjs');
  const ed = { year: 2017, date: '2017', approx: false, source: 'earliest edition publish_date', level: 'edition' };
  const same = (i, extra = {}) => work(i, { authors: [{ name: 'Mary Beard', ol: null, wd: null }], ...extra });
  const rs = [same(1, { first_published: ed, subtitle: 'The New York Times Bestseller' }), same(2, { first_published: ed }), same(3), same(4), same(5)];
  const { files } = withCatalog(jsonl(rs));
  const p1 = files['site/book/fixture-work-1/index.html'];
  assert.ok(!p1.includes('First published') && !p1.includes('(2017)') && !p1.includes(', 2017') && !p1.includes('datePublished'), 'C1: no year on an edition-level page, title or data');
  assert.ok(p1.includes('Same author</span>'), 'C1: Read next reason has no year for an edition-level work');
  assert.ok(!p1.includes('book-sub') && !p1.includes('Bestseller'), 'S2: marketing subtitle dropped');
  assert.equal((p1.match(/class="read-next-why"/g) || []).length, 3, 'C2: Read next shows at most 3');
  for (const s of ['A #1 New York Times bestseller', 'Award-winning history', 'Now a major motion picture', 'The Sunday Times Bestselling account', 'Now a Netflix series']) assert.equal(plainSubtitle(s), null, s);
  for (const s of ['A History of Ancient Rome', 'Number theory for beginners', 'One Man and the Best Laid Plans']) assert.equal(plainSubtitle(s), s, s);
});

test('a source record cited twice is listed once, with every field it supports', () => {
  const wd = { source: 'wikidata', dataset: 'd', record: 'https://www.wikidata.org/wiki/Q1', fields: ['title', 'authors'] };
  const ol = { source: 'openlibrary', dataset: 'd', record: 'https://openlibrary.org/works/OL1W', fields: ['title'] };
  const rows = oneRowEach([wd, ol, { ...wd, fields: ['authors', 'first_published'] }]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].fields, ['title', 'authors', 'first_published']);
  assert.deepEqual(wd.fields, ['title', 'authors'], 'input rows are not mutated');
});

// Round 2: a thin catalog page stays noindex until it carries real sourced content,
// a pick, a sourced description or a sourced recognition. Checked on every built /book page, so padding
// a page with anything else can't lift it into the index.
test('every thin catalog page is noindex and out of the sitemap; only sourced pages may be indexed', () => {
  const site = new URL('../site/', import.meta.url).pathname;
  const sitemap = readFileSync(new URL('../site/sitemap.xml', import.meta.url), 'utf8');
  const works = parseCatalog(readCatalog(new URL('../data/catalog', import.meta.url).pathname)).works;
  assert.ok(works.length > 0, 'the live catalog is built');
  let thin = 0;
  for (const w of works) {
    const path = `${site}book/${w.id}/index.html`;
    if (!existsSync(path)) continue;
    const html = readFileSync(path, 'utf8');
    const noindex = /<meta name="robots" content="noindex" \/>/.test(html);
    // A sourced quote lifts a page only beside Stoa's own content (Atlas, Nov 13): the About this book quote, and the
    // ranking's why line, a Recommended on list or the similar-books rail, as drawn.
    const quoted = /<section class="about"/.test(html) && /<p class="proof">|<section class="book-ev"|<section class="rb"|<section class="w sec sim"/.test(html);
    const index = indexable(w) || (w.shelf !== false && quoted);
    assert.equal(noindex, !index, `${w.id}: noindex exactly when it has no pick, description or recognition, nor a quote beside Stoa's own content`);
    assert.equal(sitemap.includes(`/book/${w.id}<`), index, `${w.id}: in the sitemap only when indexable`);
    if (!index) thin++;
  }
  assert.ok(thin > 0, `checked ${thin} thin pages`);
});

test('a placeholder title never reaches a page (Vera, Nov 12: "Untitled Kim Spear")', () => {
  for (const title of ['Untitled Kim Spear', 'Untitled', '[Untitled]', 'untitled memoir', 'Unknown', 'Unknown title', 'Title unknown', 'No title', 'TBA', 'TBD', 'To be announced', 'Title to be confirmed', 'N/A'])
    assert.equal(problem(work(1, { title })), 'placeholder-title', title);
  for (const title of ['Unknown Valor', 'The Unknown Known', 'Untold', 'Tbilisi', 'A History of Untitled Things', 'Notitle Street'])
    assert.equal(problem(work(1, { title })), null, title);
  const { works, rejected } = parseCatalog(`${JSON.stringify(work(1))}\n${JSON.stringify(work(2, { title: 'Untitled Kim Spear' }))}\n`);
  assert.deepEqual(works.map((w) => w.id), ['fixture-work-1']);
  assert.deepEqual(rejected.map((r) => [r.id, r.reason]), [['fixture-work-2', 'placeholder-title']]);
});
