# Contributing to Stoa

Thanks for helping. Stoa is the code behind [stoareads.com](https://stoareads.com): plain HTML, CSS and JavaScript (ES modules, Node 22), with no framework and no runtime dependencies. Cloudflare deploys `main` to stoareads.com.

## What lives where

- **This repo** has every page, the search and Discover UI, the Worker in `worker/`, and the page build in `scripts/`.
- **Book data and ranking** (the catalog, rankings, evidence, lists, and the engine that orders books) live in a private repository. `npm run books` fetches them at the commit pinned in `private.lock.json`. We don't take pull requests that change ranking, because that work happens privately.
- **The app** (accounts, clubs, shelves) is in `app/` and runs at stoareads.app. Its engine, model calls, personal ranking and list data are fetched from the same private repository (`app/private.lock.json`, [app/docs/PRIVATE-FILES.md](app/docs/PRIVATE-FILES.md)); it has no open mode yet, so app changes from a fork are checked on a branch of this repo before merge.

## Running it

```sh
npm install
npm run books      # builds every page into site/
npm start          # the Worker and static site at http://localhost:8788
npm test
```

With no key, `npm run books` builds in **open mode**: it uses `open/`, a public sample of 60 books (titles, authors, years and Open Library covers) with stand-ins for Stoa's private build scripts. The ranking, grades, picks, descriptions and prompts are private, so in open mode the books sit in alphabetical order with no grades or "Recommended on". Everything else (layout, search, genres, shelves, the Worker) is the real code.

`npm test` then skips the tests that need the real catalog; they are listed in `test/open-skip.txt`. Pull requests from forks run CI the same way, and maintainers run the full suite with the private inputs before merging. If your change makes a skipped test fail, a maintainer will tell you on the pull request.

To run one file: `node scripts/test.mjs test/<file>.test.mjs`.

## Pull requests

- One change per PR, with a plain description of what and why.
- Every new behaviour gets a test (`node --test`, no network in tests).
- UI changes include screenshots at 375 px wide and at desktop width.
- Keep copy concise and plain. Reuse the existing components in `shared/` and `site/css/` rather than adding a new look.
- CI runs on outside contributors' PRs only after a maintainer approves each run. On a fork it runs in open mode (above), so a green check there is not enough: before merging, a maintainer pushes the PR's commits to a branch of this repo for a full run with the private inputs.

## Reporting security issues

Please don't open an issue. Email hello@stoareads.app (see [SECURITY.md](SECURITY.md)).

## License

By contributing, you agree that your contributions are licensed under the [Apache-2.0 License](LICENSE).
