// Joining reads the same from either door (PROPOSAL-CLUBS-CONNECTED item 3), held off a club's own address until
// the owner says yes (bundle item A). Checked from the source, since app.js needs a page to load.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appSource } from './app-source.js';

const app = appSource();
const join = app.slice(app.indexOf('async function joinPage('), app.indexOf('const SAME_JOIN_ON_CLUB_SITES'));

test('the same join is on at a club’s own address too, since the owner’s yes (12:17 UTC Nov 14)', () => {
  assert.match(app, /const SAME_JOIN_ON_CLUB_SITES = true;/);
  assert.match(app, /const sameJoin = \(\) => \(SAME_JOIN_ON_CLUB_SITES \|\| !config\.home\) && Boolean\(config\.email\);/);
});

test('on stoareads.com the email is required, with one help line, and checked before anything is sent', () => {
  assert.match(join, /sameJoin\(\) \? 'or use your email' : 'or join with your name'/);
  assert.match(join, /required: true,[\s\S]{0,600}?\}\),\n\s+'For sign-in links and reminders\. Never shared, never sold\.'/);
  // Once there's text, the error line no longer describes the field (Juno, #423); the field's own hint stays.
  assert.match(join, /const kept = ids\.filter\(\(id\) => id && !id\.startsWith\('s-'\)\);/);
  const check = join.indexOf(
    "if (sameJoin() && !String(data.email || '').trim())\n            throw Object.assign(new Error('Enter your email to join.'), { field: 'email' });",
  );
  assert.ok(check > 0, 'the check is there');
  const next = join.slice(check);
  assert.ok(next.indexOf('passwordWithEmail(data);') < next.indexOf("await api('POST', '/api/join'"), 'and runs first');
  // The club door keeps today's optional email, word for word.
  assert.match(join, /'Optional\. Lets you sign in on another device and get reminders\.'/);
});

test('the invite eyebrow uses a curly apostrophe', () => {
  assert.doesNotMatch(join, /"You're invited"/);
  assert.match(join, /'You’re invited'/);
});

test('a page’s own check can name the field the form focuses and marks invalid', () => {
  const ui = readFileSync(new URL('../public/ui.js', import.meta.url), 'utf8');
  assert.match(ui, /const bad = invalidField\(el, err\.message, err\.field\);/);
  assert.match(ui, /const asked = field && controls\.find\(\(c\) => c\.name === field\);\n\s+if \(asked\) return asked;/);
});
