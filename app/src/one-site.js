// One site (sprint 4 item 11, sprint-4/ONE-SITE-PLAN.md step 1): stoareads.com becomes the one address, and its Worker
// forwards the app's API here through the same service binding it already has (main.js SiteGateway). This file is the
// app's half of the API mode. With ONE_SITE "off", the default, nothing in it applies and every answer is as before.
//
//   ONE_SITE = off | canary | on   (wrangler.toml; any other value is off)
//
// The mode is a mark on one request, like markFromSite: set in exactly one place (worker.js siteGateway), from the
// x-stoa-one-site header AND ONE_SITE not being off. Nothing else reads the header. Only stoareads.com's Worker can
// reach SiteGateway, and it deletes any incoming copy of the header before setting its own, so a visitor can't forge
// it; the default entrypoint (stoareads.app, cltbb.com, workers.dev) strips the header and never sets the mark.
//
// canary and on are the same here: in canary the .com Worker decides which browsers are in (its stoa_one cookie) and
// sends the header only for those, so the app trusts the header whenever its own flag isn't off.
//
// In the mode, stoareads.com gets the whole API except the routes refused by name below, the "from the site"
// trimming ends (signals.js: .com is then the member's own app), and every answer is private, no-store unless the
// route made it public itself (covers, brand files).

export const ONE_SITE_HEADER = 'x-stoa-one-site';
/**
 * On the app's 404 for a club's own "Page not found" (UX-AUDIT-2 VA2): the page is the app's, so the site Worker passes
 * it on, where any other 404 from the app means the address is the site's. The site Worker removes it on the way out.
 */
export const CLUB_NOT_FOUND_HEADER = 'x-stoa-club-not-found';

/** The flag as this Worker reads it: 'off' unless it says canary or on. */
export function oneSiteFlag(env = {}) {
  const v = typeof env.ONE_SITE === 'string' ? env.ONE_SITE.trim().toLowerCase() : '';
  return v === 'canary' || v === 'on' ? v : 'off';
}

const oneSite = new WeakSet();
/** For worker.js siteGateway only. True when the request was marked. */
export function markOneSite(request, env) {
  if (oneSiteFlag(env) === 'off' || !request.headers.get(ONE_SITE_HEADER)) return false;
  oneSite.add(request);
  return true;
}
export const isOneSite = (request) => oneSite.has(request);

/**
 * Every route family under /api/, by its first two path segments, with a decision for one-site mode. A family not
 * listed here is refused, and test/one-site.test.js fails when the source grows a family with no line, so a new route
 * is never open on stoareads.com by accident. `false` lines say why. A 'get' line opens only the exact path, and only
 * to GET and HEAD: POST and every subpath stay refused.
 */
export const ONE_SITE_ROUTES = {
  // Refused: the hand-off is stoareads.app's end of the old two-site sign-in, never the site's, and so is anything
  // else under /api/session/ but the two the site already has.
  '/api/session': false,
  '/api/session/handoff': false,
  // Refused: checks for the people who run Stoa, on stoareads.app only.
  '/api/health': false,
  '/api/diagnostics': false,
  // The one-off read of x-post-books leads (Dec 23), behind its own token, on stoareads.app only; removed with the job.
  '/api/x-post-books': false,
  '/api/x-read': false,
  '/api/x-autopilot': false,
  // Refused: the owner's newsletter job (newsletter.js) calls stoareads.app itself, with a GitHub identity token.
  '/api/newsletter': false,
  // The shell asks GET /api/setup on every signed-out page; refusing it broke /login on stoareads.com (Vera, canary,
  // 10:39 UTC Nov 12). On hosted Stoa that GET answers only { needsSetup: false, needsToken: false, site }. Making the
  // club (POST) stays refused, and so does the operator's recovery token.
  '/api/setup': 'get',
  '/api/recover': false,
  // Refused: an installed app's manifest. Nothing is installed from stoareads.com in steps 1 to 3.
  '/api/manifest': false,
  // Refused: the developer API (dev-api.js) reads only Bearer keys, on stoareads.app itself; keys live under /api/me.
  '/api/v1': false,
  // Refused too: embeds (embed.js) are read from stoareads.app by other sites, never through stoareads.com.
  '/api/embed': false,
  // Refused: Twilio's webhook for text replies (sms.js) posts to stoareads.app itself, signed; never through the site.
  '/api/sms': false,

  '/api/session/start': true,
  '/api/session/claim': true,
  '/api/accounts': true,
  '/api/auth': true,
  '/api/login': true,
  '/api/logout': true,
  '/api/password': true,
  '/api/email': true,
  '/api/unsubscribe': true,
  '/api/config': true,
  '/api/brand': true,
  '/api/covers': true,
  '/api/cover': true,
  '/api/catalog': true,
  '/api/picks': true,
  // The "In clubs" labels (club-counts-job.js): book ids and bucket labels only, no auth, read by the site and Discover.
  // GET only; no subpath, no per-book or per-club route.
  '/api/club-counts': 'get',
  '/api/search': true,
  '/api/society': true,
  '/api/explore': true,
  '/api/readers': true,
  '/api/me': true,
  // Clubs: every one of these still checks the signed-in member's own membership, as on stoareads.app.
  '/api/clubs': true,
  '/api/club': true,
  '/api/invite': true,
  // Stoa invites (invites.js): the public lookup the invite page reads. Your own invites are under /api/me.
  '/api/stoa-invite': true,
  '/api/join': true,
  '/api/members': true,
  '/api/blocks': true,
  '/api/books': true,
  '/api/votes': true,
  '/api/rankings': true,
  '/api/gatherings': true,
  '/api/calendar': true,
  '/api/venn': true,
  '/api/posts': true,
  // The club reading room (room.js): a club page on stoareads.com, like talk.
  '/api/room': true,
  '/api/notes': true,
  '/api/reviews': true,
  '/api/wall': true,
};

/** The family a path belongs to: its longest listed prefix on a segment boundary, or null. */
export function oneSiteFamily(path) {
  let best = null;
  for (const family of Object.keys(ONE_SITE_ROUTES)) {
    const hit = path === family || path.startsWith(`${family}/`) || path.startsWith(`${family}.`);
    if (hit && (!best || family.length > best.length)) best = family;
  }
  return best;
}

const READ = new Set(['GET', 'HEAD']);

/**
 * What stoareads.com may reach in one-site mode: everything listed true, and a 'get' line's exact path to GET and HEAD
 * only. Unlisted is refused, and so is a 'get' line when no method is given.
 */
export function oneSiteAllowed(path, method) {
  const family = oneSiteFamily(path);
  if (family === null) return false;
  const rule = ONE_SITE_ROUTES[family];
  if (rule === 'get') return path === family && READ.has(method);
  return rule === true;
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * In one-site mode a request that changes something must come from the site's own pages: an Origin, when the browser
 * sends one, has to be the address the request came in on (stoareads.com through the binding). Nothing is reflected
 * and there is no wildcard. Without the mark this is never called, so every route answers as before.
 */
export function oneSiteOriginOk(request) {
  if (SAFE.has(request.method)) return true;
  const origin = request.headers.get('origin');
  return !origin || origin === new URL(request.url).origin;
}

/**
 * An answer in one-site mode is the member's own: private, no-store, unless the route made it public itself. An
 * answer that sets a cookie is never public, whatever the route said (Forge, on app #292).
 */
export function oneSitePrivate(response) {
  const cache = response.headers.get('cache-control') || '';
  if (/\bpublic\b/.test(cache) && !response.headers.has('set-cookie')) return response;
  const headers = new Headers(response.headers);
  headers.set('cache-control', 'private, no-store');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// ---- Pages and files (step 1, PR B) ----------------------------------------------------------------------------------
//
// In the mode, stoareads.com also shows the app's own pages (public/routes.js oneSitePage) from the app's shell, and the
// shell's files from one reserved prefix, so none of them can collide with a file of the site's own:
//
//   /login, /settings, /welcome/… (class B)  the shell, with its file links moved under the prefix
//   /_app/<file>                 (class D)  that file from public/
//
// Without the mark none of this is reachable: worker.js siteGateway answers 404 for anything outside /api/.

export const ONE_SITE_PREFIX = '/_app';

/**
 * The file in public/ behind a /_app/ address, or null when there is none to give: the shell itself (it is only ever
 * served for a page), the service worker (nothing is installed from stoareads.com in steps 1 to 3), and anything
 * that isn't a plain file path.
 */
export function oneSiteFile(path) {
  if (!path.startsWith(`${ONE_SITE_PREFIX}/`)) return null;
  const file = path.slice(ONE_SITE_PREFIX.length);
  if (!/^(\/[A-Za-z0-9][A-Za-z0-9._-]*)+$/.test(file) || file.includes('..')) return null;
  if (!/\.[a-z0-9]+$/.test(file) || /\.html?$/.test(file)) return null;
  if (file === '/sw.js' || file.startsWith('/api/') || file.startsWith(`${ONE_SITE_PREFIX}/`)) return null;
  return file;
}

// ---- Versioned files (Forge, sprint-4/ONE-SITE-LAG.md fix A) -------------------------------------------------------
//
// stoareads.com has no service worker, so without this every visit revalidated each of the shell's ~77 files through
// two Workers. The shell now links them as /_app/<version>/<file>, where the version is a hash of everything in public/
// (src/asset-version.js, generated and checked by the tests), so relative imports carry it too. A file at the current version never changes: it is public and
// immutable. At any other version it is this deploy's file, private, no-store: a page open across a deploy still loads
// what it lazy-imports, and nothing is kept. The files are the same for everyone and hold no member data; the shell
// itself stays private, no-store.

export const IMMUTABLE = 'public, max-age=31536000, immutable';
const VERSION = /^[0-9a-f]{12}$/;

/**
 * The file behind a /_app/ address and how it may be kept: { file, immutable, stale? }, or null. /_app/<this version>/<file>
 * is immutable, /_app/<any other version>/<file> is stale (served, never kept), and /_app/<file> is revalidated as
 * before.
 */
export function oneSiteAsset(path, version = null) {
  if (!path.startsWith(`${ONE_SITE_PREFIX}/`)) return null;
  const at = path.slice(ONE_SITE_PREFIX.length + 1);
  const cut = at.indexOf('/');
  if (cut > 0 && VERSION.test(at.slice(0, cut))) {
    const file = oneSiteFile(`${ONE_SITE_PREFIX}${at.slice(cut)}`);
    if (!file) return null;
    // Another deploy's address (a page left open across a deploy lazy-imports search, the shelf…): this deploy's file,
    // never kept, so the page keeps working until it reloads and nothing stale is cached (Forge, #338).
    return version && at.slice(0, cut) === version ? { file, immutable: true } : { file, immutable: false, stale: true };
  }
  const file = oneSiteFile(path);
  return file ? { file, immutable: false } : null;
}

/**
 * The shell as stoareads.com serves it: every link to one of the app's own files moves under the prefix, a meta tag
 * tells the scripts the same (public/base.js), and the app's install manifest gives way to stoareads.com's own (its
 * route is refused in the mode).
 * Links to /api/ and to pages are left alone, and so are fonts: .com serves the same files at the same /fonts/ addresses,
 * so a hop from one of its pages reuses them instead of fetching them again under every deploy's hash (R3-109).
 */
export function oneSiteShell(html, version = null) {
  const base = version ? `${ONE_SITE_PREFIX}/${version}` : ONE_SITE_PREFIX;
  return (
    html
      .replace(/^[ \t]*<link rel="manifest"[^>]*>\n?/m, '')
      .replace(/\b(href|src)="\/(?!api\/|_app\/|fonts\/)([^"?#]+\.[a-z0-9]+)([?#][^"]*)?"/g, (_, attr, file, rest = '') => {
        return `${attr}="${base}/${file}${rest}"`;
      })
      // stoareads.com's own manifest instead (site/manifest.webmanifest): an iPhone needs Stoa on its Home Screen to show
      // phone notifications (push.js), and that is added from a club page or Settings.
      .replace(/(<link rel="apple-touch-icon"[^>]*>)/, '$1\n    <link rel="manifest" href="/manifest.webmanifest" />')
      .replace(/(<meta name="viewport"[^>]*>)/, `$1\n    <meta name="stoa-base" content="${base}" />`)
  );
}
