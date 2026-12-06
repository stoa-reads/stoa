// UX-21: up to 720 px the club tabs take their labels' width and share the spare room, so "Home" and "Gatherings"
// no longer read as one run. Held to Stoa's own address: a club's own address keeps its tabs as they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('UX-21: label-width club tabs up to 720, on Stoa’s own address only', async () => {
  const css = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8');
  const at = css.indexOf('@media (max-width: 720px) {\n  :root.club-plain .club-rooms {');
  assert.ok(at > -1, 'the rule is scoped to .club-plain, which app.js sets only when hosted() (never on a club site)');
  const block = css.slice(at, css.indexOf('}\n}', at));
  // Label-width tabs with at most 40 px between them, the rest at the right end (Juno).
  assert.match(block, /grid-template-columns: auto minmax\(0, 40px\) auto minmax\(0, 40px\) auto minmax\(0, 40px\) auto 1fr;/);
  for (const [n, col] of [
    [1, 1],
    [2, 3],
    [3, 5],
    [4, 7],
  ])
    assert.ok(css.includes(`:root.club-plain .club-room:nth-child(${n}) {\n    grid-column: ${col};`), `tab ${n}`);
  // Each tab keeps a 44 px tap target, however short its label (Vera).
  assert.match(block, /:root\.club-plain \.club-room \{\n {4}min-width: 44px;/);
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /classList\.toggle\('club-plain', hosted\(\) && isClubPage\(here, true\)\)/);
});
