# Stoa

**A porch for your book club.** Stoa is a small, free, open source app for running a book club: schedule the next gathering, pick the next book together, keep everyone's reviews, and stay in touch between meetings. No ads, no paywalls.

A _stoa_ was the columned porch at the edge of a Greek agora where people met to trade, look at art and talk. Zeno of Citium taught under the Stoa Poikile, the Painted Porch of Athens, and his students became the Stoics. Stoa is that porch for your club.

Read the [product plan](docs/PRODUCT_PLAN.md). This folder is the app (the `stoa` Worker); the rest of [this repo](../README.md) is the stoareads.com website.

## What it does

- **Gatherings:** find a date with a [Venn](https://venn.day) poll, or set one. Members RSVP, add it to their calendar, and get a reminder the day before.
- **The Shelf:** nominate books from Open Library, pick the next one with a ranked-choice vote, and see every past read on the Painted Wall.
- **Reviews and talk:** half-star ratings and spoiler-safe reviews, plus threads on the porch, each book and each gathering, with quotes, replies, reactions and announcements.
- **Members:** join with an invite link. Sign in with an emailed link, a code, Google or GitHub, or an optional password. Profiles, organizers, and optional email updates.
- **Install it** on a phone's home screen. It's private to your club.

- App: [stoareads.app](https://stoareads.app)
- Site: [stoareads.com](https://stoareads.com)
- Scheduling powered by [Venn](https://venn.day)

## Run it locally

Stoa has no framework and no build step: plain HTML, CSS and ES modules in `public/`, and one web-standard API in `src/` that runs as a Cloudflare Worker with D1 or a Node server with SQLite.

```sh
git clone https://github.com/stoa-reads/stoa.git && cd stoa/app
npm install
npm start          # http://localhost:8787, data in ./data/stoa.db
npm run check      # lint, formatting and tests
```

Node 22.13 or later is needed. The recommendation engine, model calls, personal ranking and book data are private and fetched at build time with a read key ([docs/PRIVATE-FILES.md](docs/PRIVATE-FILES.md)); without one, the app can't build yet.

Changed `data/BOOKS.md` or `data/QUESTIONS.md`? Run `npm run check:site-data` before opening a PR, to confirm they still match stoareads.com's copies ([docs/DATA.md](docs/DATA.md)).

## Put it online

See [docs/DEPLOY.md](docs/DEPLOY.md). It covers Cloudflare (free, recommended) and your own server, plus email reminders, your own domain and backups.

## Make it yours

Stoa's name, colors, fonts, logo and labels live in [`brand/brand.json`](brand/brand.json), and an
organizer can change them for their club from Settings in the app. The whole system is written down for development in
[docs/BRAND.md](docs/BRAND.md).

## License

[Apache-2.0](../LICENSE)
