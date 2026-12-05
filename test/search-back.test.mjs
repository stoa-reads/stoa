// Dead-ends walk, .com (Nov 14): Back to /browse or Discover from a book lost the place. After Show more it came back
// with the first 20 rows at the top (2,704 px to 204 on a phone); with a filter or a search it came back 110 to 170 px
// higher, because the browser restored the scroll before the list was in. search.js keeps both in the entry's history
// state and puts them back on the first draw after Back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');

test('a results page keeps its rows and place in its history entry as the reader scrolls or opens a link', () => {
  assert.match(js, /history\.replaceState\(\{ \.\.\.\(history\.state \|\| \{\}\), find: \{ y: Math\.round\(scrollY\), limit \} \}, ''\);/);
  assert.match(js, /addEventListener\('scroll', \(\) => \(clearTimeout\(t\), \(t = setTimeout\(keepFind, 150\)\)\), \{ passive: true \}\);/);
  assert.match(js, /document\.addEventListener\('click', \(e\) => e\.target\.closest\?\.\('a\[href\]'\) && keepFind\(\), true\);/);
  assert.match(js, /addEventListener\('pagehide', keepFind\);/);
});

test('the first draw after Back asks for as many rows as were shown, within a cap, then scrolls to where the reader was', () => {
  assert.match(js, /if \(!keep\) limit = back\?\.limit > pageSize && back\.limit <= pageSize \* 50 \? back\.limit : pageSize;/);
  assert.match(js, /return \(returning \? Promise\.resolve\(false\) : goLike\(input\.value, true\)\)\.then\(\(gone\) => \(gone \? undefined : run\(input\.value\)\.then\(place\)\)\);/);
  assert.match(js, /if \(RR\) return run\(''\)\.then\(place\);/);
  assert.match(js, /if \(y > 0 && Math\.abs\(scrollY - y\) > 2\) scrollTo\(0, y\);/);
  // The page restores its own place, so the browser's own restore is off there (no two-step scroll on a phone).
  // Except plain /browse within its built first screen, whose rows are already in the page (Vera B, #550).
  assert.match(js, /const built = RR && !q && !location\.search && !\(back\?\.limit > pageSize\);/);
  assert.match(js, /if \(\(q \|\| RR\) && !built && 'scrollRestoration' in history\) history\.scrollRestoration = 'manual';/);
  // The entry's mode is set where its place is kept, since the browser reads it before this page's code runs (Vera B, #553).
  assert.match(js, /history\.scrollRestoration = limit > pageSize \|\| location\.search \? 'manual' : 'auto';/);
  // A search box elsewhere (inline) keeps nothing.
  assert.match(js, /let back = !inline && history\.state\?\.find/);
});
