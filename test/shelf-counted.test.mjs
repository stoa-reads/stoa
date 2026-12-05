// Every intake, re-rank, date fix or ranking change also refreshes all lists and genre pages.
// A ranked book with a counted recommendation that is still search-only never reaches a genre page or a list, so
// after a re-export it must either go on its shelves (data/catalog/shelf-promotions.tsv) or carry a written
// search-only reason (data/catalog/subject-fixes.tsv, shelf=false). This test fails until one of the two is done.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
// A reason that only says "search-only until it has counted evidence" has expired once the evidence counts.
const PENDING = /until (it has )?counted evidence|until it ranks/i;
const read = (p) => readFileSync(new URL(p, root), 'utf8');

test('every ranked book with a counted recommendation is on shelves or has a search-only reason', () => {
  const ranked = JSON.parse(read('data/rank/ranking.json')).works;
  const reasons = new Set(
    read('data/catalog/subject-fixes.tsv')
      .split('\n')
      .filter((l) => l && !l.startsWith('#') && !l.startsWith('id\t'))
      .map((l) => l.split('\t'))
      .filter((c) => c[3] === 'false' && (c[4] || '').trim() && !PENDING.test(c[4]))
      .map((c) => c[0]),
  );
  const stuck = [];
  for (const line of read('data/catalog/works.jsonl').split('\n')) {
    if (!line) continue;
    const w = JSON.parse(line);
    if (w.hidden || w.duplicate_of || w.shelf !== false) continue;
    const r = ranked[w.id];
    if (!r?.basis?.some((b) => b.kind === 'recommendation')) continue;
    if (!reasons.has(w.id)) stuck.push(w.id);
  }
  assert.deepEqual(stuck.slice(0, 20), [], `${stuck.length} ranked, recommended books are search-only with no reason: add them to shelf-promotions.tsv (screened) or give a shelf=false reason in subject-fixes.tsv`);
});
