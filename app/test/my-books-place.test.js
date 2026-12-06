import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hostPlace, placeOnBack } from '../public/library/library.js';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('My books takes over the scroll only when it will return the reader itself; every other page keeps the browser’s', () => {
  assert.match(read('reading.js'), /if \(hostPlace\(place\) \|\| placeOnBack\(\)\) history\.scrollRestoration = 'manual';/);
  const app = read('app.js');
  const route = app.slice(app.indexOf('async function route()'), app.indexOf('async function routeTo('));
  assert.match(route, /history\.scrollRestoration = 'auto';/);
});

test('a place is returned only on Back, Forward or a reload, for the same address', () => {
  const env = (type, stored, path = '/me/books') => ({
    performance: { getEntriesByType: () => [{ type }] },
    sessionStorage: { getItem: () => stored },
    location: { pathname: path },
  });
  const kept = JSON.stringify({ path: '/me/books', y: 2400, h: 4794 });
  assert.deepEqual(placeOnBack(env('back_forward', kept)), { y: 2400, h: 4794 });
  assert.deepEqual(placeOnBack(env('reload', kept)), { y: 2400, h: 4794 });
  assert.equal(placeOnBack(env('navigate', kept)), null);
  assert.equal(placeOnBack(env('reload', kept, '/me')), null);
  assert.equal(placeOnBack(env('reload', null)), null);
});

test('Back inside the app: My books keeps its place on its own history entry and hands it over only for a replayed route', () => {
  const app = read('app.js');
  const navigate = app.slice(app.indexOf('function navigate(path)'), app.indexOf('// Links inside the app'));
  // Kept before the new entry is pushed, so it lands on My books' entry, not the next page's.
  assert.ok(navigate.indexOf('keepPlace();') > 0 && navigate.indexOf('keepPlace();') < navigate.indexOf('history.pushState('));
  const keep = app.slice(app.indexOf('function keepPlace()'), app.indexOf('function navigate(path)'));
  assert.match(keep, /\(shelfMove\(here\) \|\| here\) === '\/me\/shelf' \? main\.querySelector\('\.lib'\) : null/);
  assert.match(keep, /\{ y: Math\.round\(scrollY\), h: Math\.round\(lib\.offsetHeight\) \}/);
  // Only the offset and the height: nothing about the reader's books goes into history.
  assert.match(keep, /history\.replaceState\(\{ \.\.\.history\.state, place \}, ''\)/);
  // A link to My books starts at the top; only Back or Forward gets the place.
  assert.match(app, /myBooksPage\(me, \{ \.\.\.pages, place: replayed \? \(history\.state\?\.place \?\? null\) : null \}\)/);
  assert.match(read('reading.js'), /place: \(\) => place,/);
});

test('the shared list takes a host place only when it is a real offset and height', () => {
  assert.deepEqual(hostPlace({ y: 1800, h: 4794, extra: 1 }), { y: 1800, h: 4794 });
  for (const p of [null, undefined, {}, { y: 0, h: 4794 }, { y: 1800, h: 0 }, { y: '1800', h: 4794 }])
    assert.equal(hostPlace(p), null);
});
