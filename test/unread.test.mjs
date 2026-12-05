// "Not read yet" (UX audit 4b, B7; Juno's mock 10): site/unread.js hides a member's books on Read from a genre page, a
// list, Best of and All books, signed in here only; on by default from 10 books on Read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DONE, DEFAULT_AT, LABEL, countLine, pageNote, doneIds, idOf, hiddenLine, startsOn } from '../site/unread.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('books on Read are hidden; Want to read, Reading now and Didn’t finish stay (B7)', () => {
  assert.deepEqual([...DONE], ['read']);
  assert.equal(LABEL, 'Not read yet');
  const rows = [
    ['zero-to-one', 'Zero to One: Notes on Startups, or How to Build the Future', ['Peter Thiel'], 2014],
    ['hard-thing', 'The Hard Thing About Hard Things', ['Ben Horowitz'], 2014],
    ['lean-startup', 'The Lean Startup', ['Eric Ries'], 2011],
    ['spqr', 'SPQR', ['Mary Beard'], 2015],
  ];
  const entries = [
    { title: 'Zero to One', authors: ['Peter Thiel'], shelf: 'read' }, // the short title matches, as the control does
    { title: 'the hard thing about hard things', authors: ['ben horowitz'], shelf: 'dnf' },
    { title: 'The Lean Startup', authors: ['Eric Ries'], shelf: 'reading' },
    { title: 'SPQR', authors: ['Someone Else'], shelf: 'read' }, // another author's SPQR is not this one
  ];
  assert.deepEqual([...doneIds(entries, rows)].sort(), ['zero-to-one']);
  assert.deepEqual([...doneIds([{ title: 'the hard thing about hard things', authors: ['ben horowitz'], shelf: 'read' }], rows)], ['hard-thing'], 'any case');
  assert.equal(doneIds([], rows).size, 0);
  assert.equal(doneIds([{ title: 'SPQR', authors: ['Mary Beard'], shelf: 'want' }], rows).size, 0);
});

test('on by default from 10 books on Read, until the member turns it off; their choice wins either way', () => {
  assert.equal(DEFAULT_AT, 10);
  assert.equal(startsOn(null, 9), false);
  assert.equal(startsOn(null, 10), true);
  assert.equal(startsOn('0', 40), false);
  assert.equal(startsOn('1', 1), true);
});

test('while on, the count says so: N of M where the whole list is on the page, else how many are hidden on this page (Juno on #731)', () => {
  assert.equal(countLine('62 books', 2), '60 of 62 books');
  assert.equal(countLine('20 books so far. Updated weekly.', 3), '17 of 20 books so far. Updated weekly.');
  assert.equal(countLine('1,200 books', 1), '1,199 of 1,200 books');
  assert.equal(pageNote(6), '6 hidden on this page', 'a paged list counts only this page, beside the toggle');
  assert.equal(pageNote(0), '');
  assert.equal(countLine('62 books', 0), '62 books', 'off, or nothing hidden: as built');
  assert.equal(countLine('', 4), '');
  assert.equal(countLine('Stoa’s top 40', 2), 'Stoa’s top 40', 'not a count');
});

test('a control’s id, painted or not; the status line counts each book once', () => {
  assert.equal(idOf({ dataset: { st: 'spqr' }, getAttribute: () => '/me/shelf' }), 'spqr');
  assert.equal(idOf({ dataset: {}, getAttribute: () => 'https://stoareads.app/save/zero-to-one?from=c' }), 'zero-to-one');
  assert.equal(idOf({ dataset: {}, getAttribute: () => '/save/lean-startup' }), 'lean-startup');
  assert.equal(hiddenLine(1), '1 book you’ve read is hidden');
  assert.equal(hiddenLine(1200), '1,200 books you’ve read are hidden');
  const src = read('site/unread.js');
  assert.match(src, /const gone = new Set\(\)/, 'a genre page’s grid and rows hold the same books');
});

test('only where the toggle shows; signed in here only; ranks stay as built; remembered in this browser, guarded', () => {
  const src = read('site/unread.js');
  assert.match(src, /if \(!signedIn\(\)\) return;/);
  assert.match(src, /if \(!doc\.querySelector\('\.unr'\)\) return;/, 'Home’s rails are never filtered');
  assert.match(src, /try \{\n\s+return localStorage\.getItem\(KEY\);\n\s+\} catch \{\n\s+return null;/);
  assert.doesNotMatch(src, /\.n\b.*textContent/, 'rank numbers are never renumbered');
  assert.match(src, /'You’ve read every book here\.'/);
  assert.match(src, /setAttribute\('aria-pressed'/);
  const site = read('site/site.js');
  assert.match(site, /if \(signedIn\(\) && document\.querySelector\([^)]*ol\.rank[^)]*\)\)\n  import\('\.\/unread\.js'\)/, 'its code loads only for a member on a list');
});

test('the toggle’s styles: 44 px in the Reading Room, the phone bar’s own line on a genre page, no gap left', () => {
  const rr = read('site/css/reading-room.css');
  assert.match(rr, /\.unr-x\{display:none!important\}/);
  assert.match(rr, /\.unr\{display:inline-flex;[^}]*min-height:44px;padding:0;border:0;background:none;/, 'no border, no underline');
  assert.match(rr, /\.unr\[aria-pressed=true\] \.unr-b path\{visibility:visible\}/, 'a tick when on');
  const src = read('site/unread.js');
  assert.match(src, /wide\?\.matches \? tools\.append\(button\(\)\) : tools\.after\(button\(\)\)/, 'its own line under All books’ filters on a phone');
  assert.ok(rr.trimEnd().endsWith('.best h1,.lp h1,.soc h1,.pp h1{font-size:var(--h-page);line-height:1.1}'), 'the page heading lines stay last');
  const shell = read('site/css/shell.css');
  assert.match(shell, /\.gx \.unr\{display:inline-flex;[^}]*min-height:44px;padding:0;border:0;background:none;/);
  assert.doesNotMatch(shell, /\.unr[^{]*\{[^}]*border-bottom/);
  assert.match(shell, /\.gx \.lst-bar:has\(\.unr\)::after\{content:"";order:2;flex-basis:100%;margin-top:-12px\}/);
  assert.match(shell, /\.gx \.lst-bar:has\(\.unr\) \.count\{flex:1 1 0;min-width:0\}/);
});

test('Vera on #731: All books’ toggle on its own line below 900 px, a narrow count gets its own line, prize pages, a stable name', () => {
  const src = read('site/unread.js');
  assert.match(src, /matchMedia\?\.\('\(min-width:900px\)'\)/, 'the filter row fits the toggle only from 900 px');
  assert.match(src, /querySelector\('\.prize-year'\)\?\.closest\('\.lst'\)/, 'a prize page gets the toggle above its years');
  assert.match(src, /year\.classList\.toggle\('unr-x'/, 'a prize year whose every book is read goes, heading and all');
  assert.match(src, /\.yp-now/, 'a prize page split into year ranges is paged');
  assert.match(src, /'aria-describedby', 'unr-n'/);
  assert.match(src, /note\.setAttribute\('aria-hidden', 'true'\)/, 'the button’s name stays "Not read yet"');
  assert.match(src, /said\.has\(list\.parentElement\)/, 'one empty line for a grid and its rows');
  const shell = read('site/css/shell.css');
  assert.match(shell, /@media \(max-width:399px\)\{\.gx \.lst-bar:has\(\.unr\) \.count\{flex:1 0 100%\}/);
  assert.doesNotMatch(read('site/site.js'), /Didn't finish/);
});
