// Deep links (UX-AUDIT-2026-11-10 P0 2): a book link opens the book, a mistyped address is "Page not found".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bookAddress, knownPath } from '../public/routes.js';

const site = 'https://stoareads.com';

test('every page the app draws is known, with or without a trailing slash', () => {
  for (const p of [
    '/',
    '/discover',
    '/discover/',
    '/for-you',
    '/society',
    '/society/edition/12',
    '/me',
    '/me/books',
    '/me/books/AbC123',
    '/me/import',
    '/settings/reading',
    '/taste',
    '/welcome',
    '/welcome/subjects',
    '/welcome/rate',
    '/welcome/loved',
    '/login',
    '/help',
    '/save/spqr',
    '/finished/the-guns-of-august',
    '/@ana',
    '/join/AbCd',
    '/club',
    '/books/AbC123xyz9',
    '/gatherings/new',
    '/shelf/nominate',
    '/unsubscribe/' + 'a'.repeat(32),
    '/unsubscribe',
  ])
    assert.ok(knownPath(p), p);
});

test('anything else is not found', () => {
  for (const p of ['/nope', '/book', '/discover/extra', '/me/elsewhere', '/wp-admin', '/books/a/b', '/settings/x'])
    assert.ok(!knownPath(p), p);
});

test('/book/{slug} opens the book on stoareads.com, signed in or out', () => {
  assert.equal(bookAddress('/book/spqr', { site }), `${site}/book/spqr`);
  assert.equal(
    bookAddress('/book/the-guns-of-august/', { site, signedIn: true, inClub: true }),
    `${site}/book/the-guns-of-august`,
  );
  assert.equal(bookAddress('/book/spqr', { site: '' }), null, 'a club’s own address has no website to send it to');
  assert.equal(bookAddress('/book/../x', { site }), null);
});

test('/books/{slug} goes to stoareads.com only when it cannot be a club’s book', () => {
  assert.equal(bookAddress('/books/the-gene', { site }), `${site}/book/the-gene`, 'club ids never have a hyphen');
  assert.equal(bookAddress('/books/spqr', { site, signedIn: true, inClub: false }), `${site}/book/spqr`);
  assert.equal(bookAddress('/books/spqr', { site, signedIn: true, inClub: true }), null, 'a member’s club book');
  assert.equal(bookAddress('/books/spqr', { site, signedIn: false }), null, 'signed out: maybe a club book, sign in first');
  assert.equal(bookAddress('/books/AbC123', { site, signedIn: true }), null);
});

test('the app routes through them: not found signed in and out, /welcome runs onboarding', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(!knownPath\(path\) && !\(BASE && path === '\/clubs'\)\) return notFoundPage\(null\);/);
  assert.match(app, /if \(!knownPath\(path\)\) return notFoundPage\(me, path === CLUB_MISSING\);/);
  assert.match(app, /path === '\/welcome'\) return \(history\.replaceState\(null, '', '\/welcome\/subjects'\)/);
  assert.match(app, /h\('h1', \{\}, 'Page not found'\)/);
});

test('signed out on stoareads.app, Discover and the collection pages open, and a save goes through sign-in (P0 3)', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(hosted\(\) && path === '\/discover'\) return \(await discoverMod\(\)\)\.discoverPage\(null,/);
  assert.match(app, /if \(open\) return await \(await collectionsMod\(\)\)\.collectionsPage\(null,/);
  const discover = readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8');
  // Save, Reading now and "I've read it" go to the app's own pages, which sign in first and then finish the save:
  // every save (addPick) and every "I've read it" (readIt's handOff) on Discover, picks and catalog results alike.
  assert.match(discover, /if \(signedOut\) \{\s*signInFor\(book, shelf\);/);
  assert.match(discover, /location\.assign\(pickRef\(book\) \? `\/\$\{page\}\/\$\{book\.id\}` : '\/login'\)/);
  assert.equal((discover.match(/readIt\(book, mine, readOpts\(/g) || []).length, 4, 'every readIt on Discover');
  assert.doesNotMatch(discover, /readIt\(book, mine, \{/);
  const read = readFileSync(new URL('../public/read-it.js', import.meta.url), 'utf8');
  assert.match(read, /const markRead = async \(\) => \{\s*\/\/[^\n]*\n\s*if \(handOff\) return handOff\(book\);/);
  // Nothing that needs an account is drawn or fetched signed out.
  assert.match(discover, /if \(!me\) return;\s*Promise\.all\(\[loadShelves\(\)/);
});
