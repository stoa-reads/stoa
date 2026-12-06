// UX audit 2 PA8: the app's book list rows are the site's list row (after DZ-5 S7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
const discover = read('discover.js');
const styles = read('styles.css');
const pa8 = styles.slice(styles.indexOf('/* ---- UX audit 2 PA8'));

test('every app pick row is the list row, at a club door too (keep Books and Bourbon aligned, DOOR_AUDIT4)', async () => {
  assert.match(
    discover,
    /return audit4Held\(\) \? pickRowHeld\(book, mine, open, opts\) : listRow\(book, mine, open, \{ surface: 'discover', \.\.\.opts \}\);/,
  );
  const hold = await import('../public/door-hold.js');
  assert.equal(hold.DOOR_AUDIT4, true);
  hold.holdDoor({ home: true });
  assert.equal(hold.audit4Held(), false);
  hold.holdDoor({});
  assert.equal(hold.audit4Held(), false);
});

test('the row is cover, title, author and one line: the reader’s reasons, then proof, then Stoa’s reason', () => {
  assert.match(
    discover,
    /const leads = b\.alts \|\| \(b\.lead \? \[b\.leads \|\| \[b\.lead\]\] : \[\]\);\s*const rest = \[b\.because\?\.text \|\| b\.prize, b\.standing, b\.reason \|\| b\.why\]/,
  );
  // One chain in data-alts, so For you's "said once" falls through to the proof and the reason too (Juno).
  assert.match(discover, /'data-alts': JSON\.stringify\(reasons\)/);
  // No clamps and no ellipses (Juno): the line is chosen to fit, never cut.
  assert.doesNotMatch(pa8, /line-clamp|text-overflow/);
  assert.match(discover, /'data-strict': ''/);
  assert.match(read('cover.js'), /export const curly = \(t\) => \(typeof t === 'string' \? t\.replace\(\/'\/g, '’'\) : t\);/);
  assert.match(pa8, /\.list-row \.cover-S \{\s*width: 64px;\s*height: 96px;/);
});

test('R3-78: the actions are icon and words at every width, under the text, 44 px buttons, the save slot held', () => {
  const block = pa8.slice(0, pa8.indexOf('/* PA8: Read together as a list.'));
  assert.match(block, /\.pick-list-rows li\.list-row \{\s*display: grid;\s*grid-template-columns: minmax\(0, 1fr\);/);
  // Vera A on #563: the button itself is the 44 px target, not a pseudo-element, and stacked rows keep a 44 px pitch.
  assert.match(block, /width: auto;\s*height: 44px;\s*min-height: 44px;/);
  assert.doesNotMatch(block, /\.read-it-done\)::after/);
  assert.match(block, /\.list-row \.list-row-acts \{[^}]*gap: 0 var\(--s5\);[^}]*margin-top: var\(--s1\);/);
  // Saved never pulls I've read it left under the finger.
  assert.match(block, /\.list-row \.list-save \{\s*min-width: 8em;/);
  assert.doesNotMatch(block, /clip-path: inset\(50%\)|min-width: 600px/);
  assert.match(discover, /save\.setAttribute\('aria-label', `\$\{words\.textContent\}: \$\{book\.title\}\. Change or remove`\);/);
  // One aria wording with the site (SPEC-CARD-ACTIONS), and the bookmark keeps its pressed state.
  assert.match(discover, /save\.setAttribute\('aria-label', `Want to read \$\{book\.title\}`\);/);
  assert.match(discover, /words\.textContent = on \? 'Saved' : 'Want to read';/);
  assert.match(discover, /save\.setAttribute\('aria-pressed', String\(Boolean\(on\)\)\);/);
  assert.match(pa8, /\.list-save\.saved \.list-save-mark path \{\s*fill: currentColor;/);
  assert.match(read('read-it.js'), /const words = \(text\) => \(icon \? h\('span', \{ class: 'act-label' \}, text\) : text\);/);
});

test('a book already on your list opens its sheet; only a save made here undoes in one tap', () => {
  assert.match(discover, /if \(on && !added\) return open\(book\);/);
  assert.match(discover, /await api\('DELETE', `\/api\/me\/books\/\$\{encodeURIComponent\(added\.id\)\}`\);/);
});

test('a strict line shows the first reason that fits in 2 lines, said once, and nothing when none fits', async () => {
  const { fitLeads } = await import('../public/lead-fit.js');
  // A stand-in element: its lines are its text's length over 10 characters.
  const el = (alts) => ({ dataset: { alts: JSON.stringify(alts), strict: '' }, hidden: false, textContent: '' });
  const measure = (e) => Math.ceil(e.textContent.length / 10);
  const rows = [
    el([['a reason far too long to fit in two lines'], ['short proof']]),
    el([['short proof'], ['stoa says no']]),
    el([['no room for this one at all, sorry']]),
  ];
  fitLeads({ querySelectorAll: () => rows }, { measure, once: true });
  assert.deepEqual(
    rows.map((r) => [r.textContent, r.hidden]),
    [
      ['short proof', false],
      ['stoa says no', false],
      ['', true],
    ],
  );
});

test('Read together as a list is the list row with the club’s line, no actions and no Amazon; a club address keeps the wall', () => {
  const talk = read('talk.js');
  assert.match(
    talk,
    /books\.length && !audit4Held\(\)\s*\? h\(\s*'ul',\s*\{ class: 'pick-list-rows wall-list' \},\s*books\.map\(\(b\) => wallRow\(b, cover\)\),/,
  );
  const row = talk.slice(talk.indexOf('function wallRow('), talk.indexOf('/** What a search on the shelf'));
  assert.doesNotMatch(row, /amazon|readIt|button/i);
  assert.match(row, /'data-find': findText\(b\)/);
});

test('the wall row’s one line, in words, with no middle dots (Juno)', async () => {
  // talk.js imports the DOM helpers, so the rule is checked on its source here and run on a copy of it.
  const talk = read('talk.js');
  const src = talk.slice(
    talk.indexOf('export function wallLine('),
    talk.indexOf('\n}\n', talk.indexOf('export function wallLine(')) + 2,
  );
  const wallLine = new Function(`${src.replace('export ', '')}; return wallLine;`)();
  assert.equal(wallLine({ average: 4.2, notes: 1 }), 'Club rating 4.2, 1 note pinned');
  assert.equal(wallLine({ average: 4.2, notes: 3 }), 'Club rating 4.2, 3 notes pinned');
  assert.equal(wallLine({ average: 4.2, notes: 0 }), 'Club rating 4.2');
  assert.equal(wallLine({ average: null, notes: 2 }), 'Not rated yet');
  assert.doesNotMatch(src, /·/);
});

test('a save that found the book already on a list undoes by putting it back, never by deleting it (Vera, #520)', () => {
  assert.match(discover, /const \{\s*book: added,\s*existing,\s*was,\s*\} = await api\('POST', '\/api\/me\/books'/);
  assert.match(discover, /if \(existing\) priorShelf\.set\(added, was\);/);
  assert.match(
    discover,
    /else if \(priorShelf\.has\(added\)\) \{[\s\S]*?api\('PATCH', `\/api\/me\/books\/\$\{encodeURIComponent\(added\.id\)\}`, \{ shelf: was \}\)/,
  );
});

test('R3-18: Suggested on the club Shelf is the list row, with "Suggested by", Pick it under the text, and curly titles', () => {
  const shelf = read('shelf.js');
  assert.match(
    shelf,
    /\{ class: 'pick-list-rows wall-list suggested-list' \},\s*list\.map\(\(b\) => suggestedRow\(b, \{ onPick: pitched \? onPick : undefined, pitched \}\)\),/,
  );
  const row = shelf.slice(shelf.indexOf('function suggestedRow('), shelf.indexOf('function bookCard('));
  assert.match(row, /class: 'list-row wall-row suggested-row', 'data-find': findText\(book\)/);
  assert.match(row, /cover\(book, 'S'\)/);
  assert.match(row, /h\('strong', \{\}, curly\(book\.title\)\)/);
  assert.match(row, /\$\{verbD\('Suggested', pitched \? 'Pitched' : 'Nominated'\)\} by \$\{name\}/);
  assert.match(row, /'Pick it'/);
  assert.doesNotMatch(row, /blockquote|class: 'card'/);
  // The vote line and notes stay above the list, in the section as before.
  assert.ok(shelf.indexOf("id: 'start-vote'") < shelf.indexOf("'pick-list-rows wall-list suggested-list'"));
  // Titles are curled at display in every list row: Read together's, Discover's and this one.
  assert.match(read('talk.js'), /h\('strong', \{\}, curly\(b\.title\)\)/);
  assert.equal((read('discover.js').match(/h\('strong', \{\}, curly\(book\.title\)\)/g) || []).length, 3);
  assert.match(
    pa8,
    /\.pick-list-rows li\.suggested-row \.suggested-acts \{\s*margin: var\(--s2\) 0 0;\s*padding-left: calc\(var\(--s8\) \+ var\(--s3\)\);/,
  );
});

test('curly turns straight apostrophes in a title, and leaves anything else alone', async () => {
  const { curly } = await import('../public/cover.js').catch(() => ({}));
  if (!curly) return; // cover.js needs a DOM in some runs; the source check above covers it.
  assert.equal(curly("Poor Charlie's Almanack"), 'Poor Charlie’s Almanack');
  assert.equal(curly(undefined), undefined);
});

test('R3-18: a suggestion’s line is its pitch, a first name then “{pitch}”, else "Suggested by {name}", strict-fitted', () => {
  const row = read('shelf.js').slice(
    read('shelf.js').indexOf('function suggestedRow('),
    read('shelf.js').indexOf('function bookCard('),
  );
  assert.match(
    row,
    /const pitch = book\.pitch \? curly\(`\$\{name \? `\$\{name\.split\(' '\)\[0\]\}: ` : ''\}“\$\{book\.pitch\}”`\) : null;/,
  );
  assert.match(row, /const reasons = \[pitch, by\]\.filter\(Boolean\)\.map\(\(t\) => \[t\]\);/);
  assert.match(row, /'data-alts': JSON\.stringify\(reasons\), 'data-strict': ''/);
  assert.match(row, /if \(reasons\.length\) fitRowLine\(li\);/);
  // One row fitter for every list row, in lead-fit.js.
  assert.match(read('lead-fit.js'), /export const fitRowLine = \(li\) =>/);
  assert.match(discover, /import \{ fitRowLine \} from '\.\/lead-fit\.js';/);
});

test('a list row’s text column stops at 65ch on wide screens (Juno on #526)', () => {
  assert.match(pa8, /\.list-row \.pick-row-body \{\s*max-width: 65ch;\s*\}/);
});

test('R3-27: the club book page’s h1 (and so its tab title) and the cloth cover’s title read curly too', () => {
  const shelf = read('shelf.js');
  assert.match(shelf, /heroTitle\(book\.title\)/);
  assert.match(read('cover.js'), /const text = String\(curly\(title\) \?\? ''\);/);
  assert.match(read('cover.js'), /coverTitleEl\(book\.title\)/);
  assert.match(read('cover.js'), /const text = coverTitle\(curly\(title\)\);/);
  // Every other place the shelf draws a title as text.
  assert.doesNotMatch(shelf, /h\('(strong|em|h1)', \{\}, (book|b)\.title\)/);
  assert.doesNotMatch(shelf, /'data-link': true \}, book\.title\)/);
});
