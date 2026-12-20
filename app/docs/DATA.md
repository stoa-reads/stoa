# Book data

The app and stoareads.com share two hand-written files. The site is the source:

- `data/BOOKS.md`: the picked books, with each book's id, title, author, topic and reason.
- `data/QUESTIONS.md`: three open questions per book.

The app copies both from the site at the repo root (`data/`) and builds `src/books-data.js` from them with `npm run books`.

## Check for drift before a PR that touches data/

```sh
npm run check:site-data
```

It compares the app's two files with the site's, and checks that `src/books-data.js` is built from them. It changes nothing. On drift it prints the first differing line and exits 1. Decide which side is right, copy that file by hand, then run `npm run books`.

The site's files come from, in order:

1. `SITE_DATA_DIR`, if you set it to a `data` folder from a stoa checkout.
2. The site in this checkout (`../data`).
3. GitHub, when `GITHUB_TOKEN` can read the site repo. `SITE_REF` picks the branch. The default is the site's default branch.

If none of these can be read, it exits 2, so a missing checkout never passes as "no drift".

**Why it isn't in CI:** it was written when the site and the app were two repos. Both now live in stoa-reads/stoa, so it can move into CI; until then, it is a step in the PR checklist for any change to `data/`.
