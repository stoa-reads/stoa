# shared/onboarding

Sign-up start and rate (SPEC-PRE-SPRINT §I) and the "Rate books you've read" strip (§E), canonical for stoareads.com
and the app (WS-65). Edit here, never the copies. Built by the app (app PR 238) and moved here as it merged.

| File | What it is | On stoareads.com |
|---|---|---|
| `onboarding.js` | `subjectsStep` (the genre grid, with topic toggles under a ticked genre, M4), `lovedStep` ("Tap books you loved", M4), `rateStep`, `rateStrip` (with `setLevel`), `subjectGrid`, `serialSaver`, `GENRE_ROWS` (the 19 genres, G4), `bookKey`. No site's code: every read and write goes through the adapter a page passes in (its header lists the calls) | served as `/onboarding/onboarding.js` (copied by `scripts/shared.mjs`) |
| `stars.js` | §H's stars: 44 px hit boxes, tap a whole star, drag to fine-tune, a slider to the keyboard | served as `/onboarding/stars.js` (copied) |
| `dom.js` | `h()` and `put()`, the module's only DOM helpers | served as `/onboarding/dom.js` (copied) |
| `onboarding.css` | The steps and the strip. Reads only `--ob-*` properties, which each site maps to its own tokens (.com: the end of `site/css/reading-room.css`) | served as `/onboarding/onboarding.css` (copied) |

The books the strip offers are build output, not shared source: `scripts/rate-books.mjs` writes
`site/onboarding/rate-books.json` at the end of `npm run books` from this site's own data (ranked books, most
independent mentions first, with the cover each book page shows), so it is never stale. The app takes it from there.

Each book also carries its Genres v2 `genre` and `sub` (from `data/catalog/genre-map.tsv`; ids and labels only from
`data/catalog/genres.json`). `genres` lists the genres present in Discover order, as `{ id, label }`, and `topics` maps
a genre id to its sub-genres with 5 or more books in the file, and fewer than all of the genre's books, as
`[{ id, label }]`. These are data only: a page shows Genres v2 labels once the genre move is confirmed (old shelves
stay until the new ones are verified).

On .com the strip shows on the signed-in home, first in the page after the search, for members with 0 to 4 ratings
(`site/rate-nudge.js` is the adapter; `site.js` loads it only when signed in). .com has no sign-up steps yet: its
sign-up hands the new member to the app, which runs them.

The app copies the four files above and `rate-books.json` byte-identical to `public/onboarding/`, as it does Discover.
`test/shared.test.mjs` checks the served copies here.
