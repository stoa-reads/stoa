import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PARTS } from '../public/day-parts.js';

// club-e2e batch 2 (sprint-6/club-e2e/FINDINGS.md, Juno's specs): F15, F6, F7, F4, F14. The browser modules need a
// DOM, so these read their source and lift out the pure parts.
const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const gatherings = read('gatherings.js');
const shelf = read('shelf.js');
const rounds = read('rounds.js');
const fn = (src, start) => src.slice(src.indexOf(start), src.indexOf('\n}\n', src.indexOf(start)) + 2);

test('F4: partAt names the part of the day a copied gathering started in, on the club clock', () => {
  const clubMinute = (t, tz) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
        .formatToParts(new Date(t))
        .map((x) => [x.type, x.value]),
    );
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  };
  const partAt = new Function(
    'clubMinute',
    'PARTS',
    `${fn(gatherings, 'export function partAt').replace('export ', '')}; return partAt;`,
  )(clubMinute, PARTS);
  const ny = 'America/New_York';
  assert.equal(partAt(Date.parse('2026-11-13T19:00:00-05:00'), ny), 'evening');
  assert.equal(partAt(Date.parse('2026-11-13T14:00:00-05:00'), ny), 'afternoon');
  assert.equal(partAt(Date.parse('2026-11-13T10:30:00-05:00'), ny), 'morning');
  assert.equal(partAt(Date.parse('2026-11-13T23:00:00-05:00'), ny), null);
  assert.equal(partAt(null, ny), null);
});

test('F4: Plan the next one picks the next run of days and opens the grid on the first one', () => {
  assert.match(gatherings, /copy\?\.times && !audit3Held\(\) \? \[0, 1, 2\]\.map\(\(i\) => copy\.times\[0\] \+ i \* DAY\)/);
  assert.match(gatherings, /function dayGrid\(tz, part, changed, initial = \[\]\)/);
  assert.match(gatherings, /if \(picked\.size\) page = pageOf\(\[\.\.\.picked\]\.sort\(\)\[0\]\);/);
  // No rhythm to copy: the lede doesn't promise one. Held club addresses keep today's line.
  assert.match(gatherings, /copy\.times \|\| audit3Held\(\)/);
  assert.match(gatherings, /`Copied from \$\{from\.title\}: the place, host and notes\. Change anything you like\.`/);
});

test('F6: an open own-pick round fills the Shelf’s Next slot, and is held on club addresses', () => {
  assert.match(rounds, /`This round: \$\{r\.theme \|\| 'Your own pick'\}`/);
  assert.match(rounds, /pickedLine\(r\.count\.picked, r\.count\.members\)/);
  assert.match(rounds, /'See the round'/);
  assert.match(shelf, /roundsHere\(config\) && !audit3Held\(\) \? loadRound\(\) : Promise\.resolve\(null\)/);
  assert.match(shelf, /if \(!openRound \|\| openRound\.endedAt \|\| !emptyNext\) return;/);
});

test('F7: an own-pick gathering’s Before we meet starts with Pick your book, done once you have', () => {
  const body = fn(gatherings, 'export function beforeSteps');
  assert.match(body, /round && !audit3Held\(\)/);
  assert.match(body, /'Pick your book'/);
  assert.match(body, /`Your pick: \$\{mine\.book\.title\}`/);
  assert.ok(body.indexOf('pickStep,') < body.indexOf('Say if you’re coming'), 'the pick step comes first');
});

test('F15: the gathering book row names the title in text, not only on the cover', () => {
  assert.match(gatherings, /h\('p', \{ class: 'picked-title' \}, g\.book\.title\)/);
  assert.match(read('styles.css'), /\.gathering \.picked \.picked-title \{/);
});

test('F14: See all of Stoa’s picks opens the rest in the same rail, in place', () => {
  const body = fn(shelf, 'export function morePicksButton');
  assert.match(body, /rail\.append\(\.\.\.added\)/);
  assert.doesNotMatch(body, /\/discover/);
  assert.match(shelf, /morePicksButton\(rail, allStarters\.slice\(starters\.length\), starterCard\)/);
  // Held club addresses keep the link to Discover.
  assert.match(shelf, /audit3Held\(\) \|\| allStarters\.length <= starters\.length/);
});

test('F6: the open round also takes away Pick the next book and the heading’s 0 (Juno on #514)', () => {
  const body = fn(shelf, 'function fillOpenRound');
  assert.match(body, /main a\[href\$="\/shelf\/pick"\]/);
  assert.match(body, /querySelectorAll\('h2 \.count'\)/);
});
