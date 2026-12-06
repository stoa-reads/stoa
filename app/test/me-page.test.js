// App UX sprint, PR 3: Your page (/me). You, your clubs and your reading, for every account; the
// profile form moves to /me/edit; right after a join you land in the club, not on a form.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sinceLine, shelfCounts } from '../public/me-lines.js';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const app = read('app.js');
const me = read('me.js');

test('the head says since when and how many books you have read, and nothing it does not know', () => {
  assert.equal(sinceLine(Date.UTC(2026, 10, 2, 12), 3), 'Member since November 2026, 3 books read');
  assert.equal(sinceLine(Date.UTC(2026, 10, 2, 12), 1), 'Member since November 2026, 1 book read');
  assert.equal(sinceLine(Date.UTC(2026, 10, 2, 12), 0), 'Member since November 2026');
  assert.equal(sinceLine(null, 0), '');
});

test('My books in brief: a count per shelf, in the page’s own words', () => {
  const books = [{ shelf: 'read' }, { shelf: 'read' }, { shelf: 'want' }, { shelf: 'reading' }];
  assert.deepEqual(shelfCounts(books), [
    ['Reading now', 1],
    ['Next up', 1],
    ['Read', 2],
  ]);
});

test('/me is your page; the form is /me/edit; both are under Me', () => {
  assert.match(app, /if \(path === '\/me'\) return await \(await meMod\(\)\)\.mePage\(me, \{ render, config \}\);/);
  assert.match(app, /if \(path === '\/me\/edit'\) return profilePage\(me\);/);
  assert.match(app, /'\/me': 'Your page'/);
  assert.match(me, /href: '\/me\/edit', 'data-link': true \}, 'Edit your profile'/);
  assert.match(read('mobile.js'), /here === '\/me' \|\| here === '\/me\/edit'/);
  assert.match(read('sw.js'), /'\/me\.js'/);
});

test('your page reads only your own memberships and your own books', () => {
  const calls = [...me.matchAll(/api\('GET', '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(calls, ['/api/me/books']);
  assert.match(me, /yourClubs\(m\)/, 'clubs come from /api/me/clubs, which lists only this reader’s memberships');
  assert.doesNotMatch(me, /\/api\/club\b|\/api\/members|\/api\/gatherings/, 'no club’s own data on this page');
});

test('after joining you land in the club once, with one line saying where it lives', () => {
  assert.match(
    app,
    /path === '\/me' && new URLSearchParams\(location\.search\)\.has\('welcome'\)\) \{\s*history\.replaceState\(null, '', me\.club \? `\$\{paths\(hosted\(\)\)\.club\}\?joined` : yourPage\(\)\);/,
  );
  const line = app.slice(app.indexOf('function joinedLine('), app.indexOf('async function porch('));
  assert.match(line, /history\.replaceState\(null, '', location\.pathname\)/, 'one time only: the ?joined goes at once');
  assert.match(line, /`You’re in \$\{club\.name\}\. It’s always under \$\{hosted\(\) \? 'Clubs' : 'Club'\}\.`/);
  assert.match(line, /'aria-label': 'Dismiss'/);
  assert.match(app, /render\(\s*joinedLine\(club\),/);
  // The profile step is a quiet prompt on Your page, not a form in the way.
  assert.match(me, /const bare = !m\.bio && !m\.photo;/);
  assert.doesNotMatch(app, /isWelcome|Tell the club about yourself/);
});

test('a link from another of your clubs says so and offers Your clubs (Vera, #188)', () => {
  assert.match(
    app,
    /e\.status === 404 && routedAs\?\.club && isClubPage\(path, hosted\(\)\)\) \{\s*return render\(elsewhereLink\(routedAs\)\);/,
  );
  const page = app.slice(app.indexOf('function elsewhereLink('), app.indexOf('/** The light through the colonnade'));
  assert.match(page, /`That isn’t in \$\{me\.club\.name\}`/);
  assert.match(
    page,
    /openClubSheet\(me\.member, \{ hosted: hosted\(\), away: null, then: location\.pathname \}/,
    'switching reopens the link',
  );
  assert.match(page, /config\.home\s*\? null/, 'a club’s own address has only that club');
});
