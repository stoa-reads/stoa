# Stoa

The code behind [stoareads.com](https://stoareads.com): what Stoa is, the book pages, search, Discover, Browse, My Shelf and the **Start a club** form. Clubs and accounts run in the `stoa` app Worker at stoareads.app, which will join this repo as `apps/app`; until then its code is private.

Licensed under [Apache-2.0](LICENSE).

## Private inputs

Stoa's catalog, rankings, evidence and lists, and the code that makes them, are not in this repo. `npm run books` fetches them from a private repository at the commit pinned in `private.lock.json`, using a read-only `ARGMAX_READ_TOKEN`. Without that token the build uses **open mode**: a public 60-book sample and stand-ins in `open/`, so anyone can build, run and test the whole site (see [CONTRIBUTING.md](CONTRIBUTING.md)). Ranking changes happen privately, so we don't take pull requests that change ranking.

How to help: [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: [SECURITY.md](SECURITY.md).

Plain HTML and CSS in `site/`. Cloudflare serves it as static assets (`wrangler.toml`), and `npm run books` generates the book, list and genre pages into `site/` at deploy time; generated pages are git-ignored.

| Page         | File                                     |
| ------------ | ---------------------------------------- |
| Home         | `pages/home.html`, `site/site.js`        |
| Find a good book | `site/books/` (generated, see below) |
| Start a club | `pages/start.html`, `site/start.js`      |
| Open source  | `pages/open-source.html`                 |
| Changelog    | `pages/changelog.html`                   |
| Privacy      | `pages/privacy.html`                     |
| Terms        | `pages/terms.html`                       |
| Not found    | `pages/404.html`                         |
## How signing up works

1. The form in `site/start/index.html` posts `{ name, email, password? }` to `https://stoareads.app/api/accounts`. The app address is the `stoa-app` meta tag on each page.
2. stoareads.app (with `SITE_URL = "https://stoareads.com"`) only accepts that request from this site's origin. It makes an account with no club yet and answers with a one-time sign-in link.
3. The page sends the new person to that link, which signs them in on stoareads.app. Starting a club, or joining one with an invite link, happens there.
4. **Continue with Google** is a plain link to the app's Google sign-in (`/api/auth/google/start?intent=signup`), which makes the account itself.

`site/_headers` sets the security headers. Its `connect-src` must include the app's address.

## Books

`/books` and one page per topic (`/books/stoics`, `/books/history`, ...) list hand-picked books with no sign-in. They're static pages built from `data/BOOKS.md`, the one checked list of books (a copy of the PM's list), along with `/books.json` for the app. Don't edit the pages or the JSON by hand: change `data/BOOKS.md`, then run `npm run books`. The tests fail if the pages are out of date.

## Run it locally

```sh
npm install
npm start   # http://localhost:8788
```

To try the form against a local app, run stoareads-app with `SITE_URL=http://localhost:8788 APP_URL=http://localhost:8799 PORT=8799 npm start`, and point the `stoa-app` meta tag and `_headers` at `http://localhost:8799`.

Every page carries the same header and footer, so a change to either means editing each page.

The brand follows `brand/brand.json` in stoareads-app: Egyptian blue on cool white, Literata for display and reading, Inter for the interface. The logo is a lintel over three book spines, the last one leaning. Its source files are in `brand/` (mark, app icon and the mark with the Stoa wordmark, drawn as outlines from Literata). They are for this repo and the app only; `brand/` is not served. Fonts are under the SIL Open Font License (`site/fonts/OFL-*.txt`).

The pictures of the app in `site/img/app/` are real screenshots of a demo club. Retake them when the app's look changes.

Add an entry to `site/changelog/index.html` when something people can see ships.
