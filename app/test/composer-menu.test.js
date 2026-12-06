import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// C6 (Juno's audit): on stoareads.com the post box keeps one row on a phone.
const talk = readFileSync(new URL('../public/talk.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('stoareads.com: the kind of post is one labelled menu beside Post; a club’s own site keeps its buttons', () => {
  assert.match(talk, /const menu = plain\s*\?\s*h\(\s*'select',\s*\{ class: 'kind-menu', 'aria-label': 'Kind of post'/);
  assert.match(talk, /const kindSwitch = menu \|\| h\('div', \{ class: 'segmented'/);
  assert.match(css, /\.club-plain \.composer-row \{\s*flex-wrap: nowrap;/);
  assert.match(css, /\.club-plain \.composer-row \.kind-menu \{[^}]*min-height: var\(--tap\)/);
});

test('stoareads.com: the empty porch starters are 44px chips', () => {
  assert.match(talk, /class: plain \? 'starter starter-chip' : 'starter'/);
  assert.match(css, /\.club-plain button\.starter\.starter-chip \{[^}]*min-height: var\(--tap\)/);
});
