import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RULES, bucketLabel, clubCounts } from '../src/club-counts.js';

// n clubs, each with `size` opted-in members, all allowing counts, all having read `work`.
function world(n, { size = 3, work = 'deep-work', status = 'read', optedIn = true, allowCount = true } = {}) {
  const clubs = [];
  const members = [];
  const books = [];
  for (let i = 0; i < n; i++) {
    const id = `c${i}`;
    clubs.push({ id, allowCount });
    for (let j = 0; j < size; j++) members.push({ club: id, member: `${id}m${j}`, reader: `${id}r${j}`, optedIn });
    books.push({ club: id, work, status });
  }
  return { clubs, members, books, pool: [work] };
}

test('rules are the agreed thresholds', () => {
  assert.equal(RULES.minClubs, 3);
  assert.equal(RULES.minMembers, 5);
  assert.equal(RULES.minClubMembers, 3);
  assert.deepEqual([...RULES.buckets], [3, 5, 10]);
  assert.ok(Object.isFrozen(RULES));
});

test('bucket labels never show a count under 3', () => {
  assert.equal(bucketLabel(0), null);
  assert.equal(bucketLabel(2), null);
  assert.equal(bucketLabel(3), 'In 3+ clubs');
  assert.equal(bucketLabel(4), 'In 3+ clubs');
  assert.equal(bucketLabel(5), 'In 5+ clubs');
  assert.equal(bucketLabel(9), 'In 5+ clubs');
  assert.equal(bucketLabel(10), 'In 10+ clubs');
  assert.equal(bucketLabel(250), 'In 10+ clubs');
});

test('three clubs with enough people get the first bucket', () => {
  assert.deepEqual(clubCounts(world(3)), { version: 'club-counts-1', books: { 'deep-work': 'In 3+ clubs' } });
  assert.equal(clubCounts(world(5)).books['deep-work'], 'In 5+ clubs');
  assert.equal(clubCounts(world(12)).books['deep-work'], 'In 10+ clubs');
});

test('two clubs show nothing, however many members', () => {
  assert.deepEqual(clubCounts(world(2, { size: 40 })).books, {});
});

test('fewer than 5 opted-in people across the clubs show nothing', () => {
  const w = world(3);
  // Only 4 people opted in across the three clubs (2 in c0, 1 each in c1 and c2).
  const on = new Set(['c0m0', 'c0m1', 'c1m0', 'c2m0']);
  for (const m of w.members) m.optedIn = on.has(m.member);
  assert.deepEqual(clubCounts(w).books, {});
  w.members.find((m) => m.member === 'c2m1').optedIn = true;
  assert.equal(clubCounts(w).books['deep-work'], 'In 3+ clubs');
});

test('a club where nobody opted in does not count', () => {
  const w = world(4);
  for (const m of w.members) if (m.club === 'c3' || m.club === 'c2') m.optedIn = false;
  assert.deepEqual(clubCounts(w).books, {});
});

test('one person in several clubs is counted once', () => {
  const w = world(3);
  // Same person behind every membership of every club: 3 clubs but 1 person.
  for (const m of w.members) m.reader = 'same-reader';
  assert.deepEqual(clubCounts(w).books, {});
});

test('a club needs 3 members, so a small club is never one reader shelf', () => {
  const w = world(3);
  w.clubs.push({ id: 'solo', allowCount: true });
  w.members.push({ club: 'solo', member: 'solo-m', reader: 'solo-r', optedIn: true });
  w.books.push({ club: 'solo', work: 'quiet-cain', status: 'read' });
  w.pool.push('quiet-cain');
  // Two more big clubs read quiet-cain, plus the one-member club: only 2 eligible clubs.
  for (const c of ['c0', 'c1']) w.books.push({ club: c, work: 'quiet-cain', status: 'read' });
  assert.equal(clubCounts(w).books['quiet-cain'], undefined);
});

test('nominated and queued books never count; the current read does', () => {
  assert.deepEqual(clubCounts(world(3, { status: 'nominated' })).books, {});
  assert.deepEqual(clubCounts(world(3, { status: 'up_next' })).books, {});
  const w = world(3, { status: 'up_next' });
  for (const b of w.books) b.current = true;
  assert.equal(clubCounts(w).books['deep-work'], 'In 3+ clubs');
});

test('both switches are needed: the organiser and the member', () => {
  assert.deepEqual(clubCounts(world(3, { allowCount: false })).books, {});
  assert.deepEqual(clubCounts(world(3, { optedIn: false })).books, {});
  const w = world(3);
  w.clubs[0].allowCount = undefined; // missing means off
  assert.deepEqual(clubCounts(w).books, {});
});

test('excluded clubs (QA, Books & Bourbon) and excluded people are left out', () => {
  const w = world(3);
  assert.deepEqual(clubCounts({ ...w, excludeClubs: ['c1'] }).books, {});
  // Leaving out one person from c0 takes it under 3 members.
  assert.deepEqual(clubCounts({ ...w, excludePeople: ['c0r0'] }).books, {});
  // A member id works as well as a reader id.
  assert.deepEqual(clubCounts({ ...w, excludePeople: ['c2m1'] }).books, {});
});

test('only catalog books in the pool count; typed-in books never match', () => {
  const w = world(3);
  assert.deepEqual(clubCounts({ ...w, pool: [] }).books, {});
  for (const b of w.books) b.work = null;
  assert.deepEqual(clubCounts(w).books, {});
});

test('the output carries labels only: no club, member or exact count', () => {
  const w = world(4);
  const out = JSON.stringify(clubCounts(w));
  for (const s of ['c0', 'c1', 'm0', 'r0', '"4"', ':4']) assert.ok(!out.includes(s), s);
});

test('the module is pure: no database, fetch or model', () => {
  const src = readFileSync(new URL('../src/club-counts.js', import.meta.url), 'utf8');
  assert.ok(!/^\s*import\s/m.test(src), 'no imports');
  for (const s of ['fetch(', 'env.', 'db.', '.prepare(', 'AI.run']) assert.ok(!src.includes(s), s);
});
