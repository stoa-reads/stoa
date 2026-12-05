# Contributing to Stoa

Thanks for helping. Stoa is the code behind [stoareads.com](https://stoareads.com): plain HTML, CSS and JavaScript (ES modules, Node 22), with no framework and no runtime dependencies. Cloudflare deploys `main` to stoareads.com.

## What lives where

- **This repo** has every page, the search and Discover UI, the Worker in `worker/`, and the page build in `scripts/`.
- **Book data and ranking** (the catalog, rankings, evidence, lists, and the engine that orders books) live in a private repository. `npm run books` fetches them at the commit pinned in `private.lock.json`. We don't take pull requests that change ranking, because that work happens privately.
- **The app** (accounts, clubs, shelves) runs at stoareads.app and is joining this repo.

## Running it

```sh
npm install
npm start          # the Worker and static site at http://localhost:8788
```

Building the book pages (`npm run books`) and the full test suite currently need the private inputs. A small open sample catalog and a stand-in engine are on the way, so anyone can run everything with no keys. Until then, run the tests for the files you touch:

```sh
node --test test/<the area you changed>.test.mjs
```

## Pull requests

- One change per PR, with a plain description of what and why.
- Every new behaviour gets a test (`node --test`, no network in tests).
- UI changes include screenshots at 375 px wide and at desktop width.
- Keep copy concise and plain. Reuse the existing components in `shared/` and `site/css/` rather than adding a new look.
- CI runs for outside contributors after a maintainer approves the first run. Jobs that need the private inputs can't run on forks yet; a maintainer checks those before merging.

## Reporting security issues

Please don't open an issue. Email hello@stoareads.app (see [SECURITY.md](SECURITY.md)).

## License

By contributing, you agree that your contributions are licensed under the [Apache-2.0 License](LICENSE).
