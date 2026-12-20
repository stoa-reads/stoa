// The public repo names no person behind StoaReads (the owner, Dec 20 2026): code comments say "the owner", NOTICE and
// the legal pages say StoaReads. The name is built from character codes so this file doesn't carry it either.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const first = String.fromCharCode(83, 101, 112, 104);
const NAME = new RegExp(`\\b${first}\\b|${first}mard|${first}-mard|${first} Mard`, 'i');
// Generated from argmax-books byte for byte (scripts/web-bundle.mjs); cleaned there with the next engine sync.
const LATER = /^(site|app\/public\/search)\/rec-web\//;
const TEXT = /\.(m?js|json|css|html|md|txt|toml|yml|tsv|svg)$|(^|\/)(NOTICE|LICENSE)$/;

test('no tracked text file names the owner', () => {
  const files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => TEXT.test(f) && !LATER.test(f));
  const hits = [];
  for (const f of files) {
    let body;
    try {
      body = readFileSync(`${root}${f}`, 'utf8');
    } catch {
      continue;
    }
    body.split('\n').forEach((line, i) => {
      if (NAME.test(line) && !/joseph/i.test(line)) hits.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(hits, []);
});
