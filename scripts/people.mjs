// People (sprint-6/specs/PEOPLE-AND-LISTS.md §1–§3, Juno): the People index at /people, a person's page at
// /people/<slug>, and the book page's "Recommended by N people". Built only from the published evidence
// (data/evidence/published, already through Theo's terms check, the matcher and Vera's sample), so every
// name carries its source link and the source's own date. Typeset monograms, never photos.
//
// THE switch. Phase 1 is on: launch with the picks already verified.
//   'off'      nothing is built.
//   'preview'  /people and /people/<slug> are built with noindex: not in the sitemap or published-urls.txt,
//              and nothing on the site links to them. Book pages are unchanged.
//   'on'       the pages may be indexed, and book pages show "Recommended by N people" in place of
//              "Recommended on", each name linking to the person's page, and the Discover menus link People (§6).
// STOA_PEOPLE=off|preview|on overrides it for one build (stills, tests). Rolling back is this one line and a rebuild.
import { RECOMMENDED, sourceLabel } from './evidence.mjs';

export const PEOPLE = 'on'; // Phase 1 is on
const MODES = new Set(['off', 'preview', 'on']);
// Shows whose guests stay off the People pages and "Recommended by" for now (Theo, 19:45 UTC Nov 22): Lenny's Podcast
// guest picks publish as evidence but wait for a later phase here. Remove a show_id to let its guests in.
export const PEOPLE_HOLD_SHOWS = new Set(['show:lennys-podcast', 'yt:lennys-podcast']); // RSS and YouTube ids (Theo)
export const peopleMode = (env = process.env) => (MODES.has(env.STOA_PEOPLE) ? env.STOA_PEOPLE : PEOPLE);

export const INDEX_MIN = 3; // a person's page and tile need at least 3 verified picks (§1; Atlas, 16:52 UTC Nov 22)
// Tech builders (founders, operators, engineers, product people, investors) get a page from one cited pick:
// the North Star readers want their picks, and most have only one or two on record.
export const TECH_INDEX_MIN = 1;
/** Whether a person gets a page (and a tile, and a link). */
export const hasPage = (p) => Boolean(p.slug) && p.books.length >= (TECH_GROUPS.has(p.group) ? TECH_INDEX_MIN : INDEX_MIN);
export const SHOW = 5; // §3: rows before "Show all N"
export const INDEX_PER = 240; // the People index's tiles a page (every page stays under 100 KB)
export const PEOPLE_PER = 24; // a person's page shows this many books a page (every page stays under 100 KB)
export const peoplePath = (slug) => (slug ? `/people/${slug}` : '/people');

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const year = (iso) => String(iso).slice(0, 4);
const host = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const count = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** "Patrick Collison" → "PC"; "Antulio Echevarria II" → "AE"; "Cher" → "C". */
export function initials(name) {
  const words = String(name || '')
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((w) => w && !/^(jr|sr|ii|iii|iv|phd|md)$/i.test(w));
  if (!words.length) return '';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return `${first}${last}`.toUpperCase();
}

/** A typeset monogram (§1): initials set like the typeset cover, at 64 or 32 px. Decorative: the name is beside it. */
export const monogram = (name, size = 64) => `<span class="mono mono-${size}" aria-hidden="true"><b>${esc(initials(name))}</b></span>`;

/**
 * The people behind the published recommendations: [{ slug, name, books: [{ id, cites }], sources }], one per person,
 * from ev.byWork. Only recommendations (never readings or discussion), only books with a page on Stoa (`has(id)`), and
 * never a person's own book (`authors(id)` are the book's author names), nor a pick from a held show (`hold`). cites are newest first.
 */
export function peopleOf(ev, { has = () => true, authors = () => [], hold = PEOPLE_HOLD_SHOWS } = {}) {
  const by = new Map();
  for (const [id, list] of ev?.byWork || []) {
    if (!has(id)) continue;
    const own = new Set(authors(id).map(norm));
    for (const l of list) {
      if (!RECOMMENDED[l.type] || !l.who || !/^https:\/\//.test(l.url || '')) continue;
      if (own.has(norm(l.who))) continue;
      if (l.showId && hold.has(l.showId)) continue; // a held show's guests wait (PEOPLE_HOLD_SHOWS)
      // A person with no slug still counts on a book page, by name; only a slug can have a page.
      const key = l.whoSlug || `name:${norm(l.who)}`;
      const p = by.get(key) || by.set(key, { key, slug: l.whoSlug || null, name: l.who, role: null, roleShort: null, group: null, lead: null, books: new Map() }).get(key);
      p.role ||= l.whoRole || null;
      p.roleShort ||= l.whoRoleShort || null;
      p.group ||= l.whoGroup || null;
      p.lead ||= l.whoLead || null;
      const b = p.books.get(id) || p.books.set(id, { id, cites: [] }).get(id);
      b.cites.push(l);
    }
  }
  return [...by.values()].map((p) => {
    const books = [...p.books.values()].map((b) => ({ ...b, cites: b.cites.sort((x, y) => y.published.localeCompare(x.published)) }));
    const sources = new Map();
    for (const b of books)
      for (const l of b.cites)
        if (!sources.has(l.url)) sources.set(l.url, { url: l.url, title: l.title || sourceLabel(l) || host(l.url), site: l.show && l.show !== l.title ? l.show : host(l.url), date: l.published });
    return { key: p.key, slug: p.slug, name: p.name, role: p.role, roleShort: p.roleShort, group: p.group, lead: p.lead, books, sources: [...sources.values()].sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'en')) };
  });
}

/** The tech practitioners the People pages lead with (MISSION.md Audience), by Theo's `group`. */
export const TECH_GROUPS = new Set(['founder', 'operator', 'engineer', 'product', 'investor']);
export const isTech = (p) => TECH_GROUPS.has(p.group);
/** A card's lead tier (namesById): 0 lead:yes, 1 the tech group, 2 everyone else, 3 lead:no. */
export const leadTier = (p) => (p.lead === 'yes' ? 0 : p.lead === 'no' ? 3 : isTech(p) ? 1 : 2);
/** §1 order: tech practitioners first, then most verified picks, then name. Only people with INDEX_MIN or more. */
export const indexPeople = (people) =>
  people.filter(hasPage).sort((a, b) => isTech(b) - isTech(a) || b.books.length - a.books.length || a.name.localeCompare(b.name, 'en'));
/** A person's role line (§1, §2), their own source's words, never reworded (Theo); '' without one. */
/**
 * The role a tile or row shows (Juno, #687): Theo's short role when the register has one, else the source's role up to
 * its first comma, semicolon or spaced dash outside brackets, a whole clause in the source's own words, never cut mid-phrase or with an
 * ellipsis ("American entrepreneur, investor, and …" → "American entrepreneur"). The person page shows the whole role.
 */
// A break only outside brackets: "SaaS founder (KISSmetrics, Crazy Egg), investor" keeps its whole bracket.
const BREAK = /\s*[,;]\s*|\s+[-–—]\s*|\s*[–—]\s+/y;
const firstClause = (role) => {
  let depth = 0;
  for (let i = 0; i < role.length; i += 1) {
    const c = role[i];
    if (c === '(' || c === '[') depth += 1;
    else if ((c === ')' || c === ']') && depth) depth -= 1;
    else if (!depth) {
      BREAK.lastIndex = i;
      if (BREAK.test(role)) return role.slice(0, i);
    }
  }
  return role;
};
export const shortRole = (p) => p.roleShort || (p.role ? firstClause(p.role).trim() || null : null);
const roleLine = (p, cls) => (shortRole(p) ? `<span class="${cls}">${esc(shortRole(p))}</span>` : '');

/** The proof slot's source (§2): "Five Books, 2019 ↗", a link opening in the same tab. */
export const citeLink = (l) =>
  `<a class="pp-cite" href="${esc(l.url)}">${esc([sourceLabel(l), year(l.published)].filter(Boolean).join(', '))}<span aria-hidden="true">&nbsp;↗</span></a>`;

/** /people's Featured lists (Juno, #714): the role lists, then four Best of lists for tech readers; one rule at every width. */
export const FEATURED_SLUGS = ['tech-picks', 'business', 'technology', 'investing'];
/** Featured lists on /people, before its All lists link. */
export const FEATURED_MAX = 6;
export function featuredLists(lists) {
  const by = new Map(lists.map((l) => [l.href, l]));
  // Six at most (People 2b): role lists first, then the Best of lists in FEATURED_SLUGS order fill what is left. With
  // the investors list shipping (Dec 2) that is three and three, and Investing gives its place to What investors recommend.
  return [...lists.filter((l) => l.group === 'people'), ...FEATURED_SLUGS.map((s) => by.get(`/best/${s}`)).filter(Boolean)].slice(0, FEATURED_MAX);
}

/** The People index's <main> (§1). Role chips wait for role lines in the data (§1: only groups of 5 or more). */
export function peopleIndexMain(all, parts, { page = 1, featured = [] } = {}) {
  // Featured lists (People 2b, scope ruling 02:27Z Nov 24): the lists built from these people's picks, as /best's index
  // rows (one component). Nothing new to rank: each is a Best of list that already cleared its own minimum.
  const fl = featured.length
    ? `
        <section class="pp-fl bi-g" aria-labelledby="pp-f"><h2 class="sh" id="pp-f">Featured lists</h2><ul class="best-idx">${featured
          .map((l) => `<li><a href="${esc(l.href)}"><span class="bi-l">${esc(l.label)}</span><span class="bi-n">${esc(count(l.n, 'book', 'books'))}</span></a>${l.gloss ? `<span class="bi-d">${esc(l.gloss)}</span>` : ''}</li>`)
          .join('')}</ul><p class="pp-all"><a href="/best">All lists</a></p></section>`
    : '';
  const pages = Math.max(1, Math.ceil(all.length / INDEX_PER));
  const people = all.slice((page - 1) * INDEX_PER, page * INDEX_PER);
  const at = (n) => `${peoplePath('')}${n > 1 ? `/page/${n}` : ''}`;
  const pager =
    pages > 1
      ? `
        <nav class="pp-pager" aria-label="Pages">${page > 1 ? `<a href="${at(page - 1)}" rel="prev">Previous</a>` : ''}<span>Page ${page} of ${pages}</span>${page < pages ? `<a href="${at(page + 1)}" rel="next">Next</a>` : ''}</nav>`
      : '';
  const tiles = people
    .map(
      (p) =>
        `<li><a class="pp-tile" href="${esc(peoplePath(p.slug))}">${monogram(p.name, 64)}<span class="pp-tn">${esc(p.name)}</span>${roleLine(p, 'pp-tr')}<span class="pp-tm">${esc(count(p.books.length, 'book', 'books'))}</span></a></li>`,
    )
    .join('');
  return `    <main id="main">
      <section class="w pp" aria-labelledby="pp-t">
        <h1 id="pp-t">People</h1>
        <p class="pp-lede">${all.some(isTech) ? 'The books founders, operators, engineers and investors recommend' : 'The books they recommend'}, with where they said it.</p>
        <p class="pp-n">${esc(count(all.length, 'person', 'people'))}${all.some(isTech) ? ', with tech builders first' : ', most picks first'}.</p>
${fl}${fl ? `
        <h2 class="sh pp-ph" id="pp-p">Everyone</h2>` : ''}
        <ul class="pp-grid" role="list"${fl ? ' aria-labelledby="pp-p"' : ''}>${tiles}</ul>${pager}
      </section>
    </main>
`;
}

/**
 * A person's page's <main> (§2): monogram, name, "12 books recommended, from 3 sources", the books as the standard row
 * in Stoa's order with the source in the proof slot, then Sources. `rows` are [{ row, cite }] already sorted.
 */
export function personPageMain(p, rows, parts, { page = 1 } = {}) {
  const pages = Math.max(1, Math.ceil(rows.length / PEOPLE_PER));
  const shown = rows.slice((page - 1) * PEOPLE_PER, page * PEOPLE_PER);
  const at = (n) => `${peoplePath(p.slug)}${n > 1 ? `/page/${n}` : ''}`;
  const pager =
    pages > 1
      ? `
        <nav class="pp-pager" aria-label="Pages">${page > 1 ? `<a href="${at(page - 1)}" rel="prev">Previous</a>` : ''}<span>Page ${page} of ${pages}</span>${page < pages ? `<a href="${at(page + 1)}" rel="next">Next</a>` : ''}</nav>`
      : '';
  const sources = p.sources
    .map(
      (s) =>
        `<li><a class="pp-sl" href="${esc(s.url)}" rel="noopener noreferrer"><span class="pp-st">${esc(s.title)}</span><span class="pp-sm">${esc([s.site !== s.title ? s.site : '', day(s.date)].filter(Boolean).join(', '))}</span><span class="vh">, opens the source</span></a></li>`,
    )
    .join('');
  return `    <main id="main">
      <section class="w pp pp-person" aria-labelledby="pp-t">
        <div class="pp-head">${monogram(p.name, 64)}<div>
          <h1 id="pp-t">${esc(p.name)}</h1>${p.role ? `
          <p class="pp-role">${esc(p.role)}</p>` : ''}
          <p class="pp-facts">${esc(`${count(rows.length, 'book', 'books').replace(' ', '\u00a0')} recommended, from\u00a0${count(p.sources.length, 'source', 'sources').replace(' ', '\u00a0')}`)}</p>
        </div></div>
        <h2 class="vh">Their books</h2>
        <ol class="rank lp-list pp-list" role="list">${shown.map(({ row, cite }) => parts.bookRow({ ...row, cite }, {})).join('')}</ol>${pager}${
          page === 1
            ? `
        <section class="pp-srcs" aria-labelledby="pp-s"><h2 id="pp-s">Sources</h2><ul role="list">${sources}</ul></section>`
            : ''
        }
        <p class="pp-back"><a href="${peoplePath('')}">All people</a></p>
        ${parts.credit}
      </section>
    </main>
`;
}

/**
 * A book page's "Recommended by N people" (§3), or '' when nobody did. `byPerson` is byPersonIndex(peopleOf(...)).
 * A name links to the person's page when they have one (hasPage), else to `elsewhere(slug)` (their older /by/ page)
 * when that exists, else it is plain text: never a dead end.
 */
export function recommendedBy(id, byPerson, { elsewhere = () => null } = {}) {
  const rows = [];
  for (const p of byPerson.values()) {
    const b = p.booksById.get(id);
    if (b) rows.push({ p, l: b.cites[0] });
  }
  if (!rows.length) return '';
  // Tech-group people first, then newest source, then name (Juno, #693), so the list leads with the proof line's lead.
  rows.sort((a, b) => isTech(b.p) - isTech(a.p) || b.l.published.localeCompare(a.l.published) || a.p.name.localeCompare(b.p.name, 'en'));
  const row = ({ p, l }) =>
    `<li>${monogram(p.name, 32)}<div class="rb-t">${hasPage(p) || (p.slug && elsewhere(p.slug)) ? `<a class="rb-n" href="${esc(hasPage(p) ? peoplePath(p.slug) : elsewhere(p.slug))}">${esc(p.name)}</a>` : `<span class="rb-n">${esc(p.name)}</span>`}${shortRole(p) ? `<p class="rb-r">${esc(shortRole(p))}</p>` : ''}<p class="rb-m"><a href="${esc(l.url)}" rel="noopener noreferrer">${esc([sourceLabel(l), day(l.published)].filter(Boolean).join(', '))}<span aria-hidden="true">&nbsp;↗</span></a></p></div></li>`;
  const head = rows.slice(0, SHOW).map(row).join('');
  const rest = rows.slice(SHOW).map(row).join('');
  const n = rows.length;
  return `
          <section class="rb" aria-labelledby="rb-title">
            <h2 class="sh" id="rb-title">Recommended by ${n === 1 ? '1 person' : `${n} people`}</h2>
            <ul class="rb-l" role="list">${head}</ul>${
              rest
                ? `
            <details class="rb-more"><summary>Show all ${n}</summary><ul class="rb-l" role="list">${rest}</ul></details>`
                : ''
            }
          </section>`;
}

/**
 * Each book's verified recommenders by name, in Recommended by's order (newest source first, then name): the names the
 * card's proof line counts (PEOPLE-AND-LISTS §4), so a card and its book page's section always agree.
 */
export function namesById(people) {
  // The lead name is the one a tech reader knows best (Juno, #687; editorial since Nov 24, pick counts were the wrong
  // stand-in): (a) Theo's lead:yes, tech group first; (b) the tech group; (c) everyone else; (d) lead:no never leads while
  // anyone else fits. Within a tier, the most verified picks, then name.
  const rows = new Map();
  for (const p of people) for (const b of p.books) (rows.get(b.id) || rows.set(b.id, []).get(b.id)).push({ name: p.name, tier: leadTier(p), tech: isTech(p) ? 0 : 1, n: p.books.length });
  return new Map([...rows].map(([id, r]) => [id, r.sort((a, b) => a.tier - b.tier || a.tech - b.tech || b.n - a.n || a.name.localeCompare(b.name, 'en')).map((x) => x.name)]));
}

/**
 * Each book's recommenders by Theo's `group` (founder, investor, engineer, ...): { [group]: [names] }, most verified picks
 * first, then name. What the role lists (best-lists.mjs ROLE_LISTS) pick and prove with. People without a group are left out.
 */
export function namesByGroup(people) {
  const rows = new Map();
  for (const p of people) {
    if (!p.group) continue;
    for (const b of p.books) {
      const g = rows.get(b.id) || rows.set(b.id, {}).get(b.id);
      (g[p.group] ||= []).push({ name: p.name, tier: leadTier(p), n: p.books.length });
    }
  }
  const sorted = (r) => r.sort((a, b) => a.tier - b.tier || b.n - a.n || a.name.localeCompare(b.name, 'en')).map((x) => x.name); // lead tier first (Juno, Nov 24)
  return new Map([...rows].map(([id, g]) => [id, Object.fromEntries(Object.entries(g).map(([k, r]) => [k, sorted(r)]))]));
}

/** peopleOf's list keyed for recommendedBy. */
export const byPersonIndex = (people) => new Map(people.map((p) => [p.key, { ...p, booksById: new Map(p.books.map((b) => [b.id, b])) }]));

/** The pages whose card leads a tech reader sees first (Juno, Nov 24): Home's variants and the Featured lists. */
export const LEAD_CHECKED = (path) => /^site\/(?:index\.html|_home\/\d+\.txt|best\/(?:founders-recommend|builders-recommend|investors-recommend|tech-picks|business|technology|investing)\/index\.html)$/.test(path);

/**
 * Card leads on those pages that rest on one verified pick from someone Theo hasn't flagged (Juno, Nov 24): a new
 * one-off guest is caught at intake, not later by hand. A lead:no name leading alone is a decision already made, so it passes. [{ path, name, picks }], one per page and name.
 */
export function oneOffLeads(pages, people) {
  const by = new Map(people.map((p) => [p.name, p]));
  const un = (s) => s.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const out = [];
  for (const [path, html] of pages) {
    const seen = new Set();
    for (const m of String(html).matchAll(/data-proof="Recommended by ([^"]+?)(?: and [^"]*)?"/g)) {
      const name = un(m[1]);
      const p = by.get(name);
      if (seen.has(name) || !p || p.books.length > 1 || p.lead) continue; // flagged either way: an editorial call made
      seen.add(name);
      out.push({ path, name, picks: p.books.length });
    }
  }
  return out;
}
