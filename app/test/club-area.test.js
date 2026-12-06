// App UX sprint, PR 2: the Club area. A switcher row with each club's next gathering, four rooms
// (Porch, Gatherings, Shelf, About), Members and Club settings under About, Upcoming and Past apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextLabel } from '../public/clubs.js';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const app = read('app.js');
const slice = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from) + 1));

test('each club in Your clubs says when it next meets, in the club’s own time zone', () => {
  assert.equal(nextLabel({ next: '2026-11-19T03:30:00Z', timezone: 'America/New_York' }), 'Next: Nov 18');
  assert.equal(nextLabel({ next: null }), 'Nothing planned yet');
  assert.equal(nextLabel({}), '', 'no date known: say nothing rather than guess');
  assert.match(read('lobby.js'), /nextLabel\(c\) \|\|/, 'Home rows use it too');
});

test('the club’s rooms are Porch, Gatherings, Shelf and About; Members and Club settings sit under About', () => {
  const row = slice('function clubNav(', '\n}\n');
  const rooms = [...row.matchAll(/room\(([^,]+), ([^,]+),/g)].map((m) => m[2]);
  assert.deepEqual(rooms, ['label.home', 'label.gatherings', 'label.shelf', "'About'"]);
  assert.match(
    app,
    /if \(path === '\/club\/about' \|\| path === '\/members'\)\s+return await membersPage\(me, hosted\(\) \? \(path === '\/members' \? 'members' : 'about'\) : 'both'\);/,
  );
  const about = slice('async function membersPage(', 'function rosterGroup(');
  assert.match(about, /organizer[\s\S]*href: '\/club\/settings'/, 'organizers reach Club settings from About');
  assert.match(about, /invitePanel\(/, 'and invite from there');
});

test('on a club’s own address the club’s name has no caret and no list', () => {
  const header = slice('function setHeader(', 'function clubNav(');
  assert.match(header, /hasClub && config\.home\s*\? link\(to\.club/);
  const row = slice('function clubNav(', '\n}\n');
  // Its row is the rooms alone: the header already carries the club's name (R3-58).
  assert.match(row, /const name = config\.home\s*\? null/);
});

test('Gatherings shows Upcoming or Past, one at a time', () => {
  const g = read('gatherings.js');
  assert.match(g, /const showPast = new URLSearchParams\(location\.search\)\.has\('past'\) && past\.length > 0;/);
  assert.match(g, /href: '\/gatherings\?past'/);
  assert.match(g, /'aria-current': showPast \? 'page' : null/);
});
