// The catalog's size isn't the point. No page, meta tag or script states the catalog's total book
// count (hero, footer, meta, Discover, search). Per-shelf counts and result counts stay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../site/', import.meta.url).pathname;
const gallery = process.env.STOA_GALLERY !== '0';

test('no page, meta tag or script states the total book count', { skip: !gallery }, () => {
  const n = [JSON.parse(readFileSync(join(root, 'search-index.json'), 'utf8')).count];
  assert.ok(n[0] > 999);
  const pats = n.flatMap((x) => [x.toLocaleString('en-US'), String(x)]).map((s) => new RegExp(`(?:Search|all|of|best of)\\s+${s}\\b|${s} (?:nonfiction )?books`));
  const bad = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) { if (f !== 'rec') walk(p); }
      else if (/\.(html|js)$/.test(f) && pats.some((r) => r.test(readFileSync(p, 'utf8')))) bad.push(p.replace(root, ''));
    }
  };
  walk(root);
  assert.deepEqual(bad, []);
  for (const f of ['search.js', 'gallery.js']) assert.doesNotMatch(readFileSync(join(root, f), 'utf8'), /Searching all \$\{|search all \$\{/i, f);
});
