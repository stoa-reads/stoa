// Find a book by title, author, subject or ISBN (N-013, Juno's spec SPEC-2026-11-03-discovery-hub-search;
// catalog sprint row 3). This builds the /search page and the search box used on /books and the 404
// page. The rows themselves come from site/search-index.json (scripts/index.mjs), which site/search.js
// loads on first use and ranks as you type, so every box draws a row the same way.
// books.mjs calls searchPage() in build(), so `node scripts/books.mjs` (and --check) cover it too.

import { readBuyConfig, searchFallbackHtml } from './buy.mjs';


/** A book's or work's ISBN-13s, at most five: what the /isbn/<d>.json shards hold (scripts/index.mjs). */
export const isbnsOf = (b) => (b.isbn13 || b.ids?.isbn13 || []).filter((n) => /^97[89]\d{10}$/.test(n)).slice(0, 12); // 12, not 5: a shelf book's 6th edition (FSG Thinking, Fast and Slow) went unfound (Rhea, Juno DZ-R S4)

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** A title as it files on a shelf: "The Guns of August" under G. */
export const sortKey = (title) =>
  title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^(the|a|an) /, '')
    .replace(/[^a-z0-9 ]/g, '');

/** Every book once, A to Z by title, with its topic. A book on two shelves is listed under the first. */
export function searchBooks(topics) {
  const seen = new Set();
  const out = [];
  for (const t of topics)
    for (const b of t.books) {
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      out.push({ t, b });
    }
  return out.sort((x, y) => sortKey(x.b.title).localeCompare(sortKey(y.b.title)));
}

/**
 * The search box (spec §1.2): a plain GET to /search, so it works without scripts. With scripts,
 * results show right under it as you type. `id` keeps two boxes on one page apart.
 */
export const searchForm = ({ id = 'find-q', value = '' } = {}) => `<form class="find" action="/search" method="get" role="search" data-find>
          <label for="${id}">Search books</label>
          <div class="find-row">
            <input id="${id}" name="q" type="search" maxlength="100" autocomplete="off" enterkeyhint="search" placeholder="Title, author or subject" value="${esc(value)}" />
            <button class="button secondary" type="submit">Search</button>
          </div>
          <p class="find-status" role="status" aria-live="polite"></p>
          <ul class="find-list find-inline" role="list" hidden></ul>
          <div class="find-none" hidden></div>
        </form>
        <script type="module" src="/search.js"></script>`;

export const SEARCH_FORM = searchForm();

const plural = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'book' : 'books'}`;

/**
 * The /search page (spec §4; catalog sprint row 3). It no longer lists every book: at catalog size that
 * would be megabytes (Forge, SCALE.md). site/search.js loads /search-index.json and draws the rows.
 * With an empty box, and without JavaScript, the page offers ways to browse instead. `head` is
 * books.mjs's page head; header and footer are the site's chrome. It's noindex (Forge): the book pages
 * are what search engines should find.
 */
export function searchPage(topics, { header, footer, head, catalog = [], labelOf = (id) => id }) {
  // Picks plus catalog works: the same rows search-index.json holds (scripts/index.mjs).
  const books = searchBooks(topics).map(({ b }) => b);
  // Offer ISBN search only when an ISBN shard can hit something (Forge, after #97): the picks carry none.
  const by = [...books, ...catalog].some((b) => isbnsOf(b).length) ? 'title, author, subject or ISBN' : 'title, author or subject';
  const bySubject = new Map();
  for (const w of catalog) for (const s of new Set([w.subjects.home, ...(w.subjects.also || [])])) bySubject.set(s, (bySubject.get(s) || 0) + 1);
  const browse = [
    ...topics.map((t) => ({ id: t.id, label: t.label, n: t.books.length + (bySubject.get(t.id) || 0) })),
    ...[...bySubject].filter(([s]) => !topics.some((t) => t.id === s)).map(([s, n]) => ({ id: s, label: labelOf(s), n })),
  ];
  const page = head({
    title: 'Search',
    description: `Search nonfiction books by ${by}.`,
    path: '/search',
  }).replace(
    '  </head>',
    '    <meta name="robots" content="noindex" />\n    <script type="module" src="/search.js"></script>\n  </head>',
  );
  const subjects = browse
    .map((t) => `<li><a href="/books/${t.id}">${esc(t.label)}</a> <span class="find-count">${plural(t.n)}</span></li>`)
    .join('\n            ');
  return `${page}${header}    <main id="main">
      <header class="page-head books-head">
        <div class="wrap">
          <p class="kicker"><a href="/books">Books</a></p>
          <h1 id="title">Search</h1>
        </div>
      </header>
      <div class="wrap books-body" data-search>
        <form class="find" action="/search" method="get" role="search">
          <label for="search-q">Search books</label>
          <div class="find-row">
            <input id="search-q" name="q" type="search" maxlength="100" autocomplete="off" enterkeyhint="search" placeholder="Title, author or subject" />
            <button class="button secondary" type="submit">Search</button>
          </div>
        </form>
        <p class="find-status" role="status" aria-live="polite">Search nonfiction books by ${by}.</p>
        <noscript><p class="find-noscript">Search needs JavaScript. Every book is also on its subject’s page below.</p></noscript>
        <ul class="find-list" role="list" hidden></ul>
        <div class="find-none" hidden></div>
        ${searchFallbackHtml(readBuyConfig())}
        <section class="find-browse" aria-labelledby="browse-title">
          <h2 id="browse-title">Browse by subject</h2>
          <ul class="find-subjects" role="list">
            ${subjects}
          </ul>
        </section>
      </div>
    </main>
${footer}`;
}
