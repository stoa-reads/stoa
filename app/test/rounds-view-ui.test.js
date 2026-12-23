// Part B PR 2 (SPEC-CLUBS B5, B6): the club's view of a round on Home and on the gathering page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('the names under a shared tile read as a list', () => {
  // rounds.js needs a page to load, so its one pure line is taken from the source and run here.
  const src = read('rounds.js').match(/export const namesLine = (\(names\) =>[\s\S]*?);\n/)[1];
  const namesLine = new Function(`return ${src}`)();
  assert.equal(namesLine(['Ana']), 'Ana');
  assert.equal(namesLine(['Ana', 'Ben']), 'Ana and Ben');
  assert.equal(namesLine(['Ana', 'Ben', 'Cy']), 'Ana, Ben and Cy');
});

test('Home’s round card shows the shown picks under the count, from the server’s list only', () => {
  const rounds = read('rounds.js');
  assert.match(
    rounds,
    /pickedLine\(picked, members\)\),\n\s+picksRow\(r\.picks, \{ mineTitle: mine\?\.shown \? mine\.book\.title : null \}\),/,
  );
  const row = rounds.slice(rounds.indexOf('export function picksRow('), rounds.indexOf('export function roundShelf('));
  assert.match(row, /if \(!picks\.length\) return null;/, 'no picks shown: no row, no placeholder');
  assert.doesNotMatch(row, /shown|hidden|skipped|rating|progress/, 'the row draws what it is sent and nothing about who hid');
  assert.match(
    row,
    /h\('span', \{ class: 'muted' \}, picked \? `Picked by \$\{namesLine\(t\.names\)\}` : namesLine\(t\.names\)\)/,
  );
});

test('the gathering page lists “What we’re sharing” for its own round only', () => {
  const g = read('gatherings.js');
  // The server finds the round by this gathering, in the member's club, open or ended (PR 3).
  // Read alongside the page's other parts (first-visit weight), as the last of them.
  assert.match(g, /const \[total, talk, wall, pitches, round\] = await Promise\.all\(\[/);
  assert.match(
    g,
    /const roundRead = roundsHere\(config\) && g\.status !== 'cancelled' \? loadRound\(g\.id\) : Promise\.resolve\(null\);/,
  );
  assert.match(g, /roundRead,\n {2}\]\);/);
  assert.match(g, /const shown = round \? picksRow\(round\.picks\) : null;/);
  assert.match(g, /'What we’re sharing'/);
  assert.match(g, /: null,\n\s+sharing,\n\s+round \? whatWeRead\(round, \{ onShared: reload \}\) : null,\n\s+whenBlock,/);
});

// Part B PR 3 (B6): share-backs.

test('Home asks once, after the club meets, and only for a pick the club can see', () => {
  const r = read('rounds.js');
  assert.match(
    r,
    /export const canShare = \(r\) => Boolean\(r\?\.shareOpen && r\.mine && !r\.mine\.skipped && r\.mine\.shown\);/,
  );
  assert.match(
    r,
    /canShare\(r\) && !mine\.promptDone && !mine\.shareback \? sharebackForm\(r, \{ onDone: draw, notNow: true \}\) : null,/,
  );
  // The label is short (Juno, #11); the textarea's accessible name still names the book.
  assert.match(r, /field\('What would you tell the club\?', body\)/);
  assert.match(r, /'aria-label': `What would you tell the club about \$\{round\.mine\.book\.title\}\?`/);
  assert.match(r, /'Not now'/);
  assert.match(r, /\{ promptDone: true \}/);
  assert.match(r, /maxlength: SHAREBACK_MAX/);
  assert.match(r, /export const SHAREBACK_MAX = 600;/);
  const server = readFileSync(new URL('../src/rounds.js', import.meta.url), 'utf8');
  assert.match(server, /export const SHAREBACK_MAX = 600;/, 'the page and the server cap agree');
});

test('“What we read” draws the member’s own words only, with edit and delete on their own', () => {
  const r = read('rounds.js');
  const part = r.slice(r.indexOf('export function whatWeRead('), r.indexOf('/** The round on Home'));
  assert.match(part, /h\('h2', \{ id: 'read-h' \}, 'What we read'\)/);
  assert.match(part, /h\('p', \{ class: 'round-words' \}, s\.body\)/, 'the words as text, never as HTML');
  assert.doesNotMatch(part, /innerHTML|summar/i);
  assert.match(part, /own && !editing/, 'edit and delete on the member’s own only');
  assert.match(part, /'DELETE', `\/api\/club\/rounds\/\$\{r\.id\}\/shareback`/);
  assert.match(part, /h\('p', \{\}, 'Delete what you shared\?'\)/, 'a delete asks first, on its own line');
  assert.ok(part.indexOf("'Keep'") < part.indexOf("class: 'link-button danger'"), 'Keep comes before Delete, in danger ink');
  const css = read('styles.css');
  assert.match(css, /\.round-words \{[^}]*white-space: pre-wrap;[^}]*overflow-wrap: anywhere;/);
});

// Part B PR 4 (B7): the picks on Our shelf.

test('Our shelf groups each round under its date, picks shown only, each opening “What we read”', () => {
  const r = read('rounds.js');
  const part = r.slice(r.indexOf('export function roundShelf('), r.indexOf('export async function loadShelfRounds('));
  assert.match(
    part,
    /new Date\(r\.date\)\.toLocaleDateString\(undefined, \{ day: 'numeric', month: 'long', year: 'numeric', timeZone \}\)\),\n\s+h\('p', \{ class: 'muted section-purpose' \}, r\.theme \? `Own pick: \$\{r\.theme\}` : 'Own pick'\),/,
  );
  assert.match(part, /href: r\.gathering \? `\/gatherings\/\$\{r\.gathering\.id\}#what-we-read` : null, picked: true/);
  assert.match(r, /picked \? `Picked by \$\{namesLine\(t\.names\)\}` : namesLine\(t\.names\)/);
  const shelf = read('shelf.js');
  assert.match(shelf, /roundsHere\(config\) \? loadShelfRounds\(\) : \[\],/, 'off wherever rounds are off');
  assert.match(
    shelf,
    /section\('nominated'\),\n\s+\/\/.*\n\s+roundShelf\(rounds, \{ timeZone: me\.club\?\.timezone \}\),\n\s+wall,/,
  );
});

test('a hidden pick keeps its own words on the gathering page, for that member only (Vera, #425)', () => {
  const src = readFileSync(new URL('../public/rounds.js', import.meta.url), 'utf8');
  // Words or laurels (owner, Dec 9): either keeps the member's own entry on the page.
  assert.match(src, /\(r\.mine\.shareback \|\| r\.mine\.rating != null\) && !r\.sharebacks\.some\(\(s\) => s\.mine\)/);
  assert.match(src, /name: 'You', body: r\.mine\.shareback, mine: true, onlyYou: true/);
  assert.match(src, /'Only you can see this\. Show your pick to share it with the club\.'/);
  // Edit needs the pick shown (server rule), so only Delete is offered for it.
  assert.match(
    src,
    /s\.onlyYou\s*\? null\s*: h\('button', \{ type: 'button', class: 'link-button', onclick: \(\) => draw\(r, \{ editing: true \}\) \}, 'Edit'\)/,
  );
});

test('round text buttons meet the 44px tap gate (Vera, #425)', () => {
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.round-actions \.link-button \{[^}]*min-width: 2\.75rem;[^}]*min-height: 2\.75rem;/);
});
