// Reading Room Discover (com-sprint-2 SPEC-READING-ROOM.md, IA.md §3; Juno). On at / since the flip; STOA_READING_ROOM=0 rolls back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { build } from '../scripts/books.mjs';
import { inviteOnlyBuild } from '../scripts/invite-flag.mjs';
import { READING_ROOM, readingRoomOn, trustLine, dedupe, cover, todayLine } from '../scripts/reading-room.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const on = build(undefined, undefined, undefined, { gallery: true, readingRoom: true }).files['site/index.html'];
const off = build(undefined, undefined, undefined, { gallery: true, readingRoom: false }).files['site/index.html'];

test('the flag is on (the flip), and STOA_READING_ROOM=1 or =0 overrides it for one build', () => {
  assert.equal(READING_ROOM, true);
  assert.equal(readingRoomOn({}), true);
  assert.equal(readingRoomOn({ STOA_READING_ROOM: '1' }), true);
  assert.equal(readingRoomOn({ STOA_READING_ROOM: '0' }), false);
});

test('rollback: with the flag off, / is the Gallery Home, untouched', () => {
  assert.match(off, /\/css\/gallery\.css/);
  assert.doesNotMatch(off, /reading-room\.css|fraunces|manrope/i);
  assert.equal(off, build(undefined, undefined, undefined, { gallery: true, readingRoom: readingRoomOn({ STOA_READING_ROOM: '0' }) }).files['site/index.html']);
  assert.equal(on, build(undefined, undefined, undefined, { gallery: true }).files['site/index.html'], 'the default build is Discover');
});

test('Discover loads only the Reading Room styles and self-hosted fonts, preloading Newsreader 500 and Public Sans 400', () => {
  assert.match(on, /<link rel="stylesheet" href="\/css\/reading-room\.css" \/>/);
  assert.doesNotMatch(on, /gallery\.css|tokens\.css|fraunces|manrope/i);
  assert.match(on, /<link rel="preload" href="\/fonts\/newsreader-latin-500-normal\.woff2" as="font" type="font\/woff2" crossorigin \/>/);
  assert.match(on, /<link rel="preload" href="\/fonts\/public-sans-latin-400-normal\.woff2" as="font" type="font\/woff2" crossorigin \/>/);
  const css = read('site/css/reading-room.css');
  let critical = 0;
  for (const m of css.matchAll(/url\(\/fonts\/([a-z0-9-]+\.woff2)\)/g)) {
    const size = statSync(new URL(`../site/fonts/${m[1]}`, import.meta.url)).size;
    if (/newsreader-latin-(400|500)-normal|public-sans-latin-(400|600)-normal/.test(m[1])) critical += size;
  }
  assert.ok(critical < 120 * 1024, `critical font payload ${critical} bytes`);
  for (const f of ['OFL-newsreader.txt', 'OFL-public-sans.txt']) assert.match(read(`site/fonts/${f}`), /SIL Open Font License/);
});

test('the Reading Room declares only the canonical faces, and no rule asks Public Sans for 500 or 700 (SPEC-TYPE-SYSTEM)', () => {
  const css = read('site/css/reading-room.css');
  const faces = [...css.matchAll(/url\(\/fonts\/([a-z0-9-]+)\.woff2\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(faces, ['newsreader-latin-400-italic', 'newsreader-latin-500-normal', 'public-sans-latin-400-normal', 'public-sans-latin-600-normal']);
  for (const f of ['site/css/reading-room.css', 'site/css/menu.css', 'shared/discover/rails.css', 'shared/discover/cover-box.css']) {
    for (const m of read(f).matchAll(/font:\s*(\d00)\b[^;}]*?(Public Sans|--font-ui|--dh-sans|--sans\b)/g)) assert.ok(['400', '600'].includes(m[1]), `${f}: ${m[0]}`);
    for (const m of read(f).matchAll(/font-weight:\s*(\d00)/g)) assert.ok(['400', '500', '600'].includes(m[1]), `${f}: ${m[0]}`);
  }
});

test('home runs in the SPEC-HOME order: hero, Stoa’s best, Ways in, Genres, Today’s book, the rails, the invitation', () => {
  const main = on.slice(on.indexOf('<main'));
  const heads = [...main.matchAll(/<h[12][^>]*>(?:<a[^>]*>)?([^<]+)/g)].map((m) => m[1]);
  assert.ok(!heads.includes('Topics'), 'no Topics row');
  assert.ok(!heads.includes('Highly ranked'), 'the Stoa’s best rail is Highly ranked now (§3)');
  // R3-96 (Juno): the hero carries the book of the month as its card, or Today's book's card with no pick this month;
  // with a pick, Today's book is one line under the hero (no heading). The rails carry no Today's book of their own.
  const pick = main.includes('class="dh-bmc bm-r"');
  // Home v2, on by default (HOME-DISCOVER-V2 §v2.2–2.3, Juno, #699): the tech builders rail, Ways in, Stoa's best, Genres;
  // the old rails (Award winners, the Stoic path, Recently published, Start here) leave Home.
  const v2 = main.includes('aria-labelledby="fi"');
  // Topic chips (v2.2, #702): "What are you working on?" leads the rails, and Stoa's best is "Best in {topic}" (Startups).
  const chips = main.includes('data-home-topics');
  const rest = v2
    ? [...(chips ? ['What are you working on?'] : []), 'What tech builders recommend', 'Ways in', chips ? 'Best in ' : 'Stoa’s best', 'Genres']
    : ['Stoa’s best', 'Ways in', 'Genres', 'Award winners', 'A modern Stoic path', 'Recently published', 'Start here'];
  const order = ['Where great minds meet.', pick ? 'Stoa’s book of the month for ' : 'Today’s book', ...rest];
  if (v2) for (const h of ['Award winners', 'A modern Stoic path', 'Recently published', 'Start here']) assert.ok(!heads.includes(h), `v2 drops ${h}`);
  let at = -1;
  for (const h of order) {
    const i = heads.findIndex((x, k) => k > at && (h.endsWith(' ') ? x.startsWith(h) : x === h));
    assert.ok(i > at, `${h} after the one before (${heads.join(' | ')})`);
    at = i;
  }
  // §4: six Ways in cards, each a fan of up to three covers over its label, the description kept as aria-description.
  const ways = [...main.matchAll(/<a class="dh-way" href="[^"]+" aria-description="[^"]+"><span class="dh-fan" aria-hidden="true">(.*?)<\/span><span class="dh-wl">([^<]+)<\/span>(<span class="dh-wn">(?:[^<]+|<!--dz-n:[a-z0-9]+-->)<\/span>)?<\/a>/g)]; // the recent count is filled after the build (browse-first)
  // v2 leaves the Recommended in tech tile out of Ways in, since its rail leads the page.
  // While a Best of feature band is on, Home's Ways in drops that list's tile: the band above already links it.
  assert.equal(ways.length, (v2 ? 7 : main.includes('class="dh-way" href="/best/tech-picks"') ? 8 : 6) - (main.includes('dh-feat') ? 1 : 0));
  // R3-6 (Juno): Home's Ways in tiles show the same counts Discover shows.
  assert.ok(ways.filter((w) => w[3]).length >= 5, 'the Ways in tiles carry their counts');
  for (const [, fan, label] of ways) assert.ok((fan.match(/class="dh-fc"/g) || []).length >= 1, `${label} fans a cover`);
  // Polish PL14: all 20 genres as one sideways row of tiles by their short names, lead eight first, each
  // fronted by Theo's tile book, and See all on the head. No counts.
  const tiles = [...main.matchAll(/<a class="dh-sj" href="\/subject\/[a-z-]+">(.*?)<\/a>/g)].map((m) => m[1]);
  assert.equal(tiles.length, 20);
  assert.deepEqual(tiles.slice(0, 4).map((t) => t.match(/<span class="dh-sl">([^<]+)</)[1]), ['Startups', 'Business', 'Leadership', 'Product']);
  assert.match(main, /<h2 class="sh" id="sj">Genres<\/h2><a href="\/discover#genres">See all<\/a>/);
  assert.doesNotMatch(main, /class="dh-all"/);
  for (const t of tiles) assert.doesNotMatch(t, /<span class="dh-sc" aria-hidden="true"><\/span>/, t);
  assert.doesNotMatch(main, /sj-more|All 13 subjects/);
  // No count anywhere above Today's book except the Ways in tiles' own (R3-6).
  assert.doesNotMatch(main.slice(0, main.indexOf('id="td"')).replace(/<span class="dh-wn">[^<]+<\/span>/g, ''), /\d+ books/);
  assert.ok(on.indexOf('Keep a reading list. Save books here') > on.indexOf('aria-labelledby="sh"'));
});

test('no book shows twice on Discover', () => {
  // Stoa’s book of the month is editorial; Stoa's best is the ranking and keeps the pick if it ranks it (Juno, Nov 15).
  const bm = on.indexOf(' bm-r"') < 0 ? '' : on.slice(on.indexOf(' bm-r"'), on.indexOf('</section>', on.indexOf(' bm-r"')));
  const ids = [...on.replace(bm, '').matchAll(/<h[23][^>]*><a (?:class="t-a" )?href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length >= 20, `${ids.length} books`);
  assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), []);
});

test('every card shows at most one trust line, never "Not yet ranked", and every cover keeps a 2:3 box', () => {
  assert.doesNotMatch(on, /Not yet ranked|Ranked on:/);
  for (const li of on.split(/<li[ >]/).slice(1)) assert.ok((li.match(/<p class="tr/g) || []).length <= 1, li.slice(0, 120));
  for (const img of on.match(/<img class="cv"[^>]*>/g) || []) {
    const [, w, h] = /width="(\d+)" height="(\d+)"/.exec(img);
    assert.equal(Math.round(Number(w) * 1.5), Number(h), img);
  }
  // Exactly one cover asks to load first: the first Highly ranked one, the first on screen (Today's book is a row now).
  assert.equal((on.match(/<img [^>]*fetchpriority="high"/g) || []).length, 1);
  assert.match(on, /<link rel="preload" as="image" href="[^"]+" fetchpriority="high"/);
});

test('Stoa’s best follows argmax’s exported order: 12 covers, the first three eager; the hero’s card cover is the LCP (SPEC-HOME §3, R3-96)', () => {
  const ranking = JSON.parse(read('data/rank/ranking.json'));
  const order = (href) => ranking.works[href.split('/').pop()]?.order;
  // Stoa's best draws the rails' own card (Juno on PR 569): a proof line and the icon pair, like its siblings.
  const sec = on.slice(on.indexOf('aria-labelledby="sb"'), on.indexOf('</ul>', on.indexOf('<ul class="rail">', on.indexOf('aria-labelledby="sb"'))));
  // See all opens Stoa's top 40 once the Best of lists are built (not all 5,000+ books), else the full view.
  // With the topic chips (#702) it is Best in {topic}, the default topic's genre page as See all, in the same argmax order.
  assert.match(sec, /<h2 class="sh" id="sb">(?:Stoa’s best|Best in [^<]+)<\/h2><a href="(?:\/best\/top|\/discover\?ranked=1|\/subject\/[a-z/-]+)">See all<\/a>/);
  const items = sec.split('<li class="card"').slice(1);
  assert.ok(items.every((li) => /<div class="sv-ri"><a class="sv-s"[^>]* aria-label="Want to read [^"]+">/.test(li)), 'every card has the worded pair (R3-78)');
  assert.equal(items.length, 12);
  const orders = items.map((li) => order(/href="([^"]+)"/.exec(li)[1])).filter(Number.isInteger);
  assert.deepEqual(orders, [...orders].sort((a, b) => a - b));
  items.forEach((li, i) => {
    if (!/<img /.test(li)) return;
    assert.equal(/loading="lazy"/.test(li), i >= 3, `cover ${i + 1} loading`);
    assert.equal(/fetchpriority="high"/.test(li), false, `cover ${i + 1} priority: the hero's card has it`);
  });
  const hero = on.slice(on.indexOf('class="w dh-hero"'), on.indexOf('</section>', on.indexOf('class="dh-bmc')));
  assert.match(hero, /<img [^>]*fetchpriority="high"/, 'the hero card’s cover is the one first-load image');
});

test('the header has one menu, Discover (DIRECTION §1), and the footer is the tagline and five links', async () => {
  const header = on.slice(on.indexOf('<header'), on.indexOf('</header>'));
  // The old Subjects, Collections and About dropdowns stay gone; the only menus are the Discover panel and the phone menu.
  assert.doesNotMatch(header, /<select|data-sheet|aria-haspopup/);
  assert.equal([...header.matchAll(/<details/g)].length, 1, 'the phone menu has one expanding group, Genres');
  assert.match(header, /<button class="hd-dm-b" type="button" aria-expanded="false" aria-controls="dm" aria-label="Discover menu">/);
  assert.match(header, /<button class="hd-m" type="button" aria-expanded="false" aria-controls="pm" aria-label="Menu">/);
  const dm = header.slice(header.indexOf('<div class="dm" id="dm" hidden>'), header.indexOf('</nav>', header.indexOf('<div class="dm" id="dm" hidden>')));
  // The shared pieces (SPEC-DISCOVER-SYSTEM §2-3): Ways in on the left; on the right the lead eight genres in
  // genres.json order by their short names, then "All 20 genres" (SPEC-GENRES-SWITCH §2).
  const subjects = ['startups', 'business', 'leadership', 'product-and-design', 'technology', 'economics', 'personal-growth', 'health'];
  assert.deepEqual([...dm.matchAll(/<a href="\/subject\/([a-z-]+)">/g)].map((m) => m[1]), subjects);
  assert.match(dm, /<h2 class="dm-h" id="[^"]+">Genres<\/h2><ul class="sj">.*<li><a href="\/discover#genres">All 20 genres<\/a><\/li><\/ul>/);
  const ways = [...dm.matchAll(/<span class="wi-l">([^<]+)<\/span>/g)].map((m) => m[1]).filter((w) => !/^Best of/.test(w));
  // People last (PEOPLE-AND-LISTS §6), while the People switch is on.
  // With the Best of lists: tech and business first, Award winners and Long reads out of Ways in.
  // Investing qualifies with the Nov 23 intake and takes Short and essential's place (discovery lists thread).
  const lists = ['Recommended in tech', 'Technology and AI', 'Investing and markets', 'Stoa’s top 40', 'A modern Stoic path', 'People']; // the Best of items are filtered above
  assert.deepEqual(ways, dm.includes('href="/best/tech-picks"') ? lists : ['Stoa’s best', 'New and worth reading', 'Award winners', 'A modern Stoic path', 'Long reads', 'People']);
  assert.doesNotMatch(dm, /The Stoics/, 'The Stoics left Ways in (§2.1); /discover keeps it');
  // The phone menu: the short list on a modal dialog (§3), Subjects opening in place to the same 13.
  const pm = header.slice(header.indexOf('<dialog class="pm" id="pm"'), header.indexOf('</dialog>'));
  const rows = [...pm.matchAll(/class="pm-a"[^>]*>([^<]+)</g)].map((m) => m[1]);
  // While data/home-feature.json features the year, Best of {year} is a phone menu row after Browse.
  // Browse (Dec 2) replaced People here: People is a tab inside Browse, one route (Juno, #747).
  const feat = header.match(/<a class="pm-a" href="\/best\/(\d{4})">/)?.[1];
  // The account link leads (Juno on #736: under 390 the top line gives its room to Discover).
  assert.deepEqual(rows.filter((r) => r !== 'My Shelf' && r !== 'Your taste' && r !== 'Clubs'), ['Sign in', 'Discover', 'Browse', ...(feat ? [`Best of ${feat}`] : []), 'Today’s book']);
  assert.match(pm, /<nav class="pm-nav" aria-label="Menu">\s*<a class="pm-a" href="\/me\/shelf" data-signed-in-only[^>]*>My Shelf<\/a>\s*<a class="pm-a" href="[^"]*"[^>]*data-signed-out-only>Sign in<\/a>/);
  // Your taste (M3) stays in the menu, signed in only.
  assert.match(pm, /<a class="pm-a" href="\/taste" data-signed-in-only[^>]*>Your taste<\/a>/);
  // Invite-only Stoa (wrangler.toml INVITE_ONLY on): no Create free account anywhere in the header.
  if (inviteOnlyBuild()) assert.doesNotMatch(pm, /Create free account/);
  else assert.match(pm, /<div class="pm-ft">[\s\S]*Create free account/);
  assert.match(pm, /<a class="pm-a" href="\/discover"(?: aria-current="page")?>Discover<\/a>\s*<details class="pm-d"><summary>Genres<\/summary><ul class="sj">/);
  assert.deepEqual([...pm.matchAll(/<a href="\/subject\/([a-z-]+)">/g)].map((m) => m[1]), subjects);
  assert.match(pm, /<button class="pm-x" type="button" aria-label="Close menu">/);
  // The phone menu's behaviour is the shared header's (shared/discover/site-header.js, SPEC-ONE-HEADER §1).
  assert.match(read('site/site-header.js'), /showModal\(\)/);
  assert.doesNotMatch(dm, /\d+ books|trending|popular/i, 'no counts, no trending lists');
  assert.match(read('site/site-header.js'), /key === 'Escape'/);
  // Home is the logo's place (the bar's Home tab): the wide Discover goes to /discover and is not marked here (Dec 9 audit).
  assert.match(header, /<span class="hd-dm"><a href="\/discover">Discover<\/a>/);
  // One search field everywhere (SPEC-SEARCH-BAR §2): no Search button at rest, a clear and an arrow once there is text.
  assert.match(header, /<form class="hd-q sf sf-hd" role="search" action="\/browse" method="get"><svg[^>]*>.*?<\/svg><label class="vh" for="hq">Search books<\/label><input id="hq" name="q" type="search" maxlength="100" placeholder="Search books, authors or topics" data-placeholders="Search books, authors or topics\|Books, authors or topics\|Search books" autocomplete="off" enterkeyhint="search" \/><kbd class="sf-k" aria-hidden="true">\/<\/kbd><button class="sf-x" type="reset" aria-label="Clear search">.*?<\/button><button class="sf-go" type="submit" aria-label="Search">.*?<\/button><\/form>/);
  // The search sheet (SPEC-SEARCH-BAR §3): the icon opens it; before typing, Recent, Try, Browse, Ways in; the lists Go to names ride hidden.
  const ss = header.slice(header.indexOf('<dialog class="ss" id="ss"'));
  assert.match(ss, /<span class="ss-box sf">.*?<input id="ssq" name="q" type="search" maxlength="100" placeholder="Books, authors or topics" data-placeholders="Books, authors or topics\|Search books"/);
  assert.match(ss, />Recent<\/h2>[\s\S]*>Try<\/h2><ul><li><a href="\/(discover\?line=[a-z0-9-]+#ask" data-line="[a-z0-9-]+"|browse\?q=[^"]+")>[\s\S]*>Browse<\/h2><ul class="sj ss-gn">[\s\S]*>Ways in<\/h2><ul class="ss-wl">[\s\S]*<ul class="ss-lists" hidden><li><a href="\/collection\/the-stoics" data-words="stoic stoics stoicism" data-n="\d+">The Stoics</);
  assert.doesNotMatch(ss, /More collections|\{\{/);
  assert.equal((ss.match(/<\/h2><ul><li>[\s\S]*?<\/ul>/)[0].match(/<li>/g) || []).length, 3, 'three Try lines');
  assert.doesNotMatch(ss, /<!--(ss-try|gn:)/, 'every token filled');
  // Genres, not the old subjects (G3): the lead eight with their counts, "All genres" (UX-26), the rest kept for matching only.
  assert.match(ss, /<a href="\/subject\/product-and-design" data-words="product design" data-n="(\d[\d,]*)?"><span>Product<\/span><span class="sj-n">(\d[\d,]*)?<\/span><\/a>/);
  assert.match(ss, /<a href="\/subject\/arts-and-literature" data-words="arts [^"]*" data-n="(\d[\d,]*)?"><span>Arts<\/span><\/a>/);
  assert.match(ss, /<li class="sj-all-li"><a class="sj-all" href="\/discover#genres">All genres<\/a><\/li><\/ul><ul class="sj" hidden>/);
  assert.doesNotMatch(ss, /href="\/subject\/(nature|design)"/);
  // The hidden list stays hidden: .sj sets display:grid, which would beat the attribute (Vera on #446).
  assert.match(read('site/css/menu.css'), /\n\.sj\[hidden\]\{display:none\}\n/);
  assert.match(header, /<a class="hd-s" href="\/browse" aria-label="Search books" aria-controls="ss">/);
  // Discover's own search is right below, so the header field steps aside there on a wide screen (Juno, round 1).
  assert.match(header, /<header class="hd hd-noq">/);
  assert.match(read('site/css/reading-room.css'), /@media \(min-width:900px\)\{\n  \.hd-noq \.hd-q\{display:none\}/);
  assert.match(on, /<form class="big-q sf" role="search" action="\/browse" method="get">.*?<input id="q" name="q" type="search" maxlength="100" placeholder="Search books, authors or topics" data-placeholders="Search books, authors or topics\|Books, authors or topics\|Search books"/);
  assert.doesNotMatch(on, /Title, author or goal|<button type="submit">Search<\/button>/);
  // The longest placeholder that fits whole is shown, never a cut one (search-field.js; WS-63 N1b-3 before it).
  assert.match(read('site/site.js'), /import \{ wireFields, wirePanel \} from '\.\/search-field\.js';/);
  assert.match(read('site/site.js'), /wireFields\(document, \{ open: /);
  if (inviteOnlyBuild()) assert.doesNotMatch(header, /Create free account/);
  else assert.match(header, /Create free account/);
  assert.doesNotMatch(on, /Open the app/);
  const footer = on.slice(on.indexOf('<footer'), on.indexOf('</footer>'));
  assert.deepEqual([...footer.matchAll(/<nav[\s\S]*?<\/nav>/g)].length, 1);
  assert.deepEqual([...footer.matchAll(/<a href="[^"]+">([^<]+)<\/a>/g)].map((m) => m[1]), ['Book of the month', 'About', ...((await import('../scripts/grade.mjs')).gradesOn() ? ['How Stoa grades'] : []), 'Help', 'Privacy', 'Terms', 'Contact', 'Open source']); // How Stoa grades once grades show (site-footer.mjs); SPEC-SHELL §4, plus Help (UX-14, Juno); the Society is parked and linked from nowhere; Open source is the public repo (owner, Dec 20)
  assert.match(footer, /<p class="ft-tag">Where great minds meet\.<\/p>/);
  // Leaving the top level: the Account menu holds it above Settings first.
  // Invite friends and Developer keys (owner, Dec 9) may come first; each is a part of Settings.
  assert.match(header, /<div class="dm am" id="am" hidden><a class="am-taste" href="\/taste">Your taste<\/a>(?:<a href="[^"]*\/settings#[a-z-]+">[^<]+<\/a>)*<a href="[^"]*\/settings">Settings<\/a>/);
});

test('every link on Discover goes to a page the build writes', () => {
  const files = build(undefined, undefined, undefined, { gallery: true, readingRoom: true }).files;
  const exists = (href) => {
    const p = href.split(/[?#]/)[0].replace(/\/$/, '');
    // Pages the build writes, or hand-written ones in site/ (/start).
    return p === '' || Boolean(files[`site${p}/index.html`] || files[`site${p}`]) || existsSync(new URL(`../site${p}/index.html`, import.meta.url));
  };
  const internal = [...on.matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1]).filter((h) => !/^\/(fonts|css|img|favicon|api)\b/.test(h) && !h.startsWith('//') && !['/clubs', '/help', '/explore', '/clubs/new', '/settings', '/today', '/open-source'].includes(h.split(/[?#]/)[0]) && !/^\/(save|read|finished)\//.test(h)); // the app's, in the one-site mode (worker/one-site.js): /clubs, /help, Read with others' /explore and /clubs/new (P1 #1), and each book's /save/, /read/ and /finished/ (F7); /open-source redirects to the public repo (catalog-redirects.mjs)
  const missing = [...new Set(internal)].filter((h) => !exists(h));
  assert.deepEqual(missing, []);
});

test('trustLine (PEOPLE-AND-LISTS §4): recommenders first, a count from 2, a cited prize only with none, then the length, never Editorial pick', () => {
  const rec = [
    { status: 'finalist', prize: 'National Book Award for Nonfiction', year: 1992, url: 'https://x' },
    { status: 'winner', prize: 'Pulitzer Prize for Biography', year: 1993, url: 'https://y' },
    { status: 'winner', prize: 'Uncited Prize', year: 2000 },
  ];
  assert.deepEqual(trustLine({ recognition: rec }), { text: 'Won the Pulitzer Prize for Biography, 1993', ev: true, cited: true });
  assert.equal(trustLine({ recognition: [rec[0]] }).text, 'Finalist for the National Book Award for Nonfiction, 1992');
  assert.equal(trustLine({ recognition: [rec[2]] }), null, 'no source, no label');
  const r = (name) => ({ kind: 'recommendation', name });
  assert.equal(trustLine({ basis: [r('Fredrik Logevall')] }).text, 'Recommended by Fredrik Logevall');
  assert.equal(trustLine({ basis: [r('A'), r('B')] }).text, 'Recommended by A and B');
  assert.equal(trustLine({ basis: [r('A'), r('B'), r('C'), r('D'), r('A')] }).text, 'Recommended by A and 3 more', 'each person once; the names are the proof (Juno, #687)');
  // A recommender outranks a prize (prizes weigh 0 in the mix).
  assert.deepEqual(trustLine({ recognition: rec, basis: [r('A')] }), { text: 'Recommended by A', ev: true, cited: true });
  // The verified people (the book page's Recommended by) win over the ranking's names, so card and page agree.
  assert.equal(trustLine({ basis: [r('A'), r('B'), r('C')], people: ['Patrick Collison'] }).text, 'Recommended by Patrick Collison');
  assert.equal(trustLine({ recognition: rec, people: ['P', 'Q', 'P'] }).text, 'Recommended by P and Q');
  // People on with no verified recommender: never the basis's names (Vera A, #687); the prize, else nothing counted.
  assert.equal(trustLine({ recognition: rec, basis: [r('Qasar Younis')], people: [] }).text, 'Won the Pulitzer Prize for Biography, 1993');
  assert.equal(trustLine({ basis: [r('Qasar Younis')], people: [] }), null);
  assert.deepEqual(trustLine({ pick: true, pages: 300 }), { text: 'Medium, 300 pages', ev: false }, 'no Editorial pick (SPEC-SHELL §3)');
  assert.deepEqual(trustLine({ pages: 293 }), { text: 'Medium, 293 pages', ev: false });
  assert.equal(trustLine({ pages: 249 }).text, 'Short, 249 pages');
  assert.equal(trustLine({ pages: 1200 }).text, 'Long, 1,200 pages');
  assert.equal(trustLine({}), null);
});

test('dedupe keeps the first place a book appears, and a missing cover is the title and author, never jacket art', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };
  assert.deepEqual(dedupe([{ rows: [a], max: 1 }, { rows: [a, b, null], max: 5 }]), [[a], [b]]);
  const none = cover({ title: 'T', by: 'A' });
  // The title block in its subject's tone (none known here); the box is the image to a screen reader.
  assert.equal(none, '<span class="cv-box cvt-none" role="img" aria-label="T"><span class="cv-none" aria-hidden="true"><b class="cv-l">T</b><i>A</i><em class="cv-ini">T</em></span></span>');
});

test('a cover that fails to load looks the same as no cover: the title block sits under every image, and site.js takes the image away (Juno, round 1)', () => {
  const one = cover({ title: 'T', by: 'A', coverSrc: 'https://covers.openlibrary.org/b/id/1-M.jpg?default=false' });
  assert.match(one, /^<span class="cv-box cvt-none"><span class="cv-none" aria-hidden="true"><b class="cv-l">T<\/b><i>A<\/i><em class="cv-ini">T<\/em><\/span><img class="cv" src="[^"]+" alt="Cover of T" width="184" height="276" loading="lazy" decoding="async" \/><\/span>$/);
  const imgs = on.match(/<img class="cv"/g) || [];
  assert.equal((on.match(/<span class="cv-box cvt-[a-z]+"><span class="cv-none" aria-hidden="true">/g) || []).length, imgs.length);
  const js = read('site/site.js');
  assert.match(js, /const COVER = '[^']*\.cv-box img\.cv'/);
  assert.match(js, /addEventListener\('error', \(e\) => e\.target instanceof HTMLImageElement && e\.target\.matches\(COVER\) && drop\(e\.target\), true\)/);
  const css = read('site/css/reading-room.css');
  assert.match(css, /\.cv-box\{position:relative;display:block;aspect-ratio:2\/3/);
  assert.match(css, /\.cv\{position:absolute;inset:0/);
  // Small boxes: a 13 px title clamped to 4 lines, whole words, no author (Juno, round 2).
  assert.match(css, /container-type:inline-size/);
  assert.match(css, /@container \(max-width:124px\)\{\n  \.cv-none\{padding:8px\}\n  \.cv-none b\{[^}]*-webkit-line-clamp:4;[^}]*font:500 13px\/1\.15 Newsreader,serif;[^}]*\}\n  \.cv-none i\{display:none\}/);
  assert.match(css, /@container \(max-width:72px\)\{\n  \.cv-none\{padding:4px\}/);
});

test('reduced motion turns off the only two motions, and there is no pill radius', () => {
  const css = read('site/css/reading-room.css');
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{[\s\S]*transition:none[\s\S]*transform:none/);
  assert.doesNotMatch(css, /border-radius:\s*(999|9999|50px|100px)/);
});

test('signed in on a wide screen: My books and Your taste one click, Settings and Sign out under one Account menu (UX-13, Juno)', async () => {
  const { readingRoomHeader } = await import('../scripts/reading-room.mjs');
  const h = readingRoomHeader({ signin: true });
  assert.match(h, /<a class="hd-a" href="\/me\/shelf" data-signed-in-only>My Shelf<\/a>\s*<a class="hd-a hd-taste" href="\/taste" data-signed-in-only>Your taste<\/a>\s*<span class="hd-dm hd-am" data-signed-in-only><button class="hd-a hd-am-b" type="button" aria-expanded="false" aria-controls="am">Account<span class="hd-dm-b" aria-hidden="true"><svg[^>]*>.*?<\/svg><\/span><\/button><div class="dm am" id="am" hidden><a class="am-taste" href="\/taste">Your taste<\/a>(?:<a href="\/settings#invites">Invite friends<\/a>)?<a href="\/settings#keys-h">Developer keys<\/a><a href="\/settings">Settings<\/a><button type="button" data-signout>Sign out<\/button><\/div><\/span>/);
  // Sign out is in the header (the Account menu) and the phone menu, never both hidden; the old peer links are gone.
  assert.doesNotMatch(h, /hd-acct|hd-wide|>Account<\/a>/);
  assert.equal((h.match(/data-signout/g) || []).length, 2);
  const menu = read('shared/discover/menu.css');
  assert.match(menu, /\.dm\.am\{left:auto;right:0;width:200px;padding:8px 0\}/);
  assert.match(menu, /\.am a,\.am button\{display:flex;align-items:center;box-sizing:border-box;width:100%;min-height:44px;/);
  assert.match(menu, /\.am button\{border-top:1px solid var\(--rule\)\}/);
  assert.match(read('shared/discover/site-header.js'), /\[\$\('\.hd-am-b'\), \$\('#am'\)\]/);
  const css = read('site/css/reading-room.css');
  assert.match(css, /\.hd-s\{display:flex;flex:none;/, 'the search button keeps its 44px');
});

test('/discover: quick starts as tabs, Business, Technology and Economics one tap away, and every subject in view (DIRECTION §3)', () => {
  if (!existsSync(new URL('../site/discover/index.html', import.meta.url))) return;
  const html = read('site/discover/index.html');
  assert.match(html, /<main id="main"[^>]* data-discover /);
  assert.match(html, /<form class="big-q sf" role="search" action="\/discover"/);
  const qs = [...html.matchAll(/<a href="([^"]+)" data-qs="(\w+)">/g)].map((m) => `${m[2]} ${m[1]}`);
  assert.deepEqual(qs, ['best /discover?ranked=1', 'recent /discover?published=5y', 'awards /collection/prizes', 'path /collection/modern-stoic-path']);
  assert.match(html, /<h1 id="rs-t">Discover<\/h1>/);
  const subs = html.match(/<p class="qs-subs">(.*?)<\/p>/)[1];
  assert.deepEqual([...subs.matchAll(/>([^<]+)<\/a>/g)].map((m) => m[1]), ['Business', 'Technology', 'Economics', 'All 20 genres']);
  const all = html.match(/id="all-subjects"><p>Browse by genre<\/p><ul class="topics">(.*?)<\/ul>/)[1];
  const names = [...all.matchAll(/>([^<]+)<\/a>/g)].map((m) => m[1]);
  assert.equal(names[0], 'Startups');
  assert.equal(names.length, 20);
  assert.doesNotMatch(html.match(/<div class="rs-topics find-browse"[^>]*>/)[0], /hidden/);
  // The phone menu's Subjects opens in place (SPEC-DISCOVER-SYSTEM §3); /discover keeps The Stoics (WS-57).
  assert.match(html, /<details class="pm-d"><summary>Genres<\/summary>/);
  assert.match(html, /href="\/collection\/the-stoics"/);
});

test('Nt5-J2/J1: the Stoic path uses the shared card title, and on a phone it starts at the gutter like every rail', () => {
  const css = read('shared/discover/rails.css');
  assert.match(css, /:where\(\.dh-rails\) \.path h3\{font:600 16px\/22px var\(--dh-sans\);color:var\(--dh-ink\);margin:0;/);
  assert.match(css, /:where\(\.dh-rails\) \.path\{grid-template-columns:none;[^}]*padding:0 20px;[^}]*scroll-padding:0 20px\}/);
});

test("Today's book line: the arrow is bound to the last word by a no-break space (R3-102)", () => {
  const h = todayLine({ path: '/book/the-power-broker-caro', title: 'The Power Broker', by: 'Robert A. Caro' });
  assert.match(h, /<span class="td-by">, Robert A\. Caro<\/span><span class="td-ar" aria-hidden="true">&nbsp;→<\/span>/);
  assert.doesNotMatch(h, /> →</);
});
