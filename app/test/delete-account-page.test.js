// The delete page's own rules (public/delete-account.js, SPEC-DELETE-ACCOUNT): the typed phrase, the CSV export
// (Forge §7: every field quoted, formula cells defused), and the step 2 lines and blocker reasons.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockReason, booksCsv, clubLines, clubsLine, csvCell, erasedOn, phraseMatches } from '../public/delete-account.js';

test('the phrase matches in any case, with spaces at either end ignored, and nothing looser', () => {
  for (const ok of ['delete my account', 'Delete My Account', '  DELETE MY ACCOUNT  ']) assert.equal(phraseMatches(ok), true, ok);
  for (const no of ['', 'delete', 'delete my  account', 'deletemyaccount', 'delete my account.', null])
    assert.equal(phraseMatches(no), false, String(no));
});

test('CSV cells are always quoted, quotes doubled, and formula starts defused', () => {
  assert.equal(csvCell('Dune'), '"Dune"');
  assert.equal(csvCell('Say "hi"'), '"Say ""hi"""');
  for (const bad of ['=HYPERLINK("x")', '+1', '-2', '@SUM(A1)', '\tx', '\rx']) assert.ok(csvCell(bad).startsWith(`"'`), bad);
  assert.equal(csvCell(null), '""');
  const csv = booksCsv([
    { title: 'Dune', authors: ['Frank Herbert'], year: 1965, shelf: 'read', rating: 4.5, finishedOn: '2026-03-01', note: '=cmd' },
    { title: 'Meditations', authors: [], shelf: 'want' },
  ]);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines[0], '"Title","Author","Year","Shelf","Rating","Date finished","Notes"');
  assert.equal(lines[1], '"Dune","Frank Herbert","1965","Read","4.5","2026-03-01","\'=cmd"');
  assert.equal(lines[2], '"Meditations","","","Want to read","","",""');
});

const counts = (o = {}) => ({ reviews: 0, posts: 0, openVotes: 0, rsvps: 0, picks: 0, sharebacks: 0, ...o });

test('step 2 says only what is true for this person, with real counts', () => {
  assert.deepEqual(clubLines({ counts: counts({ reviews: 3, posts: 12, rsvps: 2, openVotes: 1 }) }), [
    'Your 3 reviews and 12 posts, with the replies under them, are erased.',
    'Your votes in the open round are removed. Closed results stay as they are.',
    'Your 2 RSVPs are removed.',
  ]);
  assert.deepEqual(clubLines({ counts: counts({ reviews: 1 }) }), ['Your 1 review is erased.']);
  assert.deepEqual(clubLines({ counts: counts({ picks: 1, sharebacks: 1 }) }), [
    'Your pick and share-back for this round are erased.',
  ]);
  assert.deepEqual(clubLines({ counts: counts() }), ['Your membership is removed.']);
});

test('a blocker is said next to the button, naming the club', () => {
  const clubs = [
    { clubId: 'a', name: 'Elm Street Readers', blocker: 'only-member' },
    { clubId: 'b', name: 'Porch', blocker: null },
  ];
  assert.equal(blockReason(clubs, new Set()), 'Select “Close Elm Street Readers with my account” first.');
  assert.equal(blockReason(clubs, new Set(['a'])), '');
  assert.equal(
    blockReason([{ clubId: 'c', name: 'Night Owls', blocker: 'only-organiser' }], new Set()),
    'Choose an organizer for Night Owls first.',
  );
});

test('the erase date reads as a weekday and a date', () => {
  assert.match(erasedOn(Date.UTC(2026, 10, 21, 12)), /^(Friday|Saturday|Sunday), 2[01]\u00a0November$/);
});

test('the done note is read once, and only while fresh', async () => {
  const { takeDone } = await import('../public/delete-account.js');
  const mem = new Map();
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  store.setItem('stoa.account-deleted', JSON.stringify({ dueAt: 5, at: 1000 }));
  assert.deepEqual(takeDone(store, 2000), { dueAt: 5, at: 1000 });
  assert.equal(takeDone(store, 2000), null);
  store.setItem('stoa.account-deleted', JSON.stringify({ dueAt: 5, at: 1000 }));
  assert.equal(takeDone(store, 1000 + 11 * 60 * 1000), null);
});

test('step 4 is drawn in place from the DELETE answer, never by a load that stoareads.com sends to sign-in (Vera, #421)', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../public/delete-account.js', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /location\.(replace|assign)\('\/settings\/delete'\)/);
  assert.match(page, /signedOut\(\);\s*donePage\(note, \{ render \}\);/);
  // The way back is a separate, plain link, with its date; the page's own exit is the home.
  assert.match(page, /'Changed your mind\? '/);
  assert.match(page, /h\('a', \{ href: '\/login' \}, 'Sign in'\)/);
  assert.match(page, /h\('a', \{ class: 'button secondary', href: '\/' \}, 'Go to StoaReads'\)/);
  // The shell drops the account: header, tabs, the readable signed-in hints, and on one site an address that reloads home.
  const gone = app.slice(app.indexOf('function accountGone('), app.indexOf('async function signOut('));
  for (const bit of [
    "removeAttribute('data-signed-in')",
    'stoa_state',
    'stoa_seen',
    'setHeader(null, false)',
    "history.replaceState(null, '', BASE ? '/' : '/settings/delete')",
  ])
    assert.ok(gone.includes(bit), bit);
  assert.match(app, /deleteAccountPage\(me, \{ render, navigate, signOut, signedOut: accountGone \}\)/);
});

test('the flow’s text buttons keep a 44px tap (Vera, #421)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.ok(
    css.includes('.delete-flow button.link-button {\n  display: inline-flex;\n  align-items: center;\n  min-height: 44px;'),
  );
});

// Juno 13:10 (Vera B found "You'll leave 1 club" with that club ticked to close): step 3 names the clubs.
test('step 3 names the clubs left and the clubs that close with the account', () => {
  const clubs = [
    { clubId: 'a', name: 'Elm Street Readers' },
    { clubId: 'b', name: 'Porch Readers' },
    { clubId: 'c', name: 'Night Owls' },
  ];
  assert.equal(clubsLine(clubs.slice(0, 1), new Set()), 'You’ll leave Elm Street Readers.');
  assert.equal(clubsLine(clubs.slice(0, 2), new Set()), 'You’ll leave 2 clubs: Elm Street Readers and Porch Readers.');
  assert.equal(clubsLine(clubs.slice(0, 1), new Set(['a'])), 'Elm Street Readers closes with your account.');
  assert.equal(
    clubsLine(clubs.slice(0, 2), new Set(['a', 'b'])),
    '2 clubs close with your account: Elm Street Readers and Porch Readers.',
  );
  assert.equal(clubsLine(clubs, new Set(['c'])), 'You’ll leave Elm Street Readers and Porch Readers, and Night Owls closes.');
  assert.equal(clubsLine([], new Set()), '');
});
