// The app's first reads, started as the shell arrives rather than once app.js has loaded (first-visit weight, Nov 14):
// on a slow phone app.js runs about 2.3 s in. The server lists them on this tag (src/share.js readAhead): /api/config,
// the brand and, signed in, /api/me. Real fetches, not link preloads, because WebKit never uses a fetch preload and
// asks again (Vera B, site #539). api() (ui.js early) takes each answer once, and only for a read that carries no
// club header, so the club guard sees exactly what it saw before; nothing is kept past this page. If app.js asked first
// (this ran late), it left the marker and nothing is asked twice.
(() => {
  const ask = document.currentScript?.dataset.ask;
  if (!ask || window.__stoaEarly) return;
  const all = {};
  const ok = (url) => /^\/api\/[\w/?=&.%-]+$/.test(url);
  for (const url of ask.split(' ')) if (ok(url)) all[url] = fetch(url, { credentials: 'same-origin' }).catch(() => null);
  // A member's first club page: the club's own reads, with the club header api() would send (src/share.js
  // clubReadsAhead), kept under that header and the path so only a read sending the same header takes one.
  const club = document.currentScript.dataset.club;
  if (club && /^[A-Za-z0-9]{1,40}$/.test(club))
    for (const url of (document.currentScript.dataset.askClub || '').split(' '))
      if (ok(url))
        all[`${club} ${url}`] = fetch(url, { credentials: 'same-origin', headers: { 'x-stoa-club': club } }).catch(() => null);
  window.__stoaEarly = all;
})();
