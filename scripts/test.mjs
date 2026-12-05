// `npm test`: every test, or in open mode (inputs from open/, see scripts/fetch-private.mjs) every test that can run on
// the public sample. The ones that need the private inputs are listed in test/open-skip.txt.
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isOpen } from './open-mode.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

// Arguments: test files (default: all of test/), and any --flag for node's test runner (such as --test-reporter=dot).
const args = process.argv.slice(2);
const given = args.filter((a) => !a.startsWith('--'));
let files = given.length ? given : readdirSync(join(ROOT, 'test')).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `test/${f}`);
const flags = ['--max-old-space-size=6144', '--test', '--test-concurrency=1', ...args.filter((a) => a.startsWith('--'))];
const base = flags.length;
if (isOpen()) {
  const lines = readFileSync(join(ROOT, 'test/open-skip.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
  const skipFiles = new Set(lines.filter((l) => /^test\/[^ ]+\.test\.mjs$/.test(l)));
  files = files.filter((f) => !skipFiles.has(f));
  for (const name of lines.filter((l) => !skipFiles.has(l))) flags.push(`--test-skip-pattern=^${escape(name)}$`);
  console.log(`open mode: skipping ${skipFiles.size} files and ${flags.length - base} tests that need the private inputs (test/open-skip.txt)`);
}
const r = spawnSync(process.execPath, [...flags, ...files], { cwd: ROOT, stdio: 'inherit' });
process.exit(r.status ?? 1);
