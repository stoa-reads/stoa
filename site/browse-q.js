// /browse with a query in the address: hold the layout until search.js draws the first results, so the
// footer and the status line don't jump (Vera's flip baseline, CLS 0.814). search.js removes the class;
// this clears it after 3s too, so the page shows in full even if search.js never loads (Vera, #201).
// The Worker drew this query's first screen into the page (worker/browse-first.js, <html data-ssr>): nothing to hold
// and nothing to hide, since those rows are this query's own.
const ssr = document.documentElement.hasAttribute('data-ssr');
// Filters alone (/browse?by=founder, ?grade=4) hold too: the build's first screen steps aside for them (pre-off below),
// and the cover credit would otherwise sit under the toolbar for a frame and jump (Vera on #755, CLS 0.02).
const held = /[?&]q=[^&]/.test(location.search) || (/^\/browse\/?$/.test(location.pathname) && location.search.length > 1);
if (held && !ssr) {
  document.documentElement.classList.add('q-wait');
  setTimeout(() => document.documentElement.classList.remove('q-wait'), 3000);
}
// /discover always draws its list on load (Vera, WS-63 N1b-1, CLS 0.49): hold the section at a screen's height and keep
// Browse by subject out until the list is in, so neither it nor the footer is pushed down in view. Same 3s cap.
if (/^\/discover\/?$/.test(location.pathname)) {
  document.documentElement.classList.add('d-wait');
  setTimeout(() => document.documentElement.classList.remove('d-wait'), 3000);
}
// A Ways in view of /discover (?ranked=1, ?published=5y and the like) goes straight to its books: the Discover
// block (Ways in, Subjects, collections) steps aside before the first paint (SPEC-DISCOVER-SYSTEM §7).
// ?line= only fills the ask box (SPEC-FIRST-PROMPTS), so it keeps the block in view; ?ask= is kept for older links.
if (/^\/discover\/?$/.test(location.pathname) && [...new URLSearchParams(location.search).keys()].some((k) => k !== 'line' && k !== 'ask'))
  document.documentElement.classList.add('d-view');
// /browse's first screen comes with the page (scripts/browse-first.mjs): the toolbar and the first books with no query.
// With anything in the address (a query, filters, a sort) those may not be the page's, so they stay out of view until
// search.js draws its own and takes the mark away.
if (/^\/browse\/?$/.test(location.pathname) && location.search.length > 1 && !ssr) document.documentElement.classList.add('pre-off');
// Browse's Books and People tabs (scripts/gallery-browse.mjs browseTabs) take the query typed here across: "derek
// sivers" on Books opens People filtered to him. Read at the tap, since search.js keeps the address current.
document.addEventListener('click', (e) => {
  const a = e.target instanceof Element ? e.target.closest('a[data-carry-q]') : null;
  const q = a ? (new URLSearchParams(location.search).get('q') || '').trim() : '';
  if (q) a.href = `${a.pathname}?q=${encodeURIComponent(q)}`;
});
