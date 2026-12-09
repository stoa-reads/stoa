# Stoa developer API and SDK

Status: design plus first slice (keys and a read-only v1), shipped dark behind `DEV_API=on`. Requested 29 Nov 2026: "an SDK repo for users to customize and embed Stoa pieces programmatically. It would require an API key
that they get when they sign up."

## Goals

- A member can put Stoa pieces on their own site or tools: their shelf, their reading goal, a book card.
- Programmatic access with a personal key, made in Settings, that can be revoked at any time.
- A small JS/TS SDK and embeddable widgets in their own MIT repo, separate from the app, the site and argmax-books.

## Non-goals (v1)

- Writes. v1 is read-only. Adding books or changing a goal through a key comes later, with its own review.
- Clubs. Club data belongs to several people, so it stays out until there is a consent design for it.
- Anything from the ranking engine: scores, signals, evidence, weights. Those stay in argmax-books.
- Other members' data, in any form.

## What a member gets

1. **Keys in Settings.** "Developer keys" in Settings makes a key with a name and scopes. The secret
   (`stoa_sk_` + 32 characters, about 187 bits) is shown once. Stoa keeps only its SHA-256 hash and the first 12
   characters, so Settings can tell keys apart. Up to 5 live keys. Revoking is immediate.
   Making a key needs a sign-in in the last 10 minutes (the same rule as deleting an account), because a key
   outlives the session that made it.
   We do **not** issue a key automatically at sign-up: a secret nobody asked for is a secret nobody guards.
   Sign-up can point to Settings instead ("Build with Stoa").
2. **Scopes.** `catalog:read` (public books), `shelf:read` (your books), `goal:read` (your goal). All three by default.
3. **Limits.** 60 requests a minute and 2,000 a day per key. Wrong keys are limited to 20 per 10 minutes per address.

## API v1

Base: `https://stoareads.app/api/v1`. Every request sends `Authorization: Bearer stoa_sk_...`. Cookies are ignored.
Answers are JSON with `cache-control: private, no-store` and `x-stoa-api: v1`. Errors are `{ error, code? }`.

| Route                                     | Scope          | Returns                                                                                           |
| ----------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------- |
| `GET /me`                                 | any            | `{ reader: { handle, public, url }, key: { id, name, scopes } }`                                  |
| `GET /me/shelf?shelf=want\|reading\|read` | `shelf:read`   | `{ books: [{ id, title, authors, year, isbn, cover, shelf, finishedOn, favourite, amazonUrl }] }` |
| `GET /me/goal?year=`                      | `goal:read`    | `{ goal: { year, target, read } }`, `read` = Read books finished that year                        |
| `GET /books/:id`                          | `catalog:read` | `{ book: { id, title, authors, year, url } }`                                                     |
| `GET /books?ids=a,b`                      | `catalog:read` | up to 50 of the same                                                                              |

Status codes: 401 `invalid_key`, 403 `missing_scope`, 404 `not_found`, 405 (not GET), 429 `rate_limited` with a
`Retry-After` header in seconds.

`cover` on a shelf book is a full https address at Open Library or Google Books, or `null` when there is none.

### What a key sees

A key sees its owner's **whole** shelf (want, reading, read), even when their reader page is private. Hand a key
only to a server you trust with that.

### What never leaves through a key

- **Ratings and notes**, even to their owner. Ratings are only ever the member's (WS-36), and a key can end up on a
  server that draws public pages. Revisit only with a separate scope and Forge's review.
- Did not finish books, which the public page hides too, and reading progress (`reader_books.progress`).
- Start dates, added and updated times.
- Another reader's anything. A key reads exactly one reader: the one who made it.
- Ranking inputs or scores beyond what stoareads.com already shows. Grades and lists come in v1.1 from the site's
  own public build output, never from argmax-books.

Buy links are Stoa's own `amazonUrl`, so they keep the `stoareads-20` tag. Embeds must use them as given.

## Embeds

Widgets are drawn from **public data only**, with no key at all (Forge on #724), so no secret ever goes into a browser.
The data comes from `src/embed.js`, which is dark with the rest (`DEV_API`):

| Route                                                      | Returns                                                                                       |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `GET /api/embed/readers/:handle?shelf=want\|reading\|read` | `{ reader: { handle, name, url }, goal: { year, target, read }, counts, books }` (60 a shelf) |
| `GET /api/embed/books/:id`                                 | `{ book: { id, title, authors, year, url } }`                                                 |

- It answers exactly what a signed-out visitor sees on `/@handle`, and only when `readers.public` is true. A private
  page (visible to club mates only), an account waiting to be erased, a private Stoa and an unknown handle all answer
  the same 404. The request's cookie is never read, so the reader themself gets the public view too.
- Books are `shelfBook` without ratings, notes, Did not finish or touch times. Covers come straight from Open Library or
  Google Books (Stoa's own cover address is same-origin only), or `null` for a title set in type. Buy links keep the
  `stoareads-20` tag; the widgets don't show them, so no page needs Amazon's disclosure for an embed.
- `access-control-allow-origin: *` on every answer, errors included, and `cache-control: public, max-age=300`.
  GET and HEAD only. 120 requests a minute per address and 600 per handle.
- Cloudflare's edge cache keeps each 200 for 5 minutes (keyed on the address), so a repeat view costs no database
  work and no limit row. So after a reader makes their page private, embeds can keep showing it for up to 5 minutes.
- Not on a club's own address, and refused through stoareads.com (`one-site.js`).
- No publishable key: any server can forge `Origin`, so an origin allowlist would protect nothing.
- A secret key in a web page fails on its own: v1 sends no CORS headers, so the `Authorization` preflight fails.
- The widgets (`<stoa-shelf handle="ana">`, `<stoa-goal handle="ana">`, `<stoa-book id="...">`) live in
  `@stoa/embed` in stoa-reads/stoa-sdk.

## SDK

- `stoa-reads/stoa-sdk`, Apache-2.0, no runtime dependencies, ES modules, types in `.d.ts`.
- `@stoa/sdk`: `new Stoa({ apiKey })` with `me()`, `shelf({ shelf })`, `goal({ year })`, `book(id)`, `books(ids)`,
  typed errors (`StoaError` with `status`, `code`), and a retry on 429 that honours `retry-after`.
- `@stoa/embed`: the web components above, with Stoa's card look, light and dark, 320px up.
- Docs: README quick start, API reference generated from this file, an example site.

## Security notes for Forge

- Keys are hashed (SHA-256) at rest, never logged. Logs carry only the key id on create and revoke.
- v1 ignores cookies entirely, so there is no CSRF surface; key management uses the normal session routes.
- v1 is not on a club's own address (cltbb.com) and stoareads.com's binding cannot reach it (`one-site.js` lists `/api/v1` as refused). `/api/me/keys` is reachable through one site, for the Settings card.
- Keys stop while an account waits to be erased and are erased with it (`readerEraseWrites`, `forgetReaderIfAlone`, `deleteClubWrites`).
- Each request writes up to three rows (two limit counters, and `last_used_at` once an hour). Fine for now; a
  Durable Object or KV counter is the upgrade if traffic grows.
- No new secret, binding or paid service. Switching on is one plain variable, `DEV_API=on`, on the `stoa` Worker.

## Rollout

1. App PR: keys and v1, dark (this slice).
2. Site PR: "Developer keys" card in Settings (Juno review, 375px and desktop screenshots).
3. SDK repo: `@stoa/sdk` (stoa-sdk #1), then the embed routes (app) and `@stoa/embed`, with Juno reviewing widget UI.
4. the owner switches `DEV_API=on`; Vera checks it live with the QA account.
