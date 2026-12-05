// Apple Books descriptions and badge (books.mjs appleBadge): Apple's text never shows without Apple's badge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appleBadge, descriptionLine, readDescriptions, setAppleReady, APPLE_BADGE } from '../scripts/books.mjs';

const row = { id: 'lean-startup-ries', source: 'apple', label: 'From Apple Books', url: 'https://books.apple.com/us/book/the-lean-startup/id422540072', apple_id: 422540072, kind: 'quote', text: 'One paragraph.\n\nAnother.' };

test('the badge: Apple’s artwork, linked to the book’s Apple Books page, only with a matching apple_id', () => {
  const b = appleBadge(row);
  assert.match(b, /<a href="https:\/\/books\.apple\.com\/us\/book\/the-lean-startup\/id422540072" rel="noopener">/);
  assert.match(b, new RegExp(`<img src="${APPLE_BADGE}" alt="Get it on Apple Books" width="352" height="100"`));
  assert.doesNotMatch(b, /<picture|<source/, 'one badge, black in both themes');
  assert.doesNotMatch(b, /\bat=|ct=|affiliate/, 'no affiliate tag');
  assert.equal(appleBadge({ ...row, apple_id: 1 }), '');
  assert.equal(appleBadge({ ...row, url: 'https://books.apple.com/us/book/x/id422540072?uo=4' }), '');
  assert.equal(appleBadge({ ...row, url: 'https://example.com/id422540072', apple_id: 422540072 }), '');
});

test('an Apple description shows only with the badge, credited "Description from Apple Books"', () => {
  setAppleReady(false);
  assert.equal(descriptionLine(row), '');
  setAppleReady(true);
  const html = descriptionLine(row);
  assert.match(html, />Description from Apple Books<span aria-hidden="true">&nbsp;↗<\/span><\/a><\/p><p class="apple-b">/);
  assert.match(html, /<p>One paragraph\.<\/p><p>Another\.<\/p>/);
  assert.equal(descriptionLine({ ...row, apple_id: null }), '');
  setAppleReady(false);
});

test('readDescriptions keeps an apple row (its label is not a "From …" credit) and still drops other unlabelled rows', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'apple-')), 'd.jsonl');
  writeFileSync(f, [{ ...row, label: 'Description from Apple Books' }, { ...row, id: 'x', source: 'publisher', label: 'Publisher' }].map((r) => JSON.stringify(r)).join('\n'));
  const m = readDescriptions(f);
  assert.equal(m.get('lean-startup-ries')?.source, 'apple');
  assert.equal(m.has('x'), false);
});
