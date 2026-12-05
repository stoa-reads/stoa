import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, parseBooks, siteTopics, FICTION_TOPICS, bookNotes, bookLength, bookPage, TALK_BEFORE, inApp } from '../scripts/books.mjs';
import { curlHtml } from '../site/typo.js';
import { OLD_ONLY } from './mode.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const md = read('data/BOOKS.md');
const allTopics = parseBooks(md);
// What the site builds: BOOKS.md plus the site-only files (D-N3), fiction left out.
const topics = build().topics;
// Pick pages are /books/<topic>/<book>; /books/new/<subject> and /books/new/<year> share the shape (row 4).
const isPickPage = (p) => /^site\/books\/[^/]+\/[^/]+\/index\.html$/.test(p) && !p.startsWith('site/books/new/');
const esc = (s) => s.replaceAll('&', '&amp;').replaceAll("'", '&#39;').replaceAll('"', '&quot;');

test('BOOKS.md parses into its topics, with every book row', () => {
  assert.ok(allTopics.length >= 10);
  const rows = md.split('\n').filter((l) => /^\| [a-z0-9-]+ \|/.test(l) && !l.startsWith('| id |'));
  assert.equal(allTopics.reduce((n, t) => n + t.books.length, 0), rows.length);
  const ids = allTopics.flatMap((t) => t.books.map((b) => b.id));
  assert.equal(new Set(ids).size, ids.length, 'book ids are unique');
  for (const t of allTopics) {
    assert.ok(t.gloss, `${t.id} has a gloss`);
    assert.ok(t.books.length >= 5, `${t.id} has books`);
  }
});

test('the generated pages match data/BOOKS.md (run node scripts/books.mjs)', async () => {
  const { files } = build(md);
  // /browse gets its first screen after the index is built (scripts/browse-first.mjs, npm run books).
  // Discover's New and worth reading count is filled in there too, from the built index (DZ-1), and Home's (R3-6).
  const { firstScreen, withFirstScreen, withRecentCount, gradeGroups, withGradeGroups } = await import('../scripts/browse-first.mjs');
  // and then /browse's three head scripts inline (scripts/browse-inline.mjs).
  const { inlined } = await import('../scripts/browse-inline.mjs');
  const json = async (u) => JSON.parse(read(`site${u}`));
  // Genre pages get their Grade groups there too, from the built index (Juno, Nov 28).
  const groups = files['site/browse/index.html'] ? await gradeGroups(files['site/browse/index.html'], json) : new Map();
  const after = async (path, body) =>
    path.startsWith('site/subject/') ? withGradeGroups(body, groups)
      : path === 'site/browse/index.html' ? inlined(withFirstScreen(body, await firstScreen(body, json))).html
      : /^site\/(discover\/index\.html|index\.html|_home\/\d+\.txt)$/.test(path) ? withRecentCount(body, await json('/search-index.json')) // Home too (R3-6)
      : body;
  for (const [path, body] of Object.entries(files)) assert.equal(read(path), await after(path, body), `${path} is out of date`);
});

test('each topic page shows exactly its books, with the exact title, author and reason', { skip: OLD_ONLY }, () => {
  for (const t of topics) {
    const page = read(`site/books/${t.id}/index.html`);
    assert.equal((page.match(/<li class="pick[ "]/g) || []).length, t.books.length, t.id);
    for (const b of t.books) {
      assert.ok(page.includes(curlHtml(`<h2 class="pick-title"><a href="/books/${t.id}/${b.id}">${esc(b.title)}</a></h2>`)), `${b.id} title`);
      assert.ok(page.includes(curlHtml(`<p class="pick-by">${esc(b.author)}, ${esc(b.year)}</p>`)), `${b.id} author`);
      assert.ok(page.includes(curlHtml(`<p class="pick-why">${esc(b.why)}</p>`)), `${b.id} reason`);
      assert.ok(inApp(b) ? page.includes(`href="/save/${b.id}?from=/books/${t.id}"`) : !page.includes(`/save/${b.id}?`), `${b.id} save link`);
    }
  }
});

test('the topics page links every topic, and each topic links all the others', { skip: OLD_ONLY }, () => {
  const index = read('site/books/index.html');
  for (const t of topics) {
    assert.ok(index.includes(`href="/books/${t.id}"`));
    const page = read(`site/books/${t.id}/index.html`);
    assert.ok(page.includes(`<a href="/books/${t.id}" aria-current="page">`), `${t.id} marks itself`);
    for (const o of topics) assert.ok(page.includes(`href="/books/${o.id}"`));
  }
});

test('every books page has its own title, description, canonical and og tags', { skip: OLD_ONLY }, () => {
  const titles = new Set();
  for (const path of ['site/books/index.html', ...topics.map((t) => `site/books/${t.id}/index.html`)]) {
    const page = read(path);
    const title = page.match(/<title>([^<]+)<\/title>/)[1];
    assert.ok(!titles.has(title), `${path} title is unique`);
    titles.add(title);
    for (const tag of ['name="description"', 'property="og:title"', 'property="og:description"', 'property="og:url"', 'rel="canonical"'])
      assert.ok(page.includes(tag), `${path} has ${tag}`);
  }
  // Picks only, or with catalog books listed too (then only the Picks are claimed as hand-picked, #93).
  assert.ok(titles.has('Good books on history, picked by hand, StoaReads') || titles.has('Good books on history: Stoa picks and more nonfiction, StoaReads'));
});

test('books pages load nothing from other sites and need no script to show books', { skip: OLD_ONLY }, () => {
  for (const t of topics) {
    const page = read(`site/books/${t.id}/index.html`);
    // Open Library and Google Books covers (catalog rows) are the only allowed hosts, as in the CSP and seo.test.
    const own = page
      .replace(/<img [^>]*src="https:\/\/covers\.openlibrary\.org\/b\/id\/[^"]+"/g, '')
      .replace(/<img [^>]*src="https:\/\/books\.google\.com\/books\/content\?id=[A-Za-z0-9_-]{6,20}&amp;printsec=frontcover&amp;img=1&amp;zoom=[123]"/g, '');
    assert.doesNotMatch(own, /<(img|script|iframe|source)[^>]+src="https?:/);
    assert.doesNotMatch(page, /<link rel="(stylesheet|preload|icon)"[^>]+href="https?:/);
    assert.doesNotMatch(page, /href="[^"]*(amazon|bookshop\.org|affiliate)/i);
  }
});

test('notes show checked prizes and a free copy only where a Gutenberg number is given', () => {
  assert.deepEqual(bookNotes('Pulitzer Prize, 1975. Over 1,000 pages.'), {
    prizes: ['Pulitzer Prize, 1975.'],
    free: null,
    pages: null,
    length: null,
    lengthLabel: null,
  });
  assert.equal(bookNotes('Gutenberg 205.').free, 'https://www.gutenberg.org/ebooks/205');
  assert.equal(bookNotes('Public domain; Gutenberg number to verify before linking.').free, null);
});

test('every page header, menu and footer links to the books', { skip: OLD_ONLY }, () => {
  for (const p of ['index', 'start/index', 'open-source/index', 'privacy/index', 'terms/index', 'changelog/index', '404']) {
    const page = read(`site/${p}.html`);
    assert.ok(page.includes('<nav class="site-nav" aria-label="Main"><a href="/books">'), `${p} nav`);
    assert.ok(page.includes('<nav class="menu-sheet" aria-label="Menu"><a href="/books">'), `${p} menu`);
  }
  // WS-7 header (SPEC §3): Books and New, a search field on every page but /search, Your list and Sign in. Clubs
  // left the .com menus with the one sign-in (#270, signed-in-header.test.mjs); Your list shows once signed in.
  for (const p of ['index', 'books/index', 'books/philosophy/index', 'book/your-inner-fish-shubin/index']) {
    const page = read(`site/${p}.html`);
    assert.ok(page.includes('<nav class="site-nav" aria-label="Main"><a href="/books"') && page.includes('<a href="/books/new">New</a></nav>'), `${p} nav`);
    if (p !== 'index') assert.ok(page.includes('<form class="header-search" action="/search" method="get" role="search">'), `${p} header search`); // home: the hero field

    assert.ok(page.includes('<a class="header-link list-link" href="/me/shelf" data-signed-in-only>Your list</a>'), `${p} Your list`);
  }
  assert.ok(read('site/book/your-inner-fish-shubin/index.html').includes('<header class="site-header compact">'), 'book pages fold the phone search');
  const search = read('site/search/index.html');
  assert.ok(search.includes('<header class="site-header no-search">') && !search.includes('header-search'), '/search has one search field');
});

test('V-005: each topic shows exactly one "Start here" book, first, matching BOOKS.md (or SUBJECTS.md)', { skip: OLD_ONLY }, () => {
  const shelves = read('data/SUBJECTS.md') || md;
  for (const t of topics) {
    const line = shelves.split('\n## ').find((s) => s.startsWith(`${t.id} |`)).match(/^Start here:\s*([a-z0-9-]+)\s*$/m);
    assert.ok(line, `${t.id} has a Start here line`);
    assert.equal(t.start, line[1]);
    assert.equal(t.books[0].id, t.start, `${t.id} lists its start-here book first`);
    const page = read(`site/books/${t.id}/index.html`);
    assert.equal((page.match(/>Start here</g) || []).length, 1, `${t.id} labels one book`);
    const first = page.slice(page.indexOf('<li class="pick'), page.indexOf('</li>', page.indexOf('<li class="pick')));
    assert.ok(first.includes(`id="${t.start}"`) && first.includes('Start here'), `${t.id} labels the first book`);
  }
  assert.throws(() => parseBooks(md.replace('Start here: meditations', 'Start here: walden')), /not a book in stoics/);
});

test('V-005: "How we pick" is at the foot of /books and every topic page, under 40 words', { skip: OLD_ONLY }, () => {
  for (const path of ['site/books/index.html', ...topics.map((t) => `site/books/${t.id}/index.html`)]) {
    const page = read(path);
    const note = page.match(/<p class="how-we-pick" id="how-we-pick">(.+?)<\/p>/);
    assert.ok(note, `${path} has the note`);
    assert.ok(note[1].replace(/<[^>]+>/g, '').split(/\s+/).length < 40);
  }
});

test('S-003: length shows only with a source, as a band', { skip: OLD_ONLY }, () => {
  assert.deepEqual(bookLength('Pages: 608 (first edition, Wikipedia: https://en.wikipedia.org/wiki/SPQR).'), {
    pages: 608,
    length: 'long',
    lengthLabel: 'Long read, about 608 pages',
  });
  assert.equal(bookLength('Pages: 199 (first edition, x).').length, 'short');
  assert.equal(bookLength('Pages: 300 (first edition, x).').lengthLabel, 'Medium length, about 300 pages');
  assert.equal(bookLength('Under 50 pages. Gutenberg 45109.').lengthLabel, 'Short read, under 50 pages');
  // A page count without a source is not a length.
  assert.equal(bookLength('About 300 pages.').length, null);
  for (const line of md.split('\n').filter((l) => /\bPages: \d+/.test(l)))
    assert.match(line, /Pages: \d+ \(first edition, Wikipedia: https:\/\/en\.wikipedia\.org\/wiki\/\S+\)\./, line.slice(0, 40));
  const spqr = read('site/books/history/index.html');
  assert.ok(spqr.includes('<span class="book-note book-length">Long read, about 608 pages</span>'));
});

test('S-005: every book has Save and Read with a club, as plain links', { skip: OLD_ONLY }, () => {
  for (const t of topics) {
    const page = read(`site/books/${t.id}/index.html`);
    for (const b of t.books) {
      if (!inApp(b)) continue; // site-only books: no app links yet (#66)
      assert.ok(page.includes(`href="/save/${b.id}?from=/books/${t.id}"`), `${b.id} save`);
      assert.ok(page.includes(`href="/read/${b.id}?from=/books/${t.id}"`), `${b.id} read with a club`);
    }
  }
});

test('S-J04: command blocks on the old site’s /open-source can be scrolled by keyboard and are named', () => {
  const html = readFileSync(new URL('../pages/open-source.html', import.meta.url), 'utf8');
  const pres = html.match(/<pre[^>]*>/g);
  assert.ok(pres.length >= 2);
  for (const pre of pres) assert.match(pre, /tabindex="0" role="region" aria-label="[^"]+"/);
});

test('S-S02: a Start here fact shows under its book with its source, and a fact without one stops the build', () => {
  const withFact = topics.filter((t) => t.startBecause);
  assert.ok(withFact.length >= 5, "5 of the 12 subjects have a sourced fact; new shelves wait for Cooper's sourced lines");
  const { files } = build(undefined, undefined, undefined, { gallery: false }); // the old shelf pages
  for (const t of topics) {
    const page = files[`site/books/${t.id}/index.html`];
    const lines = page.match(/<a class="book-note book-proof" /g) || [];
    if (!t.startBecause) {
      assert.equal(lines.length, 0, t.id);
      continue;
    }
    // One fact, on the Start here book only, with a link to where it was read.
    assert.equal(lines.length, 1, t.id);
    assert.match(t.startBecause.url, /^https:\/\//);
    const start = page.slice(page.indexOf(`id="${t.start}"`));
    const item = start.slice(0, start.indexOf('</li>'));
    // One meta line (Juno, #146): the fact is the link, worded as recorded, and names its source.
    assert.ok(item.includes(curlHtml(`<a class="book-note book-proof" href="${esc(t.startBecause.url)}">${esc(t.startBecause.text.replace(/\.$/, ''))}<span class="sr-only"> (source: ${esc(t.startBecause.source)})</span><span aria-hidden="true">&nbsp;↗</span></a>`)), t.id);
    assert.equal((item.match(/<p class="pick-notes">/g) || []).length, 1, `${t.id}: one meta line`);
  }
  const leonardo = topics.find((t) => t.id === 'lives').startBecause; // BOOKS.md's biography fact, carried to Lives (same Start here book)
  assert.equal(leonardo.url, 'https://en.wikipedia.org/wiki/Leonardo_da_Vinci_(Isaacson_book)');
  const bad = '## x | X\nA gloss.\nStart here: a\nStart here because: Very good.\n| id | Title | Author | Year | Why | Notes |\n|---|---|---|---|---|---|\n| a | A | B | 2000 | C | |\n';
  assert.throws(() => parseBooks(bad), /needs a source/);
});

test('L2-01: every book has its own page, with only checked facts, its actions and a way on', { skip: OLD_ONLY }, () => {
  const { files } = build();
  const all = topics.flatMap((t) => t.books.map((b) => [t, b]));
  assert.equal(Object.keys(files).filter(isPickPage).length, all.length);
  for (const [t, b] of all) {
    const page = files[`site/books/${t.id}/${b.id}/index.html`];
    assert.ok(page, b.id);
    assert.ok(page.includes(curlHtml(`<title>${esc(b.title)} by ${esc(b.author)}, ${t.about ? `a good book on ${esc(t.about)}` : `a good ${t.one}`}, StoaReads</title>`)), `${b.id} title`);
    assert.ok(page.includes(`<link rel="canonical" href="https://stoareads.com/books/${t.id}/${b.id}" />`), `${b.id} canonical`);
    assert.ok(page.includes(curlHtml(`<h1 id="title">${esc(b.title)}</h1>`)), `${b.id} h1`);
    assert.ok(page.includes(curlHtml(`<p class="book-why">${esc(b.why)}</p>`)), `${b.id} why`);
    const from = `?from=/books/${t.id}/${b.id}`;
    // Every book page leads with Buy and Save (SPEC §2); every public book is in the app's catalog (app#183).
    // Read with a club only for the books the app's own list knows.
    assert.ok(page.includes(`href="/save/${b.id}${from}"`), `${b.id} save`);
    assert.equal(page.includes(`href="/read/${b.id}${from}"`), inApp(b), `${b.id} read`);
    // Up to four more from the shelf, Start here first, never this one; then all of them and the next shelf.
    const more = t.books.filter((o) => o.id !== b.id).slice(0, 4);
    for (const o of t.books) assert.equal(page.includes(`href="/books/${t.id}/${o.id}"`), more.includes(o), `${b.id} -> ${o.id}`);
    assert.ok(page.includes(`href="/books/${t.id}">All ${t.books.length} `), `${b.id} all`);
    // One filled button: Buy (SPEC §2). Save is the outlined one beside it.
    const main = page.slice(page.indexOf('<main'), page.indexOf('</main>'));
    assert.equal((main.match(/class="button(?: buy)?"/g) || []).length, 1, `${b.id} one filled button`);
    assert.match(main, /class="button buy"/, `${b.id} Buy is the filled one`);
    assert.match(page, /class="next-shelf"/);
    // Structured data names the book and adds a page count only when BOOKS.md sources one.
    const ld = JSON.parse(page.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]);
    assert.equal(ld.name, b.title);
    assert.equal([ld.author].flat().map((p) => p.name).join(' and '), b.author.replace(/\s*,\s*/g, ' and '));
    assert.equal('numberOfPages' in ld, /\bPages: \d+ \(/.test(b.notes), `${b.id} pages`);
    // A Start here fact only on the Start here book.
    assert.equal(page.includes('class="book-start"'), b.id === t.start && Boolean(t.startBecause), `${b.id} because`);
  }
});

test('L2-02: every book page has its three questions, and the rules hold', { skip: OLD_ONLY }, async () => {
  const { parseQuestions } = await import('../scripts/books.mjs');
  const { parseSiteBooks } = await import('../scripts/site-data.mjs');
  const qs = parseQuestions(`${read('data/QUESTIONS.md')}\n${read('data/QUESTIONS-SITE.md')}`, [...allTopics, { books: parseSiteBooks(read('data/BOOKS-SITE.md')) }]);
  const { files } = build();
  for (const t of topics)
    for (const b of t.books) {
      assert.equal(qs[b.id].length, 3, b.id);
      const page = files[`site/books/${t.id}/${b.id}/index.html`];
      for (const q of qs[b.id]) {
        assert.ok(page.includes(curlHtml(`<li>${esc(q).replaceAll('<', '&lt;')}</li>`)) || page.includes(curlHtml(`<li>${esc(q)}</li>`)), `${b.id}: ${q}`);
        assert.ok(q.endsWith('?') && q.length <= 140, q);
        // No quotations: a quoted span longer than a phrase would be the book's words, not ours.
        assert.ok(!/[“"][^”"]{40,}[”"]/.test(q), `${b.id} quotes: ${q}`);
      }
    }
  const ids = topics.flatMap((t) => t.books.map((b) => b.id));
  assert.throws(() => parseQuestions('### not-a-book\n- Why?\n- How?\n- What?\n', topics), /not a book/);
  assert.throws(() => parseQuestions(`### ${ids[0]}\n- Why?\n- How?\n`, topics), /exactly three/);
  assert.throws(() => parseQuestions(`### ${ids[0]}\n- A statement.\n- How?\n- What?\n`, topics), /one question/);
});

test('SP-02: every book page can take its questions to a club (copy, print), hidden without scripts', () => {
  const { files } = build();
  for (const [path, html] of Object.entries(files)) {
    if (!isPickPage(path)) continue;
    const id = path.split('/')[3];
    assert.match(html, /<p class="talk-prep" hidden><button class="button secondary" type="button" data-copy-talk data-title="[^"]+ by [^"]+">Copy for your club<\/button> <button class="link-button" type="button" data-print>/, id);
    assert.match(html, new RegExp(`<article class="wrap book-page" data-path="/books/[a-z-]+/${id}">`), id);
  }
});

// L2-07: a title word over 12 letters gets a smaller cover size instead of a mid-word break.
test('drawn covers mark titles with a very long word', { skip: OLD_ONLY }, () => {
  const page = (p) => readFileSync(new URL(`../site/books/${p}/index.html`, import.meta.url), 'utf8');
  assert.match(page('mind/superforecasting'), /<span class="cloth-title" data-long>Superforecasting<\/span>/);
  assert.match(page('history/spqr'), /<span class="cloth-title">SPQR<\/span>/);
});

// W3-9: one line above the questions, from QUESTIONS.md only, and never on a page without them.
test('book pages say you can come before finishing, only where there are questions', { skip: OLD_ONLY }, () => {
  assert.equal(TALK_BEFORE, 'You don’t need to finish the book to talk about these.');
  const { files } = build();
  const pages = Object.entries(files).filter(([p]) => isPickPage(p));
  assert.equal(pages.length, topics.reduce((n, t) => n + t.books.length, 0));
  for (const [path, html] of pages) {
    // Directly above the list, inside Talk about it, said once.
    assert.match(html, /<h2 id="talk-title">Talk about it<\/h2>\n\s+<p class="talk-before">You don’t need to finish the book to talk about these\.<\/p>\n\s+<ol class="talk-list">/, path);
    assert.equal(html.split('class="talk-before"').length, 2, path);
  }
  // A book with no questions gets no Talk section and no line.
  const t = topics[0];
  const bare = bookPage(topics, t, t.books[0], { header: '', footer: '' }, undefined);
  assert.doesNotMatch(bare, /talk-before|talk-list|Talk about it/);
});

// N-010 (D-N1): Stoa is nonfiction only. The fiction topics stay in BOOKS.md (the app shares it) but
// the site builds no page, link, card or data for them, and no copy offers fiction.
test('N-010: the site builds nothing for the fiction topics, and no copy offers fiction', () => {
  const all = parseBooks(md);
  assert.deepEqual(all.filter((t) => FICTION_TOPICS.has(t.id)).map((t) => t.id).sort(), ['imagined', 'mysteries', 'novels', 'short'], 'still in BOOKS.md');
  const { files } = build();
  for (const id of FICTION_TOPICS) {
    assert.ok(!Object.keys(files).some((p) => p.startsWith(`site/books/${id}/`)), id);
    for (const [path, html] of Object.entries(files)) assert.ok(!html.includes(`/books/${id}/`) && !html.includes(`/books/${id}"`), `${path} links ${id}`);
  }
  const json = JSON.parse(files['site/books.json']);
  assert.ok(json.topics.every((t) => !FICTION_TOPICS.has(t.id)));
  const fictionIds = new Set(all.filter((t) => FICTION_TOPICS.has(t.id)).flatMap((t) => t.books.map((b) => b.id)));
  assert.ok(json.topics.every((t) => t.books.every((b) => !fictionIds.has(b.id))));
  const copy = [files['site/index.html'], files['site/books/index.html'], files['site/guide/index.html'], read('site/site.js')].join('\n');
  assert.doesNotMatch(copy, /\b(novels?|fiction and non-fiction|mystery|mysteries|imagined worlds)\b/i);
});

test('every pick page names each author as their own Person in its JSON-LD', { skip: OLD_ONLY }, () => {
  const { files } = build();
  let multi = 0;
  for (const t of topics) for (const b of t.books) {
    const page = files[`site/books/${t.id}/${b.id}/index.html`];
    const ld = JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const book = [ld].flat().find((x) => x['@type'] === 'Book') || ld;
    const people = [book.author].flat();
    assert.ok(people.every((p) => p['@type'] === 'Person' && p.name && !/,|\band\b|&/.test(p.name)), `${b.id}: ${JSON.stringify(book.author)}`);
    assert.equal(people.map((p) => p.name).join(' and '), b.author.replace(/\s*,\s*/g, ' and '), b.id);
    if (people.length > 1) multi++;
  }
  assert.ok(multi >= 2, 'Superforecasting and How to Read a Book are covered');
});
