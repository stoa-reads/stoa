// Audit C8 (Juno, Nov 23): on stoareads.com, Plan a gathering starts with "I know the date" (a date filled in a week
// out, the club's book chosen), the poll is the second choice with presets for when answers close, and Length,
// Repeats and the rest sit under "More options". A club's own site (cltbb.com) keeps today's form.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');

test('on stoareads.com the date comes first and is filled in; elsewhere the poll stays first', () => {
  assert.match(src, /const quick = plain\(\);/);
  assert.match(src, /let mode = quick \? 'fixed' : 'poll';/);
  assert.match(src, /\['fixed', 'I know the date'\],\n\s+\['poll', 'Let the club pick'\],/);
  assert.match(src, /\['poll', 'Let the club pick'\],\n\s+\['fixed', 'I already know the date'\],/);
  assert.match(src, /checked: value === mode,/);
  assert.match(src, /if \(quick\) pollPart\.hidden = true;/);
  assert.match(src, /\{ class: 'when-fixed', hidden: !quick \}/);
  assert.match(src, /quick \? startingTime\(Date\.now\(\), 0\) : null/);
});

test('answers close is a few presets, and "Pick a time" opens the exact field', () => {
  for (const label of ['When Stoa suggests', 'In 2 days', 'In 3 days', 'In a week', 'Pick a time'])
    assert.ok(src.includes(`'${label}'`), label);
  assert.match(src, /closeInput\.hidden = days !== 'pick';/);
  assert.match(src, /if \(quick\) closeInput\.hidden = true;/);
});

test('length and repeats move under More options on stoareads.com only', () => {
  assert.match(src, /quick\s*\? null\s*: lengthField,\s+quick \? null : repeatField\(from\?\.repeat\),/);
  assert.match(src, /\? h\('summary', \{\}, 'More options'\) \/\/ no hint/);
  assert.match(src, /quick \? lengthField : null,\n\s+quick \? repeatField\(from\?\.repeat\) : null,/);
});
