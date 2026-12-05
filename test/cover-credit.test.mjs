// R3-48 (Juno, UX audit round 3): the cover credit appears at most once on any page. It lives in the page body; the
// footer does not carry it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../scripts/books.mjs';

test('no page carries the cover credit more than once', () => {
  const { files } = build(undefined, undefined, undefined, { gallery: true, readingRoom: true });
  let pages = 0;
  for (const [f, body] of Object.entries(files)) {
    if (typeof body !== 'string' || !f.endsWith('.html')) continue;
    pages++;
    const n = (body.match(/class="cover-credit"/g) || []).length;
    assert.ok(n <= 1, `${f} carries the cover credit ${n} times`);
    const footer = body.slice(body.lastIndexOf('<footer'));
    if (body.includes('<footer')) assert.doesNotMatch(footer, /class="cover-credit"/, `${f}: the footer carries the credit`);
  }
  assert.ok(pages > 1000, `checked ${pages} pages`);
});
