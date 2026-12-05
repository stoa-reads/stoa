// /browse's first screen, written into the page at build time (sprint 6 speed): the toolbar and the first 20 books of
// "All books", Highly ranked first, as search.js draws them with no query. On a slow phone the page used to wait for
// search.js, four levels of its modules, the index and 16 row files before a book showed (3.2 s); now the rows paint
// with the HTML, and search.js takes them over as they are (drawRoom keeps a drawn row whose markup is the same).
//
// The rows come from search.js's own roomRow, run over this build's index (scripts/index.mjs) with a small DOM
// (mini-dom.mjs), and the books and their order from the same refine() and rowsFor() the page runs. Runs after
// index.mjs (npm run books). A page with a query or filters in its address hides these rows until search.js draws its
// own (site/browse-q.js).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { miniDocument } from './mini-dom.mjs';
import { galleryOn } from './gallery.mjs';
import { COVER_HOST, GB_HOST, creditFor } from './covers.mjs';

const SITE = new URL('../site/', import.meta.url);
const read = (f) => readFileSync(new URL(f, SITE), 'utf8');
const PAGE = 'browse/index.html';
/** The Reading Room's /browse pages by 20 (search.js pageSize). */
export const FIRST = 20;

const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const plural = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'book' : 'books'}`;

/** The page's first screen as HTML parts, from its own HTML and this build's index files. */
export async function firstScreen(html, readJson) {
  const main = /<main id="main"[^>]*>/.exec(html)?.[0] || '';
  const data = (k) => JSON.parse(unescape(new RegExp(`data-${k}="([^"]*)"`).exec(main)?.[1] || '{}'));
  // One site (F7): the built rows' Want to read and I've read it link this site's own /save/ and /finished/, as every
  // other built page does (scripts/entry.mjs appLink), not stoareads.app's forward.
  globalThis.document = miniDocument({ app: '' });
  try {
    const S = await import('../site/search.js');
    const { refine, LENGTHS, RR_PUBLISHED, RR_SORTS, GRADES, RECOMMENDERS } = await import('../site/refine.js');
    const genres = /data-genres="([^"]*)"/.exec(main) ? JSON.parse(unescape(/data-genres="([^"]*)"/.exec(main)[1])) : [];
    const G = { subjects: data('subjects'), labels: data('labels'), genres, genreFrom: data('genre-from'), rr: true };
    S.setGallery(G);
    const core = await readJson('/search-index.json');
    // answerAll in search.js, with the page's state at no query: no filters, Highly ranked (newest with no export).
    const state = { q: '', sort: core.rank ? 'rank' : 'new', subjects: [], genres: [], published: '', length: '' };
    const ranking = core.rank ? { order: new Map(Object.entries(core.rank).map(([i, o]) => [Number(i), o])) } : null;
    const found = refine(S.shardIndex(core).books, state, { ranking, idOf: (b) => b.i, titleOrder: null, tail: 'new' });
    const shown = await S.rowsFor(core, found.slice(0, FIRST), readJson);
    shown.forEach((r, k) => Object.assign(r, { ranked: Boolean(core.rank?.[found[k].i]), trustText: core.trust?.[found[k].i] || '' }));
    // Stoa rank: each ranked row carries its place on the list (4b, Juno's mock 10), as answerAll numbers it.
    if (state.sort === 'rank') shown.forEach((r, k) => (r.n = r.ranked ? k + 1 : 0));
    const rows = shown.map((b) => S.roomRow(b).outerHTML);
    // drawRoom's quiet line where the ranked books end, and its Show more.
    const cut = state.sort === 'rank' ? shown.findIndex((b) => !b.ranked) : -1;
    if (cut > 0) rows.splice(cut, 0, '<li class="rs-div">More books, newest first</li>');
    const total = Boolean(core.count) && found.length >= core.count;
    if (found.length > shown.length)
      rows.push(`<li class="rs-more"><p>${total ? `Showing ${plural(shown.length)}` : `Showing ${shown.length.toLocaleString('en-US')} of ${found.length.toLocaleString('en-US')}`}</p><button class="buy rs-more-b" type="button">Show more</button></li>`);
    // paintRoomTools' row, as it first draws: Topic, Length, Published and Sort, with nothing applied.
    const menu = (label, name, options, type, on, count = null) =>
      `<details class="find-tool"><summary>${esc(label)}</summary><fieldset class="find-menu"><legend class="sr-only">${esc(label)}</legend>${options
        .map(([v, t, tier]) => `<label><input type="${type}" name="${name}" value="${esc(v)}"${on(v) ? ' checked=""' : ''}> ${tier ? `<span class="stg stg-m" data-tier="${tier}" aria-hidden="true"></span> ` : ''}${esc(t)}${count ? `<span class="find-n">${count(v).toLocaleString('en-US')}</span>` : ''}</label>`)
        .join('')}</fieldset></details>`;
    const howMany = (v) => refine(S.shardIndex(core).books, { ...state, grade: v, sort: 'az' }, { ranking, idOf: (b) => b.i }).length;
    const sorts = ['rank', 'new', 'az'].filter((k) => k !== 'rank' || core.rank);
    const tools =
      `<div class="find-toolbar">${menu('Topic', 'subject', genres.length ? genres.map(([id, , short]) => [id, short]) : Object.entries(G.labels), 'checkbox', () => false)}` +
      `${core.rb ? menu('Recommended by', 'by', Object.entries(RECOMMENDERS), 'checkbox', () => false, (k) => refine(S.shardIndex(core).books, { ...state, by: [k], sort: 'az' }, { ranking, idOf: (b) => b.i }).length) : ''}` +
      `${core.grade ? menu('Grade', 'grade', [['', 'Any grade'], ...Object.entries(GRADES).sort(([a], [b]) => b - a).map(([v, t]) => [v, t, v])], 'radio', (v) => v === '', howMany) : ''}` +
      `${menu('Length', 'length', [['', 'Any length'], ...Object.entries(LENGTHS)], 'radio', (v) => v === '')}` +
      `${menu('Published', 'published', [['', 'Any time'], ...Object.entries(RR_PUBLISHED)], 'radio', (v) => v === '')}` +
      `${menu('Sort', 'sort', sorts.map((k) => [k, RR_SORTS[k]]), 'radio', (v) => v === state.sort)}</div><p class="rs-on" hidden=""></p>`;
    return { h: core.h, rows: rows.join(''), tools, status: total ? '' : plural(found.length) };
  } finally {
    delete globalThis.document;
  }
}

const DISCOVER = 'discover/index.html';
const DZ_RECENT = '<!--dz-n:5y-->'; // scripts/books.mjs, discoverWays

/**
 * Discover's New and worth reading count (DZ-1): what its view, /discover?published=5y, lists, by the same refine()
 * over this build's index, its window taken on the index's build day so a rebuild of the same index says the same.
 */
export async function recentCount(core) {
  const S = await import('../site/search.js');
  const { refine } = await import('../site/refine.js');
  const now = new Date(`${core.built || new Date().toISOString().slice(0, 10)}T12:00:00Z`);
  return refine(S.shardIndex(core).books, { q: '', sort: 'new', subjects: [], published: '5y', length: '' }, { now, idOf: (b) => b.i }).length;
}

/** Discover with its New and worth reading count filled in (a page without the token comes back as it was). */
export async function withRecentCount(html, core) {
  return html.includes(DZ_RECENT) ? html.split(DZ_RECENT).join(plural(await recentCount(core))) : html;
}

/**
 * Each genre's Grade group for its pages' Refine (gallery-subject.mjs gradeSlot): links to /browse?subject=<slug>&grade=N
 * for Stoa's highest, Highly recommended and up and Recommended and up, each with what that view lists, counted by the
 * same refine() over this build's index. A grade that lists nothing is left out, so a link never lands on an empty list.
 * Returns Map(slug → (idPrefix) => html); empty when the index has no grades.
 */
export async function gradeGroups(html, readJson) {
  const main = /<main id="main"[^>]*>/.exec(html)?.[0] || '';
  const from = JSON.parse(unescape(/data-genre-from="([^"]*)"/.exec(main)?.[1] || '{}'));
  const core = await readJson('/search-index.json');
  const out = new Map();
  if (!core.grade) return out;
  globalThis.document = miniDocument({ app: '' });
  try {
    const S = await import('../site/search.js');
    const { refine, GRADES } = await import('../site/refine.js');
    const books = S.shardIndex(core).books;
    for (const [slug, genres] of Object.entries(from)) {
      if (!Array.isArray(genres) || !genres.length) continue;
      const opts = Object.entries(GRADES)
        .sort(([a], [b]) => b - a)
        .map(([v, label]) => [v, label, refine(books, { q: '', sort: 'az', subjects: [], genres, published: '', length: '', grade: v }, { idOf: (b) => b.i }).length])
        .filter(([, , n]) => n > 0);
      if (!opts.length) continue;
      const li = opts.map(([v, label, n]) => `<li><a class="opt opt-g" href="/browse?subject=${esc(slug)}&amp;grade=${v}"><span class="stg stg-m" data-tier="${v}" aria-hidden="true"></span> ${esc(label)} <span class="opt-n">${n.toLocaleString('en-US')}</span></a></li>`).join('');
      out.set(slug, (p) => `<nav class="fgroup" aria-labelledby="${p}-grade"><h3 id="${p}-grade">Grade</h3><ul role="list">${li}</ul></nav>`);
    }
  } finally {
    delete globalThis.document;
  }
  return out;
}

/** A genre page with its Grade group in place of its slots (a page with none comes back as it was). */
export const withGradeGroups = (html, groups) => html.replace(/<!--grade:(fd|fs):([a-z0-9-]+)-->/g, (_, p, slug) => groups.get(slug)?.(p) || '');

/** The page with its first screen in place: the list shown and marked with the index's build, the toolbar drawn. */
export function withFirstScreen(html, f) {
  const parts = [
    ['<div class="find-tools"></div>', `<div class="find-tools" role="group" aria-label="Filter and sort" data-pre>${f.tools}</div>`],
    ['<ol class="rs-list find-list" role="list" hidden></ol>', `<ol class="rs-list find-list" role="list" data-pre="${esc(f.h)}">${f.rows}</ol>`],
    ['<p class="rs-n find-status" role="status" aria-live="polite"></p>', `<p class="rs-n find-status" role="status" aria-live="polite">${esc(f.status)}</p>`],
  ];
  for (const [from, to] of parts) {
    if (html.split(from).length !== 2) throw new Error(`browse-first: ${PAGE} has no single ${from}`);
    html = html.replace(from, () => to);
  }
  // The cover credit names the sources of the covers these rows show, as search.js's first draw would (credit()):
  // books.mjs's credit pass ran before the rows were here, so it only knew the page's hidden Open Library line.
  const line = creditFor([f.rows.includes(`${COVER_HOST}/b/id/`) && `${COVER_HOST}/`, f.rows.includes(`${GB_HOST}/books/content?id=`) && `${GB_HOST}/`]);
  if (line) html = html.replace(/<p class="cover-credit"[^>]*>[\s\S]*?<\/p>/, () => line);
  return html;
}

if (import.meta.url === `file://${process.argv[1]}` && !galleryOn()) {
  // With the gallery off (STOA_GALLERY=0, CI's last step) there is no Reading Room /browse to fill in.
  console.log("Skipped /browse's first screen: the gallery is off.");
} else if (import.meta.url === `file://${process.argv[1]}`) {
  const html = read(PAGE);
  const f = await firstScreen(html, async (u) => JSON.parse(read(u.replace(/^\//, ''))));
  writeFileSync(new URL(PAGE, SITE), withFirstScreen(html, f));
  console.log(`Wrote /browse's first screen: ${FIRST} books, ${Buffer.byteLength(f.rows)} bytes of rows.`);
  // Discover, and Home with each day's candidate (R3-6: Home's Ways in tiles carry the same count).
  const core = JSON.parse(read('search-index.json'));
  const homes = existsSync(new URL('_home/', SITE)) ? readdirSync(new URL('_home/', SITE)).filter((f) => f.endsWith('.txt')).map((f) => `_home/${f}`) : [];
  let filled = 0;
  for (const page of [DISCOVER, 'index.html', ...homes]) {
    const html = read(page);
    if (!html.includes(DZ_RECENT)) continue;
    writeFileSync(new URL(page, SITE), await withRecentCount(html, core));
    filled++;
  }
  if (filled) console.log(`Filled the New and worth reading count on ${filled} pages (Discover and Home).`);
  // Genre pages' Grade groups (Juno, Nov 28): every page under /subject carries the slots, filled or emptied here.
  const groups = await gradeGroups(html, async (u) => JSON.parse(read(u.replace(/^\//, ''))));
  const pages = [];
  const walk = (dir) => {
    for (const e of readdirSync(new URL(dir, SITE), { withFileTypes: true }))
      if (e.isDirectory()) walk(`${dir}${e.name}/`);
      else if (e.name === 'index.html') pages.push(`${dir}${e.name}`);
  };
  if (existsSync(new URL('subject/', SITE))) walk('subject/');
  let graded = 0;
  for (const page of pages) {
    const body = read(page);
    if (!body.includes('<!--grade:')) continue;
    writeFileSync(new URL(page, SITE), withGradeGroups(body, groups));
    graded++;
  }
  console.log(`Genre Grade groups: ${groups.size} genres, ${graded} pages.`);
}
