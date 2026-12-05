import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { richProof } from '../scripts/books.mjs';

// Genre why lines (UX audit B5) and Juno's ruling on #733: a BOOKS.md line over the proof, else one fuller proof line.
test('the fuller proof line names the card’s lead, counts the rest, and fits 110 characters', () => {
  const why = 'Recommended by product leader Ken Norton (Bring the Donuts).';
  assert.equal(richProof('Recommended by Ken Norton', why, ['Ken Norton']), 'Recommended by product leader Ken Norton (Bring the Donuts)');
  assert.equal(richProof('Recommended by Ken Norton and Lenny Rachitsky', why, ['Ken Norton', 'Lenny Rachitsky']), 'Recommended by product leader Ken Norton (Bring the Donuts) and 1 more');
  assert.equal(richProof('Recommended by Ken Norton and 2 more', why, ['Ken Norton', 'Julie Zhuo', 'Marty Cagan']), 'Recommended by product leader Ken Norton (Bring the Donuts) and 2 more');
});

test('the short line stays: another lead, too long, a method note, a prize, no names', () => {
  const why = 'Recommended by product leader Ken Norton (Bring the Donuts).';
  assert.equal(richProof('Recommended by Lenny Rachitsky and 1 more', why, ['Lenny Rachitsky', 'Ken Norton']), '', 'the lead-flag order wins');
  assert.equal(richProof('Recommended by Ken Norton', `Recommended by ${'x'.repeat(100)} Ken Norton (Bring the Donuts).`, ['Ken Norton']), '');
  assert.equal(richProof('Recommended by Ken Norton', 'Ranked on its description alone, until we count a prize or an expert pick for it.', ['Ken Norton']), '');
  assert.equal(richProof('Finalist for the Baillie Gifford Prize, 2022', 'Finalist for the Baillie Gifford Prize, 2022.', []), '');
  assert.equal(richProof('', why, ['Ken Norton']), '');
  assert.equal(richProof('Recommended by Ken Norton and Lenny Rachitsky', 'Recommended by Ken Norton and Lenny Rachitsky (Lenny’s Podcast).', ['Ken Norton', 'Lenny Rachitsky']), '', 'never two names twice');
});

test('a row shows the BOOKS.md line over its proof, else the fuller proof line in the proof slot: one line, never two', () => {
  const src = readFileSync(new URL('../scripts/gallery-subject.mjs', import.meta.url), 'utf8');
  assert.match(src, /\$\{r\.why \? `<p class="why">\$\{esc\(r\.why\)\}<\/p>\$\{r\.rank \|\| ''\}` : \(r\.rank && r\.rich\) \|\| r\.rank \|\| ''\}/, 'a row without a proof line never gains one');
  const books = readFileSync(new URL('../scripts/books.mjs', import.meta.url), 'utf8');
  assert.match(books, /rank: '', rich: '', proof: ''/, 'the search-only "More in" rows carry no proof (Vera on #733)');
  const css = readFileSync(new URL('../site/css/shell.css', import.meta.url), 'utf8');
  assert.match(css, /\.gx \.row \.why\{margin:4px 0 0;font-size:15px;line-height:22px;color:var\(--ink\);text-wrap:pretty\}/);
});

test('Vera on #733: a source that is the person’s own name is dropped; a line naming several people keeps the short line', () => {
  assert.equal(richProof('Recommended by Ryan Holiday and 2 more', 'Recommended by Ryan Holiday (Ryan Holiday).', ['Ryan Holiday', 'Austin Kleon', 'Derek Sivers']), 'Recommended by Ryan Holiday and 2 more');
  assert.equal(richProof('Recommended by Derek Sivers', 'Recommended by entrepreneur Derek Sivers (Derek Sivers).', ['Derek Sivers']), 'Recommended by entrepreneur Derek Sivers');
  assert.equal(richProof('Recommended by David Lawee and 1 more', 'Recommended by David Lawee and Tineka Smith and Alex Court (20VC).', ['David Lawee', 'Alex Court']), '');
});
