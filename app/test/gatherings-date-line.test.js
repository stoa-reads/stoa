import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// SPEC-CLUBS A2: a gathering with no date says so in words, with how many have answered.
const src = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('export function noDateLine'), src.indexOf('export function nextGatheringCard'));
const noDateLine = new Function(`${body.replace('export function', 'function')}; return noDateLine;`)();

test('no date yet: "Date not set yet. 3 of 12 have answered."', () => {
  assert.equal(noDateLine(3, 12), 'Date not set yet. 3 of 12 have answered.');
  assert.equal(noDateLine(1, 12), 'Date not set yet. 1 of 12 has answered.');
  assert.equal(noDateLine(0), 'Date not set yet. 0 have answered.');
  assert.equal(noDateLine(1), 'Date not set yet. 1 has answered.');
});

test('the new line is for plain club pages; a club’s own site keeps its old wording (Atlas, Nov 11)', () => {
  assert.match(src, /plain\(\)\s*\? noDateLine\(answeredCount\(g\.venn\), total\)\s*: `Finding a date with Venn\. /);
  assert.match(src, /plain\(\)\s*\? noDateLine\(answeredCount\(g\.venn\), total\)\s*: `Finding a date, /);
});

test('#299: on plain club pages the next gathering has no small label, and the gathering page says the Home line', () => {
  assert.match(src, /plain\(\) \? null : h\('p', \{ class: 'eyebrow', id: 'next-gathering' \}, 'Next gathering'\)/);
  assert.match(src, /plain\(\)\s*\? noDateLine\(venn\.responses \?\? 0, total\)/);
});

test('F2 (club-e2e): the count is the members Stoa matched outside the hold; unmatched answers get one line', () => {
  const defs = src.slice(src.indexOf('export const answeredCount'), src.indexOf('export function noDateLine'));
  const { answeredCount, unmatchedLine } = new Function(
    `${defs.replaceAll('export const', 'const')}; return { answeredCount, unmatchedLine };`,
  )();
  assert.equal(answeredCount({ matched: 1, responses: 2 }, false), 1);
  assert.equal(answeredCount({ matched: 1, responses: 2 }, true), 2, 'held club addresses keep the larger count');
  assert.equal(answeredCount({ responses: 2 }, false), 2, 'no matched count: as before');
  assert.equal(unmatchedLine(1), '1 answer we couldn’t match to a member.');
  assert.equal(unmatchedLine(3), '3 answers we couldn’t match to a member.');
  assert.equal(unmatchedLine(0), null);
  assert.match(
    src,
    /answeredLine\(answeredCount\(\{ matched: answers\.matched, responses: answers\.answered \}\), answers\.members\)/,
  );
  assert.match(src, /answers && !audit3Held\(\) && answers\.matched != null/);
});
