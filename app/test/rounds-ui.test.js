import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { knownPath, toClubAddress, fromClubAddress } from '../public/routes.js';

// "Your own pick" (SPEC-CLUBS Part B), PR 1: the organiser's start, the round on Home and the member's pick page.
const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const rounds = read('rounds.js');
const app = read('app.js');
const shelf = read('shelf.js');

test('the copy is the spec’s own (B10)', () => {
  for (const words of [
    'One book',
    'Everyone reads the same book.',
    'Your own pick',
    'Everyone picks their own, then shares.',
    'Theme (optional)',
    'Set a date later',
    'Start the round',
    'This round: your own pick',
    'Pick your book',
    'From your list',
    'This is my pick',
    'Your pick: ${mine.book.title}',
    'Change',
    'Show my pick to the club',
    'Sit this one out',
    "${picked} of ${members} ${picked === 1 && !held ? 'has' : 'have'} picked.", // F8 (club-e2e)
  ])
    assert.ok(rounds.includes(words), words);
});

test('One book is chosen first, so picking one book stays 2 taps (tap gate)', () => {
  assert.match(rounds, /export function formatChoice\(onChange, initial = 'one'\)/);
  assert.match(rounds, /option\('one', 'One book', 'Everyone reads the same book\.', initial !== 'own'\)/);
  assert.match(rounds, /option\('own', 'Your own pick', 'Everyone picks their own, then shares\.', initial === 'own'\)/);
  // Home's "Start the next round" (?format=own) opens it on Your own pick (Juno, lifecycle #13), and so does a club
  // set to "Each reads their own" (Seph, Dec 9); every other club still opens on One book.
  assert.match(
    shelf,
    /askedFormat === 'own' \|\| \(askedFormat !== 'one' && !config\.home && me\.club\?\.readFormat === 'own'\)/,
  );
  assert.match(shelf, /h\('div', \{ class: 'round-own', hidden: true \}/);
});

test('the switch is a real switch, off until the member turns it on', () => {
  assert.match(rounds, /type: 'checkbox',\s+role: 'switch',\s+checked: round\.mine\.shown/);
});

test('a search result’s cover goes up as an id, never an address', async () => {
  const { coverId } = await import('../public/toast-clear.js').catch(() => ({}));
  // rounds.js imports the DOM helpers, so check the function's text when it can't load here.
  if (coverId) {
    assert.deepEqual(coverId('https://covers.openlibrary.org/b/id/8231856-M.jpg'), { openLibrary: '8231856' });
    assert.equal(coverId('https://evil.example/x.png'), undefined);
  } else assert.match(rounds, /cover: coverId\(r\.coverUrl\)/);
  // The round's own payload never carries an address. (The Next up add sends the search fields to the reader's shelf,
  // exactly as adding from search on My Shelf does; /api/me/books checks them there.)
  assert.match(rounds, /\{ title: r\.title, authors: r\.authors, cover: coverId\(r\.coverUrl\) \}/);
  assert.ok(!/cover: r\.coverUrl/.test(rounds));
});

test('Home shows the open round in the Next book card’s place', () => {
  assert.match(app, /round\s*\?\s*roundCard\(round, \{ timeZone: club\.timezone, organizer: me\.role === 'organizer' \}\)/);
  assert.match(
    app,
    /if \(path === '\/shelf\/own' && clubPages\.roundsHere\(config\)\) return await clubPages\.roundPickPage\(me, pages\);/,
  );
});

test('/shelf/own is a club page here and on stoareads.com', () => {
  assert.ok(knownPath('/shelf/own'));
  assert.equal(toClubAddress('/shelf/own', 'AbCdEfGhIj'), '/clubs/AbCdEfGhIj/shelf/own');
  assert.deepEqual(fromClubAddress('/clubs/AbCdEfGhIj/shelf/own'), { clubId: 'AbCdEfGhIj', path: '/shelf/own' });
});

test('the round card leaves out a missing theme or date instead of writing "null"', () => {
  assert.match(rounds, /card\.replaceChildren\(\s*\.\.\.\[[\s\S]*?\]\.filter\(Boolean\),\s*\);/);
});

test('on a club’s own address too, since the owner’s yes (04:28 UTC Nov 14), behind one switch', () => {
  assert.match(rounds, /const ON_CLUB_SITES = true;/);
  assert.match(rounds, /formatChoice\(onChange, initial = 'one'\)/, 'One book stays the default');
  assert.match(rounds, /export const roundsHere = \(config = \{\}\) => ON_CLUB_SITES \|\| !config\.home;/);
  assert.match(shelf, /const rounds = pick && roundsHere\(config\);/);
  assert.match(app, /roundsHere\(config\) \? loadRound\(\) : null/);
  assert.match(app, /path === '\/shelf\/own' && clubPages\.roundsHere\(config\)/);
});

test('"This is my pick" also puts a new book on Next up, with Undo; held on club sites (P1 #2)', () => {
  // Sent with no shelf, so a book already on the reader's shelf stays where it is; only a new one gets the toast.
  assert.match(rounds, /api\('POST', '\/api\/me\/books', clean\)/);
  assert.match(rounds, /return res\.existing \? null : res\.book\.id;/);
  assert.match(rounds, /'Added to your Next up\.'/);
  assert.match(rounds, /'Taken off your Next up\.'/);
  assert.match(rounds, /api\('DELETE', `\/api\/me\/books\/\$\{bookId\}`\)/);
  assert.match(rounds, /class: 'toast next-up', role: 'status'/);
  assert.match(rounds, /let timer = setTimeout\(\(\) => toast\.remove\(\), 4000\);/);
  assert.match(rounds, /toast\.addEventListener\('focusin', hold\);/);
  // cltbb.com sees nothing new until the owner does.
  assert.match(rounds, /const NEXT_UP_ON_CLUB_SITES = false;/);
  assert.match(rounds, /NEXT_UP_ON_CLUB_SITES \|\| !config\.home/);
  assert.match(rounds, /listed && nextUpHere\(config\) \? await addToNextUp\(listed\) : null/);
});

test('the Next up toast’s Undo is a 44px target both ways (Vera, #428)', () => {
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.toast\.next-up button \{[^}]*min-width: 2\.75rem;[^}]*min-height: 2\.75rem;/);
});

test('the Next up toast never covers "Change your pick": the pick scrolls clear of it (Vera B walk, Nov 15)', async () => {
  const { clearOfToast } = await import('../public/toast-clear.js');
  const toast = { top: 668, bottom: 736 };
  // 375 × 812: the pick's line at 720–790 meets the toast, so it moves up past the toast's top with 16 px to spare.
  assert.equal(clearOfToast({ top: 720, bottom: 790 }, toast), 138);
  // Starting below the toast, behind the tab bar at 748 (Vera A, #592: 817–983 at 375 × 812): it comes up too.
  assert.equal(clearOfToast({ top: 817, bottom: 983 }, toast), 331);
  assert.equal(clearOfToast({ top: 760, bottom: 800 }, toast), 148);
  // Already clear above it, or missing: no scroll.
  assert.equal(clearOfToast({ top: 400, bottom: 460 }, toast), 0);
  assert.equal(clearOfToast({ top: 600, bottom: 652 }, toast), 0);
  assert.equal(clearOfToast(null, toast), 0);
  assert.match(rounds, /document\.body\.append\(toast\);\n\s*keepPickClear\(toast\);/);
});
