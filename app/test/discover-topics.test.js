// Item 7 (Juno 21:43 Nov 9): on stoareads.app the 13 subjects are Discover's only filter, so an old topic link lands
// on its nearest subject, and the page shows no chips or hand-picked shelves under the doors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SHELF_SUBJECT, FICTION_SHELVES, shelfHref, subjectAddress } from '../public/discover-topics.js';
import { SHELVES } from '../src/picks.js';
import { SUBJECT_LINKS } from '../public/discover/discover-parts.mjs';

test('every old shelf has a subject, or is one of the fiction shelves that go to Discover', () => {
  const subjects = new Set(SUBJECT_LINKS.map((s) => s.id));
  for (const s of SHELVES) assert.ok(SHELF_SUBJECT[s.id] || FICTION_SHELVES.includes(s.id), s.id);
  for (const id of Object.values(SHELF_SUBJECT)) assert.ok(subjects.has(id), id);
  assert.equal(shelfHref('stoics'), '/discover?subject=philosophy');
  assert.equal(shelfHref('novels'), '/discover');
});

test('an old topic address moves to its subject, and nothing else moves', () => {
  assert.equal(subjectAddress('https://stoareads.app/discover?topic=history'), '/discover?subject=history');
  assert.equal(subjectAddress('https://stoareads.app/discover?topic=thinking'), '/discover?subject=mind');
  assert.equal(subjectAddress('https://stoareads.app/discover#craft'), '/discover?subject=arts');
  assert.equal(subjectAddress('https://stoareads.app/discover?topic=novels'), '/discover');
  assert.equal(subjectAddress('https://stoareads.app/discover?topic=biography&q=rome'), '/discover?q=rome&subject=lives');
  assert.equal(subjectAddress('https://stoareads.app/discover?topic=history&subject=science'), '/discover?subject=science');
  assert.equal(subjectAddress('https://stoareads.app/discover?subject=history'), null);
  assert.equal(subjectAddress('https://stoareads.app/discover#dd'), null);
  assert.equal(subjectAddress('https://stoareads.app/discover'), null);
});

test('stoareads.app’s Discover has no chips or shelves; a club’s keeps them and its topic links', () => {
  const src = readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8');
  assert.match(src, /const moved = hosted \? subjectAddress\(location\.href\) : null;/);
  assert.match(src, /function draw\(\) \{\n[^\n]*\n\s*if \(hosted\) return;/);
  assert.match(src, /hosted \? null : chips/);
  assert.match(src, /if \(hosted\) return navigate\(id === 'all' \? '\/discover' : shelfHref\(id\)\);/);
  // The club site's own links stay as they were (cltbb.com is untouched).
  assert.match(src, /href: `\/discover\?topic=\$\{shelf\.id\}`/);
});

test('a named view has its Clear on the eyebrow line, and Clear also leaves Stoa’s best', () => {
  const src = readFileSync(new URL('../public/discover-search.js', import.meta.url), 'utf8');
  assert.match(src, /h\('p', \{ class: 'eyebrow' \}, 'Discover'\)/);
  assert.match(src, /change\(\{ q: '', subject: '', published: '', sort: 'match', ranked: false \}\)/);
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.find-results \.pick-row-action \.pick-save \{[^}]*border: 0;/);
  assert.match(css, /\.find-results \.pick-row-why \{\n\s*display: none;/);
});

test('Open Library covers can load: the app allows the archive.org hosts its covers redirect to, as .com does', () => {
  const want = [
    "'self'",
    'data:',
    'https://covers.openlibrary.org',
    'https://archive.org',
    'https://*.us.archive.org',
    'https://books.google.com',
  ];
  // Both places the policy is written say the same (Forge on #250).
  for (const f of ['../src/security-headers.js', '../public/_headers']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.deepEqual(/img-src ([^;]+);/.exec(src)[1].trim().split(/\s+/), want, f);
  }
  const search = readFileSync(new URL('../public/discover-search.js', import.meta.url), 'utf8');
  assert.match(search, /coverSrc\(b\.cover\) \? \{ coverUrl: coverSrc\(b\.cover\) \}/);
  assert.match(search, /under\(480\) \? v : `Sort: \$\{v\}`/);
});
