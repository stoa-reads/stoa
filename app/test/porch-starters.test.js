import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const talk = readFileSync(new URL('../public/talk.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('an empty porch offers starters that fit the club, not a blank box', () => {
  assert.match(talk, /on === 'club' && !posts\.length/);
  assert.match(talk, /`Share a passage from \$\{book\.title\}`/);
  assert.match(talk, /'Ask the club something'/);
  assert.match(talk, /'Quick poll: where should we meet\?'/);
  assert.match(talk, /start\('poll', 'Where should we meet\?'/);
  // The passage starter only shows when Passage is on offer (a book up next).
  assert.match(talk, /book && kinds\.some\(\(\[v\]\) => v === 'quote'\)/);
});

test('the week’s question comes from the next gathering’s saved questions, with no AI call', () => {
  assert.match(app, /question: gatherings\.then\(\(\{ upcoming \}\) => upcoming\[0\]\?\.questions\?\.\[0\] \|\| null\)/);
  assert.match(talk, /'A question for this week'/);
  assert.match(talk, /'Answer here'/);
  assert.match(talk, /start\('comment', `“\$\{prompt\}”\\n\\n`\)/);
  assert.ok(!/\/api\/(ask|questions)/.test(talk), 'the porch never asks Claude');
});

test('starters are full-width 44px taps on a phone', () => {
  assert.match(css, /button\.starter \{[^}]*min-height: 44px/);
  assert.match(css, /@media \(max-width: 720px\) \{\s*\.porch-starters ul \{\s*flex-direction: column;/);
});

test('starters take the place of the empty line, and posts still show once there are some', () => {
  assert.match(talk, /starters \|\|\s*\(posts\.length/);
});
