// /browse?q=: start the search's own files now, while search.js and its modules are still on their way (Search
// speed, SEARCH-DIAGNOSIS.md fix 2). Async and ahead of the stylesheet, so it runs as soon as it arrives rather
// than after the CSS, as /shelf-early.js does for My Shelf.
// The core index, and the word shard of each word as search-core.js names it (its first two letters, normalised
// the same way), as real fetches parked in window.__stoaEarly by address: search.js takes each response from there
// rather than asking again. Not <link rel=preload as=fetch>: WebKit doesn't match those to a later fetch(), so on
// an iPhone every file went twice (Vera B on #567). A word whose shard the build split, or never wrote, costs one
// small request that goes unused.
(() => {
  if (!/^\/browse\/?$/.test(location.pathname)) return;
  const q = new URLSearchParams(location.search).get('q') || '';
  const norm = q
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(qu|[cdjlmnst])['’‘](?=[a-z])/g, '$1 ')
    .replace(/['’‘]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!norm) return;
  // An ISBN has a file of its own, and a single letter has no shard.
  const isbn = /^[0-9 -]{10,}x?$/i.test(q.trim());
  const keys = isbn ? [] : [...new Set(norm.split(' ').filter((w) => w.length > 1).map((w) => w.slice(0, 2)))];
  const early = (window.__stoaEarly ||= {});
  for (const href of ['/search-index.json', ...keys.slice(0, 4).map((k) => `/search/w/${k}.json`)]) {
    if (early[href]) continue; // search.js has asked already ('taken'), or this ran before
    early[href] = fetch(href, { priority: 'high' });
    early[href].catch(() => {}); // search.js asks again if this one failed
  }
})();
