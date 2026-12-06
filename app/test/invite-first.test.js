import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

// UX-022: a new club's invite link leads the Porch until someone joins.
test('an organizer alone in their club sees the invite card first', () => {
  assert.match(app, /const alone = me\.role === 'organizer' && members\.length === 1;/);
  const main = app.slice(app.indexOf("{ class: 'porch-main' }"), app.indexOf("{ class: 'porch-aside' }"));
  assert.ok(main.indexOf('invitePanel(club, { first: true })') < main.indexOf('welcomeNote('), 'invite comes first');
  // Once someone joins, inviting moves to the Members page (the Porch's Members card links there).
  assert.doesNotMatch(app, /!alone \? invitePanel\(club\)/, 'and only once');
  assert.match(css, /\.porch-main > \.invite-first \{/);
});
