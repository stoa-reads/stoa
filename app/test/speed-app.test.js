// Sprint 6, goal 6 (speed on the app side): Settings without My Shelf's modules, and My Shelf's kept subjects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { forgetRecent } from '../public/ui.js';

const pub = (f) => readFileSync(new URL(`../public${f}`, import.meta.url), 'utf8');
const app = pub('/app.js');
const reading = pub('/reading.js');
const page = pub('/reading-page.js');

test('Settings takes its reading-page card from the small module, never reading.js', () => {
  const settings = app.slice(app.indexOf('async function settingsPage'), app.indexOf('function emailUpdatesCard'));
  assert.doesNotMatch(settings, /readingMod/);
  assert.match(page, /^import \{ h, api, form, field, copy \} from '\.\/ui\.js';$/m);
  // ui.js, and Settings › Developer keys (dev-keys.js), which itself takes only ui.js: nothing of the shelf comes with it.
  assert.match(page, /^import \{ devKeysRead, devKeysSection \} from '\.\/dev-keys\.js';$/m);
  // And Settings › Invite friends (stoa-invites.js), which also takes only ui.js.
  assert.match(page, /^import \{ invitesRead, invitesSection \} from '\.\/stoa-invites\.js';$/m);
  assert.equal(page.match(/^import /gm).length, 3, 'only ui.js, dev-keys.js and stoa-invites.js');
  for (const name of ['/dev-keys.js', '/stoa-invites.js']) {
    const mod = pub(name);
    assert.equal(mod.match(/^import /gm).length, 1, name);
    assert.match(mod, /^import \{ h, api, copy \} from '\.\/ui\.js';$/m, name);
  }
  assert.match(reading, /export \{ readingPageReader, readingPageSection \} from '\.\/reading-page\.js';/);
  // Asked for by Settings itself, with its reads, not preloaded on every first load (the first-load budget).
  assert.match(settings, /const card = import\('\.\/reading-page\.js'\);/);
  assert.doesNotMatch(pub('/index.html'), /href="\/reading-page\.js"/);
});

test('My Shelf draws from kept subjects when every book is kept, and matches again only once a day, when idle', () => {
  const fn = reading.slice(reading.indexOf('async function subjectsFor'), reading.indexOf('async function matchSubjects'));
  assert.match(fn, /books\.every\(\(b\) => b\.id in kept\.books\)/);
  assert.match(fn, /Date\.now\(\) - kept\.at > SUBJECTS_FOR/);
  assert.match(fn, /requestIdleCallback/);
  assert.match(fn, /const SUBJECTS_FOR = 864e5;/);
  // A book added since: the match runs before drawing, as before, and is kept.
  assert.match(fn, /const fresh = await matchSubjects\(books\);\s*keepSubjects\(fresh, books\);/);
  // Ids and Stoa's labels only.
  assert.doesNotMatch(fn.slice(fn.indexOf('function keepSubjects')), /title/);
});

test('signing out forgets the kept subjects', () => {
  const gone = [];
  forgetRecent({ removeItem: (k) => gone.push(k) });
  assert.ok(gone.includes('stoa:shelf-subjects'));
});
