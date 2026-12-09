// My books on stoareads.com (SPEC-LIBRARY L4): the shared library module, this site's adapter and the page's shell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { SERVED } from '../scripts/shared.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('shared/library: every file is served at /library/, and the module imports only itself and the onboarding pieces', () => {
  const files = readdirSync(new URL('../shared/library/', import.meta.url), { recursive: true }).filter((f) => /\.(?:js|css)$/.test(f));
  const served = new Map(SERVED);
  for (const f of files) assert.equal(served.get(`shared/library/${f}`), `site/library/${f}`, f);
  assert.ok(files.includes('shelf/shelf.js') && files.includes('shelf/shelf.css'), 'the Spines shelf (SPEC-SHELF)');
  const src = read('shared/library/library.js');
  for (const [, from] of src.matchAll(/from\s+'([^']+)'/g)) assert.match(from, /^(?:\.\.\/onboarding\/(?:dom|stars)\.js|\.\/shelf\/shelf\.js|\.\/club-suggest\.js|\.\/goal-math\.js|\.\/year-review\.js)$/, from);
  // The goal's arithmetic imports nothing at all (the app's public page has the same file).
  assert.doesNotMatch(read('shared/library/goal-math.js'), /^import /m);
  // The club row (Suggest to {Club}) imports only the onboarding dom helper.
  for (const [, from] of read('shared/library/club-suggest.js').matchAll(/from\s+'([^']+)'/g)) assert.equal(from, '../onboarding/dom.js');
  for (const [, from] of read('shared/library/shelf/shelf.js').matchAll(/from\s+'([^']+)'/g)) assert.match(from, /^\.\.\/\.\.\/onboarding\/(?:dom|stars)\.js$/, from);
  // .com maps every --lib-* property the stylesheet reads, and the module's CSS holds no colour of its own.
  const css = read('shared/library/library.css');
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-f]{3,6}\b/i);
  const host = read('site/css/reading-room.css');
  // --lib-pop-* are set by the module itself, on the sheet, from the tapped book's place.
  for (const [, name] of css.matchAll(/var\((--lib-[a-z-]+)/g)) if (!/^--lib-pop-/.test(name)) assert.ok(host.includes(`${name}:`), `.com maps ${name}`);
});

test('the adapter reads and writes only the member’s own /api/me/books routes, reads For you, and this site’s own files', () => {
  const src = read('site/my-books.js');
  const urls = [...src.matchAll(/(?<![.\w])(?:fetch|json)\(\s*([^,]+?)(?=[,)])|send\('[A-Z]+',\s*([^,]+?)(?=[,)])/g)].map((m) => (m[1] || m[2]).trim());
  assert.ok(urls.length >= 8, urls.join(' '));
  for (const u of urls) assert.match(u, /^(?:ME|path|url|at\(id\)|at\(id|`\$\{ME\}\/order`|`\$\{ME\}\/mode`|'\/app-books\.json'|'\/spine-colours\.json'|'\/search-index\.json'|'\/search\/look\.json'|`\/best\/\$\{year(?: - 1)?\}\/rows\.json`|'\/api\/me\/for-you'|'\/api\/me\/taste'|'\/api\/me\/goal'|READER|SHELF_READ)$/, u);
  assert.match(src, /const ME = '\/api\/me\/books';/);
  // The one write outside /api/me/books: marking "Your shelf is now public" seen (app #699).
  assert.match(src, /const READER = '\/api\/me\/reader';/);
  assert.match(src, /fetch\(READER, \{\n      method: 'PATCH',\n      credentials: 'same-origin',\n      keepalive: true,/);
  assert.match(src, /body: JSON\.stringify\(\{ noticeSeen: true \}\)/);
  // Drawn by the library with the shelves (site.notice), never put in above them afterwards (Vera on #707: CLS).
  assert.match(src, /site\.notice = \(\) => notice;/);
  assert.doesNotMatch(src, /slot\.prepend\(/);
  // Nothing about the member is kept on this browser by the adapter, and nothing is read from it (shelf v3's QA
  // opt-in went with the flip).
  assert.doesNotMatch(src, /localStorage|sessionStorage|indexedDB/);
  // A member's own cover only from hosts the CSP allows.
  assert.match(src, /COVER_HOSTS = /);
});

test('/me/shelf is an empty, unindexed shell: the books arrive from /api/me/books for a member signed in here', () => {
  const p = 'site/me/shelf/index.html';
  if (!existsSync(new URL(`../${p}`, import.meta.url))) return; // gallery off: the header still links to the app
  const html = read(p);
  assert.match(html, /<meta name="robots" content="noindex" \/>/);
  assert.match(html, /<link rel="stylesheet" href="\/library\/library\.css" \/>/);
  assert.match(html, /<div class="lib-slot" data-library data-signed-in-only><\/div>/);
  assert.match(html, /href="\/api\/session\/start\?to=%2Fme%2Fshelf" data-session-signin/);
  assert.match(html, /<a class="hd-a" href="\/me\/shelf" data-signed-in-only aria-current="page">My Shelf<\/a>/);
  // The slot is a screen tall before the module draws, so the footer never moves (Vera on #361: CLS).
  assert.match(read('site/css/reading-room.css'), /\.lib-slot\{min-height:100svh\}/);
  const site = read('site/site.js');
  assert.match(site, /const libSlot = document\.querySelector\('\[data-library\]'\);\nif \(libSlot && signedIn\(\)\)/);
});

test('For you on .com: no model opt-in, no /next call, a link to the app’s For you (M0, WS-57)', () => {
  const src = read('site/my-books.js');
  assert.doesNotMatch(src, /\/next|Show me picks|Claude/);
  // The engine-ranked picks, read only, with this site's own covers: never the app's cover URLs (Forge, 02:16 Nov 10).
  assert.match(src, /fetch\('\/api\/me\/for-you', \{ credentials: 'same-origin' \}\)/);
  assert.doesNotMatch(src, /\/api\/covers|p\.cover/);
  // The way in stays (WS-57, Juno): a plain link to the app's engine-ranked For you page.
  assert.match(src, /forYouHref: `\$\{APP\}\/for-you`,/);
  // The shared module has no opt-in state either (Juno on M0/M5): For you is one plain line over Stoa's own ranking.
  const lib = read('shared/library/library.js');
  assert.doesNotMatch(lib, /Show me picks|picks\.ask|Claude/);
  assert.match(lib, /export const FOR_YOU_LINE = 'Ranked by Stoa from books you’ve read and subjects you chose\.';/);
});

test('Next up shows a grip on every row that drags at once, and a one-time hint that draws it (M1, SPEC-MYBOOKS-M)', () => {
  const lib = read('shared/library/library.js');
  const css = read('shared/library/library.css');
  // A real button per row, only when there is something to reorder, named for the book.
  assert.match(lib, /n > 1 \? h\('button', \{ type: 'button', class: 'lib-grip', 'aria-label': `Move \$\{b\.title\}` \}, GRIP\(\)\) : null/);
  // Pressing the grip lifts the row at once: no long-press, on touch as with a mouse.
  assert.match(lib, /if \(e\.target\.closest\('\.lib-grip'\)\) \{\s*e\.preventDefault\(\);\s*beginDrag\(\);/);
  // Keyboard from the grip works as from the row: Space lifts, arrows move.
  assert.match(lib, /const grip = e\.target\.closest\?\.\('\.lib-grip'\);\s*if \(e\.target !== row && !grip\) return;/);
  assert.match(lib, /const hintText = \(\) => \['Drag ', GRIP\(\), ' to reorder\.', touchy\(\) \? ' Swipe a book for more\.' : ''\];/);
  // 44 by 44, no scroll stealing, a 2 px accent drop line, and no nudge under reduced motion.
  assert.match(css, /\.lib-grip \{[^}]*width: 2\.75rem;[^}]*height: 2\.75rem;[^}]*touch-action: none;/);
  assert.match(css, /\.lib-drop \{[^}]*height: 2px;[^}]*background: var\(--lib-accent\);/);
  // "⋯" is never hidden at rest, and a thumb beside its title shows tone only (no cut title), over .com's keep-the-title rule.
  assert.doesNotMatch(css, /\.lib-row \.lib-more \{\s*opacity: 0;/);
  assert.match(css, /:is\(\.lib, \.lib-sheet, \.lib-as\) :is\(\.lib-row-c, \.lib-sheet-book, \.lib-as-c\) \.cv-box \.cv-none :is\(b, i\) \{\s*visibility: hidden;/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{[^@]*\.lib-nudge > \.lib-row:first-child > \.lib-row-in \{\s*animation: none;/);
});

test('Add a book is one sheet in add mode from every shelf: full screen on a phone, Add then Added, open for the next (M6)', () => {
  const lib = read('shared/library/library.js');
  const css = read('shared/library/library.css');
  const com = read('site/my-books.js');
  // One field and Cancel; no ✕ and no second heading; named for the shelf.
  const sheet = lib.slice(lib.indexOf('function addSheet('), lib.indexOf('const addLink'));
  assert.match(sheet, /'aria-label': `Add a book to \$\{name\}`/);
  assert.match(sheet, /placeholder: 'Title or author'/);
  assert.match(sheet, /'Cancel'\)/);
  assert.doesNotMatch(sheet, /'h2'|×|✕/);
  // Add turns into "Added ✓" and the sheet stays open; a book already yours says which shelf.
  assert.match(sheet, /act = done\('Added ✓'\);/);
  assert.match(sheet, /done\(`On \$\{SHELF_NAME\[mine\.shelf\] \|\| 'your list'\}`\)/);
  assert.doesNotMatch(sheet.slice(sheet.indexOf('act.onclick'), sheet.indexOf('return h(')), /dialog\.close\(\)/);
  // Before typing: Recently viewed, then Stoa's best, 5 rows.
  assert.match(sheet, /group\('Recently viewed', t\.recent\), group\('Stoa’s best', \(t\.best \|\| \[\]\)\.slice\(0, 5\)\)/);
  // A group with no rows renders nothing, so an empty "Recently viewed" label never shows (.com passes recent: []).
  assert.match(sheet, /const group = \(title, list\) =>\s+list\?\.length \? /);
  // Every entry point opens it with its shelf: Reading now's tile, and "Add" by Want to read and Read; the cover rows'
  // own "Add" by each heading (UX audit row 6).
  assert.match(lib, /site\.find \? addSheet\('reading', e\.currentTarget\)/);
  assert.match(lib, /section\('lib-next-h', \['Want to read', addLink\('want'\)\]/);
  assert.match(lib, /onclick: \(e\) => addSheet\(shelf, e\.currentTarget\) \}, 'Add'\)/);
  assert.match(lib, /addLink\('read'\)/);
  // Full screen on a phone, 560 px by 80vh from 640.
  assert.match(css, /\.lib-as \{[^}]*inset: 0;[^}]*width: 100%;[^}]*height: 100%;/);
  assert.match(css, /@media \(min-width: 640px\) \{\s*\.lib-as \{[^}]*width: min\(560px, calc\(100vw - 32px\)\);[^}]*height: 80vh;/);
  // .com gives it this site's search and Stoa's best; the old popover is gone.
  assert.match(com, /find: async \(q\) => \{/);
  assert.match(com, /suggest: async \(\) => \{/);
  assert.doesNotMatch(com, /function addSheet|lib-add-x|addBook:/);
  assert.doesNotMatch(read('site/css/reading-room.css'), /\.lib-add\{|\.lib-add-x/);
});

test('Read as a shelf: four sorts, a search over the reader’s own list, 48 covers at a time (M2)', async () => {
  const { shelfGroups, matchShelf, SORTS } = await import('../shared/library/library.js');
  assert.deepEqual(SORTS.map(([k]) => k), ['recent', 'year', 'subject', 'rating']);
  const b = (id, finishedOn, rating, subject) => ({ id, title: `Book ${id}`, authors: ['A'], finishedOn, rating, subject });
  const list = [b('a', '2024-05-01', 5, 'History'), b('b', '2026-01-02', null, 'Science'), b('c', '2025-03-03', 4, 'History'), b('d', '', 4.5, null)];
  // Recent: one unlabelled run, newest finish first, undated last.
  assert.deepEqual(shelfGroups(list, 'recent').map((g) => [g.label, g.books.map((x) => x.id).join('')]), [[null, 'bcad']]);
  // Year: §5's groups, undated last.
  assert.deepEqual(shelfGroups(list, 'year').map((g) => g.label), ['2026', '2025', '2024', 'Undated']);
  // Subject: largest first, Other last.
  assert.deepEqual(shelfGroups(list, 'subject', (x) => x.subject).map((g) => [g.label, g.books.length]), [['History', 2], ['Science', 1], ['Other', 1]]);
  // Rating: by laurels, Loved it down, an old half in the whole group below it (4.5 under Really liked it, R3-99b), Not rated last.
  assert.deepEqual(shelfGroups(list, 'rating').map((g) => [g.label, g.books.map((x) => x.id).join('')]), [['Loved it', 'a'], ['Really liked it', 'cd'], ['Not rated', 'b']]);
  // Search: every word starts a word of the title or an author, any case or accent.
  const t = { title: 'Thinking, Fast and Slow', authors: ['Daniel Kahneman'] };
  assert.ok(matchShelf(t, 'kahn think'));
  assert.ok(matchShelf(t, 'SLOW'));
  assert.ok(!matchShelf(t, 'ink'));
  assert.ok(matchShelf({ title: 'Éloge', authors: [] }, 'eloge'));
  const lib = read('shared/library/library.js');
  assert.match(lib, /const PAGE = 48;/);
  assert.match(lib, /new IntersectionObserver\(/);
  // Covers not drawn yet keep their place, one empty tile each, so the sections under the shelf never move when the
  // next 48 land (Vera V15: 0.63 on a fast scroll at 1366 before, 0 after). 
  assert.match(lib, /g\.books\.slice\(take\.length\)\.map\(\(\) => h\('li', \{ class: 'lib-tile lib-tile-ph', 'aria-hidden': 'true' \}\)\)/);
  // Every empty place is watched, so a reader who lands anywhere (End, the scrollbar, Back) gets covers there (Juno).
  assert.match(lib, /queueMicrotask\(\(\) => places\.forEach\(\(p\) => io\.observe\(p\)\)\);/);
  assert.match(lib, /shown = from \+ far \+ 1 \+ PAGE;/);
  assert.doesNotMatch(lib, /if \(left <= 0\) break;/);
  const libCss = read('shared/library/library.css');
  assert.match(libCss, /\.lib-tile-ph::before \{\n  display: block;\n  aspect-ratio: 2 \/ 3;/);
  // The empty place is as tall as a tile: the plank's 10 px, then the 0.375rem gap and the 1.25rem line under it.
  assert.match(libCss, /\.lib-tile-ph::after \{\n  display: block;\n  height: 10px;\n  margin: 0 calc\(var\(--lib-gap, 0\.75rem\) \/ -2\) 1\.625rem;/);
  assert.doesNotMatch(libCss, /\.lib-more-sentinel \{/);
  assert.match(lib, /`Nothing on your shelf matches “\$\{shelfQ\}”\. `/);
  assert.match(lib, /'Books you finish land here\. '/);
  // An empty Read shelf, where the reader can add, is a text line with one next step, like the other sections (Juno on #737).
  assert.match(lib, /\{ class: 'lib-mut lib-cr-empty lib-read-none' \},\n\s*'Books you finish land here\. ',\n\s*h\('button', \{ type: 'button', class: 'lib-text', onclick: \(e\) => addSheet\('read', e\.currentTarget\) \}, 'Add a book you’ve read'\)/);
  // An empty Reading now holds its header Add out of sight, so the inline link is the one next step.
  assert.match(lib, /add && shelf === 'reading' && !n \? hold\(add\) : add/);
  assert.match(lib, /storage\.set\(SORT_KEY, k\);/);
  // Next up shows 8 rows, then "Show all n" (Juno's audit P0-1); a keyboard lift past the cap opens the rest.
  assert.match(lib, /const NEXT_CAP = 8;/);
  assert.match(lib, /`Show all \$\{n\}`/);
  assert.match(lib, /if \(liftedAt >= NEXT_CAP - 1\) nextAll = true;/);
  // The shelf (or the empty line) always first, under its controls, then the rating strip (Juno, SPEC-SHELF §7).
  assert.match(lib, /'aria-labelledby': 'lib-read-h' \}, head, shelfEl, nudge\)/);
  assert.doesNotMatch(lib, /\[nudge, shelfEl\]/);
});

test('For you picks match this site\'s catalog by id, else exact title and first author, never a guess (Forge)', async () => {
  const rows = [
    ['spqr', 'SPQR', ['Mary Beard'], 2015],
    ['superforecasting-tetlock', 'Superforecasting', ['Philip Tetlock', 'Dan Gardner'], 2015],
    ['twin-a', 'Twin', ['Same Name'], 2001],
    ['twin-b', 'Twin', ['Same Name'], 2002],
  ];
  const src = read('site/my-books.js');
  const pull = (name) => src.slice(src.indexOf(`const ${name} =`), src.indexOf(';\n', src.indexOf(`const ${name} =`)) + 1);
  // eslint-disable-next-line no-new-func
  const make = new Function(`${pull('norm')}\n${pull('taKey')}\nreturn { norm, taKey };`);
  const { taKey } = make();
  const byId = new Set(rows.map(([id]) => id));
  const byTa = new Map();
  for (const [id, title, authors] of rows) {
    const k = taKey(title, authors);
    byTa.set(k, byTa.has(k) ? null : id);
  }
  const match = (p) => (byId.has(p.id) ? p.id : byTa.get(taKey(p.title, p.authors)) || null);
  assert.equal(match({ id: 'spqr', title: 'Whatever', authors: [] }), 'spqr');
  assert.equal(match({ id: 'x', title: 'Superforecasting', authors: ['Philip  Tetlock'] }), 'superforecasting-tetlock');
  assert.equal(match({ id: 'x', title: 'Superforecasting', authors: ['Philip E. Tetlock'] }), null, 'a different name is no match');
  assert.equal(match({ id: 'x', title: 'Twin', authors: ['Same Name'] }), null, 'two rows with one key: no match');
  assert.equal(match({ id: 'x', title: 'Unknown', authors: ['Nobody'] }), null);
  // The matcher in the page is this one.
  assert.match(src, /return \(p\) => \(byId\.has\(p\.id\) \? p\.id : byTa\.get\(taKey\(p\.title, p\.authors\)\) \|\| null\);/);
  assert.match(src, /byTa\.set\(k, byTa\.has\(k\) \? null : id\);/);
});

test('Back to My books: the reader returns to their place, with the page’s room kept (Vera on #412)', async () => {
  const { placeOnBack } = await import('../shared/library/library.js');
  const env = (type, stored, path = '/me/books/') => ({
    performance: { getEntriesByType: () => [{ type }] },
    sessionStorage: { getItem: () => stored },
    location: { pathname: path },
  });
  const kept = JSON.stringify({ path: '/me/books/', y: 5939, h: 9898 });
  // Back, Forward and a reload return; a fresh visit starts at the top.
  assert.deepEqual(placeOnBack(env('back_forward', kept)), { y: 5939, h: 9898 });
  assert.deepEqual(placeOnBack(env('reload', kept)), { y: 5939, h: 9898 });
  assert.equal(placeOnBack(env('navigate', kept)), null);
  // Nothing kept, a place kept for another address, the top of the page, or a broken value: the page is as it was.
  assert.equal(placeOnBack(env('back_forward', null)), null);
  assert.equal(placeOnBack(env('back_forward', kept, '/me/taste/')), null);
  assert.equal(placeOnBack(env('back_forward', JSON.stringify({ path: '/me/books/', y: 0, h: 9898 }))), null);
  assert.equal(placeOnBack(env('back_forward', '{"path":"/me/books/","y":"x"}')), null);
  assert.equal(placeOnBack(env('back_forward', 'not json')), null);
  // Storage switched off throws on read.
  assert.equal(placeOnBack({ performance: { getEntriesByType: () => [{ type: 'back_forward' }] }, get sessionStorage() { throw new Error('off'); }, location: { pathname: '/me/books/' } }), null);
  const lib = read('shared/library/library.js');
  // Only an offset and a height are kept, for this tab; the room is held from the first paint and the scroll follows the first draw.
  assert.match(lib, /sessionStorage\.setItem\(PLACE_KEY, JSON\.stringify\(\{ path: location\.pathname, y: Math\.round\(scrollY\), h: Math\.round\(root\.offsetHeight\) \}\)\);/);
  assert.match(lib, /root\.style\.minHeight = `\$\{place\.h\}px`;/);
  // The scroll waits for one paint of the kept room, however fast the books arrive; until it happens every draw
  // goes down to the reader's place, so a For you redraw in between cannot leave Spines short.
  assert.match(lib, /const held = place \? frame\(\)\.then\(frame\) : null;/);
  assert.match(lib, /if \(first && place && !stayed\) toPlace = place\.y;\n      draw\(\);/);
  assert.match(lib, /const y = toPlace;\n          toPlace = null;\n          if \(!stayed\) globalThis\.scrollTo\?\.\(0, y\);/);
  // The kept room is let go one frame after the later of the books and For you, so a reader who left from the bottom
  // is not pulled up and pushed back as the end of the page returns (Vera on #415).
  assert.match(lib, /let owed = place \? 2 : 0;\n  const pageBack = \(\) => \{\n    if \(owed && !--owed\) globalThis\.requestAnimationFrame\?\.\(\(\) => \(root\.style\.minHeight = ''\)\);/);
  assert.match(lib, /if \(first\) pageBack\(\);/);
  assert.match(lib, /\.catch\(\(\) => \{\}\)\n    \.then\(pageBack\);/);
  // Every redraw draws Spines back down past the reader before the next paint (For you arriving after the books).
  assert.match(lib, /shelfEl\?\.firstElementChild\?\.drawTo\?\.\(Math\.max\(y0, toPlace \?\? 0\) \+ globalThis\.innerHeight \+ 1500\);\n    if \(globalThis\.scrollY !== y0\) globalThis\.scrollTo\?\.\(0, y0\);/);
  // .com hands the scroll to the page, so the browser does not scroll a page that is still empty.
  assert.match(read('site/my-books.js'), /history\.scrollRestoration = 'manual';/);
  // Spines: a batch loader the reader has already passed still draws.
  assert.match(read('shared/library/shelf/shelf.js'), /e\.isIntersecting \|\| e\.boundingClientRect\.bottom < 0/);
});

test('Shelf v3 hook: the host’s shelf draws only when it is passed; otherwise today’s shelf, unchanged (SPEC-SHELF-v3 slice 2)', async () => {
  const { hostPlace } = await import('../shared/library/library.js');
  assert.deepEqual(hostPlace({ y: 2400, h: 9000, extra: 1 }), { y: 2400, h: 9000 });
  for (const bad of [undefined, null, {}, { y: 0, h: 9000 }, { y: 10, h: 0 }, { y: '10', h: 9000 }]) assert.equal(hostPlace(bad), null);
  const lib = read('shared/library/library.js');
  const view = lib.slice(lib.indexOf('function spinesView(list)'), lib.indexOf('/** Didn\'t finish keeps a plain wall'));
  // One branch: a host with SHELF3 on passes `site.shelf3`; with it absent the code path is today's `spines(...)`.
  assert.match(view, /if \(v3\(\)\) \{\n      return v3\(\)\(\{\n        \.\.\.shared,\n        \/\/ [^\n]+\n        onOpen: \(b, spine, settle\) => openSheet\(b, \{ opener: spine, onClose: settle, pulled: true \}\),\n        coverOf: \(b\) => site\.coverOf\?\.\(b\) \?\? null,\n        colourOf: \(b\) => site\.colourOf\?\.\(b\) \?\? null,\n        fresh: takeJustRead\(\),\n        \/\/ [^\n]+\n        \/\/ [^\n]+\n        find: true,\n        searchHref: [^\n]+\n      \}\);\n    \}\n    return spines\(\{\n      \.\.\.shared,/);
  assert.equal(view.match(/v3\(\)/g).length, 2);
  // Both shelves get the same list, groups, sheet, Add and label; the new one does not take tone, long titles or storage.
  assert.match(view, /const shared = \{\n      books: list,\n      groups: [^\n]+\n      onOpen: \(b, spine, settle\) => openSheet\(b, \{ opener: spine, onClose: settle \}\),\n      onAdd: [^\n]+\n      label: 'Read',\n    \};/);
  assert.match(view, /return spines\(\{\n      \.\.\.shared,\n      toneOf: [^\n]+\n      longOk: [^\n]+\n      storage,\n    \}\);/);
  // Slice 3: only the v3 shelves (Read, and slice 4's top shelf) open a pulled sheet; today's spines and every other
  // opener pass no pulled, so their sheet keeps its cover, its bottom sheet and its popover exactly as before.
  assert.equal(lib.match(/pulled: true/g).length, 2);
  assert.match(lib, /pulled && !reduced\(\) \? null : cv\(site, fresh, 96\),/);
  assert.match(lib, /const pulledAt = pulled && opener\?\.isConnected \? opener\.getBoundingClientRect\(\) : null;/);
  // 1024 and up: the side away from the pulled book, read once at open (the book's centre against the midline).
  assert.match(lib, /if \(pulledAt && innerWidth >= 1024\) \{\n      dlg\.classList\.add\('lib-side', pulledAt\.left \+ pulledAt\.width \/ 2 < innerWidth \/ 2 \? 'lib-side-r' : 'lib-side-l'\);/);
  // Under 1024: the page scrolls the pulled book above the sheet, a jump under reduced motion.
  assert.match(lib, /if \(by\) scrollBy\(\{ top: by, behavior: reduced\(\) \? 'auto' : 'smooth' \}\);/);
  const css = read('shared/library/library.css');
  assert.match(css, /@media \(min-width: 1024px\) \{\n  \.lib-sheet\.lib-side \{/);
  assert.match(css, /\.lib-sheet\.lib-side-r \{\n    right: 1\.5rem;/);
  assert.match(css, /\.lib-sheet\.lib-side-l \{\n    left: 1\.5rem;/);
  // .com passes it only behind SHELF3 (shelf3-com.test.mjs): the adapter's v3 calls are one spread on `shelf`.
  assert.match(read('site/my-books.js'), /\.\.\.\(shelf\n      \? \{\n          shelf3: \(opts\) => shelf\.shelf3\(opts\),/);
  // The quick sheet is a modal dialog named by the book's title; focus goes to the title and back to the book.
  assert.match(lib, /\{ class: 'lib-sheet', 'aria-modal': 'true', 'aria-labelledby': 'lib-sheet-h' \},/);
  assert.match(lib, /\{ class: 'lib-sheet-h', id: 'lib-sheet-h', tabindex: '-1' \},/);
  assert.match(lib, /dlg\.showModal\(\);/);
  assert.match(lib, /if \(opener\?\.isConnected\) opener\.focus\(\{ preventScroll: true \}\);/);
  // The kept room after Back goes HELD_MS after the books at the latest, whatever For you does (Juno on #415).
  // A single-document host hands its own place over; a bad or empty one falls back to the document's Back.
  assert.match(lib, /const place = hostPlace\(site\.place\?\.\(\)\) \|\| placeOnBack\(\);/);
  assert.match(lib, /export const HELD_MS = 3000;/);
  assert.match(lib, /if \(first && owed\) setTimeout\(\(\) => owed && \(\(owed = 1\), pageBack\(\)\), HELD_MS\);/);
});

test('UX audit row 6: with the shelf on, Reading now and Want to read are rows of covers and the 3D shelf is for Read only', async () => {
  const lib = read('shared/library/library.js');
  // One switch in the page: the cover rows, or the list's Reading now and Want to read, unchanged.
  assert.match(lib, /const rows = \(\) => hasV3 && !asList;/);
  // The goal and Year in review cards share one .lib-cards box (side by side from 900px, Dec 9 UX audit).
  assert.match(lib, /\{ class: 'lib-cards' \},\n        goalCard\(\),\n(?:        \/\/ Year in review[^\n]*\n        data \? yearCard\([^\n]*\n)?      \),\n      \.\.\.\(rows\(\) \? \[coverRow\('reading'\), coverRow\('want'\)\] : \[readingShelf\(\), nextUp\(\)\]\),\n      readSection\(\),/);
  assert.doesNotMatch(lib, /function topShelf|site\.shelf3Top\(|\.lib-top/);
  const row = lib.slice(lib.indexOf('function coverRow(shelf)'), lib.indexOf('// A width that changes the number of columns'));
  // The same books in the same order as before: newest start first, and Want to read in the reader's own order.
  assert.match(row, /on\('reading'\)\.sort\(\(a, b\) => \(b\.startedAt \|\| 0\) - \(a\.startedAt \|\| 0\)\) : queue\(\)/);
  // One line, then "All n" opens the rest; the line's length is the grid's columns at this width.
  assert.match(row, /const cut = rowAll\[shelf\] \|\| n <= cols \? n : cols;/);
  assert.match(row, /rowAll\[shelf\] \? 'Show fewer' : `All \$\{n\}`/);
  assert.match(lib, /const ROW_COLS = \[\n    \[1280, 8\],\n    \[1024, 6\],\n    \[640, 4\],\n    \[0, 3\],\n  \];/);
  const css = read('shared/library/library.css');
  assert.match(css, /\.lib-cr-l \{\n  display: grid;\n  grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/);
  assert.match(css, /@media \(min-width: 640px\) \{\n  \.lib-cr-l \{\n    grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/);
  assert.match(css, /@media \(min-width: 1024px\) \{\n  \.lib-cr-l \{\n    grid-template-columns: repeat\(6, minmax\(0, 1fr\)\);/);
  // A cover opens the quick sheet, as on Read; progress shows only when the reader gave one.
  assert.match(lib, /function rowBook\(b\) \{[\s\S]*?e\.preventDefault\(\);\n      openSheet\(b, \{ opener: link \}\);/);
  assert.match(lib, /const pct = b\.shelf === 'reading' && Number\.isFinite\(b\.progress\)/);
  // Three state words: the sheet and the says never use "Next up".
  const { actionsFor } = await import('../shared/library/library.js');
  assert.deepEqual(actionsFor('reading').slice(0, 2), [['finished', 'Finished'], ['to-next', 'Move back to Want to read']]);
  assert.deepEqual(actionsFor('reading', undefined, true).slice(0, 2), [['finished', 'I finished it'], ['to-next', 'Move back to Want to read']]);
  assert.deepEqual(actionsFor('want').at(-1), ['remove', 'Remove from Want to read']);
  assert.doesNotMatch(lib.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''), /Next up/);
  assert.match(lib, /actionsFor\(fresh\.shelf, FAV, rows\(\)\)/);
  // The book just finished drops onto Read once; the page goes to it, and after "Read it again" to Want to read.
  assert.match(lib, /if \(rows\(\)\) justRead = \{ id: b\.id, at: Date\.now\(\) \};/);
  assert.match(lib, /const landed = book && rows\(\) \? root\.querySelector\(`\.lib-read \[data-book="\$\{CSS\.escape\(book\.id\)\}"\]`\) : null;/);
  assert.match(lib, /if \(book && rows\(\)\) root\.querySelector\('\.lib-cr-want'\)\?\.scrollIntoView\(/);
  // .com no longer loads the top shelf's module.
  assert.doesNotMatch(read('site/my-books.js'), /shelf3Top|top\.js/);
});

test('UX audit row 5: the yearly reading goal card counts Read books this year; only the number goes to the app', async () => {
  const lib = read('shared/library/library.js');
  assert.match(lib, /import \{ goalFor, goalStatus, readIn, MARKS_MAX \} from '\.\/goal-math\.js';/);
  const card = lib.slice(lib.indexOf('function goalCard()'), lib.indexOf('function goalSheet('));
  assert.match(card, /if \(!site\.setGoal \|\| !data\) return null;/);
  assert.match(card, /const done = readIn\(books\(\), year\)\.length;/);
  const sheet = lib.slice(lib.indexOf('function goalSheet('), lib.indexOf('/** Spines (SPEC-SHELF §3)'));
  assert.match(sheet, /\[12, 24, 36, 52\]/);
  assert.match(sheet, /n = Math\.max\(1, Math\.min\(365, v\)\);/);
  assert.match(sheet, /Every book you mark Read with a \$\{year\} date counts, including ones you add later\./);
  const com = read('site/my-books.js');
  assert.match(com, /setGoal: \(year, target\) => send\('PUT', '\/api\/me\/goal', \{ year, target \}\),/);
  const { goalStatus, readIn } = await import('../shared/library/goal-math.js');
  assert.equal(readIn([{ shelf: 'read', finishedOn: '2026-02-01' }, { shelf: 'want', finishedOn: '2026-02-01' }], 2026).length, 1);
  assert.equal(goalStatus({ target: 12, done: 12, year: 2026, now: new Date(2026, 5, 1) }).line, 'Goal met. 12 read in 2026.');
});

test('shelf v3: "Show as a list" in the heading\'s ⋯ keeps today\'s page one tap away, remembered (SPEC-MY-SHELF §2)', () => {
  const lib = read('shared/library/library.js');
  // Only a host with shelf v3 offers it; the choice is kept in this reader's storage.
  assert.match(lib, /const hasV3 = Boolean\(site\.shelf3 \|\| site\.shelf3Top\);\n  let asList = hasV3 && storage\.get\(MODE_KEY\) === 'list';/);
  assert.match(lib, /storage\.set\(MODE_KEY, asList \? 'list' : 'shelf'\);/);
  assert.match(lib, /asList \? 'Show as a shelf' : 'Show as a list'/);
  // As a list the page is today's: no host shelves, Read as covers that open in one tap, no Spines or Covers toggle.
  assert.match(lib, /const v3 = \(\) => \(asList \? null : site\.shelf3\);/);
  assert.match(lib, /const viewNow = \(\) => \(asList \? 'covers' : viewOf\(\)\);/);
  assert.match(lib, /const views = asList\n      \? null/);
  assert.doesNotMatch(lib.replace(/^\s*\/\/.*$/gm, ''), /site\.shelf3(Top)?\(/);
  // The ⋯ is there with shelf v3 even where there is no import link, and the import link only where there is.
  assert.match(lib, /if \(!site\.importHref && !hasV3\) return h\('h1', \{ class: 'lib-h1' \}, name\);/);
  assert.match(lib, /site\.importHref \? h\('li', \{\}, h\('a', \{ href: site\.importHref, 'data-link': true \}, 'Import from Goodreads'\)\) : null,/);
});

test('Favorite is US by default; a host may pass its own four plain words (Juno on app #352)', async () => {
  const { favoriteWords, US_FAVORITE, actionsFor } = await import('../shared/library/library.js');
  assert.equal(favoriteWords(undefined), US_FAVORITE);
  assert.equal(US_FAVORITE.one, 'Favorite');
  const uk = { one: 'Favourite', many: 'Favourites', one_lc: 'favourite', many_lc: 'favourites' };
  assert.deepEqual({ ...favoriteWords(uk) }, uk);
  for (const bad of [{ ...uk, one: '<b>x</b>' }, { ...uk, many: '' }, { one: 'Favourite' }, 'Favourite']) assert.equal(favoriteWords(bad), US_FAVORITE);
  assert.deepEqual(actionsFor('read')[2], ['favourite', 'Favorite']);
  assert.deepEqual(actionsFor('read', favoriteWords(uk))[2], ['favourite', 'Favourite']);
  const lib = read('shared/library/library.js');
  assert.doesNotMatch(lib.replace(/^\/\/.*$/gm, '').replace(/export const US_FAVORITE = [^\n]+/, ''), /'Favou?rites?'|favou?rites?\.`|a favou?rite\./);
  assert.match(lib, /const FAV = favoriteWords\(site\.favoriteWords\);/);
  // Leaving the canary forgets the mode signed out too (Vera).
  const ss = read('site/session-state.js');
  assert.ok(ss.indexOf("has('stoa_one_off')") < ss.indexOf("if (has('stoa_state', 'in'))"));
});

test('signed out, My books starts its head where signed in does: 24 px on phones, 40 px from 900 up like every page head (UX-09, Vera)', () => {
  const css = read('site/css/reading-room.css');
  assert.match(css, /\.lib-out\{padding:24px 0 64px\}@media \(min-width:900px\)\{\.lib-out\{padding-top:40px\}\}/);
  const lib = read('shared/library/library.css');
  assert.match(lib, /padding: 1\.5rem 0 2rem/);
  assert.match(lib, /@media \(min-width: 900px\) \{\n  \.lib \{\n    padding-top: 2\.5rem;/);
});

test('Back closes the quick sheet on .com and stays on My Shelf; the app’s router keeps Back (dead-ends C4)', () => {
  const lib = readFileSync(new URL('../shared/library/library.js', import.meta.url), 'utf8');
  // Opt-in: only a host that passes sheetBack gets the history entry.
  assert.match(lib, /if \(site\.sheetBack && env\.history && env\.addEventListener\)/);
  assert.match(lib, /else if \(!backing\) env\.history\.pushState\(sheetEntry\(fresh\.id\), ''\);/);
  // Landing on a sheet's entry with no sheet (Back from its book page, a reload, Forward) opens that sheet again, so no
  // Back is a dead step (Vera B on #549).
  assert.match(lib, /if \(!owned\) return reopen\(\);/);
  assert.match(lib, /if \(first && site\.sheetBack\) reopen\(\);/);
  // Back (popstate) closes the sheet without taking a second entry; any other close gives the entry back.
  assert.match(lib, /owned = null; \/\/ Back already took the entry/);
  assert.match(lib, /backing = true;\n\s+env\.history\.back\(\);/);
  const com = readFileSync(new URL('../site/my-books.js', import.meta.url), 'utf8');
  assert.match(com, /sheetBack: true,/);
  const app = readFileSync(new URL('../shared/library/library.js', import.meta.url), 'utf8');
  assert.ok(app.includes('Absent: the host’s router owns Back') || app.includes("Absent: the host's router owns Back"));
});

test('list mode follows the account: the first load adopts shelfMode, and the ⋯ choice is saved to it', () => {
  const lib = readFileSync(new URL('../shared/library/library.js', import.meta.url), 'utf8');
  assert.match(lib, /if \(first && hasV3 && \(data\?\.shelfMode === 'list' \|\| data\?\.shelfMode === 'shelf'\)\) \{\s*asList = data\.shelfMode === 'list';\s*storage\.set\(MODE_KEY, data\.shelfMode\);/);
  assert.match(lib, /Promise\.resolve\(site\.saveMode\?\.\(asList \? 'list' : 'shelf'\)\)\.catch\(\(\) => \{\}\);/);
  const host = readFileSync(new URL('../site/my-books.js', import.meta.url), 'utf8');
  assert.match(host, /saveMode: \(mode\) => send\('PUT', `\$\{ME\}\/mode`, \{ mode \}\),/);
});

test('first-five F2: signed out, My Shelf says what it is, then Create free account and Sign in (Juno)', async () => {
  const { myBooksMain } = await import('../scripts/reading-room.mjs');
  const html = myBooksMain();
  const out = html.slice(html.indexOf('data-signed-out-only'));
  assert.match(out, /<h1 class="lib-h1">My Shelf<\/h1>/);
  assert.match(out, /Every book you want to read, are reading and have finished, on one shelf\./);
  assert.match(out, /Rate them in a tap, and the picks for you get sharper\./);
  assert.match(out, /<a class="lib-join" href="\/start\?to=%2Fme%2Fshelf">Create free account<\/a>/);
  assert.match(out, /Already have an account\? <a href="\/api\/session\/start\?to=%2Fme%2Fshelf" data-session-signin>Sign in<\/a>/);
  // The one primary button: the one --fill (U3), as the sign-up page's (scripts/sign-in/page.css --color-primary), dark too.
  const css = read('site/css/reading-room.css');
  assert.match(css, /\.lib-join\{--join:var\(--fill\);--join-deep:#1a3180;--on-join:var\(--on-fill\);display:inline-flex;[^}]*min-height:44px;[^}]*border-radius:var\(--r-control\);background:var\(--join\)/);
  assert.match(css, /@media \(prefers-color-scheme:dark\)\{\.lib-join\{--join-deep:#c3d0fa\}\}/);
  assert.match(css, /:root\{--fill:#2f44b5;/);
  assert.match(read('scripts/sign-in/page.css'), /--color-primary: #2f44b5;/);
});

test('S3 (Juno’s audit): My Shelf’s Your clubs is a row of club images near the top, each linking to its club; no clubs, no row', async () => {
  const { clubsRow } = await import('../site/my-clubs.js');
  const node = (tag) => ({ tag, kids: [], attrs: {}, className: '', href: '', src: '', textContent: '', append(...k) { this.kids.push(...k); }, setAttribute(k, v) { this.attrs[k] = v; } });
  const doc = { createElement: node };
  assert.equal(clubsRow([], doc), null);
  assert.equal(clubsRow(null, doc), null);
  const nav = clubsRow(
    [{ clubId: 'a1', club: 'Elm Street Readers', image: '/api/brand/club/a1.png?v=1' }, { clubId: 'b 2', club: 'oak Lane Readers', image: 'https://evil.example/x.png' }, { clubId: 'a1', club: 'Elm Street Readers' }],
    doc,
  );
  assert.equal(nav.tag, 'nav');
  assert.equal(nav.className, 'lib-clubs lib-clubs-row');
  const [head, ul] = nav.kids;
  assert.equal(head.textContent, 'Your clubs');
  const links = ul.kids.map((li) => li.kids[0]);
  assert.deepEqual(links.map((a) => a.href), ['/clubs/a1', '/clubs/b%202']);
  assert.equal(links[0].kids[0].tag, 'img', 'its own image');
  assert.equal(links[0].kids[0].src, '/api/brand/club/a1.png?v=1');
  assert.equal(links[1].kids[0].tag, 'span', 'another host’s image is never drawn: the initial');
  assert.equal(links[1].kids[0].textContent, 'O');
  // Asked for alongside the shelf and drawn under the h1; a slower answer goes at the very end, so nothing above moves.
  const src = read('site/my-books.js');
  assert.match(src, /const site = comLibrary\(\{ shelf, clubsRow: top \}\);[\s\S]*?slot\.replaceChildren\(library\(site\)\);\n  if \(early !== undefined\) return;/);
  assert.match(src, /'stoa:shelf-drawn',[\s\S]{0,200}slot\.append\(row\)/);
  assert.match(read('shared/library/library.js'), /heading\(\),\n\s+site\.clubsRow\?\.\(\) \|\| null,\n\s+findLead\(\),/);
  assert.match(read('site/css/reading-room.css'), /\.lib-clubs \.lib-club\{[^}]*min-height:44px/);
});

test('Want to read: Move up, Move down and Move to top in the ⋯ menu are the keyboard path to reorder (Juno, #735)', async () => {
  const { actionsFor } = await import('../shared/library/library.js');
  const keys = actionsFor('want').map(([k]) => k);
  assert.deepEqual(keys.slice(2, 5), ['top', 'up', 'down']);
  const lib = read('shared/library/library.js');
  // Only where they can move the book, and up and down only in your order (as dragging is).
  assert.match(lib, /if \(\(key === 'top' \|\| key === 'up'\) && at <= 0\) continue;/);
  assert.match(lib, /if \(\(key === 'up' \|\| key === 'down'\) && !ordered\) continue;/);
  assert.match(lib, /if \(key === 'down' && \(at < 0 \|\| at >= last\)\) continue;/);
  // The new place is read out through the live region.
  assert.match(lib, /say\(`Moved \$\{b\.title\} to position \$\{ids\.indexOf\(b\.id\) \+ 1\} of \$\{ids\.length\}\.`\)/);
});

test('Vera on #735: focus after a first Set goal or a Remove lands on the redrawn card; the Undo bar says the new place; 320 px tools wrap', () => {
  const lib = read('shared/library/library.js');
  assert.match(lib, /focusAfter = '\.lib-goal-edit, \.lib-goal-set';/);
  assert.match(lib, /offer\(`Moved \$\{shortTitle\(b\.title\)\} to \$\{ids\.indexOf\(b\.id\) \+ 1\} of \$\{ids\.length\}\.`/);
  const css = read('shared/library/library.css');
  assert.match(css, /\.lib-cr-opts \{\s*display: flex;\s*flex-wrap: wrap;/);
});
