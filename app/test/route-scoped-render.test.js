// UX-22: a page the reader has already left never draws. routeTo hands every page a render scoped to its own route,
// so a slow fetch on the old page (Your taste, then Settings) can't flash it over the new one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('UX-22: routeTo draws through a render scoped to its route token', async () => {
  const src = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const start = src.indexOf('async function routeTo(');
  assert.ok(start > -1);
  const head = src.slice(start, src.indexOf('\n  try {', start));
  assert.match(head, /const token = routeToken;/);
  assert.match(head, /const render = \(\.\.\.children\) => \(token === routeToken \? drawPage\(\.\.\.children\) : undefined\);/);
  assert.match(src, /const drawPage = render;/);
  // Pages get the scoped one: past its first lines, routeTo's body passes `render` on and never calls drawPage.
  const end = src.indexOf('\n}\n', start);
  assert.doesNotMatch(src.slice(start + head.length, end), /drawPage/);
});
