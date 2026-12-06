import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

// UX-043: the club's only organizer learns before Leave or Delete that someone else must be one.
test('the only organizer is told up front, with the members they can hand over to', () => {
  assert.match(app, /const lastOrganizer = organizer && others\.length > 0 && !others\.some\(\(m\) => m\.role === 'organizer'\)/);
  assert.match(app, /me\.club &&\s*!lastOrganizer &&/, 'no Leave the club button for them');
  assert.match(app, /lastOrganizer \? handOver\(lastOrganizer\) : null/);
  assert.match(app, /href: `\/members\/\$\{m\.id\}`/);
});

// UX-043 review: inside Delete my account they see only the hand-over note, linked to the Members page.
test("the last organizer's delete step holds the hand-over first (SPEC-DELETE-ACCOUNT step 2)", () => {
  // Settings keeps only a quiet link; the delete page says what to do first, in place, before anything else.
  const del = app.slice(app.indexOf('function deleteAccount('));
  assert.match(del.slice(0, 300), /href: '\/settings\/delete'/);
  const page = readFileSync(new URL('../public/delete-account.js', import.meta.url), 'utf8');
  assert.match(page, /You’re the only organizer of \$\{c\.name\}\. Choose who looks after it before you go\./);
  assert.match(page, /'Make organizer'/);
  assert.match(page, /Close the club for everyone instead/);
  assert.doesNotMatch(app, /from the list above/);
  assert.match(app, /href: '\/members', 'data-link': true \}, 'Members page'/);
  assert.match(app, /\{ class: 'card members', id: 'members' \}/);
});
