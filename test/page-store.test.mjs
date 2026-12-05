// The build's page store (scripts/page-store.mjs): it must act like the plain object it replaced, and
// give back the exact text it was given (Forge, Nov 23: the build cut must leave every built file byte for byte).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pageStore, absorb, entriesOf, isPageStore, PAGE_MIN } from '../scripts/page-store.mjs';

const big = (seed) => `<!doctype html><p>${seed} America’s “quoted” — ${'x'.repeat(PAGE_MIN)} ${seed}</p>\n`;

test('a page store reads back every value exactly, big pages packed and small ones as they are', () => {
  const files = pageStore({ 'site/a.json': '{"v":1}\n' });
  files['site/book/x/index.html'] = big('x');
  files['site/n.txt'] = '3\n';
  assert.equal(files['site/book/x/index.html'], big('x'));
  assert.equal(files['site/a.json'], '{"v":1}\n');
  assert.equal(files['site/n.txt'], '3\n');
  assert.equal(files['site/missing'], undefined);
  assert.equal(files['site/missing'] != null, false);
  assert.ok(isPageStore(files));
  assert.ok(!isPageStore({}));
});

test('a page store keeps the plain object’s key order, in, delete, Object.keys and Object.assign', () => {
  const files = pageStore();
  files.b = big('b');
  files.a = 'a';
  files.c = big('c');
  files.b = big('b2'); // overwriting keeps the key's place, as on an object
  assert.deepEqual(Object.keys(files), ['b', 'a', 'c']);
  assert.ok('a' in files);
  delete files.a;
  assert.ok(!('a' in files));
  Object.assign(files, { d: 'd', a: big('a') });
  assert.deepEqual(Object.keys(files), ['b', 'c', 'd', 'a']);
  assert.deepEqual(Object.entries(files), [['b', big('b2')], ['c', big('c')], ['d', 'd'], ['a', big('a')]]);
  assert.deepEqual([...entriesOf(files)], Object.entries(files));
  assert.deepEqual({ ...files }, Object.fromEntries(Object.entries(files)));
});

test('absorb merges one store into another (or a plain object) like Object.assign', () => {
  const to = pageStore({ a: 'a', b: big('b') });
  const more = pageStore({ b: big('B'), c: big('c') });
  absorb(to, more);
  assert.deepEqual(Object.entries(to), [['a', 'a'], ['b', big('B')], ['c', big('c')]]);
  const plain = absorb(pageStore(), { x: big('x') });
  assert.equal(plain.x, big('x'));
});

test('the build never walks its page store with Object.entries or Object.values, which inflate every page at once (Forge, #683)', () => {
  const src = readFileSync(new URL('../scripts/books.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /Object\.(entries|values)\(files\)/, 'use entriesOf(files), which inflates one page at a time');
  assert.doesNotMatch(src, /JSON\.stringify\(files\)/);
});
