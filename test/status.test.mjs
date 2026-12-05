// The one status control and its sheet (UX audit F3, Nov 28; Juno's mock 3): site/status.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STATES, stateWord, sinceLine, sameBook, UNDO_MS } from '../site/status.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('four states in the sheet’s order, three state words and Didn’t finish; never "Saved" or "Next up"', () => {
  assert.deepEqual(STATES.map(([k]) => k), ['want', 'reading', 'read', 'dnf'], 'the app’s own shelves');
  assert.deepEqual(STATES.map(([, w]) => w), ['Want to read', 'Reading now', 'Read', 'Didn’t finish']);
  assert.equal(stateWord('reading'), 'Reading now');
  assert.equal(stateWord('nonsense'), 'Want to read');
  const js = read('site/status.js');
  assert.doesNotMatch(js, /'Saved'|'Next up'/);
});

test('"On My Shelf since": the month and day, the year only for another year, nothing for a bad date', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  assert.equal(sinceLine('2026-11-23T10:00:00Z', now), 'On My Shelf since Nov 23');
  assert.equal(sinceLine('2025-03-02T10:00:00Z', now), 'On My Shelf since Mar 2, 2025');
  assert.equal(sinceLine(null, now), '');
  assert.equal(sinceLine('not a date', now), '');
});

test('a book on My Shelf is matched as the app matches: title in any case and first author, or the short title', () => {
  const card = { title: 'SPQR', authors: ['Mary Beard'] };
  assert.ok(sameBook({ title: 'spqr', authors: ['Mary Beard'] }, card));
  assert.ok(sameBook({ title: 'SPQR: A History of Ancient Rome', authors: ['Mary Beard'] }, card));
  assert.ok(!sameBook({ title: 'SPQR', authors: ['Someone Else'] }, card));
  assert.ok(!sameBook({ title: 'Rome', authors: ['Mary Beard'] }, card));
});

test('the sheet: a modal dialog named by the book, four radios, the rating only under Read, Suggest, then Remove', () => {
  const js = read('site/status.js');
  assert.match(js, /'dialog',\n\s*\{ class: 'st-sheet', 'aria-labelledby': 'st-h' \}/);
  assert.match(js, /dlg\.showModal\(\);/, 'Escape and a trapped Tab come with the modal dialog');
  assert.match(js, /ev\.target === dlg && dlg\.close\(\)/, 'a click outside (the backdrop) closes it');
  assert.match(js, /\.focus\(\{ preventScroll: true \}\);\n\s*\}\);/, 'focus goes back to the control on close');
  assert.match(js, /el\('input', \{ type: 'radio', name: 'st-s', value: k, class: 'st-r' \}\)/);
  assert.match(js, /if \(entry\.shelf !== 'read'\) return;/, 'laurels only once Read');
  assert.match(js, /'Only you see your rating\.'/);
  assert.match(js, /to === 'read' \? \{ shelf: 'read', finishedOn: todayLocal\(\) \} : \{ shelf: to \}/);
  assert.match(js, /`Suggest to \$\{c\.club\}`/);
  assert.match(js, /'Remove from My Shelf'/);
  // The member's own list, the allow-listed routes only.
  for (const m of js.match(/send\('(?:GET|POST|PATCH|DELETE)', `?[^,)]+/g)) assert.match(m, /'\/api\/me\/books'|`\/api\/me\/books\//, m);
});

test('Remove is one tap with a 6 second Undo that brings back the shelf, rating, date and note (Juno, #730)', () => {
  assert.equal(UNDO_MS, 6000);
  const js = read('site/status.js');
  assert.match(js, /notice\('Removed from My Shelf\.', async \(\) => \{/);
  assert.match(js, /el\('div', \{ class: 'st-toast', role: 'status', 'aria-live': 'polite' \}\)/);
  assert.match(js, /const keep = \{ shelf: was\.shelf, \.\.\.\(was\.rating \? \{ rating: was\.rating \} : \{\}\), \.\.\.\(was\.finishedOn \? \{ finishedOn: was\.finishedOn \} : \{\}\), \.\.\.\(was\.note \? \{ note: was\.note \} : \{\}\) \};/);
  assert.doesNotMatch(js, /confirm\(/, 'no confirm dialog');
  const css = read('site/css/status.css');
  assert.match(css, /\.st-toast\{position:fixed;/, 'fixed, so the page never moves (CLS 0)');
});

test('the sheet’s styles load only when one opens, from this site; no inline styles beyond custom properties', () => {
  const js = read('site/status.js');
  assert.match(js, /el\('link', \{ rel: 'stylesheet', href: '\/css\/status\.css' \}\)/);
  assert.ok(!/style=|\.style\.(?!setProperty\('--st-(?:left|top)'|minWidth)/.test(js), 'CSP: style-src self');
  assert.match(read('site/site.js'), /import \{ initStatus \} from '\.\/status\.js';/);
  // Suggest moved off the book page into the sheet (F7): the page draws only "Make this my pick".
  assert.match(read('site/my-clubs.js'), /return a\?\.kind === 'pick' \? a : null;/);
});
