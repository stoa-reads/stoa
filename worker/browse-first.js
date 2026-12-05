// /browse?q=…'s first screen, drawn by the Worker into the page (search speed W, SEARCH-FIX-3-NOTE.md round 4): the
// heading, Go to, and the first 20 rows with the quiet line, Related topics and Show more, so the books paint with the
// HTML instead of after search.js, its modules, the index, the word shards and the row files (live LCP 3.09 s).
//
// Parity by construction: the answer and every piece drawn are site/search.js's own (answerQuery, roomView, roomItems,
// goRowsFor, goList, relatedItem, roomRow), run over this deploy's own index files from env.ASSETS with the build's mini
// DOM, exactly as scripts/browse-first.mjs draws the no-query screen. search.js keeps these rows on its first draw
// (data-pre-q), and browse-q.js neither holds nor hides the page (<html data-ssr>).
//
// Only a plain query: any filter, sort or other parameter, a query of the reader's own shelf ("my books"), an ISBN, an
// ask read as a request, a corrected spelling, or anything but a full results page is served as today, the static page.
// So is any error, and a cache miss over the visitor's rate limit. Off unless BROWSE_SSR is "on" (wrangler.toml).
//
// The page is the same for every visitor: no cookie is read, and signed-in marks are drawn by site.js as on every page.
// What it draws is kept in this data centre's cache for 10 minutes by the page's own ETag (which changes with every
// build of the page or its index) and the query in any case and spacing, a query it doesn't draw as well; the query
// is never logged.
import { miniDocument } from '../scripts/mini-dom.mjs';

export const FIRST = 20; // the Reading Room's /browse pages by 20 (search.js pageSize)
const EDGE_TTL = 600;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescape = (s) =>
  s.replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const strip = (html) => unescape(html.replace(/<[^>]+>/g, ''));

/** The query this request may be drawn for, or null: GET /browse with only a q in the address. */
export function plainQuery(request) {
  if (request.method !== 'GET') return null;
  const url = new URL(request.url);
  if (url.pathname !== '/browse') return null;
  const keys = [...url.searchParams.keys()];
  if (keys.length !== 1 || keys[0] !== 'q') return null;
  // As readState reads it.
  const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
  return q || null;
}

/**
 * The search sheet's links in this page, as search-sheet.js sheetSources reads them from the DOM: elements with just
 * what it asks of them, parsed from the page's own HTML, so sheetSources itself runs over them.
 */
export function sheetOf(html) {
  const anchors = (part) =>
    [...part.matchAll(/<a ([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs, inner]) => {
      const at = new Map([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, unescape(v)]));
      const first = /^<span[^>]*>([\s\S]*?)<\/span>/.exec(inner);
      const dataset = Object.fromEntries([...at].filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()), v]));
      return {
        getAttribute: (k) => (at.has(k) ? at.get(k) : null),
        hasAttribute: (k) => at.has(k),
        dataset,
        textContent: strip(inner),
        firstElementChild: first ? { textContent: strip(first[1]) } : null,
      };
    });
  const between = (from, to) => {
    const i = html.indexOf(from);
    const j = i < 0 ? -1 : html.indexOf(to, i);
    return j < 0 ? '' : html.slice(i, j);
  };
  // '#ss-s ~ .sj a[data-words]': the Browse group's lists of subjects (the lead ones, then the rest), after its heading.
  const group = between('id="ss-s"', '</div>');
  const sj = [...group.matchAll(/<ul class="sj[ "][^>]*>([\s\S]*?)<\/ul>/g)].map((m) => m[1]).join('');
  const subjects = anchors(sj).filter((a) => a.hasAttribute('data-words'));
  const lists = anchors(between('<ul class="ss-lists"', '</ul>')).filter((a) => a.hasAttribute('data-n'));
  const home = { querySelectorAll: (sel) => (sel === '#ss-s ~ .sj a[data-words]' ? subjects : []) };
  return {
    querySelector: (sel) => (sel === '.ss-home' ? home : null),
    querySelectorAll: (sel) => (sel === '.ss-lists a[data-n]' ? lists : []),
  };
}

const json = (env, url) => (path) =>
  env.ASSETS.fetch(new Request(new URL(path, url))).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${path}: ${r.status}`))));

/**
 * The first screen's parts for this query over this page and its index, or null when the page shouldn't be drawn
 * here (see the top of this file). `read` reads one of the site's JSON files by path.
 */
/** /lists/people.json's people, read once per isolate (F1). */
let peopleOnce = null;

export async function firstScreenFor(html, q, read) {
  const [S, R, SS] = await Promise.all([import('../site/search.js'), import('../site/refine.js'), import('../site/search-sheet.js')]);
  if (S.isbn13(q) || SS.shelfAsked(q)) return null;
  // F1: a query that names a person is the page's own to draw (the person on top, the words as typed).
  // Read once per isolate (Vera, P3 on #728): the file is fixed for a deploy, and a new deploy starts new isolates.
  const people = await (peopleOnce ||= read('/lists/people.json').then((j) => (Array.isArray(j?.people) ? j.people : []), () => ((peopleOnce = null), [])));
  if (SS.peopleIn(q, people).length) return null;
  const main = /<main id="main"[^>]*>/.exec(html)?.[0] || '';
  const data = (k) => JSON.parse(unescape(new RegExp(`data-${k}="([^"]*)"`).exec(main)?.[1] || '{}'));
  const G = { subjects: data('subjects'), labels: data('labels'), rr: true };
  const [core, related] = await Promise.all([read('/search-index.json'), read('/related-topics.json').catch(() => null)]);
  // The page's state for this address (readState over just ?q=), its sort resolved as wire() does: by relevance.
  const state = R.readState(new URLSearchParams({ q }), Object.keys(core.subjects), { ranked: Boolean(core.rank) });
  if (state.q !== q || R.filtered(state) || state.sort !== 'match') return null;
  S.setGallery(G);
  const a = await S.answerQuery(core, q, { max: FIRST, state, rr: true, order: { titleOrder: null, tail: 'new' }, read, retry: false });
  const view = S.roomView(q, a, { sort: state.sort, subjects: state.subjects, count: core.count, labels: G.labels, home: '/browse' });
  // Only a whole results page: no ask line, no corrected spelling, no sentence's Ask Stoa block, nothing short.
  if (view.state4 !== 'results' || view.sentence || a.failed || !view.rows.length || (a.found.readAs && !a.found.readAs.none) || a.found.meant) return null;
  const go = S.goRowsFor(q, a.shown, related, SS.sheetSources(sheetOf(html)), false);
  // Everything drawn in one synchronous stretch, so no other request sees this document.
  globalThis.document = miniDocument({ app: '' });
  try {
    const items = S.roomItems(view.rows.map((b) => S.rowFor(b)), view);
    const rel = a.shown.length ? S.relatedItem(a.found, related) : null;
    const at = rel ? S.relatedAt(items) : null;
    if (at) items.splice(items.indexOf(at) + 1, 0, rel);
    return { h: core.h, q, title: view.title, n: a.found.length, count: core.count || 0, rows: items.map((x) => x.outerHTML).join(''), go: go.length ? S.goList(go).outerHTML : '' };
  } finally {
    delete globalThis.document;
  }
}

/** The static /browse page with this query's first screen in place. Throws when the page isn't the one expected. */
export function withQueryScreen(html, f) {
  const one = (re, to) => {
    const m = html.match(new RegExp(re.source, 'g'));
    if (m?.length !== 1) throw new Error(`browse-first: the page has ${m?.length || 0} of ${re}`);
    html = html.replace(re, to);
  };
  one(/<html lang="en" class="rr">/, '<html lang="en" class="rr" data-ssr>');
  one(/<title>[^<]*<\/title>/, () => `<title>${esc(`Search: ${f.q}, StoaReads`)}</title>`);
  // The heading as drawRoom sets it for a query (R3-24: "Search results" out of sight, the line shown as a p), and the
  // status line it repeats for screen readers.
  one(/<div class="rs-head"><h1 id="rs-t">[^<]*<\/h1><p class="rs-n find-status" role="status" aria-live="polite">[^<]*<\/p><\/div>/, () =>
    `<div class="rs-head rs-q"><h1 id="rs-t" class="vh">Search results</h1><p class="rs-ql">${esc(f.title)}</p><p class="rs-n find-status sr-only" role="status" aria-live="polite">${esc(f.title)}</p></div>`);
  one(/<div class="find-tools" role="group"/, (m) => `${f.go}${m}`);
  one(/<ol class="rs-list find-list" role="list" data-pre="[^"]*">[\s\S]*?<\/ol>/, () => `<ol class="rs-list find-list" role="list" data-pre="${esc(f.h)}" data-pre-q="${esc(f.q)}">${f.rows}</ol>`);
  return html;
}

/**
 * The cache's spelling of a query: any case, any run of spaces. What the screen draws doesn't depend on either (the
 * search folds both, test/browse-ssr.test.mjs), so "Stoicism" and "stoicism  " share one entry (Forge: a new
 * spelling would cost a whole draw). Only the heading and the marks carry the reader's own spelling.
 */
export const cacheQuery = (q) => q.toLowerCase().replace(/\s+/g, ' ');

/** The results heading roomView gives this query for an answer of `n` books, as drawn from the cache. */
export async function titleFor(q, { n, count }) {
  const S = await import('../site/search.js');
  // A cached answer was drawn, so it was no sentence (firstScreenFor): exact stands in for that.
  return S.roomView(q, { found: { length: n, exact: new Set([0]) }, shown: [], failed: false, unchecked: false }, { sort: 'match', count, home: '/browse' }).title;
}

const served = (body, from, cacheControl, base) => {
  const headers = new Headers();
  for (const [k, v] of Object.entries(base)) headers.set(k, v);
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', cacheControl);
  const link = from.headers.get('link');
  if (link) headers.set('link', link);
  return new Response(body, { status: 200, headers });
};

/** Whether this visitor may have one more cache miss drawn (BROWSE_SSR_LIMIT); false without the binding. */
async function allowed(request, env) {
  if (typeof env.BROWSE_SSR_LIMIT?.limit !== 'function') return false;
  const { success } = await env.BROWSE_SSR_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'x' });
  return success === true;
}

/**
 * GET /browse?q=… drawn with its first screen, or null to serve the static page: off, not a plain query, a page or
 * index that isn't as expected, or any error at all. `headers` are /browse's (site.js BROWSE_HEADERS: the site's, with
 * the CSP that runs the page's inline head scripts by their hashes).
 */
export async function browseFirst(request, env, { headers, cache = globalThis.caches?.default } = {}) {
  if (env.BROWSE_SSR !== 'on') return null;
  const q = plainQuery(request);
  if (!q) return null;
  try {
    const url = new URL(request.url);
    const page = await env.ASSETS.fetch(new Request(new URL('/browse', url)));
    const etag = page.headers.get('etag');
    if (!page.ok || !etag) return null;
    const key = new Request(`${url.origin}/_browse-first/${encodeURIComponent(etag.replace(/^W\//, '').replace(/"/g, ''))}?q=${encodeURIComponent(cacheQuery(q))}`);
    const html = await page.text();
    const hit = await cache?.match(key);
    let parts = hit ? await hit.json() : undefined;
    if (parts === undefined) {
      // A miss costs a draw's CPU (Forge: 59–108 ms locally), so misses are limited per visitor by the Workers Rate
      // Limiting binding (wrangler.toml, 30 a minute). Over the limit, or with no binding, the static page is served.
      if (!(await allowed(request, env))) return null;
      parts = (await firstScreenFor(html, q, json(env, url))) || null;
      // A query it doesn't draw is kept too (as null), so asking again costs nothing.
      const keep = { ...(parts && { h: parts.h, n: parts.n, count: parts.count, rows: parts.rows, go: parts.go }) };
      await cache?.put(key, new Response(JSON.stringify(parts ? keep : null), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${EDGE_TTL}` } })).catch(() => {});
    }
    if (!parts) return null;
    // The heading is this spelling's own ("Stoicism" as typed), from roomView over the answer's count.
    const title = parts.title ?? (await titleFor(q, parts));
    return served(withQueryScreen(html, { ...parts, q, title }), page, 'public, max-age=0, must-revalidate', headers);
  } catch {
    return null;
  }
}
