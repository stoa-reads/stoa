import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const mobile = readFileSync(new URL('../public/mobile.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const slice = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from) + 1));

test('every member can open the Members list, under About in the club’s rooms, and from the Porch', () => {
  assert.match(
    app,
    /if \(path === '\/club\/about' \|\| path === '\/members'\)\s+return await membersPage\(me, hosted\(\) \? \(path === '\/members' \? 'members' : 'about'\) : 'both'\);/,
  );
  assert.match(app, /room\('\/club\/about', 'About', here === '\/club\/about' \|\| here\.startsWith\('\/members'\)/);
  assert.doesNotMatch(mobile, /item\('\/members'/, 'not in the Me sheet');
  assert.match(app, /'\/members': hosted\(\) \? 'Members' : 'About'/, 'its own tab title (C4: Members on stoareads.com)');
  assert.match(slice('async function membersPage(', 'function rosterGroup('), /h\('h2', \{ id: 'members' \}, 'Members'/);
  assert.match(
    slice('async function membersPage(', 'function rosterGroup('),
    /roster \? h\('h1', \{\}, 'Members'\)/,
    'C4: its own heading',
  );
  const card = slice('function membersCard(', 'async function membersPage(');
  assert.match(card, /members\.slice\(0, PORCH_MEMBERS\)/, 'the Porch shows a few, not the whole club');
  assert.match(card, /href: '\/members'/);
});

test('organizers invite and manage there; members only see the list', () => {
  const page = slice('async function membersPage(', 'function rosterGroup(');
  assert.match(page, /roster && organizer \? invitePanel\(club, \{ first: members\.length === 1 \}\) : null/);
  const row = slice('function rosterRow(', 'function manageSheet(');
  assert.match(row, /organizer && !isMe\s*\? h\(\s*'button'/, 'Manage only for organizers, never on yourself');
  assert.match(row, /organizer && m\.email/, 'emails only for organizers (the API also hides them)');
  const sheet = slice('function manageSheet(', 'function removeSheet(');
  for (const action of ['/login-link', "'PATCH'", 'removeSheet(member)']) assert.ok(sheet.includes(action), action);
});

test("a member's page hands its organizer actions to the same Manage sheet", () => {
  const page = slice('async function memberPage(', 'function profilePage(');
  assert.match(page, /onclick: \(\) => manageSheet\(member\)/);
  assert.doesNotMatch(page, /login-link|'PATCH'/, 'no second copy of the actions');
});

test('removing someone returns to the Members page', () => {
  assert.match(slice('function removeSheet(', 'async function memberPage('), /navigate\('\/members'\)/);
});

test('the roster has its styles', () => {
  for (const sel of ['.roster-group', '.roster > li', '.roster .manage', 'button.sheet-choice.danger'])
    assert.ok(css.includes(sel), sel);
});
