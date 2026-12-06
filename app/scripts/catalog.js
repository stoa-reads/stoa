// Turns data/CATALOG.json, stoareads.com's list of every book with a public page, into src/catalog-data.js,
// so "Save to your list" on any book page can put that book on a reader's list (web sprint G1). The app
// only ever takes a catalog book's title, authors and year from this file, never from a link (DR-3).
//
//   node scripts/catalog.js          writes src/catalog-data.js
//   node scripts/catalog.js --check  exits 1 if it's out of date (the tests check this too)
//
// data/CATALOG.json is copied from the site build (site/app-books.json); don't edit it by hand.
// Shape: { v: 1, built: "YYYY-MM-DD", count, rows: [[id, title, [authors], year | null], ...] }, sorted by id.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** The rows, checked: a bad file fails the build instead of reaching a reader's list. */
export function parseCatalog(text) {
  const data = JSON.parse(text);
  if (data?.v !== 1 || !Array.isArray(data.rows)) throw new Error('CATALOG.json: expected { v: 1, rows: [...] }');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.built || '')) throw new Error('CATALOG.json: built must be a date');
  if (data.count !== data.rows.length) throw new Error(`CATALOG.json: count ${data.count} but ${data.rows.length} rows`);
  let last = '';
  for (const r of data.rows) {
    const [id, title, authors, year] = r;
    const where = `CATALOG.json row ${JSON.stringify(id)}`;
    if (r.length !== 4 || typeof id !== 'string' || !ID.test(id)) throw new Error(`${where}: bad id or shape`);
    if (id <= last) throw new Error(`${where}: ids must be unique and sorted`);
    last = id;
    if (typeof title !== 'string' || !title.trim() || title.length > 300) throw new Error(`${where}: bad title`);
    if (!Array.isArray(authors) || authors.some((a) => typeof a !== 'string' || !a.trim() || a.length > 120))
      throw new Error(`${where}: bad authors`);
    if (year !== null && !(Number.isInteger(year) && year > -3000 && year < 2100)) throw new Error(`${where}: bad year`);
  }
  return data;
}

export function build(data) {
  return `// Built by scripts/catalog.js from data/CATALOG.json (stoareads.com's public books). Don't edit.
export const CATALOG_BUILT = ${JSON.stringify(data.built)};
/** [id, title, [authors], year | null], sorted by id. */
export const CATALOG_ROWS = ${JSON.stringify(data.rows)};
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = new URL('src/catalog-data.js', root);
  // Re-vendor from the site's published file (stoareads-website site/app-books.json, or a download of
  // stoareads.com/app-books.json): `node scripts/catalog.js --from <path>`. It is checked before it is kept.
  const from = process.argv.indexOf('--from');
  if (from > 0) {
    const text = readFileSync(process.argv[from + 1], 'utf8');
    const data = parseCatalog(text);
    writeFileSync(new URL('data/CATALOG.json', root), JSON.stringify(data));
    console.log(`data/CATALOG.json: ${data.count} books, built ${data.built}`);
  }
  const next = build(parseCatalog(readFileSync(new URL('data/CATALOG.json', root), 'utf8')));
  if (process.argv.includes('--check')) {
    let now = '';
    try {
      now = readFileSync(out, 'utf8');
    } catch {}
    if (now !== next) {
      console.error('src/catalog-data.js is out of date: run `node scripts/catalog.js`');
      process.exit(1);
    }
  } else writeFileSync(out, next);
}
