// Every stylesheet closes each block it opens (Vera B, #592): an unclosed @media once left about ten desktop rules
// applying only under 600 px.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const files = [
  ...readdirSync('site/css').filter((f) => f.endsWith('.css')).map((f) => join('site/css', f)),
  ...readdirSync('shared').flatMap((d) => {
    try {
      return readdirSync(join('shared', d)).filter((f) => f.endsWith('.css')).map((f) => join('shared', d, f));
    } catch {
      return [];
    }
  }),
];

test('every stylesheet has balanced braces', () => {
  assert.ok(files.length > 3);
  for (const f of files) {
    const s = readFileSync(f, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '');
    let depth = 0;
    for (const c of s) {
      if (c === '{') depth++;
      else if (c === '}') depth--;
      assert.ok(depth >= 0, `${f}: a } closes nothing`);
    }
    assert.equal(depth, 0, `${f}: ${depth} block(s) never closed`);
  }
});
