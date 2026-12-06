# Private files

Some of the files this app runs are not in this repo. They live in the private `argmax-books` repo under `stoa/app/`, and the build fetches them at the commit `private.lock.json` pins (ADR-0006 step 3, in argmax-books). That covers:

- the recommendation engine (`src/rec/`)
- the prompts and model-call modules (`ai`, `jev`, `interpret`, `rerank`, `search-rerank`, `meaning`, the evals)
- personal ranking (For you, genre taste, the Ask shortlist, rankings)
- the X and YouTube tools
- the catalog data (`data/CATALOG*.json`, `data/SOCIETY.json` and the modules built from them)
- the site-built lists the app copies (`public/collections/rows/`, `home-rows.json`, `public/discover/related-topics.json`, `public/onboarding/rate-books.json`), which the public repo keeps out like the site's own copies
- the tests for all of these

`wrangler.toml`'s `[build]` command runs `scripts/fetch-private.js` before every deploy, preview upload and `wrangler dev`. CI runs it before lint and tests. It needs `ARGMAX_READ_TOKEN`, a fine-grained GitHub token with read-only Contents access to argmax-books, set as a Workers Builds build secret and as an Actions secret. Pull requests from Dependabot don't get Actions secrets, so their CI stops at this step; check those by hand. The script never prints the token, never writes it to disk and never puts it in a URL.

## Working on these files

1. With an argmax-books checkout next to your stoa checkout, run `ARGMAX_LOCAL=../../argmax-books npm run fetch-private` in `app/`. It needs no key.
2. Change the files here, and run the tests.
3. In argmax-books, run `node scripts/stoa-app-inputs.mjs --from <stoa checkout>/app`, then open the PR there.
4. Once it merges, bump `commit` in `private.lock.json` here in a small PR. That PR is what deploys.

Engine updates still come through `scripts/sync-engine.mjs` in argmax-books, run against this checkout's `src/rec`, and then reach this repo by the same steps.

## Running without argmax-books

Without the key, the build stops with "ARGMAX_READ_TOKEN is not set". A stand-in engine that keeps shelf order and never calls a model is the next step of ADR-0006.
