// Vera A's audit rows VA3, VA4, VA6 and VA8 (sprint-6/UX-AUDIT-2.md). VA3 and VA8 wait for the owner on a club's own address.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const classes = new Set();
globalThis.document ??= {};
globalThis.document.documentElement ??= {};
globalThis.document.documentElement.classList = {
  toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
  contains: (c) => classes.has(c),
};
const hold = await import('../public/door-hold.js');

test('VA3 and VA8 are on at a club’s own address too, since the owner’s yes on cltbb card 3 (23:14 UTC Nov 14)', () => {
  assert.equal(hold.DOOR_AUDIT2, true);
  hold.holdDoor({});
  assert.equal(classes.has('door-held-a2'), false);
  hold.holdDoor({ home: { app: 'https://stoareads.com' } });
  assert.equal(classes.has('door-held-a2'), false);
  hold.holdDoor({});
});

test('VA3: "End this round" and "Record who came" get a 44 px target on touch, off the held door', () => {
  const css = read('styles.css');
  assert.match(
    css,
    /:root:not\(\.door-held-a2\) \.link-button\.tap-a2 \{\n\s+display: inline-flex;\n\s+align-items: center;\n\s+min-height: 2\.75rem;/,
  );
  const coarse = css.indexOf('@media (pointer: coarse)');
  assert.ok(coarse > -1 && css.indexOf(':root:not(.door-held-a2) .link-button.tap-a2') > coarse, 'inside the touch block');
  assert.match(
    read('rounds.js'),
    /class: 'link-button tap-a2', onclick: \(\) => draw\(r, \{ ending: true \}\) \},\s+'End this round'/,
  );
  assert.match(read('gatherings.js'), /class: 'link-button tap-a2', onclick: \(\) => openAttendance/);
});

test('VA8: "Last time" is body size and muted by colour, off the held door', () => {
  assert.match(
    read('styles.css'),
    /:root:not\(\.door-held-a2\) \.next-gathering\.after-met \.last-time \{\n\s+font: inherit;\n\s+color: var\(--color-ink-soft\);/,
  );
});

test('VA4: an empty after-wall is hidden and unnamed; a drawn one is named by a heading it has', () => {
  const src = read('wall.js');
  assert.match(src, /box\.hidden = true;\n\s+box\.removeAttribute\('aria-labelledby'\);\n\s+return box\.replaceChildren\(\);/);
  assert.match(src, /box\.setAttribute\('aria-labelledby', write \|\| since\.length \? 'wall-h' : 'wall-before-h'\);/);
});

test('VA6: no invite code never shows "/join/null"; it offers "Make a new link" without the replace warning', () => {
  const src = read('app.js');
  const panel = src.slice(
    src.indexOf('function invitePanel('),
    src.indexOf('function addByEmailSheet') > 0 ? src.indexOf('function addByEmailSheet') : undefined,
  );
  assert.match(panel, /const link = code \? `\$\{location\.origin\}\/join\/\$\{code\}` : '';/);
  assert.match(panel, /There’s no invite link right now\. Make one to share\./);
  assert.match(panel, /if \(code && !confirm\(/);
});

test('U15: "Questions to think about" gets the same gap as the wall, at every width,, off the held door', () => {
  assert.match(
    read('styles.css'),
    /:root:not\(\.door-held-a2\) \.gathering #questions \{\n\s+margin-top: var\(--club-gap, var\(--s5\)\);/,
  );
});

test('one primary per round block: "Start the next round" is the outline one while "Pick your book" shows, off the held door', () => {
  const src = read('rounds.js');
  assert.match(src, /class: second && !audit2Held\(\) \? 'button secondary' : 'button'/);
  assert.match(src, /nextRound\(r, ending, draw, \{ second: !mine \}\)/);
  assert.match(read('styles.css'), /:root:not\(\.door-held-a2\) \.round-actions \+ \.round-next \{\n\s+margin-top: var\(--s3\);/);
  hold.holdDoor({ home: { app: 'https://stoareads.com' } });
  assert.equal(hold.audit2Held(), false);
  hold.holdDoor({});
  assert.equal(hold.audit2Held(), false);
});

test('PA2 and PA3: sibling About headings share --h-sub, and the after-note has room at body size, off the held door', () => {
  const css = read('styles.css');
  assert.match(
    css,
    /:root:not\(\.door-held-a2\) \.about-page > \.card\.invite > h2,\n:root:not\(\.door-held-a2\) \.about-page > h2#members \{\n\s+font-size: var\(--h-sub, 1\.25rem\);/,
  );
  // --h-sub lives in one place, #498's :root[data-one] scale (20 px, 22 from 721 px), as Juno asked.
  assert.equal(css.match(/--h-sub:/g).length, 2);
  assert.match(css, /:root:not\(\.door-held-a2\) \.next-gathering \.button \+ \.after-note \{\n\s+margin-top: var\(--s3\);/);
  assert.match(
    css,
    /:root:not\(\.door-held-a2\) \.next-gathering \.after-note \{\n\s+font-size: var\(--t-ui\);\n\s+color: var\(--color-ink-soft\);/,
  );
});

test('PA7: the kinds of post are a 44 px segmented control at 15 px, and "+" takes 44 x 44, off the held door', () => {
  const css = read('styles.css');
  assert.match(
    css,
    /:root:not\(\.door-held-a2\)\.club-plain \.composer-row \.segmented button \{\n\s+flex: 1 1 auto;\n\s+min-width: var\(--tap\);\n\s+min-height: var\(--tap\);\n\s+padding: 0 var\(--s2\);\n\s+font-size: var\(--t-ui\);/,
  );
  assert.match(
    css,
    /\.club-plain \.composer-row \.segmented button\[aria-checked='true'\] \{\n\s+background: var\(--raised\);\n\s+text-decoration: none;/,
  );
  assert.match(
    css,
    /\.segmented:has\(> :nth-child\(4\)\) \{\n\s+display: grid;\n\s+grid-auto-flow: row;\n\s+grid-template-columns: 1fr 1fr;/,
  );
  assert.match(
    css,
    /:root:not\(\.door-held-a2\) \.react-pick summary::after \{[^}]*width: max\(100%, var\(--tap\)\);\n\s+height: max\(100%, var\(--tap\)\);/,
  );
  // The chips sit 4 px apart and the hit area reaches 6 px past "+", so 4 px more keeps it off the last chip.
  assert.match(css, /:root:not\(\.door-held-a2\) \.react-pick \{\n\s+margin-inline-start: var\(--s1\);/);
  // "⋯" is 44 x 44 already, and named for whose post it is ("More for this post" when the author is gone).
  assert.match(read('talk.js'), /'aria-label': p\.member \? `More for \$\{p\.member\.name\}’s post` : 'More for this post'/);
});

test('VA9: with nothing after the current read, "Next book" is one line, not an empty plank, off the held door', () => {
  const src = read('club-shelf3.js');
  assert.match(src, /import \{ audit2Held \} from '\.\/door-hold\.js';/);
  assert.match(src, /const noNext = !next\.length && !audit2Held\(\);/);
  assert.match(src, /class: \[noNext \? 'cs3-no-next' : '', few\]\.filter\(Boolean\)\.join\(' '\) \|\| null/);
  assert.match(
    src,
    /`\$\{TOP_LABELS\.next\}:`\),\s+' Nothing picked yet\. ',\s+h\('a', \{ href: '\/shelf\/nominate', 'data-link': true \}, suggest\)/,
  );
  assert.match(
    read('shelf.js'),
    /suggest: verbD\('Suggest a book', organizerPicks\(me\) \? 'Pitch a book' : 'Nominate a book'\)/,
  );
  // The line starts where "Reading now" does, at every width (Juno).
  assert.match(src, /new ResizeObserver\(\(\) => \{\s+const head = covers\.querySelector\('\.s3-h'\);/);
  assert.match(src, /none\.style\.paddingInlineStart = `\$\{Math\.max\(0, Math\.round\(x\)\)\}px`;/);
  // An organiser's one action is in the line ("Pick the next book"), with no second link under it.
  const shelf = read('shelf.js');
  assert.match(shelf, /const noneLink = pickHere \? top\.querySelector\('\.cs3-none a'\) : null;/);
  assert.match(shelf, /if \(noneLink\) noneLink\.replaceWith\(pickLink\(\)\);\s+else if \(pickHere\)/);
  const css = read('styles.css');
  assert.match(
    css,
    /\.cs3-no-next \.s3-bay:not\(:only-of-type\):last-of-type,\n\.cs3-no-next \.s3-bay:only-of-type \.s3-h \+ \.s3-h,\n\.cs3-no-next \.s3-bay:only-of-type \.s3-div \{\n\s+display: none;/,
  );
});

test('Dark chosen segment: a soft-ink ring and a 600 label on every segmented control and RSVP, off the held door', () => {
  const css = read('styles.css');
  const block = css.slice(
    css.indexOf("@media (prefers-color-scheme: dark) {\n  :root:not(.door-held-a2) .segmented button[aria-pressed='true'],"),
  );
  assert.ok(block.length < css.length, 'the dark block is there');
  for (const sel of [
    ":root:not(.door-held-a2) .segmented button[aria-checked='true']",
    ":root:not(.door-held-a2) .rsvp button[aria-pressed='true']",
    ':root:not(.door-held-a2) .rsvp button.chosen',
    ":root:not(.door-held-a2).club-plain .composer-row .segmented button[aria-checked='true']",
  ])
    assert.ok(block.slice(0, 600).includes(sel), sel);
  assert.match(block, /^[^}]*font-weight: 600;\s+box-shadow:\s+0 0 0 1px var\(--color-ink-soft\),/);
});
