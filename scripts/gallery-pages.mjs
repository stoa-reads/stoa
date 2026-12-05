// Gallery About, 404 and legal pages (DESIGN-C §4.7; WS-19, Iris). Built only with STOA_GALLERY=1. Clubs left .com in WS-23.
//
// About says only what is true of the site today. How we rank describes what the live ranking
// export does (data/rank/ranking.json, Rhea's engine); Rhea checks its text against argmax-books.
// Privacy and Terms keep today's words, restyled in the reading width.

import { heroSearch } from './gallery-browse.mjs';
import { searchField } from '../shared/discover/discover-parts.mjs';
import { genreTiles } from '../shared/discover/home.mjs';
import { COVER_CREDIT } from './covers.mjs';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * The 404 page (DESIGN-C §2, Empty and error states; Juno on #226): what happened in one line, the hero
 * search, then the 12 subjects with their shelf counts, the same tiles as /browse. Served for any unknown
 * address, so it names no page and every link is absolute.
 */
export function notFoundMain({ count, subjects }) {
  const n = (k) => `${k.toLocaleString('en-US')} ${k === 1 ? 'book' : 'books'}`;
  return `    <main id="main">
      <section class="band"><div class="w opener brw-op">
        <div><h1 id="title">This page has moved or doesn’t exist.</h1><p class="lede">Search for a book, or start with a subject.</p></div>
        ${heroSearch({ count, id: 'lost-q' })}
      </div></section>
      <div class="w sec">
        <section aria-labelledby="lost-subjects">
          <div class="sec-h"><h2 id="lost-subjects">Subjects</h2></div>
          <ul class="subj subj-n" role="list">${subjects.filter((s) => s.n > 0).map((s) => `<li><a href="/subject/${esc(s.slug || s.id)}">${esc(s.label)}<span>${n(s.n)}</span></a></li>`).join('')}</ul>
        </section>
      </div>
    </main>
`;
}

/**
 * The 404 page in the Reading Room (UX-03, Juno; sprint-6 UX-FIXES): "Page not found", the search bar every page
 * shares, then the Genres v2 lead eight as Home's cover tiles, with "All 19 genres". Any unknown address, so every
 * link is absolute and nothing names the page asked for.
 */
export function notFoundRoomMain({ genreTops, parts, icon }) {
  return `    <main id="main">
      <section class="w rs nf" aria-labelledby="title">
        <div class="rs-head rs-top"><h1 id="title">Page not found</h1></div>
        <p class="nf-l">This page has moved or doesn’t exist. Search for a book, or start with a genre.</p>
        <form class="big-q sf" role="search" action="/browse" method="get">${searchField({ id: 'q', icon })}</form>
      </section>
      <section class="w sec dh-sec" aria-labelledby="nf-g"><div class="sec-h"><h2 class="sh" id="nf-g">Genres</h2></div>${genreTiles(genreTops, parts)}</section>
    </main>
`;
}

/** /about (DESIGN-C §4.7): what Stoa is, what makes a pick, where covers and data come from, contact. */
export function aboutMain() {
  return `    <main id="main">
      <section class="sunk-band"><div class="w opener person"><div><h1 id="title">About Stoa</h1></div></div></section>
      <div class="w sec read">
        <p>Stoa is a place to find nonfiction worth your time. The site lists selected books by subject, each with its sources.</p>
        <h2>Why a book is here</h2>
        <p>A book is placed in Stoa’s best on evidence we can point to: a juried prize it won or was shortlisted for, or a recommendation from someone who knows the field. Its page shows that evidence and links the source. Our own opinion of a book is never counted as evidence. The rest of the catalogue is a wider set of nonfiction you can search.</p>
        <p><a href="/about/ranking">How we rank</a> explains the order books appear in.</p>
        <h2>Where covers and data come from</h2>
        <p>Book details come from <a href="https://openlibrary.org">Open Library</a> and <a href="https://www.wikidata.org">Wikidata</a>, with corrections made by hand. Dates show when a book first came out, not the edition. Where we have it, a prize or recommendation line links to the source we cite.</p>
        <p>Covers come from <a href="https://openlibrary.org">Open Library</a> and <a href="https://books.google.com">Google Books</a>.</p>
        <h2>Contact</h2>
        <p>Questions, corrections or a book we should look at: <a href="mailto:hello@stoareads.app">hello@stoareads.app</a>.</p>
      </div>
    </main>
`;
}

/** /about/ranking (DESIGN-C §4.7). Text checked by Rhea, 21:20 UTC Nov 7, against rhea-baseline-6 (argmax 404a111). */
export function rankingMain() {
  return `    <main id="main">
      <section class="sunk-band"><div class="w opener person"><div><h1 id="title">How we rank</h1></div></div></section>
      <div class="w sec read">
        <h2 id="evidence">What counts as evidence</h2>
        <p>A book moves up on evidence we can point to. Two kinds count today: a juried prize the book won or was shortlisted for (a longlist doesn’t count), linked to the prize’s own list or a published announcement of the result, and a recommendation from a domain expert or a practitioner with a public reading record, linked to where they made it.</p>
        <h2 id="depth">How deeply a book explains</h2>
        <p>We also judge how deeply a book explains its subject, from published descriptions alone: the publisher’s, Wikipedia’s or Open Library’s. An AI model gives the first score, our editors check it against their own scores, and an editor’s score replaces it where they differ. Depth tilts the order among books with evidence. A book with no prize or recommendation yet is placed by depth alone: below books with evidence at the same depth, and never in a shelf’s top tier. Its page shows the description it was judged on.</p>
        <h2 id="never-counts">What never counts</h2>
        <p>Fame on its own. An author recommending their own book. Star ratings and reader reviews. A recommendation from someone with a paid, business or employer tie to the book.</p>
        <h2 id="ranked-on">What “Why it’s here” shows</h2>
        <p>A ranked book shows the evidence it was ranked on, under “Why it’s here” on its page: the prize it won or was shortlisted for, with the year, or the people who recommended it, by name. Ranked books are listed in order, best first, but we show no numbers or scores: the order is what the evidence supports, and a score would claim more precision than it has.</p>
        <h2 id="no-evidence">A book with no counted evidence</h2>
        <p>A book with no counted evidence is ranked only by the depth of its description, after the books with evidence, and its page says so. A book with neither evidence nor a description we can credit isn’t ranked yet. It’s still listed and searchable, but it isn’t placed in Stoa’s best.</p>
        <h2 id="moving-up">How a book moves up</h2>
        <p>When we find and check new evidence, such as a prize list or a cited recommendation, the book’s ranking is rebuilt with it. A new or corrected depth score moves it too. Nothing else does. An editor’s read decides which books our shelves carry and which reach the top tier, but it never adds evidence or changes the order.</p>
      </div>
    </main>
`;
}

/** How Stoa grades books (SPEC-STOA-GRADE, Juno's copy 19:08 Nov 15): built only while the grade switch is on. */
export function gradesMain() {
  return `    <main id="main">
      <section class="sunk-band"><div class="w opener person"><div><h1 id="title">How Stoa grades books</h1></div></div></section>
      <div class="w sec read">
        <p>Each book Stoa has ranked carries a grade of one to five columns. Five columns under a roof is Stoa’s highest. Then come Highly recommended, Recommended, Worth a look and In the library. Every book here has earned its place; the columns show how strongly Stoa recommends it.</p>
        <p>The grade comes from Stoa’s ranking, which counts the evidence around a book: the prizes it has won or been shortlisted for, and recommendations from people who know the field, in their own published words. We count only evidence we can link to. Nobody pays for a grade, and nobody picks one by hand.</p>
        <p>A grade can change. When a book wins a prize or gains new recommendations, its grade moves the next time Stoa updates its ranking.</p>
        <p>Your own rating, in laurels, is yours alone. Only you see it, and it shapes the books Stoa suggests to you. It never changes a book’s grade.</p>
      </div>
    </main>
`;
}

/** Privacy or Terms: today's page, its own words, in the Gallery reading width. */
export function legalMain(html) {
  const head = html.match(/<header class="page-head">\s*<div class="wrap">([\s\S]*?)<\/div>\s*<\/header>/);
  const body = html.match(/<article class="prose">([\s\S]*?)<\/article>/);
  if (!head || !body) throw new Error('legal page: expected a page-head and an article.prose');
  return `    <main id="main">
      <section class="sunk-band"><div class="w opener person"><div>${head[1].trim()}</div></div></section>
      <div class="w sec read">${body[1]}</div>
    </main>
`;
}
