// UX-24 and P1 #1 (DONE-CHECK G6, G7): on stoareads.com the sign-up action has one name, "Create free account", and the
// sentences around it don't say it a second way; signed out, /explore's "Start a club" opens the start-a-club sign-up,
// as Discover's does. A club's own address keeps its old copy and link until the owner says yes (doorHeld).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('no "Create a free account" on stoareads.com outside the held club-door branch', () => {
  const app = read('signed-out.js'); // the save pages moved here (first-visit weight, step 10)
  const lines = app.split('\n');
  const hits = lines.map((l, i) => [l, i]).filter(([l]) => /Create a free account/.test(l));
  assert.equal(hits.length, 2, 'only the two held strings');
  assert.doesNotMatch(read('app.js'), /Create a free account/);
  for (const [, i] of hits)
    assert.match(lines.slice(i - 1, i + 1).join('\n'), /\? doorHeld\(\)\n\s*\? '/, `line ${i + 1} sits under doorHeld()`);
  assert.match(app, /: 'A free account keeps it on your list\.'/);
  assert.match(app, /New to Stoa\? They wait in this browser until you create your account\./);
});

test('signed out, /explore’s Start a club opens the start-a-club sign-up, held on a club’s own address', () => {
  const js = read('explore.js');
  assert.match(js, /import \{[^}]*\bdoorHeld\b[^}]*\} from '\.\/door-hold\.js';/);
  assert.match(js, /href: `\$\{config\.site\}\/start\$\{doorHeld\(\) \? '' : '\?to=%2Fclubs%2Fnew'\}`/);
  assert.doesNotMatch(js, /href: `\$\{config\.site\}\/start` \}, 'Start a club'/);
});
