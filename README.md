<p align="center">
  <img src="brand/stoa-mark.svg" width="72" height="72" alt="Stoa">
</p>

<h1 align="center">Stoa</h1>

<p align="center">
  <strong>The best nonfiction, ranked in the open.</strong><br>
  The code behind <a href="https://stoareads.com">stoareads.com</a>. Where great minds meet.
</p>

<p align="center">
  <a href="https://stoareads.com">Live site</a> ·
  <a href="#run-it-in-a-minute">Run it</a> ·
  <a href="#how-it-fits-together">How it works</a> ·
  <a href="CONTRIBUTING.md">Contribute</a> ·
  <a href="https://github.com/stoa-reads/stoa-sdk">SDK</a>
</p>

<p align="center">
  <img src="docs/img/readme-home.png" alt="The stoareads.com home page: The best nonfiction, ranked in the open." width="100%">
</p>

Most book lists are somebody's opinion. Stoa is a ranking of the nonfiction that founders, operators, investors and scientists actually recommend, and every pick comes with a receipt: who said it, and where. A book only reaches Stoa's best on evidence we can link to, a juried prize or a named person who knows the field. Our own opinion never counts as evidence.

This repo is the whole of stoareads.com: the book pages, search, Discover, Browse, the People pages, My Shelf and the Worker that serves them. It is open source under Apache-2.0, and `main` deploys straight to production.

## What's interesting in here

- **Every pick is traced to a source.** [People pages](https://stoareads.com/people) list each person's recommendations with a link to where they made them. Lists like [What founders recommend](https://stoareads.com/best/founders-recommend) are built from the same evidence.
- **No framework.** Plain HTML, CSS and ES modules on Node 22. The only dependency is Wrangler, for development. One Cloudflare Worker serves static assets and a handful of routes.
- **Thousands of pages, built at deploy.** `npm run books` turns the catalog into a page for every book, genre and list, plus the search index, in one pass. Generated pages are git-ignored; the tests fail if the tracked sources drift from what the build produces.
- **A clean line between open and private.** The product is here. The catalog, the ranking and the evidence live in a private repository, fetched at a pinned commit. Without the key you get **open mode**: a 60-book public sample, so you can build, run and test the real site in a couple of minutes.
- **Mobile-first.** Every UI change ships with screenshots at 375 px and at desktop width.

<p align="center">
  <img src="docs/img/readme-founders.png" alt="What founders recommend: a ranked list where each book names the founders who recommended it." width="100%">
</p>

## Run it in a minute

You need Node 22. No account and no key.

```sh
git clone https://github.com/stoa-reads/stoa.git
cd stoa
npm install
npm run books   # open mode: builds the site from a 60-book public sample
npm start       # http://localhost:8788
npm test
```

In open mode the books sit in alphabetical order with no grades, why lines or "Recommended on", because the ranking is private. Everything else (layout, search, genres, shelves, the Worker) is the real code. [CONTRIBUTING.md](CONTRIBUTING.md) has the details.

## How it fits together

```mermaid
flowchart LR
  P["Private repo<br/>catalog, ranking, evidence"] -- "pinned commit<br/>(read-only key)" --> B
  O["open/<br/>60-book sample"] -- "no key" --> B
  B["npm run books"] --> S["site/<br/>static pages + search index"]
  S --> W["Cloudflare Worker<br/>worker/site.js"]
  W --> C["stoareads.com"]
  W -. "accounts, clubs, shelves" .-> A["stoareads.app"]
```

| Path | What it holds |
| --- | --- |
| `site/` | The static site: CSS, browser scripts, fonts, images. Generated pages land here at build time. |
| `pages/` | Hand-written page templates (home, guide, open source, changelog, privacy, terms, 404). |
| `shared/` | Components shared with the app: header, Discover rails, search sheet, shelves, onboarding. |
| `worker/` | The Worker: routing, invites, Content-Security-Policy, and the handoff to the app. |
| `scripts/` | The page build (`books.mjs` and friends), the private-input fetch and the test runner. |
| `open/` | The public sample and stand-ins that open mode builds from. |
| `test/` | `node --test` suites, no network. |
| `brand/` | The Stoa mark and wordmark sources. |
| `docs/` | Deploy guide and design notes. |

Accounts, clubs and shelves run in the `stoa` app Worker at stoareads.app, which is joining this repo as `apps/app`.

## Build on Stoa

[**stoa-sdk**](https://github.com/stoa-reads/stoa-sdk) has the developer API, a typed JavaScript client and drop-in web components that put your shelf or your reading goal on your own site. [Developer docs](https://stoa-reads.github.io/stoa-sdk/).

## Working on the site

### Private inputs

Stoa's catalog, rankings, evidence and lists, and the code that makes them, are not in this repo. `npm run books` fetches them from a private repository at the commit pinned in `private.lock.json`, using a read-only `ARGMAX_READ_TOKEN`. Without that token the build uses open mode (`open/`). Ranking changes happen privately, so we don't take pull requests that change ranking.

### Books

The book, list and genre pages are generated from `data/BOOKS.md` and the private inputs, along with `/books.json` for the app. Don't edit generated pages or the JSON by hand: change the source, then run `npm run books`.

### How signing up works

1. The form in `site/start/index.html` posts `{ name, email, password? }` to `https://stoareads.app/api/accounts`. The app address is the `stoa-app` meta tag on each page.
2. stoareads.app (with `SITE_URL = "https://stoareads.com"`) only accepts that request from this site's origin. It makes an account with no club yet and answers with a one-time sign-in link.
3. The page sends the new person to that link, which signs them in on stoareads.app. Starting a club, or joining one with an invite link, happens there.
4. **Continue with Google** is a plain link to the app's Google sign-in (`/api/auth/google/start?intent=signup`), which makes the account itself.

`site/_headers` sets the security headers. Its `connect-src` must include the app's address. To try the form against a local app, run the app with `SITE_URL=http://localhost:8788 APP_URL=http://localhost:8799 PORT=8799 npm start`, and point the `stoa-app` meta tag and `_headers` at `http://localhost:8799`.

### Look and feel

Egyptian blue on cool white, Literata for display and reading, Inter for the interface. The logo is a lintel over three book spines, the last one leaning. Its sources are in `brand/` (not served). Fonts are under the SIL Open Font License (`site/fonts/OFL-*.txt`). The pictures of the app in `site/img/app/` are real screenshots of a demo club; retake them when the app's look changes.

Add an entry to the changelog when something people can see ships.

### Deploying

Cloudflare Workers Builds deploys `main` to stoareads.com. See [docs/DEPLOY.md](docs/DEPLOY.md).

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Please report security issues privately, as [SECURITY.md](SECURITY.md) describes.

## License

[Apache-2.0](LICENSE). Named after the painted porch in ancient Athens where Zeno taught.
