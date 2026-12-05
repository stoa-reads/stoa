// Compare books: two books side by side, with each one's Stoa grade, rank, who recommends it,
// length and the one-line reason. One static page, /compare?a=<id>&b=<id>; site/compare.js reads both books' own pages
// (/book/<id>/) and lays the facts out in aligned rows, so the comparison always says exactly what the book pages say
// and needs no data file of its own. Nothing here is judged or scored: no winner, no new numbers.

const DEK = 'Two books side by side: their Stoa grade, who recommends them, how long they are and why they’re worth reading.';

export const COMPARE_PATH = '/compare';
export const COMPARE_TITLE = 'Compare books';
export const COMPARE_DESCRIPTION = DEK;
/** The page's own stylesheet and script, after site.js in the head. */
export const COMPARE_EXTRA = '\n    <link rel="stylesheet" href="/css/compare.css" />\n    <script type="module" src="/compare.js"></script>';

/** The compare link a book page carries ("Compare with another book"), to /compare?a=<id>. */
export const compareHref = (id) => `${COMPARE_PATH}?a=${encodeURIComponent(id)}`;

export function compareMain() {
  return `
    <main id="main">
      <section class="band cmp-band">
        <div class="w">
          <h1 class="cmp-h" id="cmp-h">Compare books</h1>
          <p class="cmp-dek">${DEK}</p>
        </div>
      </section>
      <div class="w cmp" id="cmp" aria-labelledby="cmp-h" aria-live="polite">
        <noscript><p class="cmp-ns">Comparing needs JavaScript. Every fact here is also on each book’s own page.</p></noscript>
      </div>
    </main>
`;
}
