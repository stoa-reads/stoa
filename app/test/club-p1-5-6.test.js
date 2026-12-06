// P1 #5 (Pick and Suggest) and P1 #6 (Home says each thing once), sprint-6/PROPOSAL-CLUBS-CONNECTED.md and DONE-CHECK G1, G2.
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

test('the owner said yes (12:17 UTC Nov 14): both holds are off, so the club door has the new words and order', () => {
  assert.equal(hold.DOOR_D, true);
  assert.equal(hold.DOOR_P1_6, true);
});

test('verbD gives the new words everywhere, a club’s own address included, now that item D is on', () => {
  hold.holdDoor({});
  assert.equal(hold.verbD('Suggest a book', 'Nominate a book'), 'Suggest a book');
  assert.equal(classes.has('door-held-6'), false);
  hold.holdDoor({ home: { app: 'https://stoareads.com' } });
  assert.equal(hold.verbD('Suggest a book', 'Nominate a book'), 'Suggest a book');
  assert.equal(classes.has('door-held-6'), false);
  hold.holdDoor({});
});

/** Cuts each verbD(now, before) down to verbD(now): the `before` side is the club door's held copy. */
function dropBefore(src) {
  let out = '';
  let i = 0;
  for (let at = src.indexOf('verbD(', i); at >= 0; at = src.indexOf('verbD(', i)) {
    out += src.slice(i, at);
    let depth = 0;
    let quote = null;
    let comma = -1;
    let j = at + 5;
    for (; j < src.length; j++) {
      const c = src[j];
      if (quote) {
        if (c === '\\') j++;
        else if (c === quote) quote = null;
      } else if (c === "'" || c === '`' || c === '"') quote = c;
      else if (c === '(') depth++;
      else if (c === ')' && --depth === 0) break;
      else if (c === ',' && depth === 1 && comma < 0) comma = j;
    }
    out += comma > 0 ? `${src.slice(at, comma)})` : src.slice(at, j + 1);
    i = j + 1;
  }
  return out + src.slice(i);
}

test('P1 #5: no club string says nominate, pitch or choose a book outside its held "before" side', () => {
  const files = ['app.js', 'shelf.js', 'pitches.js', 'setup.js', 'explore.js', 'help.js'];
  for (const f of files) {
    // Drop each verbD(...)'s second argument (the club door's old copy), then look for the old verbs in what is left.
    const src = dropBefore(read(f).replace(/^\s*(\/\/|\*|\/\*).*$/gm, ''));
    const strings = src.match(/'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g) ?? [];
    const words = strings.filter((s) => /\b(Nominate a book|Nominated|Pitched|Choose a book|Your pitch|The pitch)\b/.test(s));
    assert.deepEqual(words, [], f);
  }
  assert.match(read('app.js'), /verbD\('Suggest a book', 'Nominate a book'\)/);
  assert.match(read('setup.js'), /verbD\('Pick a book', 'Choose a book'\)/);
  assert.match(read('shelf.js'), /verbD\('Suggested', organizerPicks\(me\) \? 'Pitched' : 'Nominated'\)/);
});

test('P1 #6: Home has no "Find your next book →" beside the Next book slot', () => {
  assert.doesNotMatch(read('app.js'), /Find your next book →/);
  assert.doesNotMatch(read('styles.css'), /\.porch-find/);
});

test('P1 #6: on a phone the Next book slot comes before the talk, except on the held club door', () => {
  const css = read('styles.css');
  assert.match(css, /:root:not\(\.door-held-6\) \.porch-aside > \.up-next \{\n\s+order: 1;/);
  assert.match(css, /\.porch-main > \.thread \{\n\s+order: 2;/);
});

test('item B: off .com’s plain club pages, the Quick poll starter hovers in ink on the hover fill, never white', () => {
  const css = read('styles.css');
  assert.match(
    css,
    /@media \(hover: hover\) \{\n\s+:where\(html:not\(\.club-plain\)\) \.porch-starters li > button\.starter:hover \{\n\s+color: var\(--color-ink\);\n\s+background: var\(--hover\);/,
  );
});
