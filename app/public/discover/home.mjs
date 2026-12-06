// The cover-led home and Discover (SPEC-HOME, Juno, 23:30 UTC Nov 9), canonical for stoareads.com and the app. HTML
// strings, no DOM. The styles are home.css beside this file. What differs by site comes in `parts`:
//   cover(row, { width, eager, priority }) -> html   the toned cover box, real cover on top (never empty)
//   forms(by) -> [string]                            a byline's §7.2a ladder, fullest first (bylineForms(namesOf(by)))
//   search -> html                                   the site's search form
// A row is { id, title, by, path, ... } as the host's cover() takes it.
import { stoaGrade } from './stoa-grade.mjs';
import { waysItems, SUBJECT_LINKS } from './discover-parts.mjs';
import { GENRES, LEAD, MORE, ALL_GENRES_HREF } from './genres.mjs';
import { coverSrc } from './cover-box.js';

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// A title on a rail or a card is its main title: the words before a subtitle's colon (as on tiles).
const mainTitle = (t) => String(t || '').split(/:\s/)[0].trim();

/** One line the fit script steps down its ladder (shared/discover/fit.js): the fullest form drawn first. */
const fitted = (cls, forms) =>
  `<span class="${cls}"${forms.length > 1 ? ` data-forms="${esc(JSON.stringify(forms))}"` : ''}>${esc(forms[0] || '')}</span>`;

/** §2: "Try", then the suggestions as text links on one line that scrolls sideways, never wraps. */
/** Every cover on Home sits in an aria-hidden box beside its own visible title, so its alt text is never read: an empty
    alt keeps the image decorative and the page about 2.7 KB lighter under its 100 KiB budget (Forge, Nov 23). */
const deco = (html) => html.replace(/ alt="[^"]*"/g, ' alt=""');

export function tryLine(examples, href = (q) => `/browse?q=${encodeURIComponent(q)}`) {
  return `<div class="dh-try"><p>Try</p><ul>${examples.map((q) => `<li><a href="${esc(href(q))}">${esc(q)}</a></li>`).join('')}</ul></div>`;
}

/**
 * §2 and §6: the hero. On a wide screen, Stoa's best #1 to #5 fan out on the right, one link to the full list. A host
 * that has its own feature for the right column (stoareads.com's book of the month, R3-96) passes it as `side` html,
 * and the fan is not drawn.
 */
export function hero({ title, lede = '', examples, fan = [], fanHref = '/discover?ranked=1', side = '' }, parts) {
  const names = fan.map((r) => mainTitle(r.title)).join(', ');
  const right = side
    ? side
    : fan.length
    ? `<a class="dh-hfan" href="${esc(fanHref)}" aria-label="${esc(`Stoa’s best: ${names}`)}">${fan.map((r) => `<span class="dh-hc" aria-hidden="true">${deco(parts.cover(r, { width: 120, eager: true }))}</span>`).join('')}</a>`
    : '';
  return `<section class="w dh-hero" aria-labelledby="v-title"><div class="dh-hl"><h1 id="v-title">${esc(title)}</h1>${lede ? `<p class="dh-lede">${esc(lede)}</p>` : ''}${parts.search}${tryLine(examples)}</div>${right}</section>`;
}

/** §3: Stoa's best as a cover rail. The first cover is the page's LCP (unless the host's hero has its own, `lcp: false`); the first three load eagerly. */
export function bestRail(rows, parts, { href = '/discover?ranked=1', title = 'Stoa’s best', id = 'sb', lcp = true, eager = 3 } = {}) {
  if (!rows.length) return '';
  // Rows the host measured as tiles (r.tile) draw the rails' own card: proof line and the icon pair, like its siblings
  // (Juno on #569). The first cover is still the LCP and the first three load eagerly. Unmeasured rows keep the cover rail.
  if (rows[0].tile)
    return `<section class="w sec dh-best" aria-labelledby="${id}">${head2(id, title, { href, label: 'See all' })}<ul class="rail">${rows.map((r, i) => railTile(r, parts, { eager: i < eager, priority: lcp && i === 0 })).join('')}</ul></section>`;
  const li = rows
    .map((r, i) => {
      const t = mainTitle(r.title);
      return `<li><a class="dh-bk" href="${esc(r.path)}"><span class="dh-bc" aria-hidden="true">${deco(parts.cover(r, { width: 140, eager: i < eager, priority: lcp && i === 0 }))}</span><span class="dh-bt">${esc(t)}</span>${fitted('dh-ba', parts.forms(r.by))}</a></li>`;
    })
    .join('');
  return `<section class="w sec dh-best" aria-labelledby="${id}"><div class="sec-h"><h2 class="sh" id="${id}">${esc(title)}</h2><a href="${esc(href)}">See all</a></div><ul class="dh-rail">${li}</ul></section>`;
}

/** A featured Best of the year (Seph 23:02Z Nov 23, Juno): the year's top books as Home's rail, under one line on what
 * it is, at the top of Home and Discover on both sites. The host picks the rows (measured tiles) and when it shows. */
export const FEATURE_MAX = 8;
export const FEATURE_MIN = 5;
export function featureBand(rows, parts, { href, title, dek = '', id = 'bf' } = {}) {
  if (!href || !title || rows.length < FEATURE_MIN) return '';
  // Lazy like every other band's covers: it isn't the page's LCP, and Open Library covers must load lazily (seo.test).
  const rail = bestRail(rows.slice(0, FEATURE_MAX), parts, { href, title, id, lcp: false, eager: 0 });
  return rail.replace('class="w sec dh-best"', 'class="w sec dh-best dh-feat"').replace(/(<ul class="(?:rail|dh-rail)">)/, `${dek ? `<p class="dh-dek">${esc(dek)}</p>` : ''}$1`);
}

/** §4: Ways in as cards: a fan of the way's first three books over its label. `fans` maps a way's href to its rows. */
export function wayCards(fans, parts, { best, row = false, extra = [], counts = null, cls = '', skip = [], items: only = null } = {}) {
  // Discover (DZ-1, DZ-6): the collections, a lone person's list and the Society join the six as tiles, each with its
  // count. An item may bring its own fan rows; a row with no cover draws the typeset card. `items` draws just those
  // (Discover's By topic group).
  const items = (only || [...waysItems(best), ...extra]).filter((w) => !skip.includes(w.href)); // a host's rail that already shows a way's books (Home v2) skips its tile
  // Juno on #679: a cover an earlier tile already fans is skipped for the next book in the way's own order, so the row
  // never shows one book twice; a way left with no fresh cover keeps its own first three.
  const used = new Set();
  const li = items
    .map((w) => {
      // R3-45 (Juno): the first three books that have a real cover (a list row carries its Open Library id as `cover`);
      // one or two when that's all there is; the typeset card, with its title showing, only when none has one.
      const all = (w.rows || fans.get(w.href) || []).map((r) => (r.coverSrc || !r.cover ? r : { ...r, coverSrc: coverSrc(String(r.cover)) }));
      const withCover = all.filter((r) => r.coverSrc);
      const book = (r) => r.path || r.id || r.coverSrc;
      const fresh = withCover.filter((r) => !used.has(book(r))).slice(0, 3);
      const covered = fresh.length ? fresh : withCover.slice(0, 3);
      for (const r of covered) used.add(book(r));
      const rows = covered.length ? covered : all.slice(0, 1);
      const fan = rows.map((r) => `<span class="dh-fc${covered.length ? '' : ' dh-fc-t'}">${deco(parts.cover(r, { width: 56 }))}</span>`).join('');
      const n = counts ? w.count || counts.get(w.href) : null;
      return `<li><a class="dh-way" href="${esc(w.href)}" aria-description="${esc(w.gloss)}"><span class="dh-fan" aria-hidden="true">${fan}</span><span class="dh-wl">${esc(w.label)}</span>${n ? `<span class="dh-wn">${n.startsWith('<!--') ? n : esc(n)}</span>` : ''}</a></li>`;
    })
    .join('');
  // row (UX-06, Juno): Home's one row, all six reachable. Below 1024 it scrolls sideways like the other rails.
  const c = `dh-ways${cls ? ` ${cls}` : ''}`;
  return row ? `<ul class="${c} dh-wrow" aria-label="Ways in">${li}</ul>` : `<ul class="${c}">${li}</ul>`;
}

/** "40 books": a Ways in tile's count (DZ-1, D5). */
export const booksCount = (n) => (n ? `${n} ${n === 1 ? 'book' : 'books'}` : '');

/** §5: all 13 subjects as cover tiles, each led by its #1 ranked book. `tops` maps a subject id to that row. */
export function subjectTiles(tops, parts) {
  const li = SUBJECT_LINKS.map((s) => {
    const r = tops.get(s.id);
    return `<li><a class="dh-sj" href="${esc(s.href)}">${r ? `<span class="dh-sc" aria-hidden="true">${deco(parts.cover(r, { width: 40 }))}</span>` : '<span class="dh-sc" aria-hidden="true"></span>'}<span class="dh-sl">${esc(s.label)}</span></a></li>`;
  }).join('');
  return `<ul class="dh-subj">${li}</ul>`;
}

/** One genre tile: Theo's tile book and the genre's short name. */
function genreTile(g, tops, parts) {
  const r = tops.get(g.id);
  return `<li><a class="dh-sj" href="${esc(g.href)}">${r ? `<span class="dh-sc" aria-hidden="true">${deco(parts.cover(r, { width: 48 }))}</span>` : '<span class="dh-sc" aria-hidden="true"></span>'}<span class="dh-sl">${esc(g.short)}</span></a></li>`;
}

/**
 * SPEC-GENRES-SWITCH §2: the lead eight genres as cover tiles, by their short names, each fronted by Theo's tile book
 * (`tops` maps a genre id to that row). Home closes the block with one row, "All genres", to Discover's block;
 * Discover (`more`) lists the other eleven under "More genres" as plain text links instead, so all 19 are there.
 * `lead` cuts Home to the first few lead genres (UX-06: Home shows 4, then "All genres"; Discover keeps all eight).
 */
export function genreTiles(tops, parts, { more = false, lead = LEAD.length, row = false, all = false, allTop = null } = {}) {
  // Discover's index (DZ-1, PL19): all 19 as tiles in one grid, the lead eight first; no "More genres" text links.
  // R3-47 (Juno): a 20th tile, All books, fronted by the top book in Stoa's best with a real cover (`allTop`), so the grid never ends on one lone genre.
  if (all) return `<ul class="dh-subj dh-gn dz-gn">${GENRES.map((g) => genreTile(g, tops, parts)).join('')}${genreTile({ id: '', href: '/browse', short: 'All books' }, new Map([['', allTop]]), parts)}</ul>`;
  // Home's row (Juno, polish PL14, Seph 19:44): all 19 genres, the lead eight first in Genres v2 order, as a sideways
  // row built like Ways in; the section head carries "See all", so the row has no trailing link.
  if (row) return `<ul class="dh-subj dh-gn dh-wrow" aria-label="Genres">${GENRES.map((g) => genreTile(g, tops, parts)).join('')}</ul>`;
  const li = LEAD.slice(0, more ? LEAD.length : lead).map((g) => {
    const r = tops.get(g.id);
    return `<li><a class="dh-sj" href="${esc(g.href)}">${r ? `<span class="dh-sc" aria-hidden="true">${deco(parts.cover(r, { width: 40 }))}</span>` : '<span class="dh-sc" aria-hidden="true"></span>'}<span class="dh-sl">${esc(g.short)}</span></a></li>`;
  }).join('');
  const tiles = `<ul class="dh-subj dh-gn">${li}</ul>`;
  // Home's cut block (UX-06, Juno) says "All genres": no count to go stale; Discover's block shows all 19 at once.
  if (!more) return `${tiles}<p class="dh-all"><a href="${esc(ALL_GENRES_HREF)}">All genres</a></p>`;
  return `${tiles}<h3 class="dh-mh">More genres</h3><ul class="dh-mg">${MORE.map((g) => `<li><a href="${esc(g.href)}">${esc(g.short)}</a></li>`).join('')}</ul>`;
}

// ---- The rails below the subjects: Today's book, Award winners, the path, Recently published, Start here ----
// Each book once (the host dedupes). A row here is the home-rows.json row: { id, title, by, path, proof, ... } plus the
// fields the build measured, so no site measures text again:
//   tile   { t, tc, p, pc, by }  a tile's title (tc 't4'/'t5' when it takes 4 or 5 lines), its proof line (pc 't4'),
//                                and its byline (the §7.2a form that fits two lines) as [space, text, keep whole] pieces
//   today  { t, p }              Today's book: its title and short proof line
// `parts` adds:
//   acts(row) -> html            Want to read, the one status control (empty for a book the app can't save)
//   buy(row) -> html             Today's book: Buy on Amazon and the page's one disclosure, or ''
// HTML attributes here escape ' as well, as stoareads.com's pages always have.
const esc2 = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cls = (c) => (c ? ` class="${c}"` : '');
/** A tile's byline from its pieces, [space before, text, 0]: plain text that wraps between words; a join ("and") carries
 *  its own no-break space to the next name (R3-29). Text only, never HTML. */
const tileBy = (parts) => (parts || []).map(([sp, t]) => `${sp ? ' ' : ''}${esc2(t)}`).join('');

/** Vera's same-book check (WS-53): which book a card is and the proof line it shows (empty: none). */
const hook = (r) => ` data-book-id="${esc2(r.id)}" data-proof="${esc2(r.proof || '')}"`;

/** The Stoa grade's line (SPEC-STOA-GRADE): a row's `grade` (1-5) when the build gave one, else nothing at all. */
const gradeLine = (r) => {
  const g = stoaGrade(r.grade);
  return g ? `<p class="stg-l">${g}</p>` : '';
};

/** A section heading with its one link. */
export const head2 = (id, title, link = null) =>
  `<div class="sec-h"><h2 class="sh" id="${id}">${esc2(title)}</h2>${link ? `<a href="${esc2(link.href)}">${esc2(link.label)}</a>` : ''}</div>`;

/** One book tile (SPEC-SHELL §7, WS-54): cover, title with its author under it, proof and the actions, four slots on the
 * rail's subgrid; the author sits right under the title, not on a row line (PL9, Juno on #569). */
export function railTile(r, parts, { width = 168, eager = false, priority = false } = {}) {
  const t = r.tile || {};
  const proof = t.p != null ? `<p class="tr"><span${cls(t.pc)}>${esc2(t.p)}</span></p>` : '';
  const o = eager || priority ? { width, eager, priority } : { width };
  return `<li class="card"${hook(r)}><a class="cv-a" href="${esc2(r.path)}" tabindex="-1" aria-hidden="true">${deco(parts.cover(r, o))}</a><div class="tb"><h3 title="${esc2(r.title)}"${cls(t.tc)}><a class="t-a" href="${esc2(r.path)}">${esc2(t.t)}</a></h3><p class="by" title="${esc2(r.by || '')}">${tileBy(t.by)}</p></div><div class="pf">${gradeLine(r)}${proof}</div><div class="sv-ri">${parts.acts(r, { icon: true })}</div></li>`;
}

/** Today's book as one row (SPEC-PRE-SPRINT A): cover 72×108, title, authors, the short proof, the actions, then Buy.
 *  Book of the month draws this row too. Neither carries the Stoa grade: they are editorial picks, not ranked lists, so a
 *  grade there would either grade our own pick or contradict it (Juno, R3-84, Nov 21). The book page and ranked rows keep it. */
export function todayRow(r, parts) {
  const t = r.today || {};
  const acts = parts.acts(r);
  return `<li class="brow"${hook(r)}><a class="cv-a" href="${esc2(r.path)}" tabindex="-1" aria-hidden="true">${deco(parts.cover(r, { width: 72 }))}</a><div class="rt"><h3 title="${esc2(r.title)}"><a class="t-a" href="${esc2(r.path)}">${esc2(t.t)}</a></h3><p class="by" title="${esc2(r.by || '')}">${esc2(r.by || '')}</p>${
    t.p != null ? `<p class="tr"><span>${esc2(t.p)}</span></p>` : ''
  }</div>${acts ? `<div class="sv-ri">${acts}</div>` : ''}${parts.buy?.(r) || ''}</li>`;
}

/**
 * By prize (Juno, polish PL10): a small label on its own line, then the prizes as a sideways row of tiles like Ways in
 * and Genres, each the prize's name and its book count ({ name, href, n }; a host without counts shows names only).
 */
export function prizeRow(prizes) {
  const count = (n) => (n ? `<span class="dh-pc">${n} ${n === 1 ? 'book' : 'books'}</span>` : '');
  // R3-81 (Juno, SPEC-BY-PRIZE): each tile is a small plaque, a short rule on top, the name, the count at the foot. No
  // laurel: a laurel means only a member's own rating (Juno, 18:23). Six prizes or fewer fill the column from 1024px.
  return `<p class="dh-pzl" id="pz">By prize</p><ul class="dh-wrow dh-pzr${prizes.length <= 6 ? ' dh-pzg' : ''}" aria-labelledby="pz">${prizes.map((p) => `<li><a class="dh-pz" href="${esc2(p.href)}"${p.full && p.full !== p.name ? ` aria-label="${esc2(p.full)}${p.n ? `, ${p.n} ${p.n === 1 ? 'book' : 'books'}` : ''}" title="${esc2(p.full)}"` : ''}><span class="dh-pm" aria-hidden="true"></span><span class="dh-pn">${esc2(p.name)}</span>${count(p.n)}</a></li>`).join('')}</ul>`;
}

/**
 * The rails (SPEC-HOME §1's order, no subtitles). `s`: { lead, awards, path: { href, steps: [{ stage, row }] }, recent,
 * start } as rows; `prizes` the By prize chips ({ name, href }); `links` the See all targets.
 */
export function homeRails(s, parts, { prizes = [], links = {} } = {}) {
  const out = [];
  if (s.lead)
    out.push(`
      <section class="w sec td-r" aria-labelledby="td">${head2('td', 'Today’s book')}<ul class="rank one">${todayRow(s.lead, parts)}</ul></section>`);
  const rail = (id, title, rows, link, extra = '') =>
    rows?.length
      ? `
      <section class="w sec" aria-labelledby="${id}">${head2(id, title, link)}<ul class="rail">${rows.map((r) => railTile(r, parts)).join('')}</ul>${extra}</section>`
      : '';
  out.push(
    rail(
      'aw',
      'Award winners',
      s.awards,
      links.awards ? { href: links.awards, label: 'See all' } : null,
      prizes.length ? prizeRow(prizes) : '',
    ),
  );
  // The path shows only whole: every stage has its book (DESIGN-C §4.2a).
  const steps = s.path?.steps || [];
  if (steps.length && steps.every((x) => x.row))
    out.push(`
      <section class="w sec" aria-labelledby="sp">${head2('sp', 'A modern Stoic path', { href: s.path.href, label: 'See all' })}<ol class="path">${steps
        .map(
          ({ stage, row }) =>
            `<li${hook(row)}><a href="${esc2(row.path)}" tabindex="-1" aria-hidden="true">${deco(parts.cover(row, { width: 128 }))}</a><p class="st">${esc2(stage)}</p><h3 title="${esc2(row.title)}"><a class="t-a" href="${esc2(row.path)}">${esc2(row.title)}</a></h3></li>`,
        )
        .join('')}</ol></section>`);
  out.push(rail('rp', 'Recently published', s.recent, links.recent ? { href: links.recent, label: 'See all' } : null));
  // Start here stays for now (WS-57).
  out.push(rail('sh', 'Start here', s.start, links.start ? { href: links.start, label: 'See all' } : null));
  return out.join('');
}
