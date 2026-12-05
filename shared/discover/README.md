# shared/discover

The Discover system (SPEC-DISCOVER-SYSTEM), canonical for stoareads.com and the app. Edit here, never the copies.

| File | What it is | On stoareads.com |
|---|---|---|
| `subjects.mjs` | The 13 subjects: id, slug, label, gloss (WS-64 names) | imported by the build (`scripts/gallery-subject.mjs`) |
| `discover-parts.mjs` | Ways in, Subjects, More collections, the Discover panel (`discoverMenu`) and the search sheet (`searchSheet({ icons })`), as HTML strings (no DOM) | imported by the build |
| `search-sheet.js` | The search sheet's runtime: recents, grouped results, no-results | served as `/search-sheet.js` (copied by `scripts/shared.mjs`) |
| `menu.css` | Header, phone menu, Discover panel, sheet, `.wi`, `.sj`, compact rows. Fonts read `--font-ui` and `--font-display`, falling back to .com's | served as `/css/menu.css` (copied) |
| `search-field.js` | The search field's behaviour (SPEC-SEARCH-BAR §2): the longest placeholder that fits, clear, a tap anywhere in the box, "/" to search. The field is `searchField()` in `discover-parts.mjs`, drawn by `.sf` in `menu.css` | served as `/search-field.js` (copied) |
| `cover-box.js` | `coverBox()` and `coverSrc()`: the toned cover box with the real cover on top | served as `/cover-box.js` (copied) |
| `cover-box.css` | The cover box's styles: `.cv-box`, `.cv-none`, the size steps and the 13 `.cvt-*` tones. Reads `--display` and `--sans` with .com's values as fallbacks, plus `--rc` (3px on .com) and `--line` | spliced into `/css/gallery.css` between its `shared:cover-box` comments |
| `home.mjs` | The cover-led home: `homeRails(rows, parts, { prizes, links })` draws Today's book, Award winners, the path, Recently published and Start here from `home-rows.json` rows alone (their `tile` and `today` fields). The host passes `parts`: `cover(r, size)`, `acts(r)` (Save and I've read it) and `buy(r)` (Buy and its note, or empty). Run the result through the host's quote curling (`curlHtml` in `site/typo.js` on .com) | imported by the build |
| `home.css` | The home's hero, Try row and section heads. Reads only the `--dh-*` tokens | spliced into `/css/reading-room.css` (`shared:discover-home`) |
| `site-header.mjs` | The header and phone menu, as one HTML string (SPEC-ONE-HEADER §1): `siteHeader({ current, app, page, signin })`. `readingRoomHeader` draws it on every .com page; the app's shell draws its copy on stoareads.com in the mode. Interface: reports/sprint-5/ONE-HEADER-INTERFACE.md | imported by the build |
| `site-header.css` | The header's base rules (`.hd`, `.hd-in`, `.logo`, `.hd-a`, `.hd-join`, the phone breakpoints, the signed-in and mode visibility rule). Reads `--bg`, `--ink`, `--rule`, `--maxw`, `--gut` | spliced into `/css/reading-room.css` and `/css/shell.css` (`shared:site-header`) |
| `site-header.js` | The header's behaviour: `wireSiteHeader(doc, { loadClubs, switchTo, here })` wires the Discover panel, Your clubs and the phone menu | served as `/site-header.js` (copied) |
| `site-header.fixture.html` | One render with fixed arguments, which both sites' tests compare against (`node scripts/site-header-fixture.mjs` writes it) | test data |
| `rails.css` | The rails `homeRails` draws: `.rank`, `.rank.one`, `.path`, `.rail`, `.card`, `.chips`, `.tr`, `.sv-ri`. Reads only the `--dh-*` tokens (`--dh-ev` and `--dh-link` too) | spliced into `/css/reading-room.css` (`shared:discover-rails`) |

`search-sheet.js` imports `./search.js`, `./cover-box.js` and `./typo.js` from the folder it is served from.

The app copies these files byte-identical to `public/discover/` with a `MANIFEST.json` (SHA-256 per file and the
source commit) and a drift test. `test/shared.test.mjs` checks the served copies here.
