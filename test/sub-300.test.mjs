// Below 300 px, narrower than any phone we gate on (Vera B's 260 rig, Juno's calls, Nov 14): nothing runs off the edge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the header drops its Sign in / My Shelf link under 300 px (the menu has it); search keeps its icon', () => {
  const css = read('shared/discover/site-header.css');
  assert.match(css, /@media \(max-width:299\.98px\)\{\n  \.hd-in>\.hd-a\{display:none\}\n\}/);
  assert.doesNotMatch(css.split('@media (max-width:299.98px)')[1], /\.hd-s\{display:none\}/);
  for (const f of ['site/css/shell.css', 'site/css/reading-room.css']) assert.ok(read(f).includes('.hd-in>.hd-a{display:none}'), f);
});

test('book actions stack under 300 px, square to the column; Ways in cards go one to a row', () => {
  assert.match(read('site/css/gallery.css'), /@media \(max-width: 299\.98px\) \{\n  \.bk \.bk-acts \.pair \{\n    flex-direction: column;\n  \}\n\n  \.bk \.bk-acts \.pair > \.ri \{\n    margin-left: 0;/);
  assert.match(read('shared/discover/home.css'), /@media \(max-width: 299\.98px\) \{ \.dh-ways:not\(\.dh-wrow\) \{ grid-template-columns: minmax\(0, 1fr\); \} \}/);
});

test('under 300 px every book title sits full width under the cover (Vera B, live 56acdd7: "Thinking, Fast and Slow" broke beside it)', () => {
  const css = read('site/css/gallery.css');
  const block = css.slice(css.lastIndexOf('@media (max-width: 299.98px) {'));
  assert.match(block, /\n  \.bk \{\n    grid-template-areas:\n      'cr cr'\n      'cv \.'\n      'hd hd'\n      'rs rs';\n  \}/);
  assert.match(block, /\n  \.bk \.bk-h \{\n    margin-top: var\(--s3\);/);
});
