// Juno DZ-R S5 (Nov 14): "books like sapiens" in the search box should open that book's /like/ page, or the
// "If this one appeals" row on its book page when it has no /like/ page, instead of searching the words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { likeTarget, likeHref } from '../site/search.js';

const js = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');

test('a "like X" ask yields the named book', () => {
  assert.equal(likeTarget('books like sapiens'), 'sapiens');
  assert.equal(likeTarget('  Books like Zero to One '), 'Zero to One');
  assert.equal(likeTarget('similar to the power broker'), 'the power broker');
  assert.equal(likeTarget('like thinking fast and slow'), 'thinking fast and slow');
  assert.equal(likeTarget('more books like the lean startup'), 'the lean startup');
  assert.equal(likeTarget('something like meditations'), 'meditations');
});

test('anything else is an ordinary search', () => {
  for (const q of ['stoicism', 'born to run', 'books', 'books like', 'like', 'ai', '', '9780374533557']) {
    assert.equal(likeTarget(q), null, q);
  }
});

test('the target is the /like/ page when there is one, else the book page row', () => {
  assert.equal(likeHref('zero-to-one-thiel', true), '/like/zero-to-one-thiel/');
  assert.equal(likeHref('sapiens-harari', false), '/book/sapiens-harari/#more-title');
});

test('only Enter or a ?q= arrival routes, only to an exact title match, and a miss falls back to search', () => {
  assert.match(js, /const x = inline \? null : likeTarget\(raw\.trim\(\)\.slice\(0, 100\)\);/);
  assert.match(js, /if \(!top \|\| a\.found\.partial \|\| !a\.found\.exact\?\.has\(top\.i\) \|\| !a\.shown\[0\]\?\.id\) return false;/);
  assert.match(js, /goLike\(input\.value\)\.then\(\(gone\) => gone \|\| run\(input\.value\)\);/);
});

// Vera B on #565: three Backs from /like/zero-to-one-thiel/ all landed on it again, because the /browse/?q= entry
// stayed in history and sent the reader forward each time it loaded.
test('Back from the list never bounces forward again', () => {
  assert.match(js, /location\[arrival \? 'replace' : 'assign'\]\(likeHref\(id, has\)\);/);
  assert.match(js, /const returning = performance\.getEntriesByType\?\.\('navigation'\)\[0\]\?\.type === 'back_forward';/);
});
