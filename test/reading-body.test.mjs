import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readingBody } from '../site/search.js';

// stoareads-app src/interpret.js JSON.parses the body and reads body.q; a raw query gets 400 (Vera, #156).
test('the query reading request sends { q } as JSON', () => {
  assert.deepEqual(JSON.parse(readingBody('recent books about economic history')), { q: 'recent books about economic history' });
  assert.equal(readingBody('a "quoted" word'), '{"q":"a \\"quoted\\" word"}');
});

test('the reading fetch uses readingBody and stays a simple (text/plain) request', () => {
  const src = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  const call = src.slice(src.indexOf('fetch(READ_URL'), src.indexOf('\n', src.indexOf('fetch(READ_URL')));
  assert.match(call, /body: readingBody\(q\)/);
  assert.match(call, /'content-type': 'text\/plain'/);
  assert.doesNotMatch(call, /body: q[,\s]/);
});

// A mask on the toolbar also clips its fixed menus, so on a phone they open invisible (Vera, #156).
test('the filter toolbar is never masked, so its menus stay visible', () => {
  const css = readFileSync(new URL('../site/css/books.css', import.meta.url), 'utf8');
  for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/\.find-toolbar(?![\w-])(?!::)/.test(sel)) assert.doesNotMatch(body, /mask-image/, sel.trim());
  }
});
