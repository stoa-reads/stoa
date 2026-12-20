// Link previews. When someone pastes a Stoa link into a group chat, Slack or iMessage, the preview
// comes from the tags between <!-- share --> and <!-- /share --> in public/index.html. Most links
// get the app's own card. Two say more:
//   /join/:code   "Join Elm Street Readers on Stoa", with the club's tagline: the link organizers share most
//   /@handle      a reader's public page, by their name
//   /explore/:id  a public club's page, by its name and tagline (a private or unknown id gets the app's card)
// Nothing private goes in a preview: an invite already shows the club's name to whoever holds the
// link, and a reader page is only named when its owner made it public.

import { CLUB_PAGE, baseBrand, loadBrand, logoImagePath } from './brand.js';
import { sessionClubHold, sessionClubName, sessionInClub } from './auth.js';
import { clubByInvite } from './club.js';
import { isHosted } from './signup.js';
import { holdSerif } from './serif-hold.js';

export const SHARE_START = '<!-- share -->';
const OLD_TAGLINE = 'A porch for your book club';
export const SHARE_LINE = 'pick books, plan gatherings and keep what your club has read';
export const SHARE_END = '<!-- /share -->';

const IMAGE_VERSION = 2; // bump when the cards in public/img change, so chat apps fetch them again

const escape = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const sentence = (s) => (s && !/[.!?]$/.test(s.trim()) ? `${s.trim()}.` : (s || '').trim());

/** The preview for a path on this Stoa: { title, description, image, imageAlt, url, siteName }. */
export async function shareFor(db, requestUrl, env = {}) {
  const url = new URL(requestUrl);
  const origin = url.origin;
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    path = url.pathname; // a malformed escape: preview the path as written rather than fail
  }
  path = path.replace(/\/+$/, '') || '/';
  const { brand, club } = await loadBrand(db, env);
  const name = brand.name || 'Stoa';
  const image = (file) => `${origin}/img/${file}?v=${IMAGE_VERSION}`;
  const card = {
    siteName: name,
    url: `${origin}${path === '/' ? '/' : path}`,
    // The old default tagline ("A porch for your book club") reads as unset: no porch copy (SPEC-CLUBS A1, Juno on #295).
    title:
      brand.tagline && brand.tagline !== OLD_TAGLINE
        ? `${name}, ${brand.tagline.replace(/^A /, 'a ')}`
        : `${name}: ${SHARE_LINE}`,
    description: brand.description || '',
    image: image('og.png'),
    imageAlt: 'The Stoa mark over a row of columns.',
  };
  // A club's own address (cltbb.com) with its own logo shows that logo, not the Stoa mark: as a
  // small square beside the words (the upload is 256px, too small for the wide card) and on the
  // iPhone home screen. Stoa's own address keeps Stoa's cards whatever a club uploaded.
  const logo = env.HOME_CLUB ? logoImagePath(brand, { tile: true }) : null;
  const own = logo
    ? { image: `${origin}${logo}`, imageAlt: `The ${name} logo.`, imageSize: [256, 256], twitterCard: 'summary', touchIcon: logo }
    : {};
  Object.assign(card, own);
  // "X on Stoa", but just "X" where the club is the brand (a club's own address, cltbb.com), so a
  // shared link never reads "Charlotte Books & Bourbon on Charlotte Books & Bourbon".
  const same = (clubName) => clubName.trim().toLowerCase() === name.trim().toLowerCase();
  const on = (clubName) => (same(clubName) ? clubName : `${clubName} on ${name}`);
  // A Stoa that runs one club introduces that club.
  if (club) {
    card.title = on(club.name);
    card.description = club.tagline ? sentence(club.tagline) : card.description;
  }

  const join = path.match(/^\/join\/([A-Za-z0-9]+)$/);
  if (join) {
    const invited = await clubByInvite(db, join[1]);
    if (invited) {
      return {
        ...card,
        // V4 (club-e2e, Juno): the hosted site's tabs end in the brand, as stoareads.com's own join card does. A club's
        // own address (cltbb.com) keeps its title.
        title: env.SITE_URL && !env.HOME_CLUB ? `Join ${invited.name}, StoaReads` : `Join ${on(invited.name)}`,
        description: `${invited.tagline ? `${sentence(invited.tagline)} ` : ''}You're invited to ${invited.name}, ${same(invited.name) ? 'a book club' : `a book club on ${name}`}. Open the link to join.`,
        image: image('og-invite.png'),
        imageAlt: `An invitation to ${same(invited.name) ? invited.name : `a book club on ${name}`}, over a row of columns.`,
        ...own,
      };
    }
    return {
      ...card,
      title: `An invite to ${name}`,
      description: 'This invite link doesn’t work. It may have expired or been replaced. Ask your organizer for a new one.',
    };
  }

  // A public club's page, the link that grows it (S-A10). Only a club that chose to be public.
  const explored = path.match(/^\/explore\/([A-Za-z0-9]{1,40})$/);
  if (explored) {
    const open = await db.first("SELECT name, tagline FROM clubs WHERE id = ? AND visibility = 'public'", [explored[1]]);
    if (open)
      return {
        ...card,
        title: on(open.name),
        description: `${open.tagline ? `${sentence(open.tagline)} ` : ''}A book club open to anyone. See what it reads and when it meets, and join.`,
      };
    return card;
  }

  const reader = path.match(/^\/@([A-Za-z0-9-]{1,40})$/);
  const isPrivate = env.PRIVATE === true || env.PRIVATE === 'true';
  // Members' shelves are public by default, but a person's reading is theirs to share by link, not
  // for search engines to list under their name: every reader page asks not to be indexed (Atlas, SPEC-PUBLIC-SHELF §5).
  if (reader) card.robots = 'noindex, nofollow';
  if (reader && !isPrivate) {
    const row = await db.first(
      `SELECT m.name FROM readers r JOIN members m ON m.reader_id = r.id
        WHERE r.handle = ? AND r.public = 1 ORDER BY (m.id = m.reader_id) DESC, m.joined_at DESC LIMIT 1`,
      [reader[1].toLowerCase()],
    );
    if (row)
      return { ...card, title: `${row.name} reads, on ${name}`, description: `The books ${row.name} is reading and has read.` };
  }
  return card;
}

/** The tags for a preview, ready to sit in <head>. */
export function shareTags(card) {
  const meta = (attr, key, value) => `<meta ${attr}="${key}" content="${escape(value)}" />`;
  const [width, height] = card.imageSize || [1200, 630];
  return [
    `<title>${escape(card.title)}</title>`,
    meta('name', 'description', card.description),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:site_name', card.siteName),
    meta('property', 'og:title', card.title),
    meta('property', 'og:description', card.description),
    meta('property', 'og:url', card.url),
    meta('property', 'og:image', card.image),
    meta('property', 'og:image:width', String(width)),
    meta('property', 'og:image:height', String(height)),
    meta('property', 'og:image:alt', card.imageAlt),
    meta('name', 'twitter:card', card.twitterCard || 'summary_large_image'),
    meta('name', 'twitter:title', card.title),
    meta('name', 'twitter:description', card.description),
    meta('name', 'twitter:image', card.image),
    ...(card.robots ? [meta('name', 'robots', card.robots)] : []),
  ].join('\n    ');
}

const TOUCH_ICON = '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />';

export const FALLBACK_START = '<!-- fallback -->';
export const FALLBACK_END = '<!-- /fallback -->';

/**
 * What the hosted app (stoareads.app) paints before its scripts run: the top of its signed-out page,
 * so the first paint already shows the sign-in heading and nothing shifts when the page fills in (PR 8).
 * Keep in step with hostedWelcome() in public/app.js.
 */
export const HOSTED_FALLBACK = `<div class="hosted-welcome hosted-first">
        <section class="auth" aria-labelledby="welcome">
          <div class="auth-panel">
            <header class="auth-head">
              <h1 id="welcome">Sign in to StoaReads</h1>
              <noscript><p class="auth-note">Stoa needs JavaScript to sign in.</p></noscript>
            </header>
          </div>
        </section>
      </div>`;

/**
 * The addresses whose signed-out page is the sign-in itself, so only they paint HOSTED_FALLBACK. Every other app page
 * signed out (Clubs at /explore, Help, an invite, a reader's page) paints MEMBER_FALLBACK's empty room instead: its
 * "Sign in to StoaReads" showed alone for about 0.7 s before Clubs drew, and moved the footer (Juno, R3-107, Dec 3).
 * No path is stoareads.app's own first page, which is the sign-in.
 */
const SIGN_IN_FIRST = /^\/(login(\/link)?)?\/?$/;
export const signInFirst = (path) => path == null || SIGN_IN_FIRST.test(path);

/** A member's first paint: nothing to read, but it holds the footer below the fold until Home arrives. */
export const MEMBER_FALLBACK = '<div class="hosted-first"></div>';

/**
 * The words at the top of the app pages whose heading the server can know from the address alone. Each is the page's
 * own head, with the classes its module draws (lobby.js, explore.js, app.js settingsPage, foryou.js), so the first
 * paint already says where you are and nothing moves when the page fills in. Main was empty for 300 ms or more on
 * Browse to Clubs (Juno, R3-107 follow-up, Dec 3). Keep these in step with those modules (test/shell-speed.test.js).
 */
export const ROUTE_HEAD = {
  yourClubs: 'Your clubs',
  noClub: { title: 'Clubs', lede: 'You’re not in a club yet. Start one, join with an invite link, or find one open to anyone.' },
  explore: {
    eyebrow: 'Explore',
    title: 'Clubs open to anyone',
    lede: 'These clubs are open to join. See what each is reading and when it meets.',
  },
  exploreNone: {
    title: 'Clubs',
    lede: 'Read with friends. A club picks a book, or everyone brings their own, then you meet. No club is open to join yet.',
  },
  settings: { eyebrow: 'Your account', title: 'Settings' },
  forYou: { eyebrow: 'For you', title: 'Picked from Stoa’s lists for you', link: 'Tune' },
};

/**
 * The head drawn into the first paint for this address, or '' where the page's top isn't known from it (Home, a book,
 * a reader's page). Clubs depends on whether the member is in a club (inClub); Explore on whether any club is open.
 */
export function routeHead(path, { signedIn = false, inClub = false, openClubs = true } = {}) {
  const p = String(path || '').replace(/\/+$/, '') || '/';
  const H = ROUTE_HEAD;
  if (p === '/explore') {
    const e = openClubs ? H.explore : H.exploreNone;
    return `<section class="discover-head explore-head" data-open="${openClubs ? 1 : 0}">${e.eyebrow ? `<p class="eyebrow">${e.eyebrow}</p>` : ''}<h1>${e.title}</h1><p class="lede">${e.lede}</p></section>`;
  }
  if (!signedIn) return '';
  if (p === '/clubs')
    return inClub
      ? `<section class="narrow your-clubs-page"><h1>${H.yourClubs}</h1></section>`
      : `<section class="porch-head lobby-head"><h1>${H.noClub.title}</h1><p class="lede">${H.noClub.lede}</p></section>`;
  if (p === '/settings')
    return `<section class="narrow settings-page"><p class="eyebrow">${H.settings.eyebrow}</p><h1>${H.settings.title}</h1></section>`;
  if (p === '/for-you')
    return `<section class="discover-head for-you-head"><div class="for-you-eyebrow"><p class="eyebrow">${H.forYou.eyebrow}</p><a href="/taste" data-link class="for-you-${H.forYou.link.toLowerCase()}">${H.forYou.link}</a></div><h1>${H.forYou.title}</h1></section>`;
  return '';
}

/** MEMBER_FALLBACK with this address's head in it, when there is one. */
export const memberFallback = (head = '') => (head ? `<div class="hosted-first">${head}</div>` : MEMBER_FALLBACK);
/** The same on a club page, with the club header's room held above it, so the page doesn't jump when it arrives. */
export const MEMBER_CLUB_FALLBACK = '<div class="hosted-first club-first"></div>';

/**
 * A club's own address, opened at its door with no session cookie: the page will be the club's sign-in, which has no
 * header and its own footer line. The shell's welcome (a header, then a long page) was drawn first and then swapped,
 * which moved the whole page (Vera, 0.31 to 0.45 at phone and desktop widths). An empty sign-in section holds the
 * same layout from the first paint; the settled page is as it was. The shell's welcome stays for a reader with no
 * JavaScript.
 */
/** A club's own address: its home and its pages, each of which is the sign-in for a reader with no session. */
/** A club's own address: the pages that draw the club's row for a member (public/mobile.js isClubPage, not hosted). */
export const OWN_ROW = /^\/($|club(\/|$)|gatherings|shelf|books\/|votes|rankings|members)/;

// /login too: the club's address sends it to the door at "/" (app.js), so it draws the same page (Vera A, cltbb.com/login
// 0.367 at 1366 when the welcome drew first).
export const OWN_DOOR =
  /^\/($|login$|club(\/about|\/settings|\/year)?$|gatherings(\/[A-Za-z0-9]+)?$|shelf$|rankings$|members$|books\/[A-Za-z0-9-]+$|settings$|me\/(books|shelf)$)/;

// The welcome is kept, hidden while the sign-in is held; styles.css shows it if app.js never runs, and the noscript
// style ends the hold at once when JavaScript is off.
const OWN_DOOR_NOSCRIPT =
  '<noscript><style>.auth-first, .own-wait, .site-header, .site-footer { animation-duration: 0s !important; }</style></noscript>';

const HEADER_LOGO = '<img src="/api/brand/logo.svg"';
export const DOOR_MARK_PRELOAD = '<link rel="preload" as="image" href="/api/brand/icon.svg" fetchpriority="high" />';
export const ownDoorFallback = (welcome) =>
  `<section class="auth auth-first" aria-hidden="true"></section>\n      <div class="own-wait">${welcome}</div>\n      ${OWN_DOOR_NOSCRIPT}`;

/**
 * The app shell with its preview tags filled in for this request, and on the hosted app its first paint.
 * With a session cookie the first paint is left empty, so a member never sees the signed-out line
 * flash before Home (Juno, #195).
 */
/**
 * A member with a live session, in a club, opening one of its pages: the first paint holds the club header's room.
 * An expired or unknown cookie gets none, so nothing has to be taken away again (Vera, #301).
 */
export const clubMemberAt = async (db, request, path, now = Date.now()) =>
  CLUB_PAGE.test(path) ? sessionInClub(db, request, now).catch(() => false) : false;

/**
 * The club's name for the first paint's held masthead, when clubMemberAt would be true; otherwise null. An empty
 * string is a club with no name stored: the room is then held as before, by its fixed height.
 */
export const clubNameAt = async (db, request, path, now = Date.now(), clubId = null) =>
  CLUB_PAGE.test(path) ? sessionClubName(db, request, now, clubId).catch(() => null) : null;

/** The path clubHoldAt reads for a page: on a club's own address its Home is "/", which is /club elsewhere. */
export const ownHoldPath = (env, path) => (env.HOME_CLUB && path === '/' ? '/club' : path);

/** clubNameAt with whether the club has an uploaded logo: { name, logo } or null (UX-12, Juno on #408). */
export const clubHoldAt = async (db, request, path, now = Date.now(), clubId = null) =>
  CLUB_PAGE.test(path) ? sessionClubHold(db, request, now, clubId).catch(() => null) : null;

/**
 * The club's row as the first paint draws it: the masthead with the club's name, the facts line's room and the rooms,
 * with the same classes app.js gives them (clubNav), so a name that wraps holds its own height (UX-02, Juno: names
 * wrap and are never cut). Inert until app.js draws the real row in its place.
 */
/** The club's initial for the held masthead (UX-12), as public/brand.js clubInitial draws it. */
const initialOf = (name) => ([...String(name || '').trim()][0] || '?').toUpperCase();

// A label saved while it was the old default reads as unset, as public/brand.js labels() reads it (Juno on app #295).
const OLD_LABELS = { home: 'Porch', wall: 'The Painted Wall' };

/** The rooms' labels as app.js draws them (public/brand.js labels): the deployment's, then the club's own. */
export const roomLabelsFor = (env = {}, own = {}) => {
  const base = baseBrand(env).labels || {};
  const mine = Object.entries(own || {}).filter(([k, v]) => typeof v === 'string' && v && OLD_LABELS[k] !== v);
  return { home: 'Home', gatherings: 'Gatherings', shelf: 'Shelf', ...base, ...Object.fromEntries(mine) };
};

/**
 * On a club's own address (`home`), the row is the one app.js draws there: the rooms alone, by the club's own labels,
 * since the header already carries the club's name (R3-58), and no masthead or facts line (R3-19b: a member's cltbb
 * pages moved 93 px as it came in).
 */
export const clubNavHold = (name, { logo = false, home = false, labels = {} } = {}) => {
  const rooms = [labels.home || 'Home', labels.gatherings || 'Gatherings', labels.shelf || 'Shelf', 'About'];
  const head = home
    ? ''
    : `<button type="button" class="club-nav-name club-mast" tabindex="-1">` +
      (logo
        ? `<img class="club-mast-logo" src="/api/brand/logo.png?scope=club" alt="" width="48" height="48" />`
        : `<span class="club-mast-initial" aria-hidden="true">${escape(initialOf(name))}</span>`) +
      `<span class="club-mast-text"><span class="club-mast-kick">Your club</span>` +
      `<span class="club-mast-name">${escape(name)}</span></span></button>` +
      `<p class="club-mast-facts"></p>`;
  return (
    `<nav class="club-nav club-nav-hold${home ? ' club-nav-own' : ''}" aria-label="Club" inert>` +
    `<div class="club-nav-inner">${head}` +
    `<div class="club-rooms">${rooms.map((r) => `<span class="club-room">${escape(r)}</span>`).join('')}</div>` +
    `</div></nav>`
  );
};

/**
 * A club's pages load their code when they open (public/club-pages.js), so on a club page the shell preloads it with
 * the rest: the first paint there waits for no second trip (first-visit weight, Nov 14). These are club-pages.js and
 * the modules it adds to app.js's own (test/first-load.test.js keeps the list in step).
 */
export const CLUB_PRELOADS = [
  'club-pages.js',
  'gatherings.js',
  'shelf.js',
  'rounds.js',
  'toast-clear.js',
  'talk.js',
  'wall.js',
  'pitches.js',
  'times.js',
  'day-parts.js',
  'setup.js',
  // The setup steps' photo or logo step (C1).
  'club-image.js',
  'first-gathering.js',
  // The suggest page's own shelf and Stoa search (Juno, Nov 24).
  'suggest-from.js',
  // The Shelf's list rows fit their one line (R3-18).
  'lead-fit.js',
  // talk.js draws laurels from the shared onboarding module (R3-99).
  'onboarding/stars.js',
  'onboarding/dom.js',
  // The review form's laurel picker (R3-99).
  'laurel-rate.js',
  // A club book's status control (S6).
  'status-control.js',
  // A club book's link to its stoareads.com page (Dec 1).
  'stoa-link.js',
  // Club Home's reading room (UX audit Nov 28, rows 7 and 8).
  'room.js',
];
const CLUB_PRELOAD_TAGS = CLUB_PRELOADS.map((f) => `<link rel="modulepreload" href="/${f}" />`).join('\n    ');

/**
 * Pages outside a club whose code loads when they open, preloaded with the shell when one is the page asked for, signed
 * in, so their modules arrive with app.js instead of one import level at a time after it (Your taste walked four,
 * about 0.6 s on a slow phone). Each list is its page module and what it imports past app.js's own, and the module it
 * loads as it draws (test/first-load.test.js keeps them in step).
 */
export const ROUTE_PRELOADS = {
  '/taste': [
    'taste.js',
    'taste/taste.js',
    'onboarding/dom.js',
    'onboarding/onboarding.js',
    'onboarding/stars.js',
    'subject-map.js',
    'welcome.js',
  ],
};
const routePreloadTags = (path) =>
  (ROUTE_PRELOADS[(path || '').replace(/(.)\/$/, '$1')] || [])
    .map((f) => `<link rel="modulepreload" href="/${f}" />`)
    .join('\n    ');

/**
 * Whether this shell opens on a club page for a signed-in member: a club page on stoareads.app or stoareads.com, any
 * page of a club's own address (its Home is the Porch), and a self-hosted Stoa, which is one club.
 */
/**
 * The signed-out pages and the ways in (public/signed-out.js) load when one opens, so a member's first page doesn't
 * fetch them (first-visit weight, step 10). With no session, or on a page that is one of them, the shell preloads the
 * module, so a newcomer's first page waits for no second trip.
 */
const SIGNED_OUT_PAGES =
  /^\/(login(\/link)?|auth|confirm-email|recover|reset-password|unsubscribe(\/|$)|join|save(\/|$)|read\/|finished\/|clubs\/(new|join)$)/;
export const signedOutPreload = ({ signedIn = false, path = null } = {}) => !signedIn || SIGNED_OUT_PAGES.test(path || '');
// signed-out.js and the one module it adds to app.js's own (test/first-load.test.js keeps the list in step).
export const SIGNED_OUT_PRELOADS = ['signed-out.js', 'invite.js', 'invite-copy.js', 'device-shelf.js'];
/** Explore's pages (public/explore.js), on a hosted Stoa only (app.js: config.site && !config.home). */
export const EXPLORE = /^\/explore(\/[A-Za-z0-9]+)?$/;
// explore.js and its one module past app.js's own; signed out, signed-out.js and invite.js come with SIGNED_OUT_TAGS.
export const EXPLORE_PRELOADS = ['explore.js', 'invite.js', 'signed-out.js'];
const EXPLORE_TAGS = (signedIn) =>
  EXPLORE_PRELOADS.filter((f) => signedIn || !SIGNED_OUT_PRELOADS.includes(f))
    .map((f) => `<link rel="modulepreload" href="/${f}" />`)
    .join('\n    ');
const SIGNED_OUT_TAGS = SIGNED_OUT_PRELOADS.map((f) => `<link rel="modulepreload" href="/${f}" />`).join('\n    ');

/**
 * Page stylesheets a club page doesn't use (My Shelf, Discover, Taste, onboarding: 0 to 5% of their rules on club home,
 * about 28 KB brotli that held the first paint). A member opening a club page on stoareads.com or stoareads.app gets a
 * shell without them; app.js puts each back where index.html has it once the first page is drawn, and before any other
 * page draws (public/app.js pageCss). A club's own address and a self-hosted Stoa keep the shell as it is.
 */
export const LATER_CSS = [
  'onboarding/onboarding.css',
  'library/library.css',
  'taste/taste.css',
  'library/shelf/shelf.css',
  'collections/collections.css',
  'discover/home.css',
  'discover/rails.css',
  'discover/stoa-grade.css',
];
/**
 * And styles.css itself: such a page draws from styles-club.css, styles.css without the rules no club page draws on its
 * first paint (scripts/club-css.js, lever 2b). app.js puts the full styles.css right after it once the page is drawn.
 */
export const CLUB_CSS = 'styles-club.css';
const withoutPageCss = (html) =>
  LATER_CSS.reduce((out, f) => out.replace(`    <link rel="stylesheet" href="/${f}" />\n`, ''), html);
const withoutLaterCss = (html) =>
  withoutPageCss(html).replace('<link rel="stylesheet" href="/styles.css" />', `<link rel="stylesheet" href="/${CLUB_CSS}" />`);

/** The club home on a club's own address, and the italic its "Reading" line uses (withShare). */
const OWN_HOME = /^\/(club)?$/;
export const ITALIC_PRELOAD =
  '<link rel="preload" href="/fonts/literata-italic.woff2" as="font" type="font/woff2" crossorigin />';
const clubFirst = (env, { signedIn, clubMember }) => signedIn && (clubMember || Boolean(env.HOME_CLUB) || !isHosted(env));

/**
 * The app's first reads, asked for with the shell (first-visit weight, Nov 14). app.js's start() reads /api/config, the
 * brand and, signed in, /api/me only once it has loaded, about 2.3 s into a first visit on a slow phone; asked for by
 * public/early.js, which the shell loads before its stylesheets, they are answered by then. The list goes on that
 * script's tag as data-ask. Same origin, with fetch()'s same-origin credentials and no club header (api() takes an
 * early answer only for a read that sends none), and never kept by a cache (each is no-store). /api/me is left out on
 * the pages that sign in first, which don't read it (public/app.js SIGNS_IN).
 */
const SIGNS_IN = /^\/(login(\/link)?|auth|confirm-email|recover|reset-password|unsubscribe\/|join)/;
export const readAhead = ({ signedIn = false, path = null } = {}) => [
  '/api/config',
  // loadBrand() (public/brand.js), read with config before the first page draws, without the logo's bytes (lite).
  '/api/brand?lite=1',
  '/api/brand?scope=club&lite=1',
  ...(signedIn && !SIGNS_IN.test(path || '') ? ['/api/me'] : []),
];
// fetchpriority: an async script is otherwise asked for last, behind every modulepreload, so its reads started about
// 3.1 s in on a slow phone (Explore, live trace Nov 14) instead of with the shell.
const EARLY_TAG = /(<script src="[^"]*\/early\.js") async>/;

/**
 * A member's first club page on stoareads.com reads the club's data only once app.js has loaded and routed, about
 * 2.4 s into a cold visit on a slow phone, then waits a round trip (first-visit weight, lever 1). These are the reads
 * the page makes, started by early.js with the shell, each with the same club header api() sends (ui.js), so the club
 * guard sees exactly what it would have; only when the session's open club is the one the address names.
 * Account reads (ui.js ACCOUNT_READS) carry no header and stay in readAhead's plain list.
 */
const CLUB_HOME = /^\/clubs\/[A-Za-z0-9]+$/;
const CLUB_GATHERING = /^\/clubs\/[A-Za-z0-9]+\/gatherings\/([A-Za-z0-9]+)$/;
export function clubReadsAhead(path) {
  if (CLUB_HOME.test(path || ''))
    return ['/api/club', '/api/books', '/api/gatherings', '/api/votes', '/api/posts?on=club', '/api/club/round'];
  const g = (path || '').match(CLUB_GATHERING);
  // /gatherings/new is the form, not a gathering called "new": reading ahead for it only asked for three 404s (VA5).
  if (!g || g[1] === 'new') return [];
  const on = encodeURIComponent(`gathering:${g[1]}`);
  return [
    '/api/club',
    `/api/gatherings/${g[1]}`,
    `/api/posts?on=${on}`,
    `/api/notes?on=${on}`,
    '/api/books',
    `/api/club/round?gathering=${g[1]}`,
  ];
}
const CLUB_ID = /^[A-Za-z0-9]{1,40}$/;

export function withShare(
  html,
  card,
  env = {},
  {
    signedIn = false,
    clubMember = false,
    clubName = '',
    clubLogo = false,
    clubLabels = {},
    clubBody = null,
    path = null,
    openClub = null,
    heads = false,
    inClub = false,
    openClubs = true,
  } = {},
) {
  const start = html.indexOf(SHARE_START);
  const end = html.indexOf(SHARE_END);
  if (start >= 0 && end > start)
    html = `${html.slice(0, start + SHARE_START.length)}\n    ${shareTags(card)}\n    ${html.slice(end)}`;
  if (card.touchIcon) html = html.replace(TOUCH_ICON, `<link rel="apple-touch-icon" href="${escape(card.touchIcon)}" />`);
  // A self-hosted Stoa keeps the shell's own welcome, and so does a club's own address signed out (its door, below).
  const from = html.indexOf(FALLBACK_START);
  const to = html.indexOf(FALLBACK_END);
  // With the club's name, its row is drawn in the first paint (clubNavHold); without, its room is held by height.
  const named = Boolean(signedIn && clubMember && clubName);
  if (isHosted(env) && !env.HOME_CLUB && from >= 0 && to > from)
    html = `${html.slice(0, from + FALLBACK_START.length)}\n      ${signedIn && clubMember && !named ? MEMBER_CLUB_FALLBACK : !signedIn && signInFirst(path) ? HOSTED_FALLBACK : memberFallback(heads ? routeHead(path, { signedIn, inClub, openClubs }) : '')}\n      ${html.slice(to)}`;
  // A club's own address, signed in: the member's first paint holds the page's room too, and never the shell's
  // signed-out welcome ("A porch for your book club"), which painted for a moment on every page and then moved the
  // footer when the page drew (cltbb /gatherings 0.043 at 375, round 4).
  else if (env.HOME_CLUB && signedIn && from >= 0 && to > from)
    html = `${html.slice(0, from + FALLBACK_START.length)}\n      ${clubMember && !named && OWN_ROW.test(path || '') ? MEMBER_CLUB_FALLBACK : MEMBER_FALLBACK}\n      ${html.slice(to)}`;
  // A club's own address draws its own row for a member on its club pages (OWN_ROW), from the first paint too.
  const ownRow = named && env.HOME_CLUB && OWN_ROW.test(path || '');
  if ((named && isHosted(env) && !env.HOME_CLUB) || ownRow) {
    const at = html.indexOf('<div class="cornice"') >= 0 ? '<div class="cornice"' : '<main id="main"';
    const row = clubNavHold(clubName, { logo: clubLogo, home: Boolean(ownRow), labels: roomLabelsFor(env, clubLabels) });
    // A function, so a $ in the name is never read as a replacement pattern (Forge, #503).
    html = html.replace(at, () => `${row}\n    ${at}`);
  } else if (env.HOME_CLUB && !signedIn && OWN_DOOR.test(path || '') && from >= 0 && to > from) {
    html = `${html.slice(0, from + FALLBACK_START.length)}\n      ${ownDoorFallback(html.slice(from + FALLBACK_START.length, to).trim())}\n      ${html.slice(to)}`;
    // The door's mark (signed-out.js .auth-mark) is its largest paint, and the browser would only ask for it once the
    // door draws, after the session and brand reads (Vera A, cltbb.com 5.92 s). Asked for with the shell, it arrives
    // while they run. The same address as the img and the tab icon, so the one answer serves all three.
    html = html.replace('  </head>', () => `    ${DOOR_MARK_PRELOAD}\n  </head>`);
    // The header steps aside on the door (styles.css .auth), so its logo, the same size again, waits until it shows.
    html = html.replace(HEADER_LOGO, `${HEADER_LOGO} loading="lazy"`);
  }
  // R3-62: on a club's own address the brand's name is the club's (src/brand.js loadBrand, the card's siteName), so the
  // header prints it from the first paint; brand.js wrote it over "Stoa" a moment later and the header shifted.
  if (env.HOME_CLUB && card.siteName && card.siteName !== 'Stoa') {
    const name = escape(card.siteName);
    html = html
      .replaceAll('<span data-brand-name>Stoa</span>', () => `<span data-brand-name>${name}</span>`)
      .replace('aria-label="Stoa home"', () => `aria-label="${name} home"`)
      .replace(
        '<meta name="apple-mobile-web-app-title" content="Stoa" />',
        () => `<meta name="apple-mobile-web-app-title" content="${name}" />`,
      );
  }
  // R3-62: a signed-in reader gets the phone's tab bar (public/mobile.js tabBar), and with it the header centres the
  // brand (styles.css .has-tabs .site-header). On a club's own address that class is set from the first paint, so the
  // brand starts where it stays.
  if (env.HOME_CLUB && signedIn) html = html.replace('<body>', '<body class="has-tabs">');
  // The club's own reads too, on its first page, when the session has that club open (clubReadsAhead).
  const at = (path || '').match(/^\/clubs\/([A-Za-z0-9]{1,40})(\/|$)/);
  const own = signedIn && CLUB_ID.test(openClub || '') && at?.[1] === openClub;
  const clubReads = own ? clubReadsAhead(path) : [];
  const plain = [
    ...readAhead({ signedIn, path }),
    ...(clubReads.length ? ['/api/me/clubs'] : []),
    // Explore's list (explore.js explorePage), with no search typed yet.
    ...(isHosted(env) && !env.HOME_CLUB && path === '/explore' ? ['/api/explore'] : []),
  ];
  html = html.replace(
    EARLY_TAG,
    (_, tag) =>
      `${tag} async fetchpriority="high" data-ask="${escape(plain.join(' '))}"${clubReads.length ? ` data-club="${openClub}" data-ask-club="${escape(clubReads.join(' '))}"` : ''}>`,
  );
  if (clubFirst(env, { signedIn, clubMember })) html = html.replace('  </head>', () => `    ${CLUB_PRELOAD_TAGS}\n  </head>`);
  // A club's own home names the current read in its body face's italic ("Reading *The Beginning of Infinity*"). Found
  // only once that line is drawn, a Literata italic arrived about 0.5 s later, wider, and a long title took a third
  // line: the page under it dropped 21 px at 320 (Vera A, round 4). Asked for with the shell, it lands with the
  // upright face. Only where the club's body face is Literata, which then uses this file anyway: nothing is added
  // for any other club, and nothing in the club's look changes.
  const body = clubBody || baseBrand(env).type?.body;
  if (env.HOME_CLUB && signedIn && clubMember && body === 'Literata' && OWN_HOME.test(path || ''))
    html = html.replace('  </head>', () => `    ${ITALIC_PRELOAD}\n  </head>`);
  if (signedIn && clubMember && isHosted(env) && !env.HOME_CLUB) html = withoutLaterCss(html);
  // Explore signed out draws from styles.css alone: the shelf, library, onboarding and Discover sheets (about 37 KB) come
  // once it is drawn, the same way (Vera A, Explore 3.25 s live; stills byte-identical, CLS unchanged).
  else if (!signedIn && isHosted(env) && !env.HOME_CLUB && path === '/explore') html = withoutPageCss(html);
  // A club's own door, signed out, draws only the sign-in: the page sheets come once it is drawn too (cltbb.com 3.38 to
  // 3.19 s in a live-HTML trace; stills byte-identical at 375 and 1366, light and dark, CLS 0).
  else if (!signedIn && env.HOME_CLUB && OWN_DOOR.test(path || '')) html = withoutPageCss(html);
  if (signedOutPreload({ signedIn, path })) html = html.replace('  </head>', () => `    ${SIGNED_OUT_TAGS}\n  </head>`);
  // Explore (public clubs) on a hosted Stoa's own address: its module and its list with the shell, signed in or out,
  // instead of after app.js (3.6 s live on a slow phone, goal 6). It also loads the sign-in forms (signed-out.js).
  if (isHosted(env) && !env.HOME_CLUB && EXPLORE.test(path || ''))
    html = html.replace('  </head>', () => `    ${EXPLORE_TAGS(signedIn)}\n  </head>`);
  const route = signedIn ? routePreloadTags(path) : '';
  if (route) html = html.replace('  </head>', () => `    ${route}\n  </head>`);
  // A club's own address keeps the full Literata until the owner says yes (serif-hold.js).
  return markOwnClub(holdSerif(html, env), env);
}

/**
 * A club's own address marks its page from the first paint (<html class="own-club">), so styles.css can tell it from
 * stoareads.com before app.js runs: there the header's brand is the club's name and stays shown on the narrowest
 * phones, since the club row no longer repeats it (R3-58, Vera A).
 */
export const markOwnClub = (html, env = {}) =>
  env.HOME_CLUB ? html.replace(/<html lang="en">/, '<html lang="en" class="own-club">') : html;
