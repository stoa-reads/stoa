// Turns data/SOCIETY.json, the Stoa Society editions stoareads.com builds (its data/society/feed.json, never
// served there), into src/society-data.js, so the app can show them to signed-in members at /society. The
// picks come from Rhea's edition rules over the shared ranking; the site has already dropped any pick
// without a verified cover or a cited trust line (Theo's rule), and this file checks that again.
//
//   node scripts/society.js                 writes src/society-data.js
//   node scripts/society.js --from <path>   copies a feed.json into data/SOCIETY.json first, checked
//   node scripts/society.js --check         exits 1 if src/society-data.js is out of date (the tests check this too)
//
// Shape: { v: 1, as_of, engine, editions: [{ n, week: 'YYYY-MM-DD', picks: [{ id, title, by, year, why, cover,
// path, trust }] }] }, oldest edition first.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const ID = /^[a-z0-9][a-z0-9-]{0,99}$/;
const WEEK = /^\d{4}-\d{2}-\d{2}$/;
// Covers only from the two hosts the app's Content-Security-Policy allows (public/_headers).
const COVER = /^https:\/\/(covers\.openlibrary\.org|books\.google\.com)\/[^\s"'<>]+$/;
const PAGE = /^https:\/\/stoareads\.com\/[a-z0-9/-]+$/;
export const PICKS_MIN = 3;
export const PICKS_MAX = 5;

const text = (v, max) => typeof v === 'string' && v.trim() && v.length <= max;

/** The editions, checked: a bad file fails the build instead of reaching a member. */
export function parseSociety(raw) {
  const data = JSON.parse(raw);
  if (data?.v !== 1 || !Array.isArray(data.editions)) throw new Error('SOCIETY.json: expected { v: 1, editions: [...] }');
  let last = 0;
  let lastWeek = '';
  for (const e of data.editions) {
    const where = `SOCIETY.json edition ${JSON.stringify(e?.n)}`;
    if (!Number.isInteger(e?.n) || e.n <= last) throw new Error(`${where}: n must be a whole number, oldest first`);
    last = e.n;
    if (!WEEK.test(e.week || '')) throw new Error(`${where}: week must be a date`);
    // The current edition is picked by week (src/society.js), so weeks must rise with n (Vera, #206).
    if (e.week <= lastWeek) throw new Error(`${where}: week must come after the edition before it, oldest first`);
    lastWeek = e.week;
    if (!Array.isArray(e.picks) || e.picks.length < PICKS_MIN || e.picks.length > PICKS_MAX)
      throw new Error(`${where}: needs ${PICKS_MIN} to ${PICKS_MAX} picks`);
    for (const p of e.picks) {
      const at = `${where}, pick ${JSON.stringify(p?.id)}`;
      if (!ID.test(p?.id || '')) throw new Error(`${at}: bad id`);
      if (!text(p.title, 300) || !text(p.by, 300)) throw new Error(`${at}: needs a title and a byline`);
      // A year is a number, or the site's label for a hand pick ("2015", "c. 180"); the app shows the catalog's.
      if (p.year != null && !Number.isInteger(p.year) && !(typeof p.year === 'string' && p.year.length <= 20))
        throw new Error(`${at}: bad year`);
      if (typeof p.why !== 'string' || p.why.length > 600) throw new Error(`${at}: bad why line`);
      if (!COVER.test(p.cover || '')) throw new Error(`${at}: needs a verified cover from Open Library or Google Books`);
      if (!PAGE.test(p.path || '')) throw new Error(`${at}: path must be a stoareads.com page`);
      if (!text(p.trust, 300)) throw new Error(`${at}: needs a cited trust line`);
    }
  }
  return data;
}

export function build(data) {
  const editions = data.editions.map((e) => ({
    n: e.n,
    week: e.week,
    picks: e.picks.map((p) => ({
      id: p.id,
      title: p.title,
      by: p.by,
      year: p.year ?? null,
      why: p.why,
      cover: p.cover,
      path: p.path,
      trust: p.trust,
    })),
  }));
  return `// Built by scripts/society.js from data/SOCIETY.json (stoareads.com's Stoa Society editions). Don't edit.
export const SOCIETY_AS_OF = ${JSON.stringify(data.as_of || '')};
/** Oldest first. */
export const SOCIETY_EDITIONS = ${JSON.stringify(editions)};
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = new URL('src/society-data.js', root);
  const from = process.argv.indexOf('--from');
  if (from > 0) {
    const data = parseSociety(readFileSync(process.argv[from + 1], 'utf8'));
    writeFileSync(new URL('data/SOCIETY.json', root), `${JSON.stringify(data)}\n`);
    console.log(`data/SOCIETY.json: ${data.editions.length} editions`);
  }
  const next = build(parseSociety(readFileSync(new URL('data/SOCIETY.json', root), 'utf8')));
  if (process.argv.includes('--check')) {
    let now = '';
    try {
      now = readFileSync(out, 'utf8');
    } catch {}
    if (now !== next) {
      console.error('src/society-data.js is out of date: run `node scripts/society.js`');
      process.exit(1);
    }
  } else writeFileSync(out, next);
}
