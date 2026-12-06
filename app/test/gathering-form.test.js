import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

// UX-024: each suggested time's remove button stays inside the When box on a phone.
test('date-option rows are a shrinking grid', () => {
  assert.match(css, /\.times li \{[^}]*grid-template-columns: minmax\(0, 1fr\) auto;/);
  assert.match(css, /\.times input \{[^}]*min-width: 0;/);
  assert.match(css, /html:has\(\.form-submit\) \{[^}]*scroll-padding-bottom/);
});
