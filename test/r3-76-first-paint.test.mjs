import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readingRoomHead, readingRoomHeader } from '../scripts/reading-room.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// R3-76: the header's field took its 44 px only once menu.css arrived, because the link sat after the header in the body.
test('menu.css loads in the head, not after the header', () => {
  const head = readingRoomHead({ title: 't', description: 'd', path: '/x', image: '/i.png' });
  assert.match(head, /<link rel="stylesheet" href="\/css\/menu.css" \/>[\s\S]*<\/head>/);
  assert.doesNotMatch(readingRoomHeader({ signin: false }), /menu\.css/);
});

test('roomShell and oldShell put menu.css in the head after shell.css', () => {
  const src = read('scripts/reading-room.mjs');
  assert.equal((src.match(/shell\.css" \/>\\n    <link rel="stylesheet" href="\/css\/menu\.css" \/>/g) || []).length, 2);
});

// R3-76: the Grid/List switch holds its room from the first paint, so revealing it moves neither Refine nor Sort.
test('the view switch is rendered pending, not hidden', () => {
  const src = read('scripts/gallery-subject.mjs');
  assert.match(src, /<div class="view" role="group" aria-label="View" data-pending>/);
  assert.doesNotMatch(src, /aria-label="View" hidden/);
  assert.match(read('site/css/gallery.css'), /\.view\[data-pending\] \{\n  visibility: hidden;\n\}/);
  const js = read('site/gallery.js');
  assert.match(js, /group\.removeAttribute\('data-pending'\)/);
  assert.doesNotMatch(js, /group\.hidden = false/);
});
