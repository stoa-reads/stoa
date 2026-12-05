// R3-34 (Juno, 23:30 UTC Nov 21): For you on My Shelf is the Home rail's own card, 168 px with its actions, and a pick
// saved or finished there leaves For you for Next up or Read, so no book shows twice on the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { myBooksMain, forYouTileTpl } from '../scripts/reading-room.mjs';
import { forYouSlot } from '../scripts/gallery-browse.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('My Shelf carries For you’s tile template, the same card Discover’s row draws', () => {
  const page = myBooksMain();
  const m = page.match(/<template class="fy-tile">([\s\S]*?)<\/template>/);
  assert.ok(m, 'the signed-in shelf has the card template');
  const tile = m[1];
  assert.match(tile, /^<li class="card"/);
  assert.match(tile, /<span data-fy-cover><\/span>/);
  assert.match(tile, /<div class="sv-ri">[\s\S]*__ID__/, 'the actions are on (Juno)');
  // One card component everywhere: Discover's For you row has the very same template.
  const parts = { acts: (r, o) => `<a href="${r.saveHref}">${o?.icon ? 'i' : ''}</a>`, cover: () => '' };
  assert.equal(forYouTileTpl(parts), forYouSlot(parts).match(/<template class="fy-tile">([\s\S]*?)<\/template>/)[1]);
  // The template sits beside the slot the library mounts in, never inside it.
  assert.ok(page.indexOf('data-library') < page.indexOf("fy-tile"));
});

test('the shared library draws the cards in a Home rail, leaves out picks already on the shelf, and loads again on a change', () => {
  const src = read('shared/library/library.js');
  assert.match(src, /if \(site\.forYouTile\) return forYouCards\(\);/);
  const fn = src.slice(src.indexOf('function forYouCards()'), src.indexOf('let cardsDrawn = null;'));
  assert.match(fn, /\.filter\(\(b\) => !have\.some\(\(x\) => samePick\(x, b\)\)\)/, 'a pick on the shelf is not shown twice');
  assert.match(fn, /\.slice\(0, 12\)/);
  assert.match(fn, /h\('div', \{ class: 'sec-h' \}|\{ class: 'sec-h' \}/, 'the rails’ own head, so the row arrows find it');
  assert.ok(fn.includes("h('ul', { class: 'rail', style: fyHold ? `min-height:${fyHold}px` : null }, ...tiles)"));
  // The shelf's own section spacing, not a Home .sec's 40-56 px padding and rule (Juno's nit on #647: no empty band).
  assert.match(fn, /\{ class: 'lib-sec lib-fy', 'aria-labelledby': 'lib-for-h' \}/);
  assert.match(src, /site\.railDrawn\?\.\(cardsDrawn\)/);
  assert.match(src, /site\.changed\?\.\(\(\) => \{\n\s*fyHold = root\.querySelector\('\.lib-fy \.rail'\)\?\.getBoundingClientRect\(\)\.height \|\| 0;\n\s*return load\(\);/);
  assert.match(fn, /style: fyHold \? `min-height:\$\{fyHold\}px` : null/, 'the row keeps its height as a pick leaves (Juno)');
  // A host without forYouTile (the app today) keeps its covers rail.
  assert.match(src, /h\('ul', \{ class: 'lib-shelf lib-rail', role: 'list' \}\)/);
});

test('the status control and I’ve read it tell the page the shelf changed', () => {
  const st = read('site/status.js');
  assert.match(st, /const changed = \(kind\) => document\.dispatchEvent\(new CustomEvent\('stoa:shelf-changed', \{ detail: \{ kind \} \}\)\);/);
  assert.match(st, /paintAll\(id, res\.book\);\n\s*\/\/[^\n]*\n\s*changed\('save'\);/);
  for (const k of ['read', 'remove']) assert.ok(st.includes(`changed('${k}')`) || st.includes(`'${k}'`), k);
  assert.match(read('site/read-it.js'), /if \(undone\) return;\n\s*\/\/[^\n]*\n\s*document\.dispatchEvent\(new CustomEvent\('stoa:shelf-changed', \{ detail: \{ kind: 'read' \} \}\)\);/);
});

function fakeDoc({ hasCards = true } = {}) {
  const sec = { contains: (el) => el != null && el === doc.inside, matches: () => doc.hover, getBoundingClientRect: () => ({ top: doc.top, bottom: doc.top + 500 }) };
  const doc = {
    inside: null,
    activeElement: null,
    hover: false,
    top: 100,
    defaultView: { innerHeight: 800, matchMedia: () => ({ matches: doc.hovers }) },
    hovers: true,
    on: null,
    addEventListener: (t, f) => t === 'stoa:shelf-changed' && (doc.on = f),
    querySelector: (q) => (hasCards && /lib-fy/.test(q) ? sec : null),
  };
  return doc;
}

test('a save loads the shelf at once; a finish waits until its rating prompt is put down', async () => {
  globalThis.document ??= { querySelector: () => null }; // my-books.js reads a meta on import
  const { onShelfChanged, READ_SETTLE_MS } = await import('../site/my-books.js');
  const doc = fakeDoc();
  const timers = [];
  let loads = 0;
  onShelfChanged(() => loads++, { doc, later: (f, ms) => timers.push([f, ms]) });
  doc.on({ detail: { kind: 'save' } });
  assert.equal(loads, 1);
  doc.on({ detail: { kind: 'read' } });
  assert.equal(loads, 1, 'not under the reader’s laurels');
  assert.equal(timers.at(-1)[1], READ_SETTLE_MS);
  // Still in use (focus on the laurels): it waits again.
  doc.inside = doc.activeElement = {};
  timers.shift()[0]();
  assert.equal(loads, 1);
  // On a phone, hover sticks after a tap: it doesn't count there. Focus on the laurels counts only while For you is on
  // screen; scrolled away, the reader has put it down (Vera B's P3 on #647).
  doc.hovers = false;
  doc.hover = true;
  doc.top = -900;
  timers.shift()[0]();
  assert.equal(loads, 2);
  doc.inside = null;
  doc.activeElement = null;
  // No cards on the page (the app's host, or no picks): nothing to move.
  const bare = fakeDoc({ hasCards: false });
  let none = 0;
  onShelfChanged(() => none++, { doc: bare, later: () => {} });
  bare.on({ detail: { kind: 'save' } });
  assert.equal(none, 0);
});

test('a pick on this site keeps its page, cover and actions; any other opens For you with none', async () => {
  const src = read('site/my-books.js');
  assert.match(src, /\.\.\.\(fyTemplate\(\) \? \{ forYouTile, railDrawn, changed: onShelfChanged \} : \{\}\)/);
  assert.match(src, /return tileFor\(\{ \.\.\.b, id: o\?\.id \|\| '' \}, \{ tpl, look: row \? \{ \[o\.id\]: row \} : \{\}, doc \}\);/);
});

test('a pick named in full is the same as its short title saved on the shelf, by the same first author', async () => {
  const { samePick } = await import('../shared/library/library.js');
  const pick = { title: 'SPQR: A History of Ancient Rome', authors: ['Mary Beard'] };
  assert.ok(samePick({ title: 'SPQR', authors: ['Mary Beard'] }, pick));
  assert.ok(samePick({ title: 'spqr: a history of ancient rome', authors: ['mary beard'] }, pick));
  assert.ok(!samePick({ title: 'SPQR', authors: ['Someone Else'] }, pick));
  assert.ok(!samePick({ title: 'Rubicon', authors: ['Mary Beard'] }, pick));
});

test('a lead hidden as said already goes with its dot (Vera B on #647)', () => {
  assert.match(read('shared/discover/rails.css'), /:where\(\.dh-rails\) \.tr\[hidden\]\{display:none\}/);
});
