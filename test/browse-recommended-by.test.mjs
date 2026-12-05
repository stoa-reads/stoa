// Browse's Recommended by filter (14:30 UTC Dec 2: "browse is the full catalog with granular search and filtering,
// including people"): books with a verified pick from a tech builder group, any chosen group matching.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { readState, writeState, refine, filtered, rbMask, RECOMMENDERS } from '../site/refine.js';
import { rbAt } from '../site/search-core.js';
import { recommenderGroups, shardedIndex } from '../scripts/index.mjs';

test('the groups are the tech builder groups, in the register order, as Browse People names them', async () => {
  const { TECH_GROUPS } = await import('../scripts/people.mjs');
  const { ROLE_LABELS } = await import('../scripts/browse-people.mjs');
  assert.deepEqual(Object.keys(RECOMMENDERS), ['founder', 'operator', 'engineer', 'product', 'investor']);
  assert.deepEqual(new Set(Object.keys(RECOMMENDERS)), TECH_GROUPS);
  for (const [k, v] of Object.entries(RECOMMENDERS)) assert.equal(v, ROLE_LABELS[k]);
  assert.equal(rbMask(['founder']), 1);
  assert.equal(rbMask(['investor', 'founder', 'writer']), 17, 'unknown groups count for nothing');
});

test('?by= reads only where the index has groups, keeps known groups once, and writes back', () => {
  const p = new URLSearchParams('by=investor,founder,writer,investor');
  assert.equal(readState(p, []).by, undefined, 'no groups in the index: the filter is not there');
  const s = readState(p, [], { recommenders: true });
  assert.deepEqual(s.by, ['investor', 'founder']);
  assert.ok(filtered(s));
  assert.equal(writeState(new URLSearchParams(), s).get('by'), 'investor,founder');
  assert.equal(writeState(new URLSearchParams('by=founder'), { ...s, by: [] }).has('by'), false);
  assert.equal(readState(new URLSearchParams('by=writer'), [], { recommenders: true }).by, undefined);
});

test('refine keeps a book picked by any chosen group', () => {
  const books = [
    { id: 'a', rb: 1 }, // founder
    { id: 'b', rb: 16 }, // investor
    { id: 'c', rb: 17 }, // both
    { id: 'd' }, // none
  ];
  const s = { q: '', sort: 'match', subjects: [], published: '', length: '' };
  assert.deepEqual(refine(books, { ...s, by: ['founder'] }).map((b) => b.id), ['a', 'c']);
  assert.deepEqual(refine(books, { ...s, by: ['founder', 'investor'] }).map((b) => b.id), ['a', 'b', 'c']);
  assert.deepEqual(refine(books, { ...s, by: ['engineer'] }).map((b) => b.id), []);
  assert.equal(refine(books, { ...s, by: [] }).length, 4);
});

test('the index writes each row as one base-32 character, only when some row has a group', () => {
  const people = [
    { group: 'founder', books: [{ id: 'x' }, { id: 'y' }] },
    { group: 'investor', books: [{ id: 'y' }] },
    { group: 'writer', books: [{ id: 'z' }] },
    { group: null, books: [{ id: 'z' }] },
  ];
  const g = recommenderGroups(people);
  assert.deepEqual([...g], [['x', 1], ['y', 17]]);
  const core = { rb: '0h1' };
  assert.deepEqual(rbAt(core, 0), {});
  assert.deepEqual(rbAt(core, 1), { rb: 17 });
  assert.deepEqual(rbAt(core, 2), { rb: 1 });
  assert.deepEqual(rbAt({}, 0), {});
  assert.equal(typeof shardedIndex, 'function');
});

test('Browse offers it after Topic, counted live; Discover does not', () => {
  const src = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.match(src, /core\.rb && HOME === '\/browse' \? \[menu\('Recommended by', 'by'/);
  assert.match(src, /recommenders: Boolean\(core\.rb\)/);
  assert.match(src, /`Recommended by: \$\{RECOMMENDERS\[k\]\}`/);
  const built = new URL('../site/browse/index.html', import.meta.url);
  const core = new URL('../site/search-index.json', import.meta.url);
  if (!existsSync(built) || !existsSync(core) || !JSON.parse(readFileSync(core, 'utf8')).rb) return;
  const page = readFileSync(built, 'utf8');
  assert.match(page, /<summary>Topic<\/summary>[\s\S]*?<\/details><details class="find-tool"><summary>Recommended by<\/summary>/);
  for (const v of Object.values(RECOMMENDERS)) assert.match(page, new RegExp(`name="by" value="[a-z]+"> ${v}<span class="find-n">[\\d,]+</span>`));
  assert.doesNotMatch(readFileSync(new URL('../site/discover/index.html', import.meta.url), 'utf8'), /name="by"/);
});

test('with the filter on, the proof line leads with someone from the first chosen group that has a name', async () => {
  const { trustLed } = await import('../site/search.js');
  const { rbNames } = await import('../scripts/index.mjs');
  const groupNames = new Map([
    ['a', { investor: ['Bill Gurley'], founder: ['Brian Chesky', 'Tony Xu'] }],
    ['b', { writer: ['Someone'] }],
  ]);
  const rbn = rbNames([{ id: 'a' }, { id: 'b' }], groupNames);
  assert.deepEqual(rbn, { 0: 'Brian Chesky||||Bill Gurley' }, 'one name per group, RECOMMENDERS order; rows with none left out');
  const core = { rbn, trust: ['Recommended by Derek Sivers and 11 more', 'Recommended by Derek Sivers'] };
  assert.equal(trustLed(core, 0, { by: [] }), 'Recommended by Derek Sivers and 11 more', 'no filter: unchanged');
  assert.equal(trustLed(core, 0, { by: ['investor'] }), 'Recommended by Bill Gurley and 11 more');
  assert.equal(trustLed(core, 0, { by: ['investor', 'founder'] }), 'Recommended by Brian Chesky and 11 more', 'first chosen group in menu order');
  assert.equal(trustLed(core, 0, { by: ['engineer'] }), 'Recommended by Derek Sivers and 11 more', 'no name in the chosen group: unchanged');
  assert.equal(trustLed(core, 1, { by: ['founder'] }), 'Recommended by Derek Sivers', 'a row without names: unchanged');
  assert.equal(trustLed({ ...core, trust: ['Won the Pulitzer Prize'] }, 0, { by: ['founder'] }), 'Won the Pulitzer Prize', 'a prize line is kept');
});
