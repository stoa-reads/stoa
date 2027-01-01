// The shared pieces, copied byte-identical from the repo root so both sites draw the same thing. Edit them there,
// never here: Discover (SPEC-DISCOVER-SYSTEM §10, shared/discover/) and first-run onboarding (SPEC-PRE-SPRINT §I, §E,
// shared/onboarding/, with the rate step's books from .com's build, site/onboarding/rate-books.json), and My books
// (shared/library/, SPEC-MYBOOKS-M).
//
//   node scripts/discover-sync.js --from <site checkout> [--ref <commit>]   copies the files at that commit
//   node scripts/discover-sync.js --from <stoa checkout> --built   copies them from a clean HEAD after `npm run books` (site-source.js)
//   node scripts/discover-sync.js --check                                                exits 1 if a copy has drifted
//
// It writes a MANIFEST.json in each folder: the source commit and the SHA-256 of every file it copied. The app's own
// adapter, public/discover/search.js (the sheet's sheetFind over the app's index), is not a copy and is not listed.

import { siteSource } from './site-source.js';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = new URL('../public/discover/', import.meta.url);
const outOnboarding = new URL('../public/onboarding/', import.meta.url);
const bestFile = new URL('../public/discover-best.js', import.meta.url);

/** Where each copy comes from in the site. typo.js is the sheet's one import from site/. */
export const FILES = {
  'subjects.mjs': 'shared/discover/subjects.mjs',
  'discover-parts.mjs': 'shared/discover/discover-parts.mjs',
  'search-sheet.js': 'shared/discover/search-sheet.js',
  'menu.css': 'shared/discover/menu.css',
  'rails.css': 'shared/discover/rails.css',
  'cover-box.js': 'shared/discover/cover-box.js',
  'cover-box.css': 'shared/discover/cover-box.css',
  'typo.js': 'site/typo.js',
  'fit.js': 'shared/discover/fit.js',
  'home.mjs': 'shared/discover/home.mjs',
  'home.css': 'shared/discover/home.css',
  // Genres v2 (SPEC-GENRES-SWITCH, .com #438) and the one search field (SPEC-SEARCH-BAR §2-3, .com #432, #434).
  'genres.mjs': 'shared/discover/genres.mjs',
  'search-field.js': 'shared/discover/search-field.js',
  // Search step 4 (SPEC-SEARCH-BAR §4, .com #478): the topic pages Go to can name. .com's build output, committed there.
  'related-topics.json': 'site/related-topics.json',
  // "Your clubs" from the header (SPEC-CLUBS-MENU, .com #479): the chevron's list on both sites.
  'clubs-menu.js': 'shared/discover/clubs-menu.js',
  // One header (SPEC-ONE-HEADER Phase 1, .com #488): .com's header and phone menu, drawn on the app's pages on
  // stoareads.com in the one-site mode. The fixture is one render both sites' tests compare against.
  'site-header.mjs': 'shared/discover/site-header.mjs',
  'site-header.css': 'shared/discover/site-header.css',
  'site-header.js': 'shared/discover/site-header.js',
  'site-header.fixture.html': 'shared/discover/site-header.fixture.html',
  // One footer (UX-14, .com #520): .com's footer on the app's pages on stoareads.com in the one-site mode.
  'site-footer.mjs': 'shared/discover/site-footer.mjs',
  'site-footer.css': 'shared/discover/site-footer.css',
  // The Stoa grade (R3-84, .com #610): five columns from Rhea's tiers, read by home.mjs, behind the 95% coverage switch.
  'stoa-grade.mjs': 'shared/discover/stoa-grade.mjs',
  'stoa-grade.css': 'shared/discover/stoa-grade.css',
  // Stoa's book of the month (sprint-6/SPEC-BOOK-OF-MONTH.md §4): .com's one file, read by src/book-of-month.js only.
  'book-of-month.json': 'data/book-of-month.json',
};

/** The onboarding copies (site #355). rate-books.json is .com's build output, committed there. */
export const ONBOARDING_FILES = {
  'onboarding.js': 'shared/onboarding/onboarding.js',
  'stars.js': 'shared/onboarding/stars.js',
  'dom.js': 'shared/onboarding/dom.js',
  'onboarding.css': 'shared/onboarding/onboarding.css',
  'rate-books.json': 'site/onboarding/rate-books.json',
};
/** My books (SPEC-LIBRARY, SPEC-MYBOOKS-M): built in shared/library/ on .com since #371, copied here as-is. */
export const LIBRARY_FILES = {
  'library.js': 'shared/library/library.js',
  'library.css': 'shared/library/library.css',
  // Suggest to a club from My Shelf's book sheet (Juno, Nov 24): library.js imports it.
  'club-suggest.js': 'shared/library/club-suggest.js',
  // My Shelf's reading goal and Year in review (site #735, #737): library.js imports both, year-review.js imports goal-math.js.
  'goal-math.js': 'shared/library/goal-math.js',
  'year-review.js': 'shared/library/year-review.js',
  // The Spines shelf (SPEC-SHELF): library.js mounts it on Read. Built here first (#262), .com's copy is the source now.
  'shelf/shelf.js': 'shared/library/shelf/shelf.js',
  'shelf/shelf.css': 'shared/library/shelf/shelf.css',
  // Shelf v3 (SPEC-SHELF-v3 §6): one stored colour per catalog book, never an image. Built on .com (#417).
  'spine-colours.json': 'site/spine-colours.json',
  // Shelf v3 (SPEC-SHELF-v3): built here first (#409, #420), .com's shared/library/shelf3/ is the source since #534.
  'shelf3/layout.js': 'shared/library/shelf3/layout.js',
  'shelf3/widths.js': 'shared/library/shelf3/widths.js',
  'shelf3/shelf3.js': 'shared/library/shelf3/shelf3.js',
  'shelf3/top.js': 'shared/library/shelf3/top.js',
  'shelf3/shelf3.css': 'shared/library/shelf3/shelf3.css',
};
const outLibrary = new URL('../public/library/', import.meta.url);
/** Your taste (SPEC-MYBOOKS-M §M3): built in shared/taste/ on .com (#390); it imports the onboarding copies beside it. */
export const TASTE_FILES = {
  'taste.js': 'shared/taste/taste.js',
  'taste.css': 'shared/taste/taste.css',
};
const outTaste = new URL('../public/taste/', import.meta.url);
const GROUPS = [
  { dir: out, files: FILES },
  { dir: outOnboarding, files: ONBOARDING_FILES },
  { dir: outLibrary, files: LIBRARY_FILES },
  { dir: outTaste, files: TASTE_FILES },
];

/**
 * Best of the year for Ways in (§2.1), from the app's copy of the index, as stoareads.com's build sets it: the year of
 * the ranking's as_of (books.mjs bestNow), not the clock, so on Jan 1 the finished year's list stays until a re-rank.
 */
export async function bestNow(now = null) {
  const { booksFrom } = await import('../public/search/search-core.js');
  const { bestFromIndex } = await import('../public/discover-shell.js');
  const { core, chunks } = JSON.parse(readFileSync(new URL('../public/search/books.json', import.meta.url), 'utf8'));
  now ??= core.ranked?.as_of ? new Date(`${core.ranked.as_of}T00:00:00Z`) : new Date();
  return bestFromIndex(
    core,
    chunks.flatMap((rows, c) => booksFrom(core, rows, c * core.chunk)),
    now,
  );
}
export const bestModule = (best, lists = [], feature = null) =>
  `// Written by scripts/discover-sync.js from public/search/books.json (Best of the year) and .com's Best of lists. Don't edit.\nexport const BEST = ${JSON.stringify(best)};\nexport const LISTS = ${JSON.stringify(lists)};\nexport const FEATURE = ${JSON.stringify(feature)};\n`;

/** The band's most books (shared/discover/home.mjs FEATURE_MAX); the band draws only with FEATURE_MIN or more. */
const FEATURE_MAX = 8;
const FEATURE_MIN = 5;
/** A Best of row as the band's cover rail draws it (home.mjs bestRail) and Want to read takes it: nothing else. */
const bandRow = ({ id, title, by, year, path, cover, subject, saveable }) => ({
  id,
  title,
  by,
  year,
  path,
  cover,
  subject,
  saveable,
});

/**
 * Best of the year up front: when .com's data/home-feature.json at `commit` is on for
 * the year Best of the year names, { href, label, dek, year, rows } with the first eight books of .com's own
 * /best/<year> page in its order, so Home and Discover draw the band at first paint with no fetch. Else null, and
 * nothing is featured, as on .com (reading-room.mjs setHomeFeature).
 */
export function featureAt(git, commit, best) {
  if (!best) return null;
  let cfg;
  let rows;
  try {
    cfg = JSON.parse(git('show', `${commit}:data/home-feature.json`).toString());
    rows = JSON.parse(git('show', `${commit}:site/best/${best.year}/rows.json`).toString()).rows;
  } catch {
    return null;
  }
  if (!cfg?.on || cfg.year !== best.year || best.n < FEATURE_MIN || !Array.isArray(rows) || rows.length < FEATURE_MIN)
    return null;
  return {
    href: best.href,
    label: best.label,
    dek: String(cfg.dek || ''),
    year: best.year,
    rows: rows.slice(0, FEATURE_MAX).map(bandRow),
  };
}

/**
 * The Best of lists .com built at `commit` (site #679, scripts/best-lists.mjs), as setLists takes them: [{ slug, label,
 * gloss, n, group? }] in the order .com defines them (main lists, then topic lists), only those whose /best/<slug> page it built.
 */
export async function listsAt(git, commit) {
  let src;
  try {
    src = git('show', `${commit}:scripts/best-lists.mjs`).toString();
  } catch {
    return [];
  }
  const {
    LISTS,
    TOPIC_LISTS = [],
    ROLE_LISTS = [],
  } = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);
  const built = new Set(git('ls-tree', '-d', '--name-only', `${commit}:site/best/`).toString().split('\n'));
  const out = [];
  // Topic lists (site #698) follow the main ones, marked group 'topic' (Discover's "By topic").
  // Role lists (site #714) last, marked group 'people', as .com's setLists has them: /best's "By people" and /people's
  // Featured lists link them; no menu or Home tile does.
  for (const l of [...LISTS, ...TOPIC_LISTS, ...ROLE_LISTS].filter((x) => built.has(x.slug))) {
    let rows;
    try {
      rows = JSON.parse(git('show', `${commit}:site/best/${l.slug}/rows.json`).toString()).rows;
    } catch {
      continue;
    }
    if (Array.isArray(rows) && rows.length)
      out.push({
        slug: l.slug,
        label: l.label,
        gloss: l.gloss,
        n: rows.length,
        ...(l.group === 'topic' || l.group === 'people' ? { group: l.group } : {}),
      });
  }
  return out;
}

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Both folders' drift, as "folder/file" names. */
export const driftAll = () =>
  GROUPS.flatMap((g) =>
    drift(JSON.parse(readFileSync(new URL('MANIFEST.json', g.dir), 'utf8')), g).map(
      (n) => `${g.dir.pathname.split('/').slice(-2, -1)[0]}/${n}`,
    ),
  );

/** The files that differ from the manifest, or are missing from it. Empty when every copy is exact. */
export function drift(
  manifest = JSON.parse(readFileSync(new URL('MANIFEST.json', out), 'utf8')),
  { dir = out, files = FILES } = {},
) {
  const bad = [];
  for (const name of Object.keys(files)) {
    let got = null;
    try {
      got = sha256(readFileSync(new URL(name, dir)));
    } catch {}
    if (!manifest.files?.[name] || got !== manifest.files[name].sha256) bad.push(name);
  }
  return bad;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (k) => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : null;
  };
  if (process.argv.includes('--check')) {
    const bad = driftAll();
    if (bad.length) {
      console.error(`public/ has drifted from its manifests: ${bad.join(', ')}. Re-run the sync; never edit the copies.`);
      process.exit(1);
    }
    console.log('public/discover/, public/onboarding/, public/library/ and public/taste/ match their manifests.');
  } else {
    const site = arg('--from');
    if (!site) throw new Error('Usage: node scripts/discover-sync.js --from <site checkout> [--ref <commit> | --built]');
    const git = siteSource(site, { ref: arg('--ref') || 'HEAD', built: process.argv.includes('--built') });
    const commit = git('rev-parse', `${arg('--ref') || 'HEAD'}^{commit}`)
      .toString()
      .trim();
    let n = 0;
    for (const g of GROUPS) {
      mkdirSync(g.dir, { recursive: true });
      const files = {};
      for (const [name, from] of Object.entries(g.files)) {
        const buf = git('show', `${commit}:${from}`);
        mkdirSync(new URL('.', new URL(name, g.dir)), { recursive: true });
        writeFileSync(new URL(name, g.dir), buf);
        files[name] = { from, sha256: sha256(buf) };
        n += 1;
      }
      const manifest = { source: 'stoa-reads/stoa', commit, files };
      writeFileSync(new URL('MANIFEST.json', g.dir), `${JSON.stringify(manifest, null, 2)}\n`);
    }
    const best = await bestNow();
    writeFileSync(bestFile, bestModule(best, await listsAt(git, commit), featureAt(git, commit, best)));
    console.log(`Copied ${n} files from ${commit.slice(0, 7)}.`);
  }
}
