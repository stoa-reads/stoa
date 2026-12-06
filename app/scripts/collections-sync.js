// Collection, prize and Best of pages (queue item 6), copied byte-identical from stoareads-website so both sites draw
// the same page from the same rows. Edit them there, never here: shared/collections/ (the renderers, their styles and
// the prize hosts) and the rows.json .com's build commits beside each page it draws (site/collection/<id>/,
// site/prize/<slug>/, site/best/<year>/).
//
//   node scripts/collections-sync.js --from <site checkout> [--ref <commit>]   copies the files at that commit
//   node scripts/collections-sync.js --from <stoa checkout> --built   copies them from a clean HEAD after `npm run books` (site-source.js)
//   node scripts/collections-sync.js --check                                                exits 1 if a copy has drifted
//
// Copy only from a commit on .com's production branch (main). It writes public/collections/
// MANIFEST.json (the source commit and every file’s SHA-256) and public/collections-have.js, the pages the app can
// draw, which appHref reads so links to any other page still open on stoareads.com.

import { siteSource } from './site-source.js';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = new URL('../public/collections/', import.meta.url);
const haveFile = new URL('../public/collections-have.js', import.meta.url);
/** Where the copies wait while a sync checks the new ones: put back if the check refuses, removed if it passes. */
const prev = new URL('../public/.collections-prev/', import.meta.url);

/** The shared files, by their name here. */
export const FILES = {
  'collections.mjs': 'shared/collections/collections.mjs',
  'collections.css': 'shared/collections/collections.css',
  'prize-hosts.json': 'shared/collections/prize-hosts.json',
  // The app home's rows (SPEC-HOME, .com #380): one home per Today's book candidate, picked by the UTC day.
  'home-rows.json': 'site/home-rows.json',
  // Discover's covers (.com build): its "genres" key fronts each genre tile, on home and Discover (SPEC-GENRES-SWITCH §2).
};

/** "site/prize/cundill-history-prize/rows.json" -> ["prize", "cundill-history-prize"], or null for anything else. */
export function rowsPage(path) {
  const m = /^site\/(collection|prize|best)\/([a-z0-9]+(?:-[a-z0-9]+)*)\/rows\.json$/.exec(path);
  return m ? [m[1], m[2]] : null;
}

/** Where a page's rows live here: rows/prize/cundill-history-prize.json. */
export const rowsName = (kind, slug) => `rows/${kind}/${slug}.json`;

export const haveModule = (have) =>
  `// Written by scripts/collections-sync.js: the collection, prize and Best of pages the app draws itself. Don't edit.\nexport const HAVE = ${JSON.stringify(have)};\n`;

/**
 * The app's page against .com's own, for one rows.json: the <main> of .com's built page at the same commit, with the
 * differences the app means to have taken out (Save and "I've read it" go to this site's pages; a typeset cover's
 * title size, fit and soft hyphens are estimated here where .com's build measures glyphs; .com's "More in <genre>"
 * rail on prize pages is built from its catalog, not rows.json, so the app leaves it out, and its cover credit
 * names the sources of the covers each page shows; its "More like this" link on each row comes from .com's
 * more-like data, not rows.json, so the app leaves it out too). Returns '' when they match, else where they part.
 */
export async function compare(rows, comHtml, page = 1) {
  const { pageHtml } = await import('../public/collections-page.js');
  const mine = pageHtml(rows, page);
  const theirs = /<main id="main">([\s\S]*)<\/main>/.exec(comHtml)?.[1] ?? '';
  const norm = (s) =>
    s
      .replace(/https:\/\/stoareads\.app(\/(?:save|finished)\/)/g, '$1')
      .replace(/class="cv-[lms](?: cv-hy)?(?: cv-w\d+)?"/g, 'class="cv-step"')
      .replace(/\u00AD/g, '')
      .replace(/<section class="sec more-in"[\s\S]*?<\/section>/g, '')
      .replace(/<p class="cover-credit">[\s\S]*?<\/p>/g, '<p class="cover-credit"></p>')
      .replace(/<a class="ml-a" href="[^"]*#more-like">More like this<\/a>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const a = norm(mine.html);
  const b = norm(theirs);
  if (a === b) return '';
  let i = 0;
  while (a[i] === b[i]) i += 1;
  return `app: …${a.slice(Math.max(0, i - 60), i + 80)}…\n  .com: …${b.slice(Math.max(0, i - 60), i + 80)}…`;
}

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** The files that differ from the manifest, plus any shared file that the manifest doesn't. Empty when exact. */
export function drift(manifest = JSON.parse(readFileSync(new URL('MANIFEST.json', out), 'utf8'))) {
  const bad = [];
  for (const [name, { sha256: want }] of Object.entries(manifest.files || {})) {
    let got = null;
    try {
      got = sha256(readFileSync(new URL(name, out)));
    } catch {}
    if (got !== want) bad.push(name);
  }
  for (const name of Object.keys(FILES)) if (!manifest.files?.[name]) bad.push(name);
  return bad;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (k) => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : null;
  };
  if (process.argv.includes('--check')) {
    const bad = drift();
    if (bad.length) {
      console.error(
        `public/collections/ has drifted from its manifest: ${bad.join(', ')}. Re-run the sync; never edit the copies.`,
      );
      process.exit(1);
    }
    console.log('public/collections/ matches its manifest.');
  } else {
    const site = arg('--from');
    if (!site) throw new Error('Usage: node scripts/collections-sync.js --from <site checkout> [--ref <commit> | --built]');
    const git = siteSource(site, { ref: arg('--ref') || 'HEAD', built: process.argv.includes('--built') });
    const commit = git('rev-parse', `${arg('--ref') || 'HEAD'}^{commit}`)
      .toString()
      .trim();
    // Keep the current copies aside, never delete them first: a refused sync puts them back unchanged.
    rmSync(prev, { recursive: true, force: true });
    if (existsSync(out)) renameSync(out, prev);
    const copies = { ...FILES };
    const have = { collection: [], prize: [], best: [] };
    for (const path of git('ls-tree', '-r', '--name-only', commit, 'site/').toString().split('\n')) {
      const page = rowsPage(path);
      if (!page) continue;
      copies[rowsName(...page)] = path;
      have[page[0]].push(page[1]);
    }
    const files = {};
    const pages = [];
    for (const [name, from] of Object.entries(copies)) {
      const buf = git('show', `${commit}:${from}`);
      mkdirSync(new URL('.', new URL(name, out)), { recursive: true });
      writeFileSync(new URL(name, out), buf);
      files[name] = { from, sha256: sha256(buf) };
      if (name.startsWith('rows/')) pages.push(from);
    }
    // Every page the app draws must be .com's own page (above), or nothing is kept.
    const { PER_PAGE } = await import('../public/collections/collections.mjs');
    const bad = [];
    for (const from of pages) {
      const rows = JSON.parse(git('show', `${commit}:${from}`));
      const n = rows.kind === 'hand' ? Math.max(1, Math.ceil(rows.rows.length / PER_PAGE)) : 1;
      for (let p = 1; p <= n; p += 1) {
        const at = from.replace('rows.json', p === 1 ? 'index.html' : `page/${p}/index.html`);
        const why = await compare(rows, git('show', `${commit}:${at}`).toString(), p);
        if (why) bad.push(`${at}\n  ${why}`);
      }
    }
    if (bad.length) {
      rmSync(out, { recursive: true, force: true });
      if (existsSync(prev)) renameSync(prev, out);
      console.error(`The app's pages differ from .com's at ${commit.slice(0, 7)}; nothing was copied:\n${bad.join('\n')}`);
      process.exit(1);
    }
    for (const list of Object.values(have)) list.sort();
    writeFileSync(new URL('MANIFEST.json', out), `${JSON.stringify({ source: 'stoa-reads/stoa', commit, files }, null, 2)}\n`);
    writeFileSync(haveFile, haveModule(have));
    rmSync(prev, { recursive: true, force: true });
    console.log(`Copied ${Object.keys(files).length} files from ${commit.slice(0, 7)}.`);
  }
}
