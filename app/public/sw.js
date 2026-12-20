// Stoa's service worker: lets the app be installed on a phone's home screen and open without a
// connection. It keeps a copy of Stoa's own files. Club data (/api/*) is never cached: it is
// private and always comes from the server.

const CACHE = 'stoa-v473';
const SHELL = [
  '/',
  '/styles.css',
  '/styles-club.css',
  '/app.js',
  '/signed-out.js',
  '/pending.js',
  '/early.js',
  '/ui.js',
  '/shelf.js',
  '/cover.js',
  '/club-pages.js',
  '/rounds.js',
  '/toast-clear.js',
  '/pitches.js',
  '/pending-club.js',
  '/rankings.js',
  '/club-year.js',
  '/gatherings.js',
  '/times.js',
  '/day-parts.js',
  '/talk.js',
  '/wall.js',
  '/brand.js',
  '/base.js',
  '/contrast.js',
  '/safe-path.js',
  '/help.js',
  '/mobile.js',
  '/lobby.js',
  '/home-top.js',
  '/discover/home.mjs',
  '/discover/home.css',
  '/discover/rails.css',
  '/discover/stoa-grade.css',
  '/collections/home-rows.json',
  '/reading.js',
  '/goal-math.js',
  '/open-add.js',
  '/discover.js',
  '/discover-search.js',
  '/amazon-search.js',
  '/search/search-core.js',
  '/search/refine.js',
  '/search/index-rows.js',
  '/search/search-order.js',
  '/search/rec-web/search-rank.js',
  '/search/rec-web/config.js',
  '/foryou.js',
  '/lead-fit.js',
  '/society.js',
  '/society-lead.js',
  '/read-it.js',
  '/laurel-rate.js',
  '/import.js',
  '/invite.js',
  '/invite-copy.js',
  '/device-shelf.js',
  '/reading-page.js',
  '/settings-layout.js',
  '/dev-keys.js',
  '/clubs.js',
  '/club-image.js',
  '/suggest-from.js',
  '/status-control.js',
  '/stoa-link.js',
  '/room.js',
  '/explore.js',
  '/markdown.js',
  '/setup.js',
  '/first-gathering.js',
  '/me.js',
  '/me-lines.js',
  '/taste.js',
  '/delete-account.js',
  '/taste/taste.js',
  '/taste/taste.css',
  '/welcome.js',
  '/subject-map.js',
  '/onboarding/onboarding.js',
  '/onboarding/stars.js',
  '/onboarding/dom.js',
  '/onboarding/onboarding.css',
  '/library/library.js',
  '/library/library.css',
  '/library/club-suggest.js',
  '/library/shelf/shelf.js',
  '/library/shelf/shelf.css',
  '/library/spine-colours.json',
  '/library/shelf3/shelf3.js',
  '/library/shelf3/top.js',
  '/library/shelf3/shelf3.css',
  '/library/shelf3/layout.js',
  '/library/shelf3/widths.js',
  '/discover-shell.js',
  '/discover-topics.js',
  '/discover-best.js',
  '/discover/discover-parts.mjs',
  '/discover/subjects.mjs',
  '/discover/genres.mjs',
  '/discover/search-field.js',
  '/discover/clubs-menu.js',
  '/discover/menu.css',
  '/discover/search-sheet.js',
  '/discover/search.js',
  '/discover/cover-box.js',
  '/discover/cover-box.css',
  '/discover/typo.js',
  '/discover/fit.js',
  '/collections-page.js',
  '/routes.js',
  '/collections-view.js',
  '/collections-have.js',
  '/collections/collections.mjs',
  '/collections/collections.css',
  '/favicon.svg',
  '/fonts/tenor-sans.woff2',
  '/fonts/literata.woff2',
  '/fonts/literata-text.woff2',
  '/fonts/literata-full.css',
  '/fonts/inter.woff2',
];

// The brand (colors, fonts, logo) is public and safe to keep offline, unlike the rest of /api/.
const BRAND = ['/api/brand.css', '/api/brand/logo.svg', '/api/brand/icon.svg', '/api/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  if (
    req.method !== 'GET' ||
    url.origin !== self.location.origin ||
    (url.pathname.startsWith('/api/') && !BRAND.includes(url.pathname))
  )
    return;

  // Always the network first, so a new version shows up at once and the files always match the
  // server; the cache only steps in when the network is down. Pages fall back to the app shell.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(req, copy)));
        }
        return res;
      })
      .catch(async () => (await caches.match(req)) || (req.mode === 'navigate' ? caches.match('/') : Response.error())),
  );
});
