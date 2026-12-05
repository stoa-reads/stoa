// The ES modules a page's script pulls in, for <link rel="modulepreload"> (Search speed, SEARCH-DIAGNOSIS.md fix 1).
// Without it the browser finds each layer of imports only once the layer above has arrived and parsed: five serial
// round trips before /browse can search. Static imports only; a dynamic import the page always makes on its first
// screen is passed in as a root of its own.
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

const IMPORT = /(?:^|[;\n}])\s*(?:import|export)\s+(?:[^'"`;]*?\sfrom\s*)?['"](\.{1,2}\/[^'"]+\.js)['"]/g;

/** Every module reachable from `roots` (site paths such as '/search.js'), roots first, each once, in a stable order. */
export function moduleGraph(roots, siteDir = new URL('../site', import.meta.url).pathname) {
  const seen = new Set();
  const visit = (path) => {
    if (seen.has(path)) return;
    seen.add(path);
    const src = readFileSync(posix.join(siteDir, path), 'utf8');
    for (const [, spec] of src.matchAll(IMPORT)) visit(posix.resolve(posix.dirname(path), spec));
  };
  roots.forEach(visit);
  return [...seen];
}

/** The <link rel="modulepreload"> lines for a page whose own <script type="module"> tags load `roots`. */
export const modulePreloads = (roots, indent = '    ', siteDir) =>
  moduleGraph(roots, siteDir)
    .map((p) => `\n${indent}<link rel="modulepreload" href="${p}" />`)
    .join('');
