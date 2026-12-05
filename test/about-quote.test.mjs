import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDescriptions, aboutBlock } from '../scripts/books.mjs';

const row = (o) => JSON.stringify({ id: 'x', kind: 'quote', source: 'publisher', text: 'A whole sentence.', url: 'https://example.org/x', label: 'From the publisher', ...o });
const file = (lines) => { const d = mkdtempSync(join(tmpdir(), 'desc-')); const f = join(d, 'descriptions.jsonl'); writeFileSync(f, lines.join('\n') + '\n'); return f; };

test('About this book never shows a cut-off quote (Nt4-J1)', () => {
  assert.equal(readDescriptions(file([row({})])).size, 1);
  assert.throws(() => readDescriptions(file([row({ partial: true })])), /cut-off quote/);
  assert.throws(() => readDescriptions(file([row({ text: 'Starts well and then…' })])), /cut-off quote/);
  assert.throws(() => readDescriptions(file([row({ text: 'Starts well and then...' })])), /cut-off quote/);
  assert.doesNotMatch(aboutBlock({ text: 'A whole sentence.', url: 'https://example.org/x', label: 'From the publisher' }), /…/);
});

test('the shipped descriptions have no cut-off quote', () => {
  const rows = readFileSync(new URL('../data/catalog/descriptions.jsonl', import.meta.url), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  assert.deepEqual(rows.filter((r) => r.partial || /…|\.\.\./.test(r.text || '')).map((r) => r.id), []);
});

test('a longer publisher description ends with no orphan word', () => {
  const css = readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  assert.match(css, /\.bk-body \.desc p \{\s*margin: 0;\s*text-wrap: pretty;\s*\}/);
});
