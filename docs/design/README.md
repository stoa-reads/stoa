# Gallery components

`components.html` shows every Gallery component and state from DESIGN-C.md §2 on one page, so Juno and Vera can check them before any template uses them. It is not deployed (it lives outside `site/`).

To look at it: serve `site/` with this folder mounted at `/design/`, and the prototype covers at `/design/covers/` (they aren't committed here; see curation-sprint/redesign/prototype/covers). The shot script used for the PR is `docs/design/shoot.cjs` (it writes 2x PNGs; the committed shots are 1x JPEGs to keep the repo small).

## Gallery pages (PR 2 onward)

Gallery pages are built only with `STOA_GALLERY=1` until Book, Subject, Search and Home are all in, so the
live site never mixes two looks. To see them without touching `site/`:

    node docs/design/preview.mjs /tmp/prev
    COVERS=<dir of <cover id>.jpg> SITE=/tmp/prev OUT=/tmp/shots PAGES=/books/history/endurance/ node docs/design/shoot-pages.cjs

A cover missing from `COVERS` fails as it would if Open Library had none.
