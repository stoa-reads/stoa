// Writes site/sitemap.xml: every public page of stoareads.com, at its canonical address, so search
// engines find the book shelves and guides without crawling for them. Run it after adding or
// removing a page: `node scripts/sitemap.mjs`. test/sitemap.test.mjs fails when it's out of date.

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'https://stoareads.com';
const site = fileURLToPath(new URL('../site', import.meta.url));

const order = (a, b) => (a === '/' ? -1 : b === '/' ? 1 : a.localeCompare(b));

/** Every built page's address, noindex ones included: site/books/stoics/index.html is /books/stoics. */
export function builtPages(dir = site, { indexOnly = false } = {}) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...builtPages(path, { indexOnly }));
    else if (name === 'index.html') {
      const rel = relative(site, dir).split('\\').join('/');
      // A page that asks not to be indexed stays out of the sitemap.
      if (!indexOnly || !/<meta name="robots" content="[^"]*noindex/.test(readFileSync(path, 'utf8'))) out.push(rel ? `/${rel}` : '/');
    }
  }
  return out.sort(order);
}

/** The sitemap's pages: every built page that may be indexed. The 404 page isn't one. */
export const pages = (dir = site) => builtPages(dir, { indexOnly: true });

/**
 * What data/published-urls.txt records: the sitemap, plus every catalog page (/book/<id>) even when
 * it's noindex, because people share and bookmark those too (Sage on #78).
 */
export const publishable = () => published([...pages(), ...builtPages().filter((p) => p.startsWith('/book/'))]);

/**
 * Which addresses count as published. A numbered page of a listing (/books/<subject>/page/<n>) is
 * left out: page numbers move as a subject grows or shrinks, so they aren't stable addresses (Iris).
 */
export const published = (paths) => [...new Set(paths)].filter((p) => !/\/page\/\d+$/.test(p)).sort(order);

export function sitemap(paths = pages()) {
  const urls = paths.map((p) => `  <url><loc>${ORIGIN}${p}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/**
 * data/published-urls.txt with any new published address (publishable()) appended. The list only grows: an address
 * once published must stay a page or a 301 (test/published-urls.test.mjs, catalog-redirects.mjs).
 */
export function recordPublished(text, paths = publishable()) {
  const known = new Set(text.split('\n').filter((l) => l.startsWith('/')));
  const add = paths.filter((p) => !known.has(p));
  return add.length ? `${text.replace(/\n*$/, '\n')}${add.join('\n')}\n` : text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(join(site, 'sitemap.xml'), sitemap());
  const list = fileURLToPath(new URL('../data/published-urls.txt', import.meta.url));
  const before = readFileSync(list, 'utf8');
  const after = recordPublished(before);
  // Open mode (the public sample) leaves the live site's record alone.
  if (after !== before && !(await import('./open-mode.mjs')).isOpen()) writeFileSync(list, after);
  console.log(`Wrote site/sitemap.xml with ${pages().length} pages; data/published-urls.txt +${after.split('\n').length - before.split('\n').length}.`);
}
