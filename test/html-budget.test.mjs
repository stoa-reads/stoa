// Every HTML page the site serves stays within the 100 KiB page budget (Forge, Nov 23; Juno flagged Home
// and /best/business/ at about 96 KB). site/ is committed build output (build-diff keeps it equal to a fresh
// build), so this checks every page, not only the kinds page-size.test.mjs builds and checks itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const LIMIT = 100 * 1024;

function* htmlFiles(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* htmlFiles(p);
    else if (e.name.endsWith('.html')) yield p;
  }
}

test('every committed site/ HTML page is within 100 KiB', () => {
  const over = [];
  for (const f of htmlFiles('site')) {
    const size = statSync(f).size;
    if (size > LIMIT) over.push(`${f} ${size}`);
  }
  assert.deepEqual(over, [], `pages over ${LIMIT} bytes:\n${over.join('\n')}`);
});
