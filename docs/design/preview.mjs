// Writes a copy of site/ with the Gallery pages built in (STOA_GALLERY on), for local checks and
// screenshots only: node docs/design/preview.mjs <dir>. The committed site/ is never touched.
import { cpSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../../scripts/books.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const out = process.argv[2];
if (!out) throw new Error('usage: node docs/design/preview.mjs <dir>');
rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'site'), out, { recursive: true });
const { files } = build(undefined, undefined, undefined, { gallery: true });
let n = 0;
for (const [path, body] of Object.entries(files)) {
  const full = join(out, path.replace(/^site\//, ''));
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, body);
  n++;
}
console.log(`wrote ${n} files to ${out}`);
