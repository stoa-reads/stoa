// Vera (#748 recheck, invite-only on): the welcome email's /settings#invites link landed on a box holding the note
// field, and the router focuses the first field in a hash target (app.js), so body.typing hid .com's bottom bar on
// arrival and a phone opened its keyboard. #invites is now the card's heading: the link scrolls there, nothing is focused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Settings › Invite friends: #invites is the heading, with no field inside to focus', () => {
  const js = readFileSync(new URL('../public/stoa-invites.js', import.meta.url), 'utf8');
  assert.match(js, /h\('h2', \{ id: 'invites' \}, 'Invite friends'\)/);
  assert.match(js, /'aria-labelledby': 'invites'/);
  assert.equal((js.match(/id: 'invites'/g) || []).length, 1);
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /target\.querySelector\('textarea, input:not\(\[type=checkbox\]\)'\)\?\.focus/);
});
