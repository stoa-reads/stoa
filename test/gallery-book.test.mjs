// The Gallery Book template (WS-19 PR 2): built only with the flag, same facts as the old pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../scripts/books.mjs';
import { galleryOn, GALLERY } from '../scripts/gallery.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const on = build(undefined, undefined, undefined, { gallery: true });
const off = build(undefined, undefined, undefined, { gallery: false });
// Picks live at /book/<id> on the Gallery site, beside the catalogue works (IA.md §4).
const picks = on.topics.flatMap((t) => t.books.map((b) => `site/book/${b.id}/index.html`));
const works = Object.keys(on.files).filter((f) => /^site\/book\/[^/]+\/index\.html$/.test(f) && !picks.includes(f));

test('GALLERY is the switch, and STOA_GALLERY=1 or =0 overrides it for one build', () => {
  assert.equal(galleryOn({}), GALLERY);
  assert.equal(galleryOn({ STOA_GALLERY: 'true' }), GALLERY);
  assert.equal(galleryOn({ STOA_GALLERY: '0' }), false);
  assert.equal(galleryOn({ STOA_GALLERY: '1' }), true);
});

test('with the flag off, the build is the old one: no Gallery page ships', () => {
  for (const [f, html] of Object.entries(off.files)) if (f.endsWith('.html')) assert.ok(!html.includes('/css/gallery.css'), f);
});

test('with the flag on, every pick and catalog page uses the Gallery chrome and never core.css', () => {
  assert.ok(picks.length > 50 && works.length > 500, `${picks.length} picks, ${works.length} works`);
  for (const f of [...picks, ...works]) {
    const html = on.files[f];
    assert.ok(html.includes('/css/tokens.css') && html.includes('/css/gallery.css'), f);
    assert.ok(!html.includes('/css/core.css'), f);
    assert.equal((html.match(/<h1\b/g) || []).length, 1, f);
    assert.ok(html.includes('"@type":"Book"'), f);
    assert.ok(!/data-buy=/.test(html) || (html.includes('class="btn ghost"') && /data-buy="(direct|free)"/.test(html)), `${f}: buy`);
    // A publisher's own edition (SPEC-SHELL §7.9a) carries no tag and no Amazon disclosure.
    if (/data-buy="free"/.test(html) && !/data-buy="direct"/.test(html)) assert.doesNotMatch(html, /Amazon Associate/, `${f}: no disclosure without Amazon`);
  }
});

test('a pick page keeps its facts: reason and sourced proof, no ranking slot, and no club block (WS-23)', () => {
  const html = on.files['site/book/guns-of-august/index.html'];
  assert.match(html, /class="why">The first month of the First World War/);
  // F.1: the header shows the ranking's own why line, verbatim; data-proof keeps the card's proof (WS-53).
  // v8 (Nov 22): two Five Books recommenders lead its why line, read as the card reads it (R3-5, PEOPLE-AND-LISTS §4);
  // their names and sources are in Recommended by below, the prize in Prizes.
  assert.match(html, /class="proof">Recommended by [^<\d][^<]* and [^<]+<\/p>/, 'the why line, plain, naming both (SPEC-SHELL §3; Juno, #687)');
  // Recommenders outrank a prize in the card's proof line (PEOPLE-AND-LISTS §4).
  assert.match(html, /data-proof="Recommended by (?:\d+ people|[^"]+)"/);
  assert.match(html, /<h2 class="sh" id="an-title">Why it’s ranked<\/h2><p class="an-rank">(?:(?:Joint )?#\d+ overall, )?(?:Joint )?#\d+ in <a href="\/subject\/history">History<\/a><\/p><dl class="an-dl"><div><dt>Prizes<\/dt><dd>Finalist for the <a href="https:\/\/www\.nationalbook\.org\/[^"]+" rel="noopener">National Book Award for Nonfiction, 1963/, 'F.3');
  assert.doesNotMatch(html, /class="crumbs"|Catalog details, not a Stoa pick/);
  assert.doesNotMatch(html, /class="rank"|Not yet ranked|class="crumbs"/, 'no ranking slot or breadcrumb (SPEC-SHELL §1, §3)');
  assert.ok(!/For your club|id="club"|Read it with a club|href="\/read\//.test(html), 'no club questions or club CTA');
  assert.match(html, /\/svg> Want to read<\/a>/);
});

// Search-only works (shelf: false) never index, whatever their page shows.
const SEARCH_ONLY = new Set(
  readFileSync(join(root, 'data/catalog/works.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((w) => w.shelf === false).map((w) => `site/book/${w.id}/index.html`),
);
test('catalog pages keep noindex, the verbatim why line and the cover credit', () => {
  for (const f of works) {
    const old = off.files[f];
    const html = on.files[f];
    // Same noindex as the old page, except where the Gallery page shows a sourced quote (About this book, which the old
    // page never drew) beside Stoa's own content: the why line, a Recommended on list or the similar rail (Atlas, Nov 13).
    const lifted = !SEARCH_ONLY.has(f) && /<section class="about"/.test(html) && /<p class="proof">|<section class="book-ev"|<section class="rb"|<section class="w sec sim"/.test(html);
    if (lifted && old.includes('name="robots" content="noindex"')) assert.ok(!html.includes('name="robots" content="noindex"'), f);
    else assert.equal(html.includes('name="robots" content="noindex"'), old.includes('name="robots" content="noindex"'), f);
    assert.equal(html.includes('data-verbatim'), old.includes('data-verbatim'), f);
    if (html.includes('covers.openlibrary.org/b/id/')) assert.ok(html.includes('Covers from <a href="https://openlibrary.org">Open Library</a>'), f);
  }
});

test('shelves on Gallery book pages never show a book without a verified cover', () => {
  for (const f of [...picks, ...works]) {
    const rail = on.files[f].split('id="more-title"')[1] || '';
    assert.ok(!rail.includes('cov-none'), f);
  }
});

test('every site link on a Gallery book page goes to a page that exists', () => {
  const missing = new Set();
  for (const f of [...picks, ...works].slice(0, 400)) {
    for (const [, href] of on.files[f].matchAll(/href="(\/[^"#?]*)/g)) {
      if (/\.(css|js|svg|png|woff2|jpg)$/.test(href)) continue;
      if (href === '/api/session/start') continue; // the Worker's sign-in route (WS-25), not a page
      if (href === '/clubs') continue; // club pages: the app's, through the Worker, in the one-site mode only
      if (href === '/explore') continue; // signed out, Clubs is Find a club: the app's public clubs, through the Worker (P1 #1)
      if (href === '/help') continue;
      if (href === '/today') continue; // Today's book: the Worker's 302 to the UTC day's book (worker/site.js)
      if (href === '/open-source') continue; // the footer's Open source: a 302 to the public repo (catalog-redirects.mjs)
      if (href === '/settings') continue; // Settings: the app's, through the Worker (one site; R3-39)
      if (/^\/(save|read|finished)\//.test(href)) continue; // Want to read, I've read it, Read with a club: the app's, through the Worker (one site; F7) // the footer's Help: the app's help page, through the Worker, in the one-site mode only (UX-14)
      const file = `site${href.replace(/\/$/, '')}/index.html`;
      if (!on.files[file] && !existsSync(join(root, file))) missing.add(href);
    }
  }
  assert.deepEqual([...missing], []);
});

test('type floor: no Gallery text under 15px (Vera, Juno)', () => {
  const css = readFileSync(join(root, 'site/css/tokens.css'), 'utf8');
  for (const [, px] of css.matchAll(/--fs-[a-z0-9]+:\s*(\d+)px/g)) assert.ok(Number(px) >= 15, `${px}px`);
});

test('the hero never says one recommendation twice; the ranked slot reads as a sentence (Juno, #175)', () => {
  const html = on.files['site/book/affluent-society-galbraith/index.html'];
  if (!html.includes('rank-k">Ranked on:')) return; // the export may change; the rule is what matters
  assert.match(html, /Ranked on:<\/span>recommended by (?:<a href="\/by\/john-quiggin">John Quiggin<\/a>|John Quiggin)(?:; [^<.]+ \d{4})*\. <a class="lnk"/); // the name links to /by/ (Vera, #193) // step D added a 1959 NBA finalist row
  assert.ok(!/class="proof">.*Quiggin/.test(html), 'proof line repeats the ranking slot');
});

// ---- Subject template (WS-19 PR 3) ----
const subjectFiles = Object.keys(on.files).filter((f) => f.startsWith('site/subject/'));

test('Theo’s subjects each get a page (Nature and Design retired into their genres, G3), and none is built with the flag off', () => {
  for (const id of ['history', 'biography-and-memoir', 'society', 'politics', 'economics', 'science', 'technology', 'health', 'psychology', 'philosophy'])
    assert.ok(on.files[`site/subject/${id}/index.html`], id);
  for (const id of ['nature', 'design']) assert.ok(!Object.keys(on.files).some((f) => f.startsWith(`site/subject/${id}/`)), id);
  assert.ok(!Object.keys(off.files).some((f) => f.startsWith('site/subject/')));
});

test('WS-64: Psychology at its own address, and no page or link left at the old ones (Design and Nature retired, G3)', () => {
  for (const [slug, old, label] of [['psychology', 'mind', 'Psychology and behavior'], ['design', 'arts', null], ['nature', 'nature', null], ['design', 'design', null]]) {
    if (label) assert.match(on.files[`site/subject/${slug}/index.html`], new RegExp(`<title>${label} books, StoaReads</title>`));
    assert.ok(!Object.keys(on.files).some((f) => f.startsWith(`site/subject/${old}/`)), old);
    // A whole address only: Genres v2's /subject/arts-and-literature is a different page.
    for (const [f, html] of Object.entries(on.files)) if (f.endsWith('.html')) assert.ok(!new RegExp(`href="/subject/${old}["/]`).test(html), f);
  }
  for (const [f, html] of Object.entries(on.files))
    if (f.endsWith('.html')) assert.ok(!/Mind and behavior|Arts and craft|Nature and place/.test(html), f);
});

test('WS-24: Lives is Biography and memoir, at its own address, with no page or link left at /subject/lives', () => {
  const page = on.files['site/subject/biography-and-memoir/index.html'];
  assert.match(page, /<title>Biography and memoir books, StoaReads<\/title>/);
  assert.ok(!Object.keys(on.files).some((f) => f.startsWith('site/subject/lives/')));
  for (const [f, html] of Object.entries(on.files))
    if (f.endsWith('.html')) assert.ok(!html.includes('href="/subject/lives'), f);
});

test('subject pages: filtered states are noindex, every refine link leads to a built page, no coverless tile', () => {
  for (const f of subjectFiles) {
    const html = on.files[f];
    assert.equal(html.includes('name="robots" content="noindex"'), f.includes('/f/'), f);
    for (const [, href] of html.matchAll(/href="(\/subject\/[^"#]*)/g)) assert.ok(on.files[`site${href}/index.html`], `${f} → ${href}`);
    assert.ok(!html.includes('cov-none'), f);
    assert.ok(html.includes('Covers from <a href="https://openlibrary.org">Open Library</a>'), f);
  }
});

test('a subject page lists 20 a page, best first, with a pager and the Refine sheet', () => {
  const html = on.files['site/subject/history/index.html'];
  const rows = html.split('<ul class="rows"')[1].split('</ul>')[0];
  assert.equal((rows.match(/<li class="row[" ]/g) || []).length, 20);
  // 4b: with nothing refined, each ranked row leads with its place in the genre, 1 upwards (Juno's mock 10).
  const n = [...rows.matchAll(/<li class="row row-rk"><span class="rk-n" aria-label="Number (\d+)">\1<\/span>/g)].map((m) => Number(m[1]));
  assert.deepEqual(n, n.map((_, i) => i + 1));
  // The Grade group's slots, filled after the index is built (browse-first.mjs gradeGroups).
  assert.match(html, /<!--grade:fd:history--><\/aside>|<!--grade:fd:history-->/);
  assert.equal(JSON.parse(html.split('class="grid-tiles">')[1].split('</script>')[0]).length, 20, 'the Grid view gets the same 20');
  assert.match(html, /<nav class="pager"/);
  assert.match(html, /id="sheet-refine"/);
  assert.match(html, /aria-current="true">Stoa rank</);
});

test('the book page has one proof line: the strongest prize, with no ranking slot to step aside for (SPEC-SHELL §3)', async () => {
  const { galleryProof } = await import('../scripts/books.mjs');
  const prize = { prize: 'NBCC Award, Biography', year: 2024, status: 'winner', url: 'https://www.bookcritics.org/past-awards/2024/' };
  const other = { prize: 'Pulitzer Prize, Biography', year: 2025, status: 'finalist', url: 'https://www.pulitzer.org/' };
  assert.match(galleryProof({ id: 'w', recognition: [prize] }, null), /NBCC Award/);
  assert.match(galleryProof({ id: 'w', recognition: [other, prize] }, null), /NBCC Award/, 'a win before a finalist');
  assert.equal(galleryProof({ id: 'w', recognition: [] }, null), '', 'no counted evidence, no line');
});

test('a book page says "Author, year", and Why it’s ranked lists each counted recommender once, linked, with the source (Juno #278, F.3)', () => {
  const pick = on.files['site/book/guns-of-august/index.html'];
  assert.match(pick, /<p class="by"><a href="\/author\/[^"]+">Barbara Tuchman<\/a>, 1962<\/p>/);
  const books = Object.entries(on.files).filter(([p]) => /^site\/book\/[^/]+\/index\.html$/.test(p));
  const sourced = books.filter(([, h]) => /<dt>Recommended by<\/dt><dd><a class="ev-who" href="\/by\/[^"]+">[^<]+<\/a>[^]*?<a href="https:[^"]+" rel="noopener">[^<]+<span aria-hidden="true">&nbsp;↗/.test(h));
  assert.ok(sourced.length > 5, `${sourced.length} pages`);
  for (const [p, h] of sourced) {
    const names = [...h.matchAll(/<dd><(?:a|span) class="ev-who"[^>]*>([^<]+)</g)].map((m) => m[1]);
    const rest = (h.match(/<section class="book-ev"[^]*?<\/section>/) || [''])[0];
    for (const n of names) assert.ok(!rest.includes(`>${n}<`), `${p}: ${n} twice`);
  }
});

test('a subject’s lead book is a card with its own proof line, never "picked" (Juno #278, WS-29)', () => {
  const html = on.files['site/subject/history/index.html'];
  const spot = html.match(/<div class="spot">[^]*?<\/div><\/div>/)[0];
  assert.doesNotMatch(spot, /pick/i);
  assert.match(spot, /<p class="spot-t"><a href="\/book\/[^"]+">[^<]+<\/a><\/p>/, 'the featured title is a card title, not a section head (R3-8)');
});

test('the book-page cover is asked for first: fetchpriority, a preload and a preconnect to its host (WS-63 N1b-5)', () => {
  const html = on.files['site/book/logos-that-last-peters/index.html'];
  assert.ok(html, 'book page built');
  const src = html.match(/<div class="bk-c">[\s\S]*?<img [^>]*src="([^"]+)"[^>]*fetchpriority="high"/)?.[1];
  assert.ok(src, 'the cover has fetchpriority="high"');
  assert.ok(html.includes(`<link rel="preload" as="image" href="${src}" fetchpriority="high" />`));
  assert.ok(html.includes(`<link rel="preconnect" href="${new URL(src.replace(/&amp;/g, '&')).origin}" />`));
});

test('book page: on a phone the pair keeps each label on one line (Vera on #371: "Want to read" wrapped at 320)', () => {
  const css = readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(max-width: 599\.98px\) \{\s*\.bk \.bk-acts \.pair \.btn,\s*\.bk \.bk-acts \.pair \.ri \{\s*padding-inline: 8px;\s*gap: 6px;\s*white-space: nowrap;/);
});

test('no book page byline carries a month; the month stays on the First published row (Juno R3-77)', () => {
  const month = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* (?:\d{1,4})(?: BCE)?<\/p>/;
  let withMonth = 0;
  for (const f of [...picks, ...works]) {
    const html = on.files[f];
    const by = /<p class="by">(.*?)<\/p>/.exec(html);
    if (by) assert.doesNotMatch(`${by[1]}</p>`, month, f);
    if (/>First published<[^]*?>(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4}</.test(html)) withMonth += 1;
  }
  assert.ok(withMonth > 50, `${withMonth} pages keep the month on the First published row`);
});
