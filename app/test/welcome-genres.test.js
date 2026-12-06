// G4: the welcome flow's adapter offers the shared onboarding module genres (loadGenres/saveGenres) beside the old
// subject pair, so syncing Iris's genre grid is a straight copy. Genres go only as moreGenres, never mixed (#342).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../public/welcome.js', import.meta.url), 'utf8');

test('the welcome adapter loads and saves genres through Your taste', () => {
  assert.match(src, /loadGenres: async \(\) => \(await api\('GET', '\/api\/me\/taste'\)\)\.moreGenres \|\| \[\],/);
  assert.match(src, /saveGenres: \(ids\) => api\('PATCH', '\/api\/me\/taste', \{ moreGenres: ids \}\),/);
});

test('after the #474 sync: the adapter speaks genres only, and nothing links to the old #subjects (G4)', () => {
  const welcome = readFileSync(new URL('../public/welcome.js', import.meta.url), 'utf8');
  assert.doesNotMatch(welcome, /loadSubjects|saveSubjects|toCatalog/);
  for (const f of ['library/library.js', 'taste/taste.js', 'taste.js', 'foryou.js', 'app.js', 'me.js'])
    assert.doesNotMatch(readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8'), /#subjects\b/, f);
  const shared = readFileSync(new URL('../public/onboarding/onboarding.js', import.meta.url), 'utf8');
  assert.match(shared, /site\.saveGenres\(ids\)/);
  assert.doesNotMatch(shared, /site\.(load|save)Subjects/);
});

test('the app fills the shared sheet’s Try and Browse tokens, so Try never shows an empty heading (#351)', async () => {
  const shell = readFileSync(new URL('../public/discover-shell.js', import.meta.url), 'utf8');
  assert.match(shell, /fillSheet\(searchSheet\(\{ icons: \{ search: I_SEARCH, close: I_CLOSE \} \}\), \{ icon: I_SEARCH \}\)/);
  const { fillSheet, searchSheet, TRY_FALLBACK } = await import('../public/discover/discover-parts.mjs');
  const html = fillSheet(searchSheet({ icons: { search: '', close: '' } }), { icon: '' });
  assert.doesNotMatch(html, /<!--ss-try-->|<!--gn:/);
  for (const q of TRY_FALLBACK) assert.ok(html.includes(q), q);
});
