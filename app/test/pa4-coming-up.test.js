// PA4 (UX-AUDIT-2): with the Upcoming and Past tabs showing, "Coming up" is for screen readers only; held on a club's own
// address (DOOR_AUDIT2) and shown as before when there is no past.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');

test('PA4: "Coming up" is sr-only only with the tabs showing, and held on a club address', () => {
  assert.match(src, /h\('h2', \{ class: past\.length && !audit2Held\(\) \? 'sr-only' : null \}, 'Coming up'\)/);
  assert.match(src, /import \{[^}]*\baudit2Held\b[^}]*\} from '\.\/door-hold\.js'/);
  assert.doesNotMatch(src, /h\('h2', \{\}, 'Coming up'\)/);
});
