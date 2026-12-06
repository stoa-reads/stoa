// Discover's search (WS-13): the site's search core, sort and filters, and its index, vendored from
// stoareads-website so the app searches the same books the same way. The app copies no site UI.
//
//   node scripts/search-data.js --from <stoareads-website checkout>   copies and rebuilds public/search/
//   node scripts/search-data.js --check                                exits 1 if books.json is malformed
//
// What it copies (site SEARCH-API.md): site/search-core.js, site/refine.js, site/index-rows.js and
// site/search-order.js, unchanged (it imports './rec-web/search-rank.js'), and site/search-index.json plus every
// site/search/r/<n>.json chunk, as one file:
//   public/search/books.json = { core: <search-index.json>, chunks: [<rows of r/0.json>, <rows of r/1.json>, ...] }
// and, for meaning search (src/meaning.js), site/search/meaning-text.json as is: the text each row is embedded
// from (the engine's bookText(), written by the site build): { h: <the index hash>, model, texts: [one per row] }.
// Re-run it whenever data/CATALOG.json is re-vendored, from the same site commit.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../public/search/', import.meta.url));
export const MODULES = ['search-core.js', 'refine.js', 'index-rows.js', 'search-order.js'];
// The engine files the browser reads live in public/search/rec-web/, written by argmax-books scripts/web-bundle.mjs
// from the same commit as src/rec/SYNC.json (ADR-0006): search-rank.js byte for byte, and a config.js holding only the
// constants the browser modules read, so no weights reach a browser. This script copies no engine file.
//   node ../argmax-books/scripts/web-bundle.mjs --ref <src/rec/SYNC.json commit> --target . --dir public/search/rec-web
// test/search-order.test.js fails when public/search/rec-web/ drifts from src/rec/.

/** The bundle, checked: a bad file fails the build instead of reaching Discover. */
export function parseBundle(text) {
  const data = JSON.parse(text);
  const core = data?.core;
  if (!core || core.v !== 3 || !Array.isArray(core.fields) || typeof core.subjects !== 'object')
    throw new Error('books.json: expected { core: index v3, chunks }');
  if (!Array.isArray(data.chunks) || data.chunks.length !== Math.ceil(core.count / core.chunk))
    throw new Error('books.json: wrong number of chunks');
  const rows = data.chunks.reduce((n, c) => n + c.length, 0);
  if (rows !== core.count) throw new Error(`books.json: core says ${core.count} books but chunks hold ${rows}`);
  return data;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const from = process.argv.indexOf('--from');
  if (from > 0) {
    const site = join(process.argv[from + 1], 'site');
    mkdirSync(out, { recursive: true });
    for (const f of MODULES) copyFileSync(join(site, f), join(out, f));
    const core = JSON.parse(readFileSync(join(site, 'search-index.json'), 'utf8'));
    const n = Math.ceil(core.count / core.chunk);
    const chunks = Array.from(
      { length: n },
      (_, c) => JSON.parse(readFileSync(join(site, 'search', 'r', `${c}.json`), 'utf8')).rows,
    );
    const text = JSON.stringify({ core, chunks });
    parseBundle(text);
    writeFileSync(join(out, 'books.json'), text);
    // Meaning search's book texts (src/meaning.js), built by the site with the engine's bookText(); copied as is.
    const mt = join(site, 'search', 'meaning-text.json');
    if (existsSync(mt)) {
      copyFileSync(mt, join(out, 'meaning-text.json'));
      console.log('public/search/meaning-text.json: copied');
    }
    console.log(`public/search/books.json: ${core.count} books, built ${core.built}; copied ${MODULES.join(', ')}`);
  } else {
    parseBundle(readFileSync(join(out, 'books.json'), 'utf8'));
    console.log('public/search/books.json: ok');
  }
}
