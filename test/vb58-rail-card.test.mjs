// VB-58 (Vera B on #653): opening the laurel prompt on a 140 px Home rail card made it 212 px wide, over the next card.
// And Home loads reading-room.css, not shell.css, so the rail's hold after a rating has to live there too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The rails' rules live in shared/discover/rails.css; the build copies them into reading-room.css (Home) and the app.
const css = readFileSync(new URL('../shared/discover/rails.css', import.meta.url), 'utf8');

test('a rail card is one shrinkable column, and its prompt never wraps wider than the card', () => {
  assert.match(css, /:where\(\.dh-rails\) \.card\{display:grid;grid-template-rows:subgrid;grid-row:span 4;grid-template-columns:minmax\(0,1fr\);/);
  assert.match(css, /:where\(\.dh-rails\) \.card \.ri-wrap\{flex-direction:column;flex-wrap:nowrap;/);
});

test('the first laurel lines up with the card text', () => {
  assert.match(css, /:where\(\.dh-rails\) \.card \.ri-wrap \.ri-stars\{margin-left:-3px;max-width:calc\(100% \+ 3px\)\}/);
});

test('Home holds the rail while a rated prompt folds', () => {
  const home = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  assert.ok(home.includes('.rail[data-ri-hold]{min-height:var(--ri-hold)}'));
});
