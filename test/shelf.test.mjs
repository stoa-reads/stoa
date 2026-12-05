// The Stoa shelf (SPEC-SHELF): the pure parts here; the drawing is checked in the browser (gate shots).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spineWidth, spineTitle, surname, spineName, freshIds, nextIndex, TONES, TITLE_BREAKS, footName, forcedBreak, setText, fileBreak } from '../shared/library/shelf/shelf.js';

test('a spine is as wide as the book is long, never under 44 (§3)', () => {
  assert.equal(spineWidth(180), 44);
  assert.equal(spineWidth(249), 44);
  assert.equal(spineWidth(250), 52);
  assert.equal(spineWidth(499), 52);
  assert.equal(spineWidth(500), 60);
  assert.equal(spineWidth(1200), 60);
  for (const unknown of [null, undefined, 0, -3, 'x']) assert.equal(spineWidth(unknown), 48);
});

test('the spine carries the main title and the first author’s surname', () => {
  assert.equal(spineTitle('SPQR: A History of Ancient Rome'), 'SPQR');
  assert.equal(spineTitle('Meditations (Penguin Classics)'), 'Meditations');
  assert.equal(spineTitle('Thinking, Fast and Slow'), 'Thinking, Fast and Slow');
  assert.equal(surname(['Mary Beard', 'Someone Else']), 'Beard');
  assert.equal(surname(['Martin Luther King Jr.']), 'King');
  assert.equal(surname([]), '');
});

test('each spine is named for a screen reader as "{Title} by {Author}", with rating and favourite (§5)', () => {
  assert.equal(spineName({ title: 'SPQR', authors: ['Mary Beard'] }), 'SPQR by Mary Beard');
  assert.equal(
    spineName({ title: 'SPQR', authors: ['Mary Beard'], rating: 4.5, favourite: true }),
    'SPQR by Mary Beard, your rating: 4½ laurels, favorite',
  );
});

test('only books the shelf hasn’t shown before slide in, and never on a first visit or without storage (§6)', () => {
  const box = new Map();
  const storage = { get: (k) => box.get(k) ?? null, set: (k, v) => box.set(k, v) };
  assert.deepEqual([...freshIds(['a', 'b'], storage)], [], 'first visit: nothing slides');
  assert.deepEqual([...freshIds(['a', 'b', 'c'], storage)], ['c']);
  assert.deepEqual([...freshIds(['a', 'b', 'c'], storage)], [], 'once per book');
  assert.deepEqual([...freshIds(['x'], null)], []);
  const broken = {
    get: () => {
      throw new Error('blocked');
    },
    set: () => {
      throw new Error('blocked');
    },
  };
  assert.deepEqual([...freshIds(['a'], broken)], []);
});

test('the arrow keys move along a row and between rows to the nearest spine (§5)', () => {
  // Two rows: three spines, then two.
  const boxes = [
    { top: 0, left: 0 },
    { top: 0, left: 50 },
    { top: 0, left: 100 },
    { top: 220, left: 0 },
    { top: 220, left: 60 },
  ];
  assert.equal(nextIndex(boxes, 0, 'ArrowRight'), 1);
  assert.equal(nextIndex(boxes, 0, 'ArrowLeft'), 0);
  assert.equal(nextIndex(boxes, 4, 'ArrowRight'), 4);
  assert.equal(nextIndex(boxes, 1, 'ArrowDown'), 4);
  assert.equal(nextIndex(boxes, 2, 'ArrowDown'), 4);
  assert.equal(nextIndex(boxes, 3, 'ArrowUp'), 0);
  assert.equal(nextIndex(boxes, 0, 'ArrowUp'), 0);
  assert.equal(nextIndex(boxes, 2, 'Home'), 0);
  assert.equal(nextIndex(boxes, 0, 'End'), 4);
  assert.equal(nextIndex(boxes, 1, 'Enter'), 1);
});

test('the stylesheet: two stone tokens in light and dark, the 13 tones, pilasters only from 1024, motion respected', () => {
  const css = readFileSync(new URL('../shared/library/shelf/shelf.css', import.meta.url), 'utf8');
  assert.match(css, /--stone: #dcdfe3;\s*--stone-edge: #c4c8ce;/);
  assert.equal((css.match(/--stone: #2b2e34;\s*--stone-edge: #3d4046;/g) || []).length, 2);
  for (const t of [...TONES, 'none']) assert.match(css, new RegExp(`\\.sh-t-${t} \\{\\s*background: #[0-9a-f]{6};\\s*\\}`), t);
  assert.match(css, /\.sh-pil \{\s*display: none;\s*\}\s*@media \(min-width: 1024px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.sh-sp\.sh-up \{\s*transform: none;/);
  // Every surname is set on the title's axis under the same hairline (Juno's ruling, §3): one rule, no switch.
  assert.match(css, /\.sh-au-t \{[^}]*writing-mode: vertical-rl;/);
  assert.doesNotMatch(css, /sh-au-v/);
  // A fixed foot band, so the hairlines line up along a row: 76 px at every width, on a 188 px phone spine (64 left
  // 63 of the catalog's 2,337 surnames broken mid-word in Public Sans; .com, Vera on app #262) and 208 from 1024.
  assert.match(css, /--sh-h: 188px;[^\n]*\n\s*--sh-foot: 76px;/);
  assert.match(css, /--sh-h: 208px;\s*--sh-foot: 76px;/);
  // No ellipsis, no clamps, no images on a spine.
  assert.doesNotMatch(css, /text-overflow|line-clamp|background-image|url\(/);
  const js = readFileSync(new URL('../shared/library/shelf/shelf.js', import.meta.url), 'utf8');
  assert.doesNotMatch(js, /<img|createElement\('img'\)|h\('img'/);
  assert.doesNotMatch(js, /…|\.\.\.'/);
});

test('the shelf draws in order from one loader, fits again once fonts load, and never clips a surname (Vera on app #262)', () => {
  const js = readFileSync(new URL('../shared/library/shelf/shelf.js', import.meta.url), 'utf8');
  // One IntersectionObserver for the whole shelf, on a tail after the last group: a batch only ever lands at the end.
  assert.equal((js.match(/new IntersectionObserver/g) || []).length, 1);
  assert.match(js, /io\.observe\(tail\)/);
  assert.match(js, /rootMargin: '1500px 0px'/);
  // Refit at fonts.ready only when a spine was measured while a face was loading (speed-app, sprint 6).
  assert.match(js, /fonts\?\.ready\?\.then\(\(\) => root\.isConnected && root\.querySelector\('\.sh-sp\[data-fit="early"\]'\) && refitSpines\(root\)\)/);
  assert.match(js, /sp\.dataset\.fit = globalThis\.document\?\.fonts\?\.status === 'loading' \? 'early' : '';/);
  // Vera on app #267: a shelf drawn before it has a layout fits nothing until it has one (it measured 0 and "fit" at
  // 15 px), a face that loads after fonts.ready refits, and the fit check sees a vertical-rl line that runs out left.
  assert.match(js, /if \(!ti \|\| !sp\.isConnected \|\| !ti\.clientHeight\) continue;/);
  assert.match(js, /new ResizeObserver\(/);
  assert.match(js, /addEventListener\?\.\('loadingdone'/);
  assert.match(js, /return lines\.length <= \(Number\(ti\.style\.getPropertyValue\('--sh-lines'\)\) \|\| 2\);/);
  assert.doesNotMatch(js.replace(/function titleFits[\s\S]*?\n\}/, ''), /scrollHeight <= ti\.clientHeight/);
  // Juno on #382: the hyphen is a real one in the same run (no soft hyphen's generated glyph), then a hand break, then
  // three columns on a 60 px spine; nothing crosses the band.
  assert.match(js, /name\.classList\.add\('sh-au-2'\);\s*if \(!fits\(n\.replace\(\/\\u00AD\/g, '-'\)\)\)/);
  assert.match(js, /minW = 60;[\s\S]*forcedBreak\(n, fits, 3\)/);
  assert.doesNotMatch(js, /sh-au-h|hyphens/);
  // After 76 px in five lines: 84 px in six, then that at 10 px, only once nothing narrower holds (a title Theo checked,
  // or a member's own long title in a wider face, so a title is never cut: Juno on #389, Vera on app #267). Never above
  // six lines, never under 10 px, and never an ellipsis.
  assert.match(js, /const tries = \[null, \[76, 5\], \[84, 6\], \[84, 6, 10\]\];/);
  assert.doesNotMatch(js, /--sh-lines', '[7-9]'|\[\d+, [7-9]\]|, [1-9]\]\]/);
  // Then, never a cut: the spine widens 8 px at a time (Juno on #389), and a long word breaks at a suffix first.
  assert.match(js, /for \(let wide = 92; !done && wide <= 160; wide \+= 8\)/);
  assert.match(js, /: suffixBreak\(word, .*\) \|\| forcedBreak\(word, /);
  // R3-98 (Vera A on app #642): a title word on file breaks at its own breaks with a real hyphen, never a soft hyphen
  // left to the browser, and nowhere else.
  assert.match(js, /= TITLE_BREAKS\.has\(word\) \? fileBreak\(word, measure\) : suffixBreak/);
  assert.match(js, /h\('span', \{ class: 'sh-ti', 'aria-hidden': 'true' \}, spineTitle\(b\.title\)\)/);
  assert.doesNotMatch(js, /…|\.\.\.'/);
  // Juno on #381: no 9 px step and no break mid-syllable; a long name breaks at its hyphen or a soft hyphen on file.
  assert.doesNotMatch(js + readFileSync(new URL('../shared/library/shelf/shelf.css', import.meta.url), 'utf8'), /sh-au-9|sh-au-any|sh-ti-any|anywhere/);
  assert.match(js, /end\.hidden = drawn < books\.length/);
});

test('My books mounts the shelf in Read: Spines by default, Covers remembered, both opening the quick sheet (SPEC-SHELF)', () => {
  const lib = readFileSync(new URL('../shared/library/library.js', import.meta.url), 'utf8');
  assert.match(lib, /import \{ shelf as spines \} from '\.\/shelf\/shelf\.js';/);
  // Spines unless the reader chose; under COVERS_BELOW (12) read books it opens in Covers (R3-36), the choice kept either way.
  assert.match(lib, /let chosen = \['spines', 'covers'\]\.includes\(storage\.get\(VIEW_KEY\)\) \? storage\.get\(VIEW_KEY\) : null;/);
  assert.match(lib, /const viewOf = \(\) => chosen \?\? \(on\('read'\)\.length < COVERS_BELOW \? 'covers' : 'spines'\);/);
  assert.match(lib, /export const COVERS_BELOW = 12;/);
  assert.match(lib, /chosen = v;\n      storage\.set\(VIEW_KEY, v\);/);
  assert.match(lib, /seg\(viewOf\(\) === 'spines', 'Spines'[\s\S]*seg\(viewOf\(\) === 'covers', 'Covers'/);
  // A short Read shelf ends with the way to add to it, in either view, and not while filtering.
  assert.match(lib, /if \(shelfQ \|\| !site\.find \|\| !list\.length \|\| on\('read'\)\.length >= COVERS_BELOW\) return null;/);
  assert.match(lib, /return \[spinesView\(list\), fewLine\(list\)\]\.filter\(Boolean\);/);
  // One add for a short Read shelf: the line under the books, not also the head's Add (Juno on #591).
  assert.match(lib, /site\.find && !\(shelf === 'read' && on\('read'\)\.length < COVERS_BELOW\)/);
  // Read's own magnifier only from FIND_FROM (24) books, as R3-44's button: below it the head is the count and Add.
  assert.match(lib, /: all\.length >= FIND_FROM \/\/[^\n]*\n        \? h\(\n            'button',\n            \{\n              type: 'button',\n              class: 'lib-shelf-find',/);
  assert.match(lib, /onOpen: \(b, spine, settle\) => openSheet\(b, \{ opener: spine, onClose: settle \}\)/);
  assert.match(lib, /'Open book page'/);
  const page = readFileSync(new URL('../site/me/shelf/index.html', import.meta.url), 'utf8');
  assert.match(page, /<link rel="stylesheet" href="\/library\/shelf\/shelf\.css" \/>/);
});

test('a spine breaks a long word only where the tiles do (title-breaks.tsv), and a long surname only at a break on file', () => {
  const tsv = readFileSync(new URL('../data/catalog/title-breaks.tsv', import.meta.url), 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t'));
  assert.deepEqual(new Map(tsv.map(([w, b]) => [w, b.replaceAll('|', '\u00AD')])), TITLE_BREAKS);
  assert.equal(footName('Csikszentmihalyi'), 'Csikszent\u00ADmihalyi');
  assert.equal(footName('DiNicolantonio'), 'Di\u00ADNicolantonio');
  assert.equal(footName('Beard'), 'Beard');
  for (const [n, b] of [['Giridharadas', 'Giridhara\u00ADdas'], ['Stanislavsky', 'Stanislav\u00ADsky'], ['Brynjolfsson', 'Brynjolfs\u00ADson']]) assert.equal(footName(n), b);
});

test('My books carries Theo\'s checked long titles for the widest spine, as data (short-titles.tsv, Juno on #381)', async () => {
  const { readShortTitles } = await import('../scripts/tile-proof.mjs');
  const want = [...readShortTitles()].filter(([, v]) => v.checked).map(([t]) => t).sort();
  const page = readFileSync(new URL('../site/me/shelf/index.html', import.meta.url), 'utf8');
  const m = page.match(/<script type="application\/json" id="sh-long">([^<]*)<\/script>/);
  assert.ok(m, 'the list is in the page');
  assert.deepEqual(JSON.parse(m[1]), want);
  const my = readFileSync(new URL('../site/my-books.js', import.meta.url), 'utf8');
  assert.match(my, /longOk: \(b\) => longTitles\(\)\.has\(spineTitle\(b\.title\)\)/);
});

test('a long surname with no break on file breaks by hand: the last letter that fits, 3+ a piece, then three columns (Juno)', () => {
  // Columns of 10 characters (a hyphen counts as one, and ends its column).
  const fits = (t) => t.split(/(?<=-)/).every((part) => part.length <= 10);
  assert.equal(forcedBreak('Vandermeersch', fits), 'Vandermee-rsch');
  assert.equal(forcedBreak('Vandermeersch', (t) => t.indexOf('-') <= 2), null);
  assert.equal(forcedBreak('Wynn-Williams', () => true), null);
  assert.equal(forcedBreak('Wolfeschlegelsteinhausenberger', fits), null);
  const three = forcedBreak('Wolfeschlegelsteinhausenberger', (t) => t.split(/(?<=-)/).every((p) => p.length <= 11), 3);
  assert.deepEqual(three.split('-').map((p) => p.length), [10, 10, 10]);
  assert.equal(three.replace(/-/g, ''), 'Wolfeschlegelsteinhausenberger');
  assert.equal(forcedBreak('Vandermeersch', (t) => t.split(/(?<=-)/).every((p) => p.length <= 11)), 'Vandermeer-sch');
});

test('the bookend never wraps to a row of its own (Juno on #382)', () => {
  const js = readFileSync(new URL('../shared/library/shelf/shelf.js', import.meta.url), 'utf8');
  assert.match(js, /if \(end\.offsetTop >= last\.offsetTop \+ last\.offsetHeight\) end\.classList\.add\('sh-end-off'\)/);
  assert.match(js, /placeEnds\(root\);\n\}/);
  assert.match(readFileSync(new URL('../shared/library/shelf/shelf.css', import.meta.url), 'utf8'), /\.sh-end\.sh-end-off \{\s*display: none;/);
});

test('fitting changes a spine’s one text node, never replaces it, so each read after it stays cheap (speed-app)', () => {
  const text = { nodeType: 3, data: 'Taleb' };
  const el = { childNodes: [text], firstChild: text, textContent: 'unused' };
  setText(el, 'Ta-leb');
  assert.equal(text.data, 'Ta-leb');
  assert.equal(el.textContent, 'unused', 'the node stays; only its text changes');
  // A title drawn with its breaks (more than one node) is flattened the first time, as before.
  const mixed = { childNodes: [{ nodeType: 3 }, { nodeType: 1 }], firstChild: { nodeType: 3 }, textContent: '' };
  setText(mixed, 'Superforecasting');
  assert.equal(mixed.textContent, 'Superforecasting');
  const js = readFileSync(new URL('../shared/library/shelf/shelf.js', import.meta.url), 'utf8');
  const fit = js.slice(js.indexOf('export function fitSpines'), js.indexOf('/** A run of spines on ledges'));
  assert.doesNotMatch(fit, /\.textContent = /, 'fitting sets text only through setText');
});

test('a title word on file breaks only at its own breaks, the latest single one that fits first (R3-98)', () => {
  const upTo = (n) => (t) => t.split('-').every((p, i, all) => p.length + (i < all.length - 1 ? 1 : 0) <= n);
  assert.equal(fileBreak('Entrepreneurship', upTo(13)), 'Entrepreneur-ship');
  assert.equal(fileBreak('Entrepreneurship', upTo(9)), 'Entrepre-neurship');
  assert.equal(fileBreak('Entrepreneurship', upTo(6)), 'Entre-pre-neur-ship');
  assert.equal(fileBreak('Superintelligence', upTo(13)), 'Super-intelligence');
  assert.equal(fileBreak('Entrepreneurship', upTo(3)), null, 'nowhere else');
  assert.equal(fileBreak('Antifragile', () => true), null, 'not on file');
  for (const [w] of TITLE_BREAKS) assert.ok(!/\u00AD/.test(fileBreak(w, () => true)), w);
});
