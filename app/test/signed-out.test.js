import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { appSource } from './app-source.js';

const app = appSource();
const welcomeFn = app.slice(app.indexOf('function hostedWelcome()'));

test('signed out on stoareads.app: a plain sign-in heading, then sign-in, then the tour', () => {
  assert.match(app, /if \(config\.site && !config\.home\) return hostedWelcome\(\);/);
  const lede = welcomeFn.indexOf("'Sign in to StoaReads'");
  const signIn = welcomeFn.indexOf('signInForms({ codeIn: codeLine })');
  const newHere = welcomeFn.indexOf("'New here? '");
  const tour = welcomeFn.indexOf("'Inside a club'");
  assert.ok(lede > 0 && lede < signIn && signIn < newHere && newHere < tour);
  // UX-04: no app icon and no clubs pitch before the forms; the clubs line is the "Joining a club?" note.
  const head = welcomeFn.slice(0, signIn);
  assert.doesNotMatch(head, /auth-mark|auth-lede|Private book clubs/);
  assert.ok(welcomeFn.indexOf('Joining a club? Open the invite link your organizer sent you.') > signIn);
  const setTitle = app.slice(app.indexOf('function setTitle('));
  assert.match(
    setTitle,
    /config\.site && !config\.home && document\.querySelector\('\.hosted-welcome #welcome'\)\) \{\s*document\.title = 'Sign in to StoaReads';/,
  );
});

test('the tour has six screens, each WebP in light and dark, lazy, with size and alt', () => {
  const names = [...app.slice(app.indexOf('const TOUR'), app.indexOf('function tourShot(')).matchAll(/^ {2}\[\s*'(\w+)'/gm)].map(
    (m) => m[1],
  );
  assert.deepEqual(names, ['porch', 'gathering', 'shelf', 'vote', 'book', 'talk']);
  for (const n of names)
    for (const t of ['light', 'dark'])
      assert.ok(existsSync(new URL(`../public/img/tour/${n}-phone-${t}.webp`, import.meta.url)), `${n} ${t}`);
  for (const t of ['light', 'dark'])
    assert.ok(existsSync(new URL(`../public/img/tour/porch-desktop-${t}.webp`, import.meta.url)));
  const shot = app.slice(app.indexOf('function tourShot('), app.indexOf('function hostedWelcome()'));
  assert.match(shot, /loading: 'lazy'/);
  assert.match(shot, /width: w, height: hgt/);
  assert.match(shot, /alt,/);
});

test('sign-in offers an explicit emailed link when email is on', () => {
  assert.match(app, /'Email me a sign-in link instead'/);
  assert.doesNotMatch(app, /Leave empty to get a link by email/);
});

test('cltbb and other private clubs keep their own welcome', () => {
  const welcome = app.slice(app.indexOf('function welcome()'), app.indexOf('// What a club looks like inside'));
  assert.match(welcome, /if \(config\.site \|\| config\.private\) \{/);
  assert.match(welcome, /newMemberForm\(\)/);
});

test('the tour list scrolls sideways, so a keyboard can reach it and it has a name', () => {
  assert.match(welcomeFn, /class: 'tour-list', tabindex: '0', 'aria-label': 'Screens from the example club'/);
});

test('UX-24: every sign-up button says "Create free account", as stoareads.com does; prose keeps its article', () => {
  const app = appSource();
  assert.doesNotMatch(app, /\}, 'Create a free account'\)/);
  // Two helpers draw them all (invite-only, Juno Dec 2): createOrSignIn for the save, finished, kept and read prompts and
  // newHere under a sign-in.
  assert.equal((app.match(/\}, 'Create free account'\)/g) || []).length, 2);
  // The club-join card on a public club's page too (Vera, #402).
  const explore = readFileSync(new URL('../public/explore.js', import.meta.url), 'utf8');
  assert.match(explore, /rememberClub\(club\.id\) \},\n\s+'Create free account',/);
  assert.doesNotMatch(explore, /'Create an account'/);
});
