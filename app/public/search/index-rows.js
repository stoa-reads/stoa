// Reading a row of the search index (v3, scripts/index.mjs: the core's picks and search/r/ chunks). Shared by search.js and start.js, with
// no side effects, so any page can import it.
const FOLD_STOP = new Set(['the', 'a', 'an']);
const fold = (s = '') =>
  String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The id a catalog work gets from its title and first author (Ledger's slug rule, ingest/lib/normalize.mjs).
 * The index leaves an id out when it equals this, and scripts/index.mjs checks every one it leaves out.
 */
export function slugOf(title = '', authors = '') {
  const w = fold(String(title).split(/\s*[:;]\s+/)[0]).split(' ').filter(Boolean);
  if (w.length > 1 && FOLD_STOP.has(w[0])) w.shift();
  const first = String(authors).split(', ')[0];
  const who = fold(first).split(' ').filter((x) => !/^(jr|sr|ii|iii|iv)$/.test(x)).at(-1) || '';
  return [w.slice(0, 8).join('-'), who].filter(Boolean).join('-').slice(0, 80).replace(/-+$/, '') || 'untitled';
}

// Index v2 rows are compact (Forge, Mason; batch 1): trailing empty fields are cut, and id and path are
// "" when they can be worked out. These are the values a cut field stands for.
const EMPTY = { subjects: [], alt: [], tags: [], pick: 0, pages: 0 };

/** A row as { field: value }, with every cut field and every left-out id and path filled back in. */
export function decodeRow(fields, row) {
  const b = Object.fromEntries(fields.map((k, i) => [k, row[i] ?? (k in EMPTY ? EMPTY[k] : '')]));
  if (!b.id) b.id = slugOf(b.title, b.authors);
  if (!b.path) b.path = `/book/${b.id}`;
  return b;
}
