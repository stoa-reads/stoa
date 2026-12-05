# Search API (for the app)

The app's Discover runs the same search as stoareads.com/search (WS-13). It vendors three pure modules and
the index, and draws its own UI. `stoareads-app/scripts/search-data.js --from <this checkout>` copies them.

## Files

| File | What it is |
| --- | --- |
| `site/search-core.js` | Word index, matching and ranking. Pure: no `document`, `window`, `fetch` or storage (`test/search-core.test.mjs`). |
| `site/refine.js` | Sort and filters, and their URL state. Pure. |
| `site/index-rows.js` | Reads a compact index row. Pure. |
| `site/search-index.json` | The core: `fields`, `subjects`, `count`, `chunk`, and when a ranking export exists `rank`, `basis` and `ranked`. |
| `site/search/r/<n>.json` | Row chunks, `{ rows }`, `chunk` rows each. |

`site/search.js` re-exports everything in `search-core.js` and draws the site's page. Nothing else may go in the core.

## Inputs and outputs

- Books: `booksFrom(core, rows, n * core.chunk)` for every chunk n, in order. Each book has its position `i`, `id`,
  `title`, `authors` (one string, ", " between names), `year`, `pub` ("YYYY-MM" when the month is known), `subjects`
  (ids), `path`, `pick` (1 for a Stoa pick), `why`, `pages`.
- Index: `makeIndex(books)`. The site's word shards build the same index (`shardIndex`), so either way gives
  the same results.
- Search: `search(ix, q)` returns books best first. `.exact` is a Set of positions whose title or author is exactly what
  was typed; they stay first in every sort. `closestBooks(ix, q)` gives up to 3 near misses for an empty result.
- Sort and filters: `refine(found, state, { exact, ranking, idOf: (b) => b.i })` where `state` is
  `{ q, sort: 'match' | 'new' | 'rank', subjects: [id], published: '' | 'recent' | '2000' | '1900s' | 'pre1900' | 'YYYY-YYYY' }`
  and `ranking` is `{ order: Map(position → order) }` from `core.rank`. `.before` is the count before filters.
- URL state: `readState(params, Object.keys(core.subjects), { ranked: Boolean(core.rank) })` and `writeState(params, state)`.
  Defaults are left out of the URL.

## Rules the app keeps

- Offer the Stoa ranking sort only when `core.rank` exists. Show an order only: never a number, `#` or score.
- A card's ranking slot: `Ranked on: ${core.basis[i]}` for a ranked book, `Not yet ranked` otherwise; above any list,
  `Ranked so far: ${core.ranked.ranked} of ${core.ranked.visible} books`.
- Re-vendor whenever the app's catalog (`data/CATALOG.json`) is re-vendored, from the same site commit.
