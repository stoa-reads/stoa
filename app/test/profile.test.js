import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

// UX-016: no raw browser file control on the profile; the bio hint only mentions a club inside one.
test('the profile photo is picked with a styled button, not the browser control', () => {
  const page = app.slice(app.indexOf('function profilePage('));
  assert.match(page, /type: 'file',\s*accept: 'image\/\*',\s*class: 'sr-only'/);
  assert.match(page, /'Add a photo'/);
  assert.match(page, /class: 'button secondary photo-pick'/);
  assert.match(page, /me\.club\s*\?\s*'A line or two: what you like to read, how you found the club\.'/);
  assert.match(page, /:\s*'A line or two about what you like to read\.'/);
});
