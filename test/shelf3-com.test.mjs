// Shelf v3 on stoareads.com (SPEC-MY-SHELF-AND-CLUBS §2): .com holds the source (shared/library/shelf3/), the Worker
// marks My Shelf's slot while SHELF3 is true (it is, since the flip), and the page loads the shelf only then.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import worker from '../worker/site.js';
import { SHELF3, LIBRARY_SLOT, markShelf3 } from '../worker/shelf3-flag.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const SITE = 'https://stoareads.com';
const PAGE = `<main><h1>My Shelf</h1>${LIBRARY_SLOT}</main>`;

function env() {
  const calls = [];
  return {
    calls,
    ONE_SITE: 'on',
    ASSETS: {
      fetch: async (req) => {
        calls.push(new URL(req.url ?? req).pathname);
        return new Response(PAGE, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', etag: '"p"', 'cache-control': 'public, max-age=0, must-revalidate' } });
      },
    },
    APP: { fetch: async () => new Response('app') },
  };
}

const headersOf = (res) => [...res.headers].sort(([a], [b]) => a.localeCompare(b));

test('the flag is a constant in code, on; no SHELF3 Worker var (Forge on #534)', () => {
  assert.equal(SHELF3, true);
  assert.match(read('worker/shelf3-flag.js'), /^export const SHELF3 = true;$/m);
  assert.doesNotMatch(read('wrangler.toml'), /SHELF3/);
  assert.match(read('worker/site.js'), /if \(SHELF3 && path === '\/me\/shelf' && \(request\.method === 'GET' \|\| request\.method === 'HEAD'\)\) \{\n\s+return markShelf3\(await env\.ASSETS\.fetch\(request\), request\.method\);/);
});

test('on: the Worker marks /me/shelf for everyone, GET and HEAD, and changes no other header', async () => {
  const e = env();
  const asset = await e.ASSETS.fetch(new Request(`${SITE}/me/shelf`));
  const kept = headersOf(asset).filter(([k]) => k !== 'etag' && k !== 'content-length');
  for (const method of ['GET', 'HEAD']) {
    const res = await worker.fetch(new Request(`${SITE}/me/shelf`, { method }), e);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), method === 'GET' ? PAGE.replace('data-signed-in-only></div>', 'data-signed-in-only data-shelf3></div>') : '');
    assert.deepEqual(headersOf(res).filter(([k]) => k !== 'content-length'), kept, method);
  }
  // Any other page is passed on as it came.
  const other = await worker.fetch(new Request(`${SITE}/me/shelf/x`), e);
  assert.doesNotMatch(await other.text(), /data-shelf3/);
});

test('on: only the slot gains data-shelf3, and the changed page keeps no etag of the file', async () => {
  const res = await markShelf3(await env().ASSETS.fetch(new Request(`${SITE}/me/shelf`)));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), PAGE.replace('data-signed-in-only></div>', 'data-signed-in-only data-shelf3></div>'));
  assert.equal(res.headers.get('etag'), null);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  const head = await markShelf3(await env().ASSETS.fetch(new Request(`${SITE}/me/shelf`)), 'HEAD');
  assert.equal(await head.text(), '');
  const notPage = new Response('nope', { status: 404, headers: { 'content-type': 'text/html' } });
  assert.equal(await markShelf3(notPage), notPage);
  // The slot the Worker marks is the page's own, character for character.
  assert.ok(read('site/me/shelf/index.html').includes(LIBRARY_SLOT));
});

test('.com is the source: shared/library/shelf3/ is served at /library/shelf3/, byte for byte', () => {
  for (const f of ['layout.js', 'widths.js', 'shelf3.js', 'top.js', 'shelf3.css']) {
    assert.ok(existsSync(new URL(`../shared/library/shelf3/${f}`, import.meta.url)), f);
    assert.equal(read(`site/library/shelf3/${f}`), read(`shared/library/shelf3/${f}`), f);
  }
  // No imports outside its own folder: the app syncs the folder as it is.
  for (const f of ['layout.js', 'shelf3.js', 'top.js']) for (const [, from] of read(`shared/library/shelf3/${f}`).matchAll(/from\s+'([^']+)'/g)) assert.match(from, /^\.\/[a-z0-9]+\.js$/, `${f}: ${from}`);
});

test('the page draws shelf v3 only when the slot is marked, and only if its files load; no QA opt-in', () => {
  const js = read('site/my-books.js');
  assert.match(js, /export function shelf3On\(slot\) \{\n  return Boolean\(slot\?\.hasAttribute\?\.\('data-shelf3'\)\);\n\}/);
  assert.doesNotMatch(js, /stoa:shelf3/);
  assert.match(js, /const shelf = shelf3On\(slot\) \? await loadShelf3\(\)\.catch\(\(\) => null\) : null;\n[\s\S]{0,200}?const site = comLibrary\(\{ shelf, clubsRow: top \}\);/);
  assert.match(js, /\n  slot\.replaceChildren\(library\(site\)\);/);
  // Off, the adapter is today's: none of the v3 calls.
  assert.match(js, /\.\.\.\(shelf\n      \? \{\n          shelf3: \(opts\) => shelf\.shelf3\(opts\),\n          coverOf: /);
  // A stored colour is drawn only as a plain #rrggbb that is not marked pale; anything else takes the book's pigment.
  const src = /export const storedColour = (\(entry\) => [^\n]+);/.exec(js)[1];
  const storedColour = new Function(`return ${src}`)();
  assert.equal(storedColour({ c: '#a1b2c3' }), '#a1b2c3');
  for (const bad of [null, {}, { c: '#a1b2c3', p: 1 }, { c: 'red' }, { c: 'url(x)' }, { c: '#a1b2c3;x' }]) assert.equal(storedColour(bad), null);
});

test('finished stays one tap on the club top shelf (§11, WS-57); My Shelf\'s cover rows finish from the quick sheet, first action', async () => {
  const { actionsFor } = await import('../shared/library/library.js');
  assert.deepEqual(actionsFor('reading', undefined, true)[0], ['finished', 'I finished it']);
  assert.match(read('shared/library/shelf3/top.js'), /if \(it\.part === 'reading' && onFinish\) \{\s*f\.classList\.add\('s3-fin'\);\s*row\.append\(doneEl\(it\)\);/);
});

test('a view transition cut short by the next one is caught, not logged on every finish (Vera B, #534)', () => {
  const js = read('shared/library/library.js');
  assert.match(js, /const t = document\.startViewTransition\(change\);\n\s+for \(const p of \[t\.ready, t\.finished\]\) p\?\.catch\?\.\(\(\) => \{\}\);\n\s+return t;/);
  assert.equal(read('site/library/library.js'), js);
});

test('a year is carved once, on the shelf where it starts; the shelves it runs on to stay plain (Juno, #437)', async () => {
  const { plan } = await import('../shared/library/shelf3/layout.js');
  const book = (y, i) => ({ id: `${y}-${i}`, title: `Book ${i} of ${y}`, authors: ['A. Writer'], pages: 300 + (i % 7) * 40 });
  const years = [2026, 2025, 2024, 2023];
  const groups = years.map((y) => ({ label: String(y), books: Array.from({ length: 120 }, (_, i) => book(y, i)) }));
  for (const width of [343, 1200]) {
    const p = plan({ groups, width, hasCover: () => false });
    const said = p.shelves.flatMap((s) => (s.label ? s.label.split(/, | to | and /).filter((t) => /^\d{4}$/.test(t)) : []));
    // Every year is named, and none twice.
    assert.deepEqual([...new Set(said)], said, `${width}: ${JSON.stringify(p.shelves.map((s) => s.label))}`);
    for (const g of groups) assert.ok(said.includes(g.label), `${width}: ${g.label} is carved`);
    // A folded year's later shelves carry no label.
    const first = p.shelves.filter((s) => s.key === '2026');
    assert.ok(first.length > 1);
    assert.equal(first[0].label, '2026, 120\u00a0books');
    for (const s of first.slice(1)) assert.equal(s.label, '');
  }
  // Opened, the year flows on: a shelf that only carries it on says nothing.
  const open = plan({ groups, width: 343, hasCover: () => false, open: new Set(['2026']) });
  const run = open.shelves.filter((s) => s.key === '2026');
  assert.ok(run.length > 1);
  assert.match(run[0].label, /^2026/);
  for (const s of run.slice(1)) assert.doesNotMatch(s.label, /2026/);
});

test('the top shelf takes its words from labels, for a club’s "Next book" (Stoa’s own words when left out)', () => {
  const top = read('shared/library/shelf3/top.js');
  assert.match(top, /const L = \{\s*reading: 'Reading now',\s*next: 'Next up',\s*started: \(when\) => `Started \$\{when\}`,[\s\S]*?\.\.\.labels,\s*\};/);
  assert.match(top, /h2\.textContent = part === 'reading' \? L\.reading : L\.next;/);
  assert.match(top, /cap\.textContent = L\.started\(when\);/);
  assert.match(top, /`Add a book to \$\{L\.next\}`/);
  assert.match(top, /`Left and Right arrows move it along \$\{L\.next\}\.`/);
});

test('a resize redraws on the next frame, not inside the observer (WebKit’s ResizeObserver loop error, Vera B #437)', () => {
  for (const f of ['shelf3.js', 'top.js']) {
    const js = read(`shared/library/shelf3/${f}`);
    assert.match(js, /cancelAnimationFrame\(frame\);\s*frame = requestAnimationFrame\(\(\) => \{/, f);
  }
});

test('a typeset title never splits a word bare: smaller to 80%, then a drawn hyphen 3 letters from each end (#424, R3-98)', async () => {
  globalThis.document ??= { createElement: () => ({}), addEventListener() {} };
  const { titleFit } = await import('../shared/library/shelf3/shelf3.js');
  // A phone cover (79 px at 12px): "Revolutions" can't fit even at 80%, so it breaks as late as fits with its hyphen,
  // 3 letters or more from each end; "Structure" and "Scientific" fit at the 80% floor and stay whole. The break is a
  // hyphen (U+2010) and a new line, never a soft hyphen the browser places (R3-98).
  const narrow = titleFit(79, 'The Structure of Scientific Revolutions', 12);
  assert.equal(narrow.k, 0.8);
  assert.equal(narrow.text, 'The Structure of Scientific Revoluti\u2010\nons');
  // A prefix or a suffix first, where each part fits (Juno on #546). Measured at about half an em a letter, as
  // Literata and Newsreader are.
  const face = (word, px) => [...word].length * 0.5 * px;
  assert.equal(titleFit(79, 'Superintelligence', 12, face).text, 'Super\u2010\nintelligence');
  assert.equal(titleFit(79, 'Electromagnetism', 12, face).text, 'Electro\u2010\nmagnetism');
  // Each piece fits its line with its hyphen at the title's size.
  const room = 79 * 0.82 - 2;
  for (const line of narrow.text.split('\n').filter((l) => l.endsWith('\u2010')).map((l) => l.split(' ').at(-1))) assert.ok([...line].length * 0.62 * 12 * 0.8 <= room, line);
  // Vera's stress run on #546: a slash is a break, and an apostrophe belongs to its word.
  const lament = titleFit(81, "A Mathematician's Lament", 12);
  assert.ok(lament.text.includes('\u2010\n'), lament.text);
  assert.ok(!/\u2010\n['\u2019]|['\u2019]\u2010/.test(lament.text), lament.text);
  assert.ok(!/\u00AD/.test(narrow.text + lament.text), 'no soft hyphens');
  assert.equal(titleFit(81, 'Lesbian/Woman', 12, face).text, 'Lesbian/\u200BWoman');
  // A wide cover: nothing to do.
  assert.deepEqual(titleFit(220, 'The Wager'), { text: 'The Wager', k: 1 });
  // Just too long at full size: smaller, never below 80%, and no hyphens when 80% is enough.
  const snug = titleFit(110, 'Antifragile');
  assert.ok(snug.k < 1 && snug.k >= 0.8);
  assert.equal(snug.text, 'Antifragile');
  const js = readFileSync(new URL('../shared/library/shelf3/shelf3.js', import.meta.url), 'utf8');
  assert.match(js, /titleFit\(it\.w, spineTitle\(it\.book\.title\), it\.phone \? 12 : 16, measured\(\)\)/);
  // Measured with a canvas where there is one, so a title that fits keeps its size.
  const half = (word, px) => [...word].length * 0.5 * px;
  assert.deepEqual(titleFit(90, 'Meditations', 12, half), { text: 'Meditations', k: 1 });
  assert.match(js, /faceEl\(\{ \.\.\.it, phone: d\.phone \}/);
  // Fitted again once the fonts are in when measured while the display face was loading (Juno on #546).
  // Fitted again once the display face is in, even when nothing was loading: a canvas never asks for a web font, so the
  // first fit can be in the stand-in (Vera A on app #642: "Neoconservatis / m" at 113 px in Chromium).
  assert.match(js, /faceLoaded\(it\.phone \? 12 : 16\)\.then\(\(\) => title\.isConnected && set\(\)\);/);
  assert.match(js, /faces\.set\(px, fonts\.load\(`500 \$\{px\}px \$\{displayFamily\(\)\}`\)\.catch\(\(\) => \{\}\)\);/);
  assert.ok(!/status === 'loading'/.test(js.slice(js.indexOf('export function faceEl'))), 'no longer only when a load was already under way');
  assert.match(
    readFileSync(new URL('../shared/library/shelf3/top.js', import.meta.url), 'utf8'),
    /phone: root\.classList\.contains\('s3-phone'\)/,
  );
  const css = readFileSync(new URL('../shared/library/shelf3/shelf3.css', import.meta.url), 'utf8');
  assert.match(
    css,
    /font-size: calc\(16px \* var\(--s3-k, 1\)\);\s*white-space: pre-line;\s*-webkit-hyphens: none;\s*hyphens: none;\s*overflow-wrap: break-word;/,
  );
  assert.doesNotMatch(read('shared/library/shelf3/shelf3.js'), /\\u00AD/);
  assert.match(css, /font-size: calc\(12px \* var\(--s3-k, 1\)\);/);
  assert.doesNotMatch(css, /overflow-wrap: anywhere/);
});

test('top shelf: the arrow-keys hint is read only where onMove is passed (Vera B on app #448)', () => {
  const top = readFileSync(new URL('../shared/library/shelf3/top.js', import.meta.url), 'utf8');
  assert.match(top, /if \(it\.part === 'next' && onMove\) f\.setAttribute\('aria-describedby', hint\.id\);/);
});

test('top shelf: the arrow-keys hint paragraph is only in the DOM where onMove is passed (Vera B on app #455)', () => {
  const top = readFileSync(new URL('../shared/library/shelf3/top.js', import.meta.url), 'utf8');
  assert.match(top, /root\.replaceChildren\(\.\.\.\(onMove \? \[hint\] : \[\]\), \.\.\.bays\);/);
  assert.doesNotMatch(top, /root\.replaceChildren\(hint,/);
});

test('R3-33: one ghost on the top shelf, a cover’s size, a hairline dashed 12 px card with no glow', async () => {
  const { topPlan } = await import('../shared/library/shelf3/layout.js');
  for (const width of [335, 1200]) {
    const p = topPlan({ reading: [], next: [{ id: 'a', title: 'Grant' }], width });
    const slots = p.shelves.flatMap((s) => s.items).filter((it) => it.kind === 'slot');
    const face = p.shelves.flatMap((s) => s.items).find((it) => it.kind === 'face');
    assert.equal(slots.length, 2, `${width}`);
    for (const s of slots) assert.deepEqual([s.w, s.h], [face.w, face.h], `${width}: every ghost is Next up’s cover size`);
  }
  const css = read('shared/library/shelf3/shelf3.css');
  assert.match(css, /\.s3-slot \{[^}]*border: 1px dashed var\(--s3-lit-edge\);\s*border-radius: 12px;[^}]*background: none;/);
  assert.doesNotMatch(css, /radial-gradient\(70% 60% at 50% 0, var\(--s3-lit\)/);
  assert.doesNotMatch(css, /s3-slot-wide/);
});

test('R3-33: an empty Reading now offers the first of Next up by its short title, one tap, and says “Nothing on the go.” under the plank', () => {
  const js = read('shared/library/shelf3/top.js');
  assert.match(js, /start: \(book\) => `Start \$\{String\(book\?\.title \|\| ''\)\.split\(\/\\s\*:\\s\/\)\[0\]\.trim\(\)\}`/);
  assert.match(js, /none: 'Nothing on the go\.'/);
  assert.match(js, /s\.addEventListener\('click', \(\) => onStart\(book, s\)\);/);
  assert.match(js, /none = el\('p', 's3-idle', `left:\$\{it\.x\}px`\);/);
  assert.doesNotMatch(js, /Not reading anything right now/);
  // My Shelf's cover row starts the first of Want to read in one tap, as the sheet's Start reading does (UX audit row 6).
  assert.match(read('shared/library/library.js'), /onclick: \(\) => act\('start', queue\(\)\[0\]\) \}, `Start \$\{shortTitle\(queue\(\)\[0\]\.title\)\}`\)/);
  assert.match(read('shared/library/shelf3/shelf3.css'), /\.s3-idle \{\s*position: absolute;\s*top: calc\(100% \+ 26px\);/);
});

test('R3-35: Didn’t finish has Read’s head, a serif h2 with the count inline, then the caret, and stays closed', () => {
  const js = read('shared/library/library.js');
  assert.match(js, /'Didn’t finish',\s*h\('span', \{ class: 'lib-count' \}, countText\(list\.length\)\),\s*h\('span', \{ class: 'lib-chev', 'aria-hidden': 'true' \}\),/);
  assert.match(js, /h\('h2', \{ class: 'sh lib-h', id: 'lib-dnf-h' \}, toggle\)/);
  assert.match(js, /let dnfOpen = false/);
  const css = read('shared/library/library.css');
  assert.match(css, /\.lib-dnf \{\s*display: inline-flex;\s*align-items: baseline;\s*min-height: 44px;\s*padding: 0;\s*font: inherit;/);
  assert.doesNotMatch(css, /\.lib-dnf \{[^}]*border-top/);
});

test('R3-44: from 24 read books a field-styled Find on my shelf sits under the h1; it scrolls Read’s Find under the pinned head and focuses it', async () => {
  const { FIND_FROM } = await import('../shared/library/library.js').catch(() => ({ FIND_FROM: null }));
  const js = read('shared/library/library.js');
  assert.match(js, /export const FIND_FROM = 24;/);
  if (FIND_FROM !== null) assert.equal(FIND_FROM, 24);
  assert.match(js, /if \(!hasV3 \|\| asList \|\| on\('read'\)\.length < FIND_FROM\) return null;/);
  // A field-styled button under the h1 with its words, never a second magnifier beside ⋯ (Juno).
  assert.match(js, /class: 'lib-find-lead',[\s\S]*?SEARCH\(\),\s*h\('span', \{\}, 'Find on my shelf'\),/);
  assert.match(js, /h\('div', \{ class: 'lib-head' \}, h\('h1', \{ class: 'lib-h1' \}, name\), toggle, menu\)/);
  assert.match(js, /heading\(\),\s*site\.clubsRow\?\.\(\) \|\| null,\s*findLead\(\),/);
  assert.match(read('shared/library/library.css'), /\.lib-find-lead \{[^}]*max-width: 560px;\s*min-height: 44px;[^}]*border: 1px solid var\(--lib-line\);\s*border-radius: 8px;/);
  assert.match(js, /f\.focus\(\{ preventScroll: true \}\);/);
  // Phone and tablet only: from 1000 px the real field is already on the first screen (Juno), by breakpoint, not by measuring.
  assert.match(read('shared/library/library.css'), /@media \(min-width: 1000px\) \{\s*\.lib-find-lead \{\s*display: none;\s*\}\s*\}/);
  const css = read('shared/library/library.css');
  // On a phone the field stays pinned under Read's head while it has focus.
  assert.match(css, /\.lib-read \.s3-tools:focus-within \{\s*position: sticky;\s*top: calc\(var\(--lib-sticky-top, 0px\) \+ var\(--read-pin-h, 0px\)\);/);
});

test('R3-64 (Juno): one ghost per top shelf; an empty Reading now wins, and Next up adds only when it is empty', () => {
  const top = read('shared/library/shelf3/top.js');
  assert.match(top, /const ghost = it\.empty \? onAdd \|\| first\(\) : onAdd && reading\.length > 0 && next\.length === 0;\n\s*if \(ghost\) row\.append\(slotEl\(it\)\);/);
  // The Covers strip ends with the covers (Juno on #591).
  const css = read('shared/library/library.css');
  assert.match(css, /\.lib-wall > \.lib-tile:first-child \.lib-plank \{\s*margin-left: 0;\s*\}/);
  assert.match(css, /\.lib-wall > \.lib-tile:last-child \.lib-plank \{\s*margin-right: 0;\s*\}/);
});

test('R3-64 (Juno): an empty Next up with no ghost says what it is for, on the personal shelf only', () => {
  const top = read('shared/library/shelf3/top.js');
  assert.match(top, /nextNone: 'Books you save land here\.',/);
  assert.match(top, /if \(onAdd && !it\.empty && !ghost && next\.length === 0\) \{\n\s*const idle = el\('p', 's3-idle', `left:\$\{it\.x\}px`\);\n\s*idle\.textContent = L\.nextNone;/);
});

test('R3-74 (Juno): on wide screens the first cover or ghost stands the row padding from the column, as Read\'s first spine does', async () => {
  const { topPlan } = await import('../shared/library/shelf3/layout.js');
  const wide = topPlan({ reading: [], next: [{ id: 'a', title: 'Grant' }], width: 1200 });
  assert.equal(wide.shelves[0].items[0].x, wide.d.pad);
  assert.equal(wide.shelves[0].heads.reading, wide.d.pad);
  // A phone has no column: its covers keep their 9 px in from the wall.
  const phone = topPlan({ reading: [], next: [{ id: 'a', title: 'Grant' }], width: 335 });
  assert.equal(phone.shelves[0].items[0].x, phone.d.pad + 9);
});

test('S4 (Juno): three books being read share one shelf on a phone, never two and one left alone', async () => {
  const { topPlan } = await import('../shared/library/shelf3/layout.js');
  const reading = (n) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, title: `Book ${i}` }));
  for (const width of [288, 335, 358]) {
    const p = topPlan({ reading: reading(3), next: [{ id: 'a', title: 'Grant' }], width });
    const shelves = p.shelves.filter((s) => s.part === 'reading');
    assert.equal(shelves.length, 1, `width ${width}`);
    const faces = shelves[0].items.filter((it) => it.kind === 'face');
    assert.equal(faces.length, 3);
    assert.ok(faces.at(-1).x + faces.at(-1).w <= width - p.d.pad, `width ${width}: the third cover stays inside`);
  }
  // Under a cover that small the date stands alone, and "Started" is still read out.
  const top = read('shared/library/shelf3/top.js');
  assert.match(top, /if \(it\.w < 100\) \{\n\s*cap\.classList\.add\('s3-cap-sm'\);\n\s*const said = el\('span', 's3-vh'\);/);
  assert.match(read('shared/library/shelf3/shelf3.css'), /\.s3-said,\n\.s3-vh \{\n {2}position: absolute;/);
  // Its ✓ stands under it, beside the date, so no tick sits on a small cover's own type (Vera on #715).
  assert.match(top, /const sm = it\.w < 100;/);
  assert.match(top, /el\('button', 's3-done s3-done-sm', `left:\$\{it\.x \+ it\.w - 22\}px;bottom:-56px`\)/);
  assert.match(read('shared/library/shelf3/shelf3.css'), /\.s3-done-sm > \.s3-done-c \{\n {2}width: 24px;/);
  // Two keep the gentler step; a fourth goes on to the next shelf.
  assert.ok(topPlan({ reading: reading(2), next: [], width: 335 }).shelves[0].k >= 0.86);
  assert.equal(topPlan({ reading: reading(4), next: [], width: 335 }).shelves.filter((s) => s.part === 'reading').length, 2);
});

test('R3-37: a year says itself once, on its first plank’s lip with its count; every bookend stands plain', async () => {
  const { plan } = await import('../shared/library/shelf3/layout.js');
  const book = (y, i) => ({ id: `${y}-${i}`, title: `Book ${y} ${i}`, authors: ['A. Writer'], pages: 180 + ((i * 37) % 400) });
  const make = (sizes) => sizes.map((n, j) => ({ label: String(2026 - j), books: Array.from({ length: n }, (_, i) => book(2026 - j, i)) }));
  const shape = /^(\d{4})(?:( and | to )(\d{4}))?, (\d+)\u00a0books?$/;
  for (const sizes of [[30, 4, 3, 2, 40], [6, 5, 4, 3, 3, 2], [10, 8, 5], [7, 5], [12]])
    for (const width of [343, 1200]) {
      const groups = make(sizes);
      const size = new Map(groups.map((g) => [g.label, g.books.length]));
      const p = plan({ groups, width });
      const all = JSON.stringify(p.shelves.map((s) => s.label));
      assert.ok(p.shelves.flatMap((s) => s.items.filter((it) => it.kind === 'block')).every((b) => b.plain), `${width}: every bookend is plain`);
      // The years a lip names: one, two, or a run from the first to the last.
      const covers = (label, y) => { const m = label.match(shape); return !!m && (m[3] ? y <= m[1] && y >= m[3] : y === m[1]); };
      for (const g of groups) assert.equal(p.shelves.filter((s) => covers(s.label, g.label)).length, 1, `${width} ${sizes}: ${g.label} is said once: ${all}`);
      for (const s of p.shelves.filter((x) => x.label)) {
        const m = s.label.match(shape);
        assert.ok(m, `${width}: ${s.label}`);
        const [, a, join, b, n] = m;
        const named = b ? [...size.keys()].filter((k) => k <= a && k >= b) : [a];
        // Two years are joined with "and", three or more with "to"; newest first; the count is theirs together.
        if (join) assert.equal(join, named.length === 2 ? ' and ' : ' to ', `${width}: ${s.label}`);
        assert.ok(!b || a > b, s.label);
        assert.equal(+n, named.reduce((t, k) => t + size.get(k), 0), `${width}: ${s.label}`);
      }
    }
  // A short shelf with no bookends has the same shape, and so does a single book.
  assert.equal(plan({ groups: make([10, 8, 5]), width: 1200 }).shelves[0].label, '2026 to 2024, 23\u00a0books');
  assert.equal(plan({ groups: make([7, 5]), width: 1200 }).shelves[0].label, '2026 and 2025, 12\u00a0books');
  assert.equal(plan({ groups: make([12]), width: 1200 }).shelves[0].label, '2026, 12\u00a0books');
  assert.equal(plan({ groups: make([1]), width: 1200 }).shelves[0].label, '2026, 1\u00a0book');
});

test('R3-37: ratings in words (R3-99, never stars) and subjects all named on the lip, cut to "and N more" past one line (Juno)', async () => {
  const { plan } = await import('../shared/library/shelf3/layout.js');
  const book = (g, i) => ({ id: `${g}-${i}`, title: `Book ${g} ${i}`, authors: ['A. Writer'], pages: 200 });
  const make = (sizes) => sizes.map(([label, n]) => ({ label, books: Array.from({ length: n }, (_, i) => book(label, i)) }));
  const lips = (sizes, width) => plan({ groups: make(sizes), width }).shelves.map((s) => s.label).filter(Boolean);
  // Ratings are their words, as library.js shelfGroups names them; never stars (Juno, R3-99).
  assert.deepEqual(lips([['It was all right', 4], ['Didn’t like it', 2]], 1200), ['It was all right and Didn’t like it, 6\u00a0books']);
  assert.equal(lips([['Loved it', 20], ['Really liked it', 110]], 1200)[0], 'Loved it, 20\u00a0books');
  const { readFileSync } = await import('node:fs');
  for (const f of ['layout.js', 'shelf3.js']) assert.doesNotMatch(readFileSync(new URL(`../shared/library/shelf3/${f}`, import.meta.url), 'utf8'), /★|\bstars?\b/, f);
  assert.deepEqual(lips([['Society', 4], ['History', 6], ['Science', 3]], 1200), ['Society, History and Science, 13 books']);
  for (const l of [...lips([['Society', 4], ['History', 6]], 1200), ...lips([['Society', 4], ['History', 6]], 343)]) assert.doesNotMatch(l, / to /, 'subjects have no order');
  assert.deepEqual(lips([['Economics', 4], ['Philosophy and Religion', 5], ['History', 3]], 1200), ['Economics, Philosophy and Religion, and History, 12\u00a0books']);
  const long = [['Society', 4], ['History', 6], ['Science', 3], ['Psychology', 3], ['Economics', 2]];
  assert.deepEqual(lips(long, 343), ['Society and 4 more, 18 books']);
  for (const l of [...lips(long, 343), ...lips(long, 1200)]) assert.ok(l.length <= Math.floor((l === lips(long, 343)[0] ? 343 : 1200) / 8.5), l);
});

test('titleFit measures each word again at the size it is set, for a face that is not linear (Vera A on app #648)', async () => {
  globalThis.document ??= { createElement: () => ({}), addEventListener() {} };
  const { titleFit } = await import('../shared/library/shelf3/shelf3.js');
  // An optical-size axis: smaller type is set a little wider than scaling predicts.
  const optical = (word, px) => [...word].length * 0.62 * px * (1 + (12 - px) * 0.01);
  const fit = titleFit(115, 'Neoconservatism', 12, optical);
  assert.equal(fit.text, 'Neoconservatism', 'it fits whole, smaller, never "Neoconservatis / m"');
  assert.equal(fit.k, 0.8, 'linear scaling says 0.82, which draws 93.5 px in a 92.3 px box');
  assert.ok(optical('Neoconservatism', 12 * fit.k) <= 115 * 0.82 - 2);
});
