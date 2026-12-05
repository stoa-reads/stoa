// My Shelf only: scripts/reading-room.mjs puts it in that page's head, async, so it never waits for the stylesheets.
// It asks for the member's books and the catalogue files (app-books.json, and search/look.json for covers and tones)
// as the page starts, not after its modules have loaded (speed-app, sprint 6: they started 2.5 s in on a slow phone).
// These are real fetches, not link preloads, because WebKit never uses a fetch preload and asks again (Vera B, #539).
// my-books.js takes each answer once (early()); nothing is kept past this page. Signed-out browsers (no stoa_state=in
// hint) ask for nothing here, and if my-books.js has already asked (this ran late), its marker stops a second ask.
if (/(?:^|; )stoa_state=in(?:;|$)/.test(document.cookie) && !window.__stoaEarly) {
  const ask = (url, init) => fetch(url, init).catch(() => null);
  window.__stoaEarly = {
    // The same address my-books.js reads (SHELF_READ): ?page=1 marks My Shelf, where the page is made (app #704).
    '/api/me/books?page=1': ask('/api/me/books?page=1', { credentials: 'same-origin' }),
    '/app-books.json': ask('/app-books.json'),
    '/search/look.json': ask('/search/look.json'),
  };
}
