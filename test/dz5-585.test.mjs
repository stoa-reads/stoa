// Juno's #585 review: S7 is one line under 600 (proof wins over the why line), a sentence with no results still opens
// with Ask Stoa, and the no-results heads take the shared section size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');

test('a row with proof is marked, and under 600 its why line hides', () => {
  assert.match(js, /if \(t\?\.ev\) li\.className \+= ' rs-pf'/);
  const s7 = css.slice(css.indexOf('/* S7 (Juno, DZ-5)'));
  const block = s7.slice(0, s7.indexOf('\n}\n') + 2);
  assert.match(block, /\.rs-row\.rs-pf \.why\{display:none\}/);
});

test('a sentence with no results still opens with Ask Stoa', () => {
  assert.match(js, /state4 === 'results' \|\| state4 === 'closest' \|\| state4 === 'nothing'\)/);
});

test('the no-results heads keep the shared section size', () => {
  const rule = css.match(/\.rs-nm h2\.sh\{[^}]*\}/)[0];
  assert.doesNotMatch(rule, /font-size|line-height|font:/);
  assert.match(css, /h2\.sh\{font:500 var\(--h-section\)/);
});

test('every h2.sh rule sizes with the heading tokens (Juno, #585): no leftover 26 px', () => {
  // No exceptions: Related topics takes --h-sub (Juno); Home's rows take --dh-h-section.
  const allowed = /var\(--(h-section|h-sub|dh-h-section)\b/;
  const bad = [];
  for (const [rule, sel, body] of css.matchAll(/([^{}]*h2\.sh[^{}]*)\{([^{}]*)\}/g)) {
    const size = body.match(/(?:^|;)\s*font(?:-size)?\s*:([^;]*)/);
    if (size && !allowed.test(size[1])) bad.push(rule.trim());
  }
  assert.deepEqual(bad, []);
});

test('a sentence with no results offers Did you mean only for a book sharing a title or author word (Juno)', async () => {
  const { meantFor } = await import('../site/search.js');
  const deep = { title: 'Deep Work', authors: 'Cal Newport' };
  assert.equal(meantFor('how do I negotiate a raise', deep), null);
  assert.equal(meantFor('how do I do deep work better', deep), deep);
  assert.equal(meantFor('books by cal newport please', deep), deep);
  assert.equal(meantFor('antifragle', { title: 'Antifragile' })?.title, 'Antifragile'); // a typo is never a sentence
  // Closest topics still draws without a Did you mean book.
  assert.match(js, /const keys = a\.closest\?\.\[0\] \? closestTopics/);
});

test('Related topics takes --h-sub', () => {
  assert.match(css, /\.rs-rel h2\.sh\{font-size:var\(--h-sub\)/);
});
