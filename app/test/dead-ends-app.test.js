// Goal 1 of the two-day plan, "nothing dead-ends" (Atlas, 06:59 UTC Nov 14): the app-side fixes from the walk in
// sprint-6/dead-ends-app/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appSource } from './app-source.js';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const files = ['app.js', 'lobby.js', 'mobile.js', 'help.js', 'explore.js'];

// Club own-addresses (cltbb.com) keep today's behaviour under door-hold.js until the owner says yes, so the visible changes
// there (the profile link's target, the ranking button, the member redirect) are held.
test('no link goes to /me, which stoareads.com does not serve: "Your page" is yourPage(), the profile is /me/edit', () => {
  for (const f of files) assert.doesNotMatch(read(f), /href: '\/me'|(?:item|link|next)\('\/me'/, f); // held variants are ternaries
  assert.match(read('base.js'), /export const yourPage = \(\) => \(BASE \? '\/me\/shelf' : '\/me'\);/);
  assert.match(
    appSource(),
    /href: doorHeld\(\) \? '\/me' : '\/me\/edit', 'data-link': true, class: 'button' \}, 'Edit your profile'/,
  );
  assert.match(read('lobby.js'), /next\(\s*'\/me\/edit',/);
});

test('someone in no club gets a join page at /clubs/join, and Explore links there, not to a missing #join', () => {
  const app = appSource();
  assert.match(
    app,
    /path === '\/clubs\/join' && config\.site && !config\.home\) return \(await outMod\(\)\)\.joinAnotherPage\(me\)/,
  );
  assert.match(app, /me\.club \? 'Join another club' : 'Join a club'/);
  assert.doesNotMatch(read('explore.js'), /'\/#join'/);
});

test('a member who opens Plan a gathering goes to the gatherings, not a form the server refuses', () => {
  assert.match(
    appSource(),
    /path === '\/gatherings\/new' && me\.member\.role !== 'organizer' && !doorHeld\(\)\)\s*return \(history\.replaceState\(null, '', '\/gatherings'\), route\(\)\);/,
  );
});

test('the empty club ranking has a way on to the shelf', () => {
  const r = read('rankings.js');
  const empty = r.slice(r.indexOf('if (!data.books.length)'), r.indexOf('let ranked'));
  assert.match(
    empty,
    /doorHeld\(\) \? null : h\('p', \{\}, h\('a', \{ href: '\/shelf', 'data-link': true, class: 'button secondary' \}, 'See our shelf'\)\)/,
  );
});
