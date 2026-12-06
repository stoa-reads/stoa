// Checks that the app's book data still matches stoareads.com's, so a book has the same id, title,
// reason and questions on both (W2-5). It never changes a file: it says what drifted and stops.
//
//   npm run check:site-data                       compares with ../stoareads-website (a checkout beside this one)
//   SITE_DATA_DIR=/path/to/site/data npm run check:site-data
//   SITE_REF=<branch> GITHUB_TOKEN=<read token> npm run check:site-data   fetches the site repo from GitHub instead
//
// Exits 0 when data/BOOKS.md and data/QUESTIONS.md match the site's and src/books-data.js is built
// from them, 1 on any drift, and 2 when the site's files can't be read at all (so a missing
// checkout never passes as "no drift").
//
// The site repo is private, so a plain CI runner can't read it; this runs locally before a PR that
// touches data/ (see docs/DATA.md).

import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FILES = ['BOOKS.md', 'QUESTIONS.md'];
const SITE_REPO = 'stoa-reads/stoa';
const SITE_BRANCH = 'main'; // the site's default branch

const root = fileURLToPath(new URL('..', import.meta.url));

async function siteFiles() {
  const local = process.env.SITE_DATA_DIR || `${root}../stoareads-website/data`;
  if (existsSync(`${local}/BOOKS.md`)) {
    return { from: local, read: (name) => readFileSync(`${local}/${name}`, 'utf8') };
  }
  if (process.env.GITHUB_TOKEN) {
    const ref = process.env.SITE_REF || SITE_BRANCH;
    const got = {};
    for (const name of FILES) {
      const res = await fetch(`https://api.github.com/repos/${SITE_REPO}/contents/data/${name}?ref=${encodeURIComponent(ref)}`, {
        headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github.raw' },
      });
      if (!res.ok) return { error: `GitHub answered ${res.status} for data/${name} on ${ref}` };
      got[name] = await res.text();
    }
    return { from: `${SITE_REPO}@${ref}`, read: (name) => got[name] };
  }
  return { error: `no site checkout at ${local}, and no GITHUB_TOKEN to fetch ${SITE_REPO}` };
}

/** The first line where two texts differ, 1-based, with both versions, for a short report. */
export function firstDifference(a, b) {
  const x = a.split('\n');
  const y = b.split('\n');
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] !== y[i]) return { line: i + 1, app: x[i] ?? '(end of file)', site: y[i] ?? '(end of file)' };
  }
  return null;
}

async function main() {
  const site = await siteFiles();
  if (site.error) {
    console.error(`check:site-data could not read the site's data: ${site.error}.`);
    console.error('Set SITE_DATA_DIR to a stoareads-website/data folder, or GITHUB_TOKEN with read access.');
    process.exit(2);
  }
  let drift = false;
  for (const name of FILES) {
    const diff = firstDifference(readFileSync(`${root}data/${name}`, 'utf8'), site.read(name));
    if (!diff) {
      console.log(`ok    data/${name} matches ${site.from}`);
      continue;
    }
    drift = true;
    console.error(`DRIFT data/${name} differs from ${site.from}, first at line ${diff.line}:`);
    console.error(`        app:  ${diff.app}`);
    console.error(`        site: ${diff.site}`);
  }
  try {
    execFileSync(process.execPath, [`${root}scripts/books.js`, '--check'], { stdio: 'pipe' });
    console.log('ok    src/books-data.js is built from data/');
  } catch {
    drift = true;
    console.error('DRIFT src/books-data.js is out of date with data/ (run npm run books after fixing data/).');
  }
  if (drift) {
    console.error('\nNothing was changed. Decide which side is right, copy it by hand, then run npm run books.');
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
