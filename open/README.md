# open/: what a build uses with no key

Stoa's catalog, ranking, evidence and the scripts that make them live in a private repository (`private.lock.json`).
Without the read-only key, `npm run books` copies this folder into the same places instead (`scripts/fetch-private.mjs`):

- `data/`: 60 books, a few from each genre, with title, author, year and Open Library cover. In alphabetical order,
  because the ranking is private. Curation files carry their column row only, except the display fixes (tile titles,
  word breaks, surnames, cover picks) for these 60 books, so their pages lay out as they do live.
- `scripts/`: stand-ins with the same exports as the private build scripts. They show no grades, why lines, picks,
  similar books or prompts.
- `site/rec/meaning.js`: re-exports the public browser bundle in `site/rec-web/`.

Never used in production: Cloudflare's build fails without the key, and `npm run deploy` (scripts/assert-not-open.mjs)
refuses to deploy a build made from this sample.
