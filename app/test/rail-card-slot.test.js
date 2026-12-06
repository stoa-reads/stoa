import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('a Home card starts Rate and your laurels where "Read" starts, not centred under it (Vera A on #648)', () => {
  const rule = /\.dh-rails \.card \.sv-ri \.ri-rate,\s*\.dh-rails \.card \.sv-ri \.ri-stars \{([^}]*)\}/.exec(css);
  assert.ok(rule, 'the card-scoped slot rule exists');
  assert.match(rule[1], /justify-content:\s*flex-start/);
  // It follows the shared centring rule, so it wins at equal-or-higher specificity in the cascade.
  assert.ok(rule.index > css.indexOf('.dh-rails .sv-ri .ri-stars {\n  display: inline-flex;'));
});
