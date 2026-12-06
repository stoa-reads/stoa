// The Discover system's shared pieces (SPEC-DISCOVER-SYSTEM §2, Juno, Nov 9): one "Ways in" and one "Subjects"
// component, drawn the same way in the phone menu, the desktop Discover panel, the search sheet, home and /discover.
// The styles live in menu.css beside this file (served as /css/menu.css), which every page's header loads. Copy, order and sizes come from the spec.
import { SUBJECTS_V2 } from './subjects.mjs';
import { GENRES, LEAD, MORE, ALL_GENRES_HREF, ALL_GENRES_LABEL } from './genres.mjs';

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** §2.1, in this order. "Best of {year}" is the fourth, from the ranking export (setBest); without it there are five. */
export const WAYS = [
  { href: '/discover?ranked=1', label: 'Stoa’s best', gloss: 'The books the evidence ranks highest.' },
  { href: '/discover?published=5y', label: 'New and worth reading', gloss: 'Published in the last few years.' },
  { href: '/collection/prizes', label: 'Award winners', gloss: 'Winners and shortlists of the serious prizes.' },
  { best: true },
  { href: '/collection/modern-stoic-path', label: 'A modern Stoic path', gloss: 'Read in order, stage by stage.' },
  { href: '/collection/long-reads', label: 'Long reads', gloss: 'Big books worth the time.' },
];

/**
 * The Best of lists' Ways in (HOME-DISCOVER-V2 v2.1; Seph 01:01 UTC Nov 23, "Stoa's best includes 5,000+ books, which
 * feels intimidating"): short ranked lists in place of the open-ended views. Once the build sets them (setLists, from
 * scripts/best-lists.mjs), Ways in is these, in this order; a list that didn't clear its minimum is left out. Award
 * winners and Long reads keep their pages but leave Ways in (prizes weigh 0 in the ranking). Without lists, WAYS above.
 */
// Tech first (Seph 01:09 UTC Nov 23: "bias toward what will resonate with the tech industry"), then Business first.
// Investing takes Short and essential's tile once it qualifies (`unless`), so Home keeps 8 tiles and Discover 10;
// /best/short-reads keeps its page (discovery lists thread, Nov 23).
export const LIST_WAYS = [{ list: 'tech-picks' }, { list: 'business' }, { list: 'technology' }, { list: 'investing' }, { list: 'top' }, { list: '2020s' }, { best: true }, { list: 'short-reads', unless: 'investing' }, WAYS[4]];
let LISTS = null;
/** [{ slug, label, gloss, n }] from the build; null or [] puts the classic six back. */
export const setLists = (ls) => (LISTS = ls?.length ? new Map(ls.map((l) => [l.slug, { href: `/best/${l.slug}`, label: l.label, gloss: l.gloss, n: l.n, group: l.group || 'main' }])) : null);
export const getLists = () => (LISTS ? [...LISTS.values()] : []);
/** Discover's "By topic" group (Juno, Nov 23): the topic lists that shipped, in best-lists.mjs order. Home never shows it. */
export const topicItems = () => getLists().filter((l) => l.group === 'topic').map(({ href, label, gloss }) => ({ href, label, gloss }));
/** Every list on one page (Juno): "All lists" beside Ways in on Discover and Home, once a topic list ships. */
export const ALL_LISTS = { href: '/best', label: 'All lists' };
export const allListsOn = () => topicItems().length > 0;
/** Reading paths (Juno, Nov 29): a text link beside "All lists" in Discover's Ways in head, once the build makes paths. */
export const PATHS_WAY = { href: '/paths', label: 'Reading paths' };
let PATHS_ON = false;
export const setPathsWay = (n) => (PATHS_ON = Number(n) > 0);
export const pathsWayOn = () => PATHS_ON;

// Best of the year (DIRECTION §16), only once the year has 5 or more books. The build sets it before any page is drawn.
let BEST = null;
export const setBest = (b) => (BEST = b && b.n >= 5 ? b : null);
export const getBest = () => BEST;
// The featured Best of (Seph 23:02Z Nov 23, Juno): when the build turns it on, Best of the year is a top-level nav link
// and comes first in the menus' Ways in. Home and Discover draw its band (reading-room.mjs featureBand).
let FEATURE = null;
export const setFeature = (f) => (FEATURE = f && f.href && f.label ? { href: f.href, label: f.label } : null);
export const getFeature = () => FEATURE;
export const bestGloss = (b, now = new Date()) => (Number(b.year) < now.getUTCFullYear() ? 'The year’s best.' : 'The year’s best, so far.');

// People (PEOPLE-AND-LISTS §6): last in the menus' Ways in (desktop Discover panel, search sheet), and a phone menu row
// under Discover, once the site builds the People pages (scripts/people.mjs's switch). Home's tiles are unchanged.
export const PEOPLE_WAY = { href: '/people', label: 'People', gloss: 'The books they recommend, with the source.' };
// Invite-only Stoa: the build sets it from wrangler.toml's INVITE_ONLY (scripts/invite-flag.mjs), so the header has
// no "Create free account" while sign-up needs an invite. Off by default, and in the app's synced copy.
let INVITE_ONLY_ON = false;
export const setInviteOnly = (on) => (INVITE_ONLY_ON = Boolean(on));
export const inviteOnlyOn = () => INVITE_ONLY_ON;
/** Invite-only Stoa's two lines (Juno, Dec 2): under a Sign in that a sign-up prompt becomes, and in place of "New here?
 * Create free account". Plain text, no link: only a member's invite link makes an account. One wording for the site and
 * the app (stoareads-app public/invite-copy.js holds the same two strings). */
export const INVITE_LINE = 'Have an invite? Open the link you were sent to join.';
export const INVITE_NEW_HERE = 'New here? Stoa is invite-only for now. Open the invite link a member sent you.';

let PEOPLE_ON = false;
export const setPeopleWay = (on) => (PEOPLE_ON = Boolean(on));
export const peopleWayOn = () => PEOPLE_ON;

/** The Ways in items as data, Best of filled in or dropped; with `people`, People last when it is on (the menus). */
export const waysItems = (best = BEST, people = false) => [
  ...(LISTS ? LIST_WAYS : WAYS).flatMap((w) => {
    if (w.best) return best ? [{ href: best.href, label: best.label, gloss: bestGloss(best) }] : [];
    if (w.list) return LISTS.has(w.list) && !(w.unless && LISTS.has(w.unless)) ? [(({ href, label, gloss }) => ({ href, label, gloss }))(LISTS.get(w.list))] : [];
    return [w];
  }),
  ...(people && PEOPLE_ON ? [PEOPLE_WAY] : []),
].sort((a, b) => (people && FEATURE ? (b.href === FEATURE.href) - (a.href === FEATURE.href) : 0)); // the menus put a featured Best of first

/** The Stoa Society as a way in (DZ-6, Juno): last in the Discover menu's list, as it leaves the top-level nav. */
export const SOCIETY_WAY = { href: '/society', label: 'The Stoa Society', gloss: 'Weekly picks for members' }; // the menu has no counts; Discover's tile says "5 books a week"

/** §2.1: a grid of text blocks, the whole block the link. Two columns on a phone, three on a wide screen. */
export function waysIn({ best = BEST, cls = '', society = false, people = false } = {}) {
  const li = [...waysItems(best, people), ...(society ? [SOCIETY_WAY] : [])]
    .map((w) => `<li><a href="${esc(w.href)}"><span class="wi-l">${esc(w.label)}</span><span class="wi-d">${esc(w.gloss)}</span></a></li>`)
    .join('');
  return `<ul class="wi${cls ? ` ${cls}` : ''}">${li}</ul>`;
}

// Discover's subject order puts the mission first (DIRECTION §3, §12): Business and Technology lead.
export const DISCOVER_ORDER = ['business', 'technology', 'economics', 'mind', 'history', 'politics', 'science', 'philosophy', 'lives', 'society', 'health', 'nature', 'arts'];

/** §2.2: all 13 subjects in Discover order, with the WS-64 names. */
export const SUBJECT_LINKS = DISCOVER_ORDER.map((id) => SUBJECTS_V2.find((s) => s.id === id)).map((s) => ({ id: s.id, href: `/subject/${s.slug}`, label: s.label }));

// The words a search matches each subject by (§5), beyond its own name: "design" finds Design and the arts.
export const SUBJECT_WORDS = {
  business: ['business', 'management', 'leadership', 'companies', 'startups', 'entrepreneurs'],
  technology: ['technology', 'tech', 'computing', 'software', 'internet', 'engineering'],
  economics: ['economics', 'economy', 'money', 'finance', 'markets'],
  mind: ['psychology', 'mind', 'behavior', 'behaviour', 'decisions', 'thinking'],
  history: ['history', 'historical'],
  politics: ['politics', 'government', 'political', 'democracy'],
  science: ['science', 'physics', 'biology', 'chemistry', 'mathematics', 'math', 'maths'],
  philosophy: ['philosophy', 'religion', 'stoic', 'stoics', 'stoicism', 'ethics', 'theology'],
  lives: ['biography', 'biographies', 'memoir', 'memoirs', 'lives', 'autobiography'],
  society: ['society', 'sociology', 'culture', 'cities', 'crime'],
  health: ['health', 'medicine', 'medical', 'disease'],
  nature: ['nature', 'travel', 'ecology', 'environment', 'animals'],
  arts: ['design', 'arts', 'music', 'film', 'architecture'],
};

/**
 * §2.2: two columns of text links. `collapse` shows the first six and "All 13 subjects", which opens the other seven
 * in place (a disclosure, no navigation); the menu, the search sheet and /discover show all 13.
 */
export function subjectList({ collapse = false, words = false } = {}) {
  const li = (s) => `<li><a href="${esc(s.href)}"${words ? ` data-words="${esc(SUBJECT_WORDS[s.id].join(' '))}"` : ''}>${esc(s.label)}</a></li>`;
  if (!collapse) return `<ul class="sj">${SUBJECT_LINKS.map(li).join('')}</ul>`;
  return `<ul class="sj">${SUBJECT_LINKS.slice(0, 6).map(li).join('')}</ul><details class="sj-more"><summary>All ${SUBJECT_LINKS.length} subjects</summary><ul class="sj">${SUBJECT_LINKS.slice(6).map(li).join('')}</ul></details>`;
}

/**
 * The collections outside Ways in (§7). The Stoics stays one tap from the search sheet and /discover until sub-topics
 * ship (WS-57: never a longer path; Vera on #347). Best of the year is already in Ways in.
 */
export const MORE_COLLECTIONS = [
  { href: '/collection/the-stoics', label: 'The Stoics' },
  { href: '/collection/start-here', label: 'Start here' },
];
export const moreCollections = () => `<ul class="sj">${MORE_COLLECTIONS.map((c) => `<li><a href="${esc(c.href)}">${esc(c.label)}</a></li>`).join('')}</ul>`;

/**
 * The lists search's Go to can name (SPEC-SEARCH-BAR §4): "stoic" finds The Stoics and A modern Stoic path. Each
 * carries its match words and a count token the build fills from the list it built (fillSheet); a list the build
 * did not make gets no count, and search-sheet.js never names a list without one. `path`: its books come in order.
 */
export const SHEET_LISTS = [
  { id: 'the-stoics', label: 'The Stoics', words: ['stoic', 'stoics', 'stoicism'] },
  { id: 'modern-stoic-path', label: 'A modern Stoic path', words: ['stoic', 'stoics', 'stoicism', 'modern', 'path'], path: true },
  { id: 'start-here', label: 'Start here', words: ['start', 'beginner', 'beginners'] },
  { id: 'long-reads', label: 'Long reads', words: ['long'] },
  { id: 'prizes', label: 'Prizes', words: ['prize', 'prizes', 'award', 'awards', 'winners'] },
];
const sheetLists = () =>
  `<ul class="ss-lists" hidden>${SHEET_LISTS.map((l) => `<li><a href="/collection/${esc(l.id)}" data-words="${esc(l.words.join(' '))}" data-n="{{cn:${l.id}}}"${l.path ? ' data-path=""' : ''}>${esc(l.label)}</a></li>`).join('')}</ul>`;

/**
 * §3: the desktop Discover panel's contents, Ways in on the left and the 13 subjects in two columns on the right,
 * then Open Discover. `id` prefixes its heading ids.
 */
export function discoverMenu(id) {
  return `<div class="dm-cols"><div><h2 class="dm-h" id="${id}-w">Ways in</h2>${waysIn({ cls: 'wi-1', people: true })}</div><div><h2 class="dm-h" id="${id}-s">Genres</h2>${genreList()}</div></div><a class="dm-open" href="/discover">Open Discover</a>`;
}

/** SPEC-GENRES-SWITCH §2: the menus' genres, the lead eight by their short names, then "All 19 genres" to Discover's block. */
/**
 * The words a typed query matches each genre by in the search sheet (§5): its names, and the words of the old subject
 * it took in (SUBJECT_WORDS), so "travel" still finds Science and "music" Arts. "design" finds Product and design.
 */
const TOOK_IN = { strategy: ['business'], 'ai-and-computing': ['technology'], economics: ['economics'], health: ['health'], psychology: ['mind'], philosophy: ['philosophy'], history: ['history'], 'biography-and-memoir': ['lives'], politics: ['politics'], science: ['science', 'nature'], society: ['society'], 'arts-and-literature': ['arts'] };
export const GENRE_WORDS = Object.fromEntries(
  GENRES.map((g) => [
    g.id,
    [...new Set([...`${g.label} ${g.short}`.toLowerCase().split(/[\s,]+/), ...(TOOK_IN[g.id] || []).flatMap((id) => SUBJECT_WORDS[id])].filter((w) => w.length >= 3 && w !== 'and' && w !== 'the' && !(g.id !== 'product-and-design' && w === 'design')))],
  ]),
);

/**
 * The search sheet's Browse (SPEC-SEARCH-BAR §3): the lead eight in short names, each with its count of Stoa's picks,
 * in two columns, then "All genres" (UX-26: the sheet matches Home, without the count). The other eleven ride hidden with them, so a typed query can name any of the
 * 19 (search-sheet.js reads data-words). A count is a token the build fills once it has counted (fillSheet), never a
 * guess: a build with no counts leaves the cell empty.
 */
export function sheetGenres() {
  const li = (g, n = false) => `<li><a href="${esc(g.href)}" data-words="${esc(GENRE_WORDS[g.id].join(' '))}" data-n="{{gn:${g.slug}}}"><span>${esc(g.short)}</span>${n ? `<span class="sj-n">${GN(g.slug)}</span>` : ''}</a></li>`;
  return `<ul class="sj ss-gn">${LEAD.map((g) => li(g, true)).join('')}<li class="sj-all-li"><a class="sj-all" href="${esc(ALL_GENRES_HREF)}">All genres</a></li></ul><ul class="sj" hidden>${MORE.map((g) => li(g)).join('')}</ul>`;
}
const GN = (slug) => `<!--gn:${slug}-->`;
const TRY_TOKEN = '<!--ss-try-->';

/**
 * Try's fallback (SPEC-SEARCH-BAR §3): until the first-prompts bank is in a build, the three searches that pass
 * SPEC-SEARCH §2, run as searches.
 */
export const TRY_FALLBACK = ['negotiation', 'where to start with the Stoics', 'how to run a startup'];

/**
 * The build's last step for every page's search sheet: Try's three lines (the bank's new-reader set after the ask
 * box's own hint line, each opening /discover?line=<id>#ask, the line's stored answer) and Browse's counts.
 * `lines` [{ id, text }], `counts` { genre slug: n }, `icon` the search icon. Pure string work.
 */
export function fillSheet(html, { lines = [], counts = {}, lists = {}, icon = '' } = {}) {
  if (!html.includes('<!--ss-try-->') && !html.includes('<!--gn:') && !html.includes('{{')) return html;
  // In text a count is a comment; inside an attribute (data-n) it is {{gn:slug}} or {{cn:id}}, which no later pass
  // reads as a tag (the build curls quotes between tags).
  const n = (x) => (Number.isInteger(x) && x > 0 ? x.toLocaleString('en-US') : '');
  const rows = lines.length
    ? lines.map((l) => `<li><a href="/discover?line=${esc(encodeURIComponent(l.id))}#ask" data-line="${esc(l.id)}">${icon}<span>${esc(l.text)}</span></a></li>`)
    : TRY_FALLBACK.map((q) => `<li><a href="/browse?q=${esc(encodeURIComponent(q))}">${icon}<span>${esc(q)}</span></a></li>`);
  return html
    .replace(TRY_TOKEN, rows.join(''))
    .replace(/<!--gn:([a-z0-9-]+)-->|\{\{gn:([a-z0-9-]+)\}\}/g, (_, a, b) => n(counts[a || b]))
    .replace(/\{\{cn:([a-z0-9-]+)\}\}/g, (_, id) => n(lists[id]));
}

export function genreList() {
  return `<ul class="sj">${LEAD.map((g) => `<li><a href="${esc(g.href)}">${esc(g.short)}</a></li>`).join('')}<li><a href="${esc(ALL_GENRES_HREF)}">${esc(ALL_GENRES_LABEL)}</a></li></ul>`;
}

/** The bar's placeholders, longest first (SPEC-SEARCH-BAR §2): the longest that fits whole is shown, never a cut one. */
export const SEARCH_PLACEHOLDERS = ['Search books, authors or topics', 'Books, authors or topics', 'Search books'];
const I_SF_X =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const I_SF_GO =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * The one search field (SPEC-SEARCH-BAR §2), for inside a box with class "sf" (a form, or a span in one): the icon,
 * the input, the "/" key hint, and, once there is text, a clear button and the arrow that submits. No Search button
 * at rest. menu.css draws it (.sf); search-field.js picks the placeholder that fits and wires clear and "/".
 * `from`: the first placeholder this bar may use (1 in the sheet, whose bar shares its row with Cancel).
 */
export function searchField({ id, icon, from = 0, label = 'Search books', placeholders = null, own = false }) {
  // `placeholders` and `own` are for a field that searches something else (Browse's People, /browse/people): its own
  // words, and data-own so search-field.js leaves it to its page rather than opening the books search sheet on focus.
  const ph = placeholders || SEARCH_PLACEHOLDERS.slice(from);
  return `${icon}<label class="vh" for="${id}">${label}</label><input id="${id}" name="q" type="search" maxlength="100" placeholder="${ph[0]}" data-placeholders="${ph.join('|')}"${own ? ' data-own' : ''} autocomplete="off" enterkeyhint="search" /><kbd class="sf-k" aria-hidden="true">/</kbd><button class="sf-x" type="reset" aria-label="Clear search">${I_SF_X}</button><button class="sf-go" type="submit" aria-label="Search">${I_SF_GO}</button>`;
}

/**
 * The search sheet's markup (SPEC-SEARCH-BAR §3), a <dialog> that search-sheet.js wires (wireSheet). Before typing:
 * Recent (hidden until there are some; search-sheet.js draws the rows), Try, Browse, then Ways in as one line of
 * plain links (on a phone the sheet is still its shortest path, Juno). The lists Go to can name sit hidden after them
 * (SHEET_LISTS): typing "stoic" finds The Stoics, which replaced More collections here (WS-57). Try and Browse's
 * counts, and the lists', are tokens the build fills (fillSheet).
 * `icons` is { search, close } as SVG strings (site assets). Indented for the header it sits in.
 */
export function searchSheet({ icons }) {
  const ways = waysItems(BEST, true).map((w) => `<li><a href="${esc(w.href)}">${esc(w.label)}</a></li>`).join('');
  return `      <dialog class="ss" id="ss" aria-label="Search">
        <form class="ss-f" role="search" action="/browse" method="get"><span class="ss-box sf">${searchField({ id: 'ssq', icon: icons.search, from: 1 })}</span><button class="ss-x" type="button">Cancel</button></form>
        <div class="ss-b">
          <div class="ss-home">
            <div class="ss-sec ss-recent" role="group" aria-labelledby="ss-r" hidden><h2 class="sh" id="ss-r">Recent</h2><ul></ul></div>
            <div class="ss-sec ss-tries" role="group" aria-labelledby="ss-t"><h2 class="sh" id="ss-t">Try</h2><ul>${TRY_TOKEN}</ul></div>
            <div class="ss-sec ss-browse" role="group" aria-labelledby="ss-s"><h2 class="sh" id="ss-s">Browse</h2>${sheetGenres()}</div>
            <div class="ss-sec ss-ways" role="group" aria-labelledby="ss-w"><h2 class="sh" id="ss-w">Ways in</h2><ul class="ss-wl">${ways}</ul></div>
            ${sheetLists()}
          </div>
          <div class="ss-res" hidden></div>
          <p class="vh ss-live" role="status" aria-live="polite"></p>
        </div>
      </dialog>
`;
}

// The "StoaReads" wordmark as outlines (SPEC-TYPE-SYSTEM, step 3): Newsreader 600 at 22 px with -0.01em tracking, each
// glyph placed where Chromium set it in the old text logo, so it looks the same and no page loads the 600 file. The
// header draws the path once (#wm-p); the phone menu and the footer reuse it.
const WM_BOX = 'viewBox="0 -1470 9108 2000" width="100.19" height="22" aria-hidden="true" focusable="false"';

/** The header's wordmark, which carries the path. */
export const WORDMARK = `<svg class="wm" ${WM_BOX}><path id="wm-p" fill="currentColor" d="M960 -1295 806 -1322 928 -1421H975L1036 -955L960 -945L776 -1254L838 -1182Q785 -1220 726 -1238Q667 -1256 600 -1256Q472 -1256 408 -1206Q343 -1157 343 -1069Q343 -1009 372 -970Q400 -930 450 -903Q499 -876 562 -855Q625 -834 694 -813Q763 -791 832 -762Q901 -733 958 -689Q1015 -645 1050 -576Q1084 -508 1084 -407Q1084 -264 1014 -168Q945 -73 822 -24Q699 24 538 24Q429 24 344 12Q258 -1 166 -34L86 -414H164L430 -37L212 -180Q294 -138 360 -120Q425 -102 503 -102Q616 -102 690 -127Q764 -152 800 -202Q837 -251 837 -326Q837 -395 802 -440Q767 -485 710 -514Q653 -542 584 -563Q516 -584 449 -606Q382 -629 321 -658Q260 -687 213 -730Q166 -772 139 -835Q112 -898 112 -988Q112 -1109 172 -1196Q233 -1283 346 -1330Q458 -1377 612 -1377Q709 -1377 792 -1358Q874 -1339 960 -1295ZM1559 -272Q1559 -210 1600 -178Q1641 -146 1721 -146Q1759 -146 1804 -154Q1849 -162 1901 -178V-112Q1830 -62 1773 -32Q1716 -3 1670 10Q1624 22 1583 22Q1503 22 1442 -5Q1382 -32 1348 -88Q1314 -144 1314 -229V-719L1179 -813V-854Q1208 -871 1240 -891Q1272 -911 1305 -932Q1339 -954 1372 -977Q1405 -1000 1437 -1022Q1469 -1045 1497 -1067H1559V-863ZM1460 -759 1461 -889H1870L1854 -759ZM2424 -86Q2487 -86 2535 -118Q2582 -151 2609 -222Q2635 -294 2635 -410Q2635 -540 2610 -627Q2584 -714 2536 -758Q2488 -803 2418 -803Q2354 -803 2307 -770Q2259 -738 2233 -667Q2206 -596 2206 -479Q2206 -350 2232 -262Q2257 -175 2306 -130Q2354 -86 2424 -86ZM2414 24Q2270 24 2166 -34Q2061 -91 2004 -194Q1947 -298 1947 -434Q1947 -575 2008 -683Q2069 -791 2177 -852Q2285 -913 2428 -913Q2572 -913 2677 -856Q2781 -799 2838 -696Q2894 -593 2894 -455Q2894 -314 2833 -206Q2772 -98 2664 -37Q2556 24 2414 24ZM3573 -561 3576 -469Q3475 -449 3411 -426Q3348 -404 3314 -379Q3280 -354 3267 -326Q3254 -297 3254 -263Q3254 -197 3286 -166Q3319 -134 3374 -134Q3414 -134 3446 -154Q3479 -173 3498 -205Q3517 -237 3517 -275V-648Q3517 -718 3481 -757Q3446 -796 3364 -796Q3330 -796 3294 -790Q3259 -783 3229 -770L3273 -834Q3267 -788 3260 -754Q3253 -721 3244 -698Q3236 -675 3225 -661Q3209 -639 3180 -628Q3152 -617 3117 -617Q3073 -617 3049 -634Q3026 -652 3026 -680Q3026 -719 3062 -759Q3098 -799 3160 -833Q3222 -867 3300 -888Q3379 -909 3464 -909Q3576 -909 3641 -876Q3707 -842 3734 -781Q3762 -720 3762 -636V-193Q3762 -165 3770 -146Q3779 -128 3795 -119Q3811 -110 3835 -110Q3855 -110 3879 -116Q3903 -123 3927 -137V-70Q3878 -26 3821 -2Q3764 23 3714 23Q3650 23 3608 -2Q3567 -28 3546 -76Q3526 -125 3524 -191L3533 -197Q3516 -125 3478 -76Q3440 -26 3386 -1Q3332 24 3267 24Q3153 24 3083 -35Q3013 -94 3013 -211Q3013 -269 3036 -317Q3060 -365 3121 -407Q3182 -449 3291 -486Q3401 -524 3573 -561ZM4612 -740Q4726 -740 4797 -801Q4868 -862 4868 -981Q4868 -1058 4837 -1112Q4806 -1166 4736 -1194Q4666 -1223 4548 -1223H4202L4234 -1352H4674Q4842 -1352 4945 -1307Q5048 -1262 5094 -1185Q5141 -1108 5141 -1013Q5141 -922 5100 -850Q5060 -779 4978 -732Q4897 -686 4776 -672V-677Q4866 -673 4918 -650Q4971 -627 5001 -582Q5031 -537 5053 -463L5130 -222Q5151 -157 5171 -128Q5191 -98 5219 -90Q5248 -83 5292 -83V2Q5167 11 5088 8Q5010 4 4964 -16Q4919 -36 4894 -76Q4870 -117 4852 -183L4783 -427Q4762 -502 4740 -542Q4718 -583 4684 -600Q4650 -616 4590 -616H4228L4196 -740ZM4410 -1352V-109L4563 -55V0H3981V-55L4136 -109V-1243L3981 -1298V-1352ZM5776 -913Q5895 -913 5977 -864Q6059 -815 6105 -720Q6151 -626 6161 -490H5508L5509 -580L6023 -602L5920 -552Q5916 -638 5897 -695Q5879 -752 5844 -780Q5809 -809 5757 -809Q5700 -809 5656 -778Q5613 -747 5589 -680Q5565 -612 5565 -500Q5565 -388 5604 -310Q5644 -233 5717 -194Q5791 -154 5892 -154Q5937 -154 5977 -162Q6018 -170 6057 -187Q6096 -204 6135 -230L6161 -175Q6102 -113 6041 -68Q5980 -24 5914 0Q5848 24 5775 24Q5642 24 5542 -34Q5442 -92 5386 -195Q5331 -298 5331 -431Q5331 -566 5383 -676Q5436 -785 5535 -849Q5635 -913 5776 -913ZM6837 -561 6840 -469Q6739 -449 6675 -426Q6612 -404 6578 -379Q6544 -354 6531 -326Q6518 -297 6518 -263Q6518 -197 6550 -166Q6583 -134 6638 -134Q6678 -134 6710 -154Q6743 -173 6762 -205Q6781 -237 6781 -275V-648Q6781 -718 6745 -757Q6710 -796 6628 -796Q6594 -796 6558 -790Q6523 -783 6493 -770L6537 -834Q6531 -788 6524 -754Q6517 -721 6508 -698Q6500 -675 6489 -661Q6473 -639 6444 -628Q6416 -617 6381 -617Q6337 -617 6313 -634Q6290 -652 6290 -680Q6290 -719 6326 -759Q6362 -799 6424 -833Q6486 -867 6564 -888Q6643 -909 6728 -909Q6840 -909 6905 -876Q6971 -842 6998 -781Q7026 -720 7026 -636V-193Q7026 -165 7034 -146Q7043 -128 7059 -119Q7075 -110 7099 -110Q7119 -110 7143 -116Q7167 -123 7191 -137V-70Q7142 -26 7085 -2Q7028 23 6978 23Q6914 23 6872 -2Q6831 -28 6810 -76Q6790 -125 6788 -191L6797 -197Q6780 -125 6742 -76Q6704 -26 6650 -1Q6596 24 6531 24Q6417 24 6347 -35Q6277 -94 6277 -211Q6277 -269 6300 -317Q6324 -365 6385 -407Q6446 -449 6555 -486Q6665 -524 6837 -561ZM7917 -612Q7917 -697 7871 -750Q7824 -803 7730 -803Q7656 -803 7603 -765Q7550 -727 7523 -650Q7495 -574 7495 -458Q7495 -347 7525 -274Q7555 -200 7610 -164Q7664 -128 7739 -128Q7798 -128 7857 -145Q7916 -162 7972 -200V-122Q7901 -77 7851 -48Q7800 -19 7762 -3Q7723 13 7692 18Q7660 24 7627 24Q7499 24 7412 -30Q7324 -83 7280 -179Q7236 -275 7236 -401Q7236 -524 7277 -619Q7318 -714 7390 -780Q7461 -845 7553 -879Q7644 -913 7744 -913Q7799 -913 7849 -905Q7899 -897 7952 -880Q8004 -862 8066 -832L7917 -800V-1203Q7903 -1219 7881 -1234Q7858 -1249 7830 -1264Q7801 -1278 7769 -1292V-1338L8143 -1434H8178L8163 -1229V-177Q8173 -167 8189 -156Q8205 -144 8224 -133Q8243 -122 8262 -114Q8281 -105 8299 -99V-59L7983 22H7951L7917 -146ZM8746 -913Q8820 -913 8877 -902Q8934 -891 8999 -864L9014 -620H8942L8825 -861L8915 -771Q8872 -796 8831 -808Q8791 -821 8751 -821Q8671 -821 8628 -792Q8586 -764 8586 -712Q8586 -670 8609 -643Q8632 -616 8680 -595Q8728 -574 8802 -550Q8858 -533 8904 -510Q8950 -486 8983 -454Q9017 -421 9035 -376Q9054 -330 9054 -269Q9054 -173 9005 -108Q8957 -43 8871 -10Q8785 24 8670 24Q8598 24 8532 13Q8467 2 8414 -19L8377 -276H8448L8590 -18L8455 -104Q8491 -90 8522 -82Q8554 -74 8583 -72Q8612 -69 8640 -69Q8738 -69 8792 -102Q8846 -136 8846 -203Q8846 -240 8829 -264Q8813 -288 8781 -306Q8750 -324 8706 -340Q8663 -355 8609 -372Q8537 -396 8489 -432Q8441 -467 8416 -518Q8392 -570 8392 -641Q8392 -729 8438 -790Q8485 -850 8565 -882Q8646 -913 8746 -913Z"/></svg>`;

/** The same wordmark again on the page (phone menu, footer), drawn from the header's path. */
export const WORDMARK_USE = `<svg class="wm" ${WM_BOX}><use href="#wm-p"/></svg>`;
