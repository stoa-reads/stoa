// US spelling everywhere, club own-domain sites included: the app's own words say
// "Favorite", as the shared library does since .com #476, and the library gets no UK override.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('the app’s own words spell Favorite, on every site', () => {
  for (const f of ['public/app.js', 'public/me.js', 'public/reading.js', 'src/reading.js']) {
    for (const m of read(f).matchAll(/'[^'\n]*'/g)) {
      assert.ok(!/Favourite| favourites/.test(m[0]), `${f}: ${m[0]}`);
    }
  }
  assert.match(read('public/me.js'), /'Favorites'/);
  assert.match(read('public/reading.js'), /'Favorite'/);
  assert.match(read('public/app.js'), /'Favorite topics'/);
});

test('no site-by-site spelling switch is left, and the library takes its US default', () => {
  assert.equal(existsSync(new URL('../public/spelling.js', import.meta.url)), false);
  for (const f of ['public/app.js', 'public/reading.js', 'public/sw.js', 'public/index.html']) {
    assert.doesNotMatch(read(f), /spelling\.js|favoriteWords|setUS/, f);
  }
});
