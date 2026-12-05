# shared/collections

Collection, best-of-year and prize pages (queue #6), canonical for stoareads.com and the app. Edit here, never the
copies.

| File | What it is | On stoareads.com |
|---|---|---|
| `collections.css` | The styles those pages' `<main>` needs, and nothing else: wrap a collection, path or prize page's `<main>` in `.coll` and a /best page's in `.coll-best`. Load it before `cover-box.css` (shared/discover), as on .com | not loaded yet: .com's own `gallery.css`, `shell.css` and `reading-room.css` still style these pages |
| `collections.mjs` | `check()` (the rows.json shape), `handMain`, `pathMain`, `prizeMain`, `bestMain`, `pager`, and the list pages (SPEC-LIST-PAGES): `personMain` (`/list/<person>`), `likeMain` (`/like/<book>`), `peopleCards` and `likedLinks` (Discover's From people and If you liked), as HTML strings: no DOM, no fs, no clock. Every field is escaped here; what differs by site comes in `parts` (the file's header lists them) | imported by the build (`scripts/books.mjs`, with `COM_PARTS` from `scripts/collection-rows.mjs`) |

The rows are build output, not shared source: `npm run books` writes one `rows.json` beside each page it draws
(`site/collection/<id>/rows.json`, `site/prize/<slug>/rows.json`, `site/best/<year>/rows.json`, `site/list/<person>/rows.json`, `site/like/<book>/rows.json`) and renders the page
from that same JSON, so the file is always enough to draw the page. The app fetches or copies those files and runs
`check()` on each before rendering. Two passes run after the renderers on .com, as on every page: `curlHtml`
(`site/typo.js`, served as `/typo.js`) curls apostrophes and quotes, and the cover credit names only the hosts the
page shows (on /best it goes in just before `</main>`).

rows.json, v 1, in short (the header of `collections.mjs` has it in full):

- A row: `id`, `title`, `by`, `year` (a number, or a pick's own words such as `"c. 180"`), `path` (a same-site
  path only), `cover` (the index's token: an Open Library id or `g<zoom>:<volume>`), `subject` (one of the 13 tone
  keys), `proof`, `saveable`; plus `why` and `kicker` on collections, `status` on prize pages.
- The only absolute URL in any rows.json is a prize year's official list: https, no user name, password or port
  (`officialList()`), or null, which draws the year with no link. `prize-hosts.json` (build output, kept here so the
  app vendors it with the renderer) lists every host those links use today.
- Not in it yet: the rule collections (long reads, the prizes listing), which still render from the Subject listing.

The app copies `collections.mjs` byte-identical with a `MANIFEST.json` (SHA-256 and the source commit) and a drift
test, as it does Discover and onboarding. `test/collections.test.mjs` checks the shape, the escaping and that every
built page is exactly its rows.json rendered.

## collections.css

Made from the rules in .com's `gallery.css` and `shell.css` (collection, path and prize pages) and
`reading-room.css` (/best) that match the renderers' markup, scoped so nothing reaches outside `.coll` or
`.coll-best`. Checked by screenshot: each page's `<main>` drawn with only this file, `cover-box.css` and the
tokens below matches .com's own page at 320, 390, 1024 and 1366, light and dark, to within anti-aliasing (at most
125 pixels a page differ, by at most 25 of 255).

Fixed sizes are the `--coll-px-*` steps in its own `:root`, shared as they are, and so are the three fixed colours
there: `--coll-cover-ink` and `--coll-cover-rule` (a typeset cover's type and rule) and `--coll-strip-shadow`. Breakpoints
are px (media queries can't read custom properties). Dark mode follows `prefers-color-scheme` unless the page sets
`data-theme="light"` on `<html>`, and `data-theme="dark"` turns it on. Everything else is a token each site sets,
named by its role, which is the same in both wrappers (Juno on #367): `--coll-text`, `--coll-text-2` and `--coll-text-3`
(primary, secondary and faint text), `--coll-rule` and `--coll-rule-strong`, `--coll-surface` and `--coll-surface-sunk`,
`--coll-accent`, `--coll-proof` (the evidence dot), and `--coll-band*` for the opener band. On .com they would be:

```css
.coll {
  --coll-text: var(--ink); --coll-text-2: var(--soft); --coll-text-3: var(--faint); --coll-rule: var(--line);
  --coll-rule-strong: var(--line-strong); --coll-accent: var(--accent); --coll-surface: var(--page); --coll-surface-sunk: var(--sunk);
  --coll-band: var(--band); --coll-band-ink: var(--band-ink); --coll-band-soft: var(--band-soft);
  --coll-band-accent: var(--band-accent); --coll-proof: var(--proof); --coll-cover-shadow: var(--cover-shadow);
  --coll-display: var(--display); --coll-sans: var(--sans); --coll-fs-body: var(--fs-body); --coll-fs-small: var(--fs-small);
  --coll-fs-meta: var(--fs-meta); --coll-fs-lead: var(--fs-lead); --coll-fs-h2: var(--fs-h2); --coll-fs-hero: var(--fs-hero);
  --coll-s1: var(--s1); --coll-s2: var(--s2); --coll-s3: var(--s3); --coll-s4: var(--s4); --coll-s5: var(--s5); --coll-s6: var(--s6);
  --coll-sec: var(--sec); --coll-gut: var(--gut); --coll-maxw: var(--maxw); --coll-tap: var(--tap); --coll-r: var(--r); --coll-rc: var(--rc);
}
.coll-best {
  --coll-text: var(--ink); --coll-text-2: var(--mut); --coll-rule: var(--rule); --coll-surface-sunk: var(--soft); --coll-link: var(--link);
  --coll-proof: var(--ev); --coll-best-shadow: var(--shadow);
  --coll-best-sans: 'Public Sans', system-ui, sans-serif; --coll-best-serif: Newsreader, serif;
}
```

(.com's values: `site/css/tokens.css` with `html.gx` in `shell.css` for `.coll`, the `:root` of `reading-room.css`
for `.coll-best`; `--fs-*`, `--gut` and `--sec` step up at 900 px.) The two wrappers differ because the two families
style `.tr`, `.ri`, `.w` and the cover differently today. Follow-up: converge into `.coll` when row and font
consolidation lands (Juno), and fold the `--coll-px-*` steps onto the shared spacing and type scale then.

Before the app loads this file (queue #6), the row text loses its ellipses and clamps here and in .com's
`gallery.css` and `reading-room.css` together (Juno on #367): bylines step down the §7.2a ladder and the proof line wraps.
