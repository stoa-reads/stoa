// The files stoareads.com shares with the app (shared/<module>/), placed where the site serves them. The copies in
// site/ are build output like the rest of site/: edit shared/, never site/. The app copies shared/ byte-identical,
// with a manifest of SHA-256 per file and the source commit, and a drift test on its side.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));

/** [canonical file, served copy]. Build-time modules (discover-parts.mjs, subjects.mjs) are imported in place. */
export const SERVED = [
  ['shared/discover/search-sheet.js', 'site/search-sheet.js'],
  ['shared/discover/menu.css', 'site/css/menu.css'],
  ['shared/discover/cover-box.js', 'site/cover-box.js'],
  ['shared/discover/fit.js', 'site/fit.js'],
  ['shared/discover/row-arrows.js', 'site/row-arrows.js'],
  ['shared/discover/search-field.js', 'site/search-field.js'],
  ['shared/discover/ask-box.js', 'site/ask-box.js'],
  ['shared/discover/related-topics.js', 'site/related-topics.js'],
  ['shared/discover/like-find.js', 'site/like-find.js'],
  ['shared/discover/clubs-menu.js', 'site/clubs-menu.js'],
  ['shared/discover/site-header.js', 'site/site-header.js'],
  // The Stoa grade (R3-84): the same module the build imports, served for the rows the browser draws.
  ['shared/discover/stoa-grade.mjs', 'site/stoa-grade.js'],
  ['shared/onboarding/onboarding.js', 'site/onboarding/onboarding.js'],
  ['shared/onboarding/dom.js', 'site/onboarding/dom.js'],
  ['shared/onboarding/stars.js', 'site/onboarding/stars.js'],
  ['shared/onboarding/onboarding.css', 'site/onboarding/onboarding.css'],
  ['shared/library/library.js', 'site/library/library.js'],
  ['shared/library/library.css', 'site/library/library.css'],
  // Suggest to a club from My Shelf's book sheet (Juno, Nov 24): library.js imports it.
  ['shared/library/club-suggest.js', 'site/library/club-suggest.js'],
  // The yearly reading goal's arithmetic (UX audit row 5); the app's public page has the same file (public/goal-math.js).
  ['shared/library/goal-math.js', 'site/library/goal-math.js'],
  // Year in review (Nov 29): the December card and its share image; library.js imports it.
  ['shared/library/year-review.js', 'site/library/year-review.js'],
  ['shared/library/shelf/shelf.js', 'site/library/shelf/shelf.js'],
  ['shared/library/shelf/shelf.css', 'site/library/shelf/shelf.css'],
  // Shelf v3 (SPEC-SHELF-v3, SPEC-MY-SHELF-AND-CLUBS §2): built in the app (public/shelf3/), .com's copy is the source now.
  ['shared/library/shelf3/layout.js', 'site/library/shelf3/layout.js'],
  ['shared/library/shelf3/widths.js', 'site/library/shelf3/widths.js'],
  ['shared/library/shelf3/shelf3.js', 'site/library/shelf3/shelf3.js'],
  ['shared/library/shelf3/top.js', 'site/library/shelf3/top.js'],
  ['shared/library/shelf3/shelf3.css', 'site/library/shelf3/shelf3.css'],
  ['shared/taste/taste.js', 'site/taste/taste.js'],
  ['shared/taste/taste.css', 'site/taste/taste.css'],
];

/** [canonical file, host file]: spliced between the host's `shared:<name> start` and `end` comments. */
export const SPLICED = [
  ['shared/discover/cover-box.css', 'site/css/gallery.css', 'cover-box'],
  ['shared/discover/home.css', 'site/css/reading-room.css', 'discover-home'],
  ['shared/discover/rails.css', 'site/css/reading-room.css', 'discover-rails'],
  ['shared/discover/ask-box.css', 'site/css/reading-room.css', 'ask-box'],
  ['shared/discover/site-header.css', 'site/css/reading-room.css', 'site-header'],
  ['shared/discover/site-header.css', 'site/css/shell.css', 'site-header'],
  ['shared/discover/site-footer.css', 'site/css/reading-room.css', 'site-footer'],
  ['shared/discover/site-footer.css', 'site/css/shell.css', 'site-footer'],
  ['shared/discover/stoa-grade.css', 'site/css/reading-room.css', 'stoa-grade'],
  ['shared/discover/stoa-grade.css', 'site/css/shell.css', 'stoa-grade'],
];

const splice = (host, name, body) => {
  const a = `/* shared:${name} start`;
  const b = `/* shared:${name} end */`;
  const i = host.indexOf(a);
  const j = host.indexOf(b);
  if (i < 0 || j < i) throw new Error(`shared.mjs: no shared:${name} markers`);
  const open = host.indexOf('*/', i) + 2;
  return `${host.slice(0, open)}\n${body}${host.slice(j)}`;
};

export function copyShared() {
  for (const [from, to] of SERVED) {
    mkdirSync(dirname(root(to)), { recursive: true });
    copyFileSync(root(from), root(to));
  }
  for (const [from, to, name] of SPLICED) writeFileSync(root(to), splice(readFileSync(root(to), 'utf8'), name, readFileSync(root(from), 'utf8')));
}

/** The served copies that differ from shared/ (for the test). */
export const drifted = () => [
  ...SERVED.filter(([from, to]) => !readFileSync(root(from)).equals(readFileSync(root(to)))).map(([, to]) => to),
  ...SPLICED.filter(([from, to, name]) => {
    const host = readFileSync(root(to), 'utf8');
    return splice(host, name, readFileSync(root(from), 'utf8')) !== host;
  }).map(([, to]) => to),
];

if (process.argv[1] === fileURLToPath(import.meta.url)) copyShared();
