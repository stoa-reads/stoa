// M4 cold start (SPEC-MYBOOKS-M §M4, SPEC-COLDSTART-rhea): the shared "Tap books you loved" step, topic toggles under
// a ticked subject, and For you's empty-profile line. The app wires the routes and the Worker; these hold the module.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const js = read('shared/onboarding/onboarding.js');
const css = read('shared/onboarding/onboarding.css');

test('lovedStep: the spec copy, twelve covers a load, three is a good start, Done always there', () => {
  assert.match(js, /export function lovedStep\(site\)/);
  assert.match(js, /stepHead\(2, 'Tap books you loved', 'Tap any you’ve read and liked\. Three is a good start\.', status\)/);
  assert.match(js, /const LOVED_PAGE = 12;/);
  assert.match(js, /const GOOD_START = 3;/);
  assert.match(js, /'Good start\. Your picks are ready\.' : `\$\{n\} picked`/);
  assert.match(js, /'Show more'/);
  assert.match(js, /site\.navigate\(site\.forYou \|\| site\.home\)/);
  assert.match(js, /site\.pickerNext\(\{ shown: \[\.\.\.shown\], genres, topics, count: LOVED_PAGE \}\)/);
  assert.doesNotMatch(js, /more like this/i, 'no "more like this" (Juno, §M4)');
});

test('lovedStep: a tap is a toggle button that loves or takes back, and a failed write puts it back', () => {
  assert.match(js, /class: 'ob-cover-b', 'aria-pressed': 'false', 'aria-label': name/);
  assert.match(js, /site\.love\(book, want\)/);
  assert.match(js, /st\.on = st\.saved;[\s\S]{0,120}status\.textContent = FAILED;/);
});

test('lovedStep: Goodreads is offered once, and imported books come back ticked with the counts', () => {
  assert.match(js, /'On Goodreads\? ',\s*h\('a', \{ href: site\.goodreadsHref/);
  assert.match(js, /`\$\{n\} \$\{n === 1 \? 'book' : 'books'\} imported, \$\{m\} not in our catalog`/);
  assert.match(js, /const GOODREADS_KEY = 'stoa\.welcome\.goodreads';/);
});

test('the cover grid: 3 a row filling the width on a phone with a 1rem gap, 4 from 560, 6 from 768; the pick is a 3 px ring and a 24 px tick', () => {
  assert.match(css, /\.ob-covers \{[^}]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);\s*gap: 1\.25rem 1rem;/);
  assert.doesNotMatch(css, /\.ob-covers \{[^}]*justify-content: space-between/);
  assert.match(css, /@media \(min-width: 560px\) \{\s*\.ob-covers \{\s*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/);
  assert.match(css, /@media \(min-width: 768px\) \{\s*\.ob-covers \{\s*grid-template-columns: repeat\(6, minmax\(0, 1fr\)\);/);
  assert.match(css, /button\.ob-cover-b\[aria-pressed='true'\] \{\s*box-shadow:\s*0 0 0 2px var\(--ob-bg\),\s*0 0 0 5px var\(--ob-accent\);/);
  assert.match(css, /\.ob-check \{[^}]*width: 24px;[^}]*height: 24px;/);
});

test('topics: text toggles under a ticked subject, 44 px, 150 ms open and none when motion is reduced', () => {
  assert.match(js, /class: 'ob-topic', 'aria-pressed'/);
  assert.match(js, /'aria-label': `\$\{name\} topics`/);
  assert.match(css, /button\.ob-topic \{[^}]*min-height: 2\.75rem;/);
  assert.match(css, /transition: grid-template-rows 150ms ease;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.ob-subjects > li\.ob-topics \{\s*transition: none;/);
  assert.match(css, /button\.ob-topic\[aria-pressed='true'\] \{\s*color: var\(--ob-ink\);\s*text-decoration: underline;/);
});

test('topics are saved as ids only, for ticked subjects only (Forge: no free text past the allowlist)', () => {
  assert.match(js, /\.filter\(\(t\) => t && typeof t\.id === 'string' && t\.label\)/);
  assert.match(js, /filter\(\(\[s, ids\]\) => selected\.has\(s\) && ids\.size\)\.map\(\(\[s, ids\]\) => \[s, \[\.\.\.ids\]\]\)/);
  assert.match(js, /list\.filter\(\(x\) => typeof x === 'string'\)/);
});

test("every title shows in the picker: no small-cover hide, 11 px floor, hyphens, a caption when it still won't fit (Juno on PR 399)", () => {
  assert.match(css, /\.ob-covers \.ob-cover-b \.cv-box \.cv-none b \{\s*visibility: visible;[^}]*hyphens: auto;/);
  assert.match(css, /b:is\(\.cv-m, \.cv-s\) \{\s*font-size: max\(11px, 11\.5cqi\);/);
  assert.match(js, /h\('p', \{ class: 'ob-cap', 'aria-hidden': 'true' \}, book\.title\)/);
  assert.doesNotMatch(css.slice(css.indexOf('.ob-cap {')), /^\.ob-cap \{[^}]*(line-clamp|text-overflow|ellipsis)/);
});

test('step 1 says where to change it: Your taste, linked', () => {
  assert.match(js, /'Pick a few\. You can change this any time in ', h\('a', \{ href: site\.tasteHref \|\| '\/taste' \}, 'Your taste'\), '\.'/);
  assert.doesNotMatch(js, /any time in Settings/);
});

test('step 1 goes where the site says, and to /welcome/rate until /welcome/loved is live (WS-57)', () => {
  assert.match(js, /go\(site\.next \|\| '\/welcome\/rate'\)/);
});

test('For you with nothing to go on says so, and "Pick a genre" opens Your taste at Genres', () => {
  const lib = read('shared/library/library.js');
  assert.match(lib, /export const FOR_YOU_EMPTY = \['Stoa’s best to start\. ', 'Pick a genre', ' and they become yours\.'\];/);
  assert.match(lib, /picks\.basis === 'best'/);
  assert.match(lib, /href: `\$\{site\.tasteHref\}#genres`/);
  assert.match(read('site/my-books.js'), /basis: basis === 'best' \? 'best' : null/);
});

test('no model is called and nothing is logged from the cold-start steps', () => {
  assert.doesNotMatch(js, /console\.|anthropic|claude|openai/i);
});

test('Done waits for every book to settle, follow-up writes included (Vera on PR 399)', () => {
  // A tap on, off and on again queues writes behind the one in flight; each book's run lasts until on equals saved,
  // and Done waits, round after round, until no book has a run left.
  assert.match(js, /const drain = async \(book, b, st\) => \{\s*while \(st\.on !== st\.saved\)/);
  assert.match(js, /if \(!st\.run\) st\.run = drain\(book, b, st\)\.finally\(\(\) => \(st\.run = null\)\);/);
  assert.match(js, /for \(let runs = \[\.\.\.loved\.values\(\)\]\.map\(\(x\) => x\.run\)\.filter\(Boolean\); runs\.length; \)/);
  assert.match(js, /const finish = async \(\) => \{\s*await settled\(\);\s*site\.navigate/);
});

test('a topic row ticked again while closing stays open (Vera on PR 399)', () => {
  assert.match(js, /clearTimeout\(CLOSING\.get\(old\)\);\s*CLOSING\.delete\(old\);\s*old\.classList\.add\('ob-open'\);/);
});

test("Your top 5 shows its empty line, not Stoa's best, for an empty profile (App builder, app PR 282)", () => {
  const taste = read('shared/taste/taste.js');
  assert.match(taste, /const empty = answer\?\.basis === 'best' \|\| answer\?\.state === 'empty';\s*const books = empty \? \[\] :/);
});
