// ISBN-13 -> catalog id for stoareads.com's public books, so an import from Goodreads or The StoryGraph can find
// Stoa's own record for a book whatever its title says (personal sweep F2; matching rule by Rhea, 22:43 UTC Nov 14).
//
//   node scripts/catalog-isbn.js --from <stoareads-website data/catalog/works.jsonl>   writes data/CATALOG-ISBN.json
//   node scripts/catalog-isbn.js                                                       writes src/catalog-isbn.js
//   node scripts/catalog-isbn.js --check                                                exits 1 if it's out of date
//
// Every isbn13 in a work's ids list counts (not the site's search cap of 5). Only works the app's catalog lists as
// public (data/CATALOG.json) and not marked hidden are kept, and an ISBN two works both claim is dropped.
// Shape: { v: 1, built: "YYYY-MM-DD", count, isbns: [[isbn13, id], ...] } sorted by ISBN.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const ISBN13 = /^97[89]\d{10}$/;

/** The map from the site's works.jsonl, limited to the given public ids. */
export function isbnMap(worksText, publicIds, built) {
  const owner = new Map();
  const shared = new Set();
  for (const line of worksText.split('\n')) {
    if (!line.trim()) continue;
    const w = JSON.parse(line);
    if (w.hidden || !publicIds.has(w.id)) continue;
    for (const n of new Set(w.ids?.isbn13 || [])) {
      if (!ISBN13.test(n)) continue;
      if (owner.has(n) && owner.get(n) !== w.id) shared.add(n);
      else owner.set(n, w.id);
    }
  }
  const isbns = [...owner].filter(([n]) => !shared.has(n)).sort(([a], [b]) => (a < b ? -1 : 1));
  return { v: 1, built, count: isbns.length, isbns };
}

export function parseIsbns(text) {
  const data = JSON.parse(text);
  if (data?.v !== 1 || !Array.isArray(data.isbns) || data.count !== data.isbns.length)
    throw new Error('CATALOG-ISBN.json: expected { v: 1, count, isbns: [[isbn13, id], ...] }');
  for (const r of data.isbns)
    if (r.length !== 2 || !ISBN13.test(r[0]) || typeof r[1] !== 'string') throw new Error(`CATALOG-ISBN.json: bad row ${r}`);
  return data;
}

/**
 * The Worker's copy, kept small: one line per book, "<row in CATALOG_ROWS> <isbn13> <isbn13> ...", so the ids aren't
 * repeated. Rows follow data/CATALOG.json, which src/catalog-data.js is built from too.
 */
export function build(data, catalogRows) {
  const row = new Map(catalogRows.map((r, i) => [r[0], i]));
  const by = new Map();
  for (const [n, id] of data.isbns) {
    if (!row.has(id)) throw new Error(`CATALOG-ISBN.json: ${id} isn't in data/CATALOG.json`);
    const i = row.get(id);
    by.set(i, [...(by.get(i) || []), n]);
  }
  const lines = [...by].sort(([a], [b]) => a - b).map(([i, ns]) => [i, ...ns].join(' '));
  return `// Built by scripts/catalog-isbn.js from data/CATALOG-ISBN.json. Don't edit.
/** One line per book: its row in CATALOG_ROWS (src/catalog-data.js), then its ISBN-13s. */
export const CATALOG_ISBNS = ${JSON.stringify(lines.join('\n'))};
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const from = process.argv.indexOf('--from');
  if (from > 0) {
    const catalog = JSON.parse(readFileSync(new URL('data/CATALOG.json', root), 'utf8'));
    const data = isbnMap(readFileSync(process.argv[from + 1], 'utf8'), new Set(catalog.rows.map((r) => r[0])), catalog.built);
    writeFileSync(new URL('data/CATALOG-ISBN.json', root), JSON.stringify(data));
    console.log(`data/CATALOG-ISBN.json: ${data.count} ISBNs`);
  }
  const out = new URL('src/catalog-isbn.js', root);
  const catalog = JSON.parse(readFileSync(new URL('data/CATALOG.json', root), 'utf8'));
  const next = build(parseIsbns(readFileSync(new URL('data/CATALOG-ISBN.json', root), 'utf8')), catalog.rows);
  if (process.argv.includes('--check')) {
    let now = '';
    try {
      now = readFileSync(out, 'utf8');
    } catch {}
    if (now !== next) {
      console.error('src/catalog-isbn.js is out of date: run `node scripts/catalog-isbn.js`');
      process.exit(1);
    }
  } else writeFileSync(out, next);
}
