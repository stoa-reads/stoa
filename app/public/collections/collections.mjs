// Collection, best-of-year and prize pages (DESIGN-C §4.2, §4.2a, §4.5; DIRECTION §16), canonical for stoareads.com and
// the app (queue #6). Each renderer takes one page's rows.json (shape below, `check()` validates it) and returns that
// page's <main> as an HTML string: no DOM, no fs, no clock. Every field is escaped here; every href is a same-site path
// built here or by `parts`, except a prize year's official list, which must be https (or null: no link).
//
// What differs by site comes in `parts`:
//   cover({ src, title, by, subject, width, eager }) -> html   the toned cover box with the real cover on top
//   coverSrc(token) -> url | ''                                 an index cover token as an image URL (cover-box.js)
//   acts(row) -> html                                           Save and "I've read it" for a saveable row
//   bookRow(row, { n, best }) -> html                           a ranked row (/best only)
//   credit                                                      the cover credit line
//
// rows.json, v 1. A row: { id, title, by, year (a number, or a pick's words: "c. 180"), path, cover, subject, proof, saveable } and, by page, why and kicker (and tr on Best of rows)
// (hand, path) or status (prize). Pages: { v, kind: 'hand', id, label, reason, rows } | { v, kind: 'path', id, label,
// reason, stages: [{ name, line, rows }] } | { v, kind: 'prize', name, slug, n, years: [{ year, url, rows }],
// others: [{ name, slug }] } | { v, kind: 'best', year, title, as_of, rows, others: [{ year, n }] }
// | { v, kind: 'best', slug, title, lede, how, as_of, rows, others: [{ year, n }], lists: [{ slug, label }] } (a Best of list)
// | { v, kind: 'person', slug, name, kicker, facts, how, n, groups: [{ title, url, date, where, reported, rows }],
// others: [{ slug, name, n, covers }] } (a group's row may be { plain: true, title, by, why }: a pick with no page on Stoa)
// | { v, kind: 'like', seed, rows (each with its reason as why), more: { label, href, rows } | null } (SPEC-LIST-PAGES).

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const count = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'book' : 'books'}`;
export const PER_PAGE = 20;
export const collectionPath = (id) => `/collection/${id}`;
export const prizePath = (slug) => `/prize/${slug}`;
export const bestPath = (year) => `/best/${year}`;
export const STATUS = { winner: 'Won', finalist: 'Finalist', shortlist: 'Shortlisted', longlist: 'Longlisted' };

/** The family of a prize ("NBCC Award" for "NBCC Award, Biography"), or null for a prize with one category. */
export const familyOf = (name) => (String(name).includes(', ') ? String(name).split(', ')[0] : null);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const longDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : '';
};
// An earlier year is linked only with 12 or more books, the Best of lists' own floor (Seph 03:54 UTC Nov 23: the years
// after 2010 were missing at Juno's 25, #311); the current year always is.
export const OTHER_YEAR_MIN = 12;

// ---- rows.json -----------------------------------------------------------------------------------------------------

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SAME_SITE = /^\/[a-z0-9][a-z0-9/._-]*$/i; // a path on this site: no scheme, no host, no "//", no quotes
const TOKEN = /^(?:[1-9]\d{0,9}|g[12]:[A-Za-z0-9_-]{6,20})$/;
// A genre id as data/catalog/genres.json writes them (shared/discover/genres.mjs lists the 19).
const GENRE = /^[a-z][a-z-]{1,40}$/;
const SUBJECT = new Set(['history', 'lives', 'society', 'politics', 'economics', 'nature', 'science', 'technology', 'health', 'mind', 'philosophy', 'arts', 'business']);
const text = (v, max = 2000) => typeof v === 'string' && v.length <= max;
const opt = (v, ok) => v === null || v === undefined || ok(v);

/** A prize year's official list: https on the default port, with no user name or password (Forge). */
export function officialList(url) {
  if (typeof url !== 'string' || url.length > 2000 || !url.startsWith('https://') || /[\s"'<>\\]/.test(url)) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && Boolean(u.hostname);
  } catch {
    return false;
  }
}

/** Throws with the first problem, else returns `page`. The app runs this on every rows.json it fetches. */
export function check(page) {
  const fail = (m) => {
    throw new Error(`rows.json: ${m}`);
  };
  const row = (r, where) => {
    if (!r || typeof r !== 'object') fail(`${where}: not a row`);
    if (!SLUG.test(r.id || '')) fail(`${where}: bad id`);
    if (!text(r.title, 400) || !r.title.trim()) fail(`${r.id}: no title`);
    if (!opt(r.by, (v) => text(v, 400))) fail(`${r.id}: bad by`);
    if (!opt(r.year, (v) => Number.isInteger(v) || text(v, 60))) fail(`${r.id}: bad year`);
    if (!SAME_SITE.test(r.path || '') || r.path.includes('//')) fail(`${r.id}: path must be a same-site path`);
    if (!opt(r.cover, (v) => TOKEN.test(v))) fail(`${r.id}: bad cover token`);
    if (!opt(r.subject, (v) => SUBJECT.has(v))) fail(`${r.id}: bad subject`);
    if (!opt(r.proof, (v) => text(v, 400))) fail(`${r.id}: bad proof`);
    if (typeof r.saveable !== 'boolean') fail(`${r.id}: saveable must be true or false`);
    for (const k of ['why', 'kicker']) if (!opt(r[k], (v) => text(v, 1000))) fail(`${r.id}: bad ${k}`);
    if (!opt(r.status, (v) => Object.hasOwn(STATUS, v))) fail(`${r.id}: bad status`);
    // The Stoa grade (SPEC-STOA-GRADE): a tier 1-5 only, never a score.
    if (!opt(r.grade, (v) => Number.isInteger(v) && v >= 1 && v <= 5)) fail(`${r.id}: bad grade`);
    // The home's measured fields (shared/discover/home.mjs homeRails): text only, and classes from a fixed set.
    const piece = (x) => Array.isArray(x) && x.length === 3 && (x[0] === '' || x[0] === ' ') && text(x[1], 200) && (x[2] === 0 || x[2] === 1);
    if (!opt(r.tile, (v) => text(v.t, 400) && /^(t[45])?$/.test(v.tc) && opt(v.p, (p) => text(p, 400)) && /^(t[45])?$/.test(v.pc) && Array.isArray(v.by) && v.by.every(piece))) fail(`${r.id}: bad tile`);
    if (!opt(r.today, (v) => text(v.t, 400) && opt(v.p, (p) => text(p, 400)))) fail(`${r.id}: bad today`);
    // A Best of row's measured proof line (collection-rows.mjs bestJsonRow): the wide line, and the phone's ('' for none).
    if (!opt(r.tr, (v) => text(v.w, 400) && v.w.trim() && text(v.n, 400))) fail(`${r.id}: bad tr`);
    // A Best of row's year-end picks, when they are its proof (collection-rows.mjs bestJsonRow): a name and an https list.
    if (!opt(r.ye, (v) => Array.isArray(v) && v.length && v.every((x) => x && text(x.name, 200) && x.name.trim() && /^https:\/\/[^\s"<>]+$/.test(String(x.url))))) fail(`${r.id}: bad ye`);
  };
  const rows = (list, where) => (Array.isArray(list) ? list.forEach((r, i) => row(r, `${where}[${i}]`)) : fail(`${where}: not a list`));
  if (page?.v !== 1) fail('expected v 1');
  if (page.kind === 'hand' || page.kind === 'path') {
    if (!SLUG.test(page.id || '') || !text(page.label, 200) || !text(page.reason, 1000)) fail('bad collection header');
    if (page.kind === 'hand') rows(page.rows, 'rows');
    else if (!Array.isArray(page.stages)) fail('stages: not a list');
    else page.stages.forEach((st, i) => (text(st?.name, 200) && text(st.line, 1000) ? rows(st.rows, `stages[${i}].rows`) : fail(`stages[${i}]: bad stage`)));
  } else if (page.kind === 'prize') {
    if (!text(page.name, 300) || !SLUG.test(page.slug || '') || !Number.isInteger(page.n)) fail('bad prize header');
    if (!Array.isArray(page.years)) fail('years: not a list');
    page.years.forEach((y, i) => {
      if (!Number.isInteger(y?.year) || !(y.url === null || officialList(y.url))) fail(`years[${i}]: bad year or official list url`);
      rows(y.rows, `years[${i}].rows`);
    });
    if (!Array.isArray(page.others) || !page.others.every((o) => text(o?.name, 300) && SLUG.test(o.slug || '') && familyOf(o.name) && familyOf(o.name) === familyOf(page.name))) fail('bad others');
  } else if (page.kind === 'best') {
    // A year (/best/2026) or a named list (/best/business): a list carries its own lede and how-we-choose line.
    const named = page.slug !== undefined;
    if (named ? !SLUG.test(page.slug) || /^\d+$/.test(page.slug) || !text(page.lede, 300) || !text(page.how, 400) : !Number.isInteger(page.year)) fail('bad best header');
    if (!text(page.title, 200) || !/^\d{4}-\d{2}-\d{2}$/.test(page.as_of || '')) fail('bad best header');
    if (!opt(page.lists, (v) => Array.isArray(v) && v.every((l) => SLUG.test(l?.slug || '') && text(l.label, 100)))) fail('bad lists');
    rows(page.rows, 'rows');
    if (!Array.isArray(page.others) || !page.others.every((o) => Number.isInteger(o?.year) && Number.isInteger(o.n))) fail('bad others');
  } else if (page.kind === 'covers') {
    // Discover's covers (SPEC-HOME): each Ways in href to up to three rows, each subject to one row.
    const HREF = /^\/[a-z0-9][a-z0-9/._-]*(?:\?[a-z0-9=&_-]+)?$/i;
    if (!page.fans || typeof page.fans !== 'object' || Array.isArray(page.fans)) fail('fans: not a map');
    for (const [href, list] of Object.entries(page.fans)) {
      if (!HREF.test(href) || href.includes('//')) fail(`fans: bad href ${href}`);
      if (!Array.isArray(list) || list.length > 3) fail(`fans[${href}]: not up to three rows`);
      rows(list, `fans[${href}]`);
    }
    if (!page.tops || typeof page.tops !== 'object' || Array.isArray(page.tops)) fail('tops: not a map');
    for (const [id, r] of Object.entries(page.tops)) (SUBJECT.has(id) ? row(r, `tops.${id}`) : fail(`tops: bad subject ${id}`));
    // Genres v2 (SPEC-GENRES-SWITCH §2): each genre's tile book, by genre id. Optional until every reader draws genres.
    if (page.genres !== undefined) {
      if (!page.genres || typeof page.genres !== 'object' || Array.isArray(page.genres)) fail('genres: not a map');
      for (const [id, r] of Object.entries(page.genres)) (GENRE.test(id) ? row(r, `genres.${id}`) : fail(`genres: bad genre ${id}`));
    }
  } else if (page.kind === 'person') {
    // A person's list (SPEC-LIST-PAGES §1): groups by source, newest first; a pick with no page on Stoa is plain text.
    if (!SLUG.test(page.slug || '') || !text(page.name, 200) || !['Recommended by', 'Chosen by'].includes(page.kicker) || !text(page.facts, 400) || !text(page.how, 400) || !Number.isInteger(page.n)) fail('bad person header');
    if (!Array.isArray(page.groups) || !page.groups.length) fail('groups: not a list');
    page.groups.forEach((g, i) => {
      if (!opt(g?.title, (v) => text(v, 300) && v.trim()) || !officialList(g?.url) || !/^\d{4}-\d{2}(-\d{2})?$/.test(g.date || '') || !text(g.where, 200) || typeof g.reported !== 'boolean') fail(`groups[${i}]: bad source`);
      if (!Array.isArray(g.rows) || !g.rows.length) fail(`groups[${i}].rows: not a list`);
      g.rows.forEach((r, j) => {
        if (r?.plain !== true) return row(r, `groups[${i}].rows[${j}]`);
        if (!text(r.title, 400) || !r.title.trim() || !opt(r.by, (v) => text(v, 400)) || !opt(r.why, (v) => text(v, 200))) fail(`groups[${i}].rows[${j}]: bad plain row`);
      });
    });
    if (!Array.isArray(page.others) || !page.others.every((o) => SLUG.test(o?.slug || '') && text(o.name, 200) && Number.isInteger(o.n) && Array.isArray(o.covers) && o.covers.length <= 3)) fail('bad others');
    page.others.forEach((o, i) => rows(o.covers, `others[${i}].covers`));
  } else if (page.kind === 'like') {
    // If you liked this book (SPEC-LIST-PAGES §2): the seed, its picks each with one stored reason, and More in its genre.
    row(page.seed, 'seed');
    rows(page.rows, 'rows');
    if (page.rows.some((r) => !text(r.why, 200) || !r.why.trim())) fail('rows: a pick with no reason');
    if (!opt(page.more, (m) => text(m?.label, 200) && SAME_SITE.test(m.href || '') && Array.isArray(m.rows))) fail('bad more');
    if (page.more) rows(page.more.rows, 'more.rows');
  } else if (page.kind === 'home') {
    // The home's rows (site/home-rows.json): rows once by id, one home per Today's book candidate listing ids.
    const HREF = /^\/[a-z0-9][a-z0-9/._-]*(?:\?[a-z0-9=&_-]+)?$/i;
    if (!(page.as_of === null || /^\d{4}-\d{2}-\d{2}$/.test(page.as_of || ''))) fail('bad as_of');
    if (!page.rows || typeof page.rows !== 'object' || Array.isArray(page.rows)) fail('rows: not a map');
    for (const [id, r] of Object.entries(page.rows)) (r?.id === id ? row(r, `rows.${id}`) : fail(`rows.${id}: id does not match`));
    const known = (id, where) => (Object.hasOwn(page.rows, id) ? id : fail(`${where}: unknown row ${id}`));
    if (!Array.isArray(page.homes)) fail('homes: not a list'); // empty only when nothing can lead (no ranking, no picks)
    page.homes.forEach((h, i) => {
      if (h.lead !== null) known(h.lead, `homes[${i}].lead`);
      for (const k of ['ranked', 'start', 'recent', 'awards']) (Array.isArray(h[k]) ? h[k].forEach((id) => known(id, `homes[${i}].${k}`)) : fail(`homes[${i}].${k}: not a list`));
      const seen = [h.lead, ...h.ranked, ...(h.path?.steps || []).map((s) => s.id), ...h.start, ...h.recent, ...h.awards].filter(Boolean);
      if (new Set(seen).size !== seen.length) fail(`homes[${i}]: a book shows twice`);
      if (h.path !== null && !(HREF.test(h.path?.href || '') && text(h.path.line, 1000) && Array.isArray(h.path.steps) && h.path.steps.every((s, j) => text(s?.stage, 200) && known(s.id, `homes[${i}].path.steps[${j}]`)))) fail(`homes[${i}].path: bad path`);
    });
    for (const [href, list] of Object.entries(page.fans || fail('fans: missing'))) (HREF.test(href) && Array.isArray(list) && list.length <= 3 ? rows(list, `fans[${href}]`) : fail(`fans: bad ${href}`));
    for (const [id, r] of Object.entries(page.tops || fail('tops: missing'))) (SUBJECT.has(id) ? row(r, `tops.${id}`) : fail(`tops: bad subject ${id}`));
    if (!Array.isArray(page.prizes) || !page.prizes.every((x) => text(x?.name, 300) && HREF.test(x.href || ''))) fail('bad prizes');
    if (!page.links || typeof page.links !== 'object' || !Object.values(page.links).every((v) => v === '' || HREF.test(v))) fail('bad links');
  } else fail(`unknown kind ${page.kind}`);
  return page;
}

// ---- rows ----------------------------------------------------------------------------------------------------------

const byline = (r) => esc([r.by, r.year].filter((x) => x != null && x !== '').join(', '));
const proof = (r) => (r.proof ? `<p class="tr"><span>${esc(r.proof)}</span></p>` : '');
const cover = (r, parts, opts) => parts.cover({ src: parts.coverSrc(r.cover), title: r.title, by: r.by || '', subject: r.subject || null, ...opts });

const strip = (rows, parts) => {
  const s = rows.filter((r) => parts.coverSrc(r.cover)).slice(0, 5);
  return s.length >= 3
    ? `\n        <div class="strip" aria-hidden="true">${s.map((r) => cover(r, parts, { width: 160, eager: true }).replace(/alt="[^"]*"/, 'alt=""')).join('')}</div>`
    : '';
};

/** A row with its why line under the author (the hand-picked collections). */
const whyRow = (r, parts) =>
  `<li class="row">${cover(r, parts, { width: 56 })}<div>${r.kicker ? `<p class="row-kick">${esc(r.kicker)}</p>` : ''}<a class="row-t" href="${esc(r.path)}">${esc(r.title)}</a><p class="by">${byline(r)}</p>${proof(r)}${
    r.why ? `<p class="row-why">${esc(r.why)}</p>` : ''
  }</div>${parts.acts(r)}</li>`;

/** A path row (Juno, §4.2a): the why line before the proof line. */
const pathRow = (r, parts) =>
  `<li class="row">${cover(r, parts, { width: 56 })}<div>${r.kicker ? `<p class="row-kick">${esc(r.kicker)}</p>` : ''}<a class="row-t" href="${esc(r.path)}">${esc(r.title)}</a><p class="by">${byline(r)}</p>${
    r.why ? `<p class="row-why">${esc(r.why)}</p>` : ''
  }${proof(r)}</div>${parts.acts(r)}</li>`;

/**
 * A prize row: one line under the byline, this prize's result and year ("Finalist, 2026"; Juno N1-4 and R3-4). No
 * proof line: on a prize page a second line from another prize reads as this one's.
 */
const prizeRow = (r, parts, year = null) =>
  `<li class="row">${cover(r, parts, { width: 56 })}<div><a class="row-t" href="${esc(r.path)}">${esc(r.title)}</a><p class="by">${byline(r)}</p>${
    STATUS[r.status] ? `<p class="row-meta st">${esc(STATUS[r.status])}${year ? `, ${esc(year)}` : ''}</p>` : ''
  }</div>${parts.acts(r)}</li>`;

/** The pager under a hand-picked list (and the Subject listing): Previous, a few numbers, "of N", Next. */
export function pager(base, page, pages) {
  if (pages <= 1) return '';
  const href = (n) => (n <= 1 ? base : `${base}/page/${n}`);
  const nums = [...new Set([1, page, page + 1, page + 2].filter((n) => n >= 1 && n <= pages))].sort((a, b) => a - b);
  return `<nav class="pager" aria-label="Pages">${page > 1 ? `<a class="nx" href="${href(page - 1)}#list" rel="prev">Previous</a>` : ''}${nums
    .map((n) => `<a href="${href(n)}#list"${n === page ? ' aria-current="page"' : ''} aria-label="Page ${n}">${n}</a>`)
    .join('')}<span>of ${pages}</span>${page < pages ? `<a class="nx" href="${href(page + 1)}#list" rel="next">Next</a>` : ''}</nav>`;
}

// ---- pages ---------------------------------------------------------------------------------------------------------

/** A hand-picked collection's <main>: our order, rows with why lines, 20 to a page. */
export function handMain(c, parts, page = 1) {
  const { rows } = c;
  const pages = Math.ceil(rows.length / PER_PAGE);
  const shown = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  return `    <main id="main">
      <section class="band"><div class="w opener">
        <div><h1 id="title">${esc(c.label)}</h1><p class="lede">${esc(c.reason)}</p><p class="count-l">${count(rows.length)}</p></div>${strip(rows, parts)}
      </div></section>
      <div class="w sec">
        <div class="lst bare" id="list" data-view="list"><div>
          <ol class="rows" role="list" start="${(page - 1) * PER_PAGE + 1}">${shown.map((r) => whyRow(r, parts)).join('')}</ol>
          ${pager(collectionPath(c.id), page, pages)}
        </div></div>
        ${parts.credit}
      </div>
    </main>
`;
}

/**
 * A path collection's <main> (DESIGN-C §4.2a, WS-22): read in order, one section per stage with a faint step number,
 * its line, then the rows with their why lines. No pager; the first book carries "Start here".
 */
export function pathMain(c, parts) {
  const { stages } = c;
  const all = stages.flatMap((st) => st.rows);
  const first = all[0]?.id;
  return `    <main id="main">
      <section class="band"><div class="w opener">
        <div><h1 id="title">${esc(c.label)}</h1><p class="lede">${esc(c.reason)}</p><p class="count-l">${count(all.length)} in ${stages.length} ${stages.length === 1 ? 'stage' : 'stages'}</p></div>${strip(stages[0]?.rows || [], parts)}
      </div></section>
      <div class="w sec path">${stages
        .map(
          (st, i) => `
        <section class="stage" aria-labelledby="stage-${i + 1}">
          <h2 id="stage-${i + 1}"><span class="step">${i + 1}</span> ${esc(st.name)}</h2>
          <p class="stage-line">${esc(st.line)}</p>
          <div class="lst bare" data-view="list"><div><ol class="rows" role="list">${st.rows.map((r) => pathRow(r.id === first ? { ...r, kicker: 'Start here' } : r, parts)).join('')}</ol></div></div>
        </section>`,
        )
        .join('')}
        ${parts.credit}
      </div>
    </main>
`;
}

/** A prize page's <main> (DESIGN-C §4.5): years newest first, each with its official list; then the family's others. */
/**
 * A prize page's pages (Juno, page-size fix): whole years only, newest first as p.years lists them, about PRIZE_PER_PAGE
 * rows a page. A year is never split, so a page runs over only when one year alone does. Returns [[year, ...], ...].
 */
export const PRIZE_PER_PAGE = 25;
export function prizePages(years, per = PRIZE_PER_PAGE) {
  const out = [];
  let cur = [];
  let n = 0;
  for (const y of years) {
    if (cur.length && n + y.rows.length > per) {
      out.push(cur);
      cur = [];
      n = 0;
    }
    cur.push(y);
    n += y.rows.length;
  }
  if (cur.length) out.push(cur);
  return out.length ? out : [[]];
}
/** A page of years as its pager names it: "2025 to 2021", or "2019" for one year. */
export const yearSpan = (ys) => (ys.length > 1 && ys[0].year !== ys.at(-1).year ? `${ys[0].year} to ${ys.at(-1).year}` : `${ys[0]?.year ?? ''}`);
/** The prize pager: Previous, every page by its years, Next. The subject pages' pager, with year ranges for numbers. */
export function yearPager(base, page, groups) {
  if (groups.length <= 1) return '';
  const href = (n) => (n <= 1 ? base : `${base}/page/${n}`);
  // Under 600 px the range buttons give way to one line of text (Juno on #577): Previous, "2025 to 2017, 1 of 4", Next.
  const now = `<span class="yp-now"><b>${esc(yearSpan(groups[page - 1] || []))},</b> <b>${page} of ${groups.length}</b></span>`;
  return `<nav class="pager yp" aria-label="Pages by year">${page > 1 ? `<a class="nx" href="${href(page - 1)}#list" rel="prev">Previous</a>` : ''}${now}${groups
    .map((g, i) => `<a class="yr" href="${href(i + 1)}#list"${i + 1 === page ? ' aria-current="page"' : ''}>${esc(yearSpan(g))}</a>`)
    .join('')}${page < groups.length ? `<a class="nx" href="${href(page + 1)}#list" rel="next">Next</a>` : ''}</nav>`;
}

export function prizeMain(p, parts, page = 1) {
  const groups = prizePages(p.years);
  const years = groups[Math.min(Math.max(page, 1), groups.length) - 1];
  return `    <main id="main">
      <section class="band"><div class="w opener">
        <div><h1 id="title">${esc(p.name)}</h1><p class="count-l">${count(p.n)} on Stoa</p></div>${strip(p.years.flatMap((y) => y.rows), parts)}
      </div></section>
      <div class="w sec">
        <div class="lst bare" id="list" data-view="list"><div>${years
          .map(
            (y) => `
          <section class="prize-year" aria-labelledby="y-${y.year}"><div class="sec-h"><h2 id="y-${y.year}">${y.year}</h2>${y.url ? `<a class="lnk" href="${esc(y.url)}" rel="noopener noreferrer">Official list<span aria-hidden="true">&nbsp;↗</span></a>` : ''}</div>
            <ul class="rows" role="list">${y.rows.map((r) => prizeRow(r, parts, y.year)).join('')}</ul>
          </section>`,
          )
          .join('')}
          ${yearPager(prizePath(p.slug), page, groups)}
        </div></div>${
          p.others.length
            ? `
        <section class="sec" aria-labelledby="others-title"><div class="sec-h"><h2 id="others-title">Other ${esc(familyOf(p.name))} categories</h2></div><ul class="subj subj-pz" role="list">${p.others
          .map((o) => `<li><a href="${esc(prizePath(o.slug))}">${esc(o.name.slice(familyOf(o.name).length + 2)).replace(/\//g, '/<wbr>')}</a></li>`)
          .join('')}</ul></section>`
            : ''
        }${p.more ? `\n        ${p.more}` : ''}
        ${parts.credit}
      </div>
    </main>
`;
}

/** /best/<year>'s <main> (DIRECTION §16): ranked rows in argmax order with the whole proof line, then how we choose. */
export function bestMain(b, parts) {
  const { year, rows } = b;
  const named = b.slug !== undefined;
  const n = `${rows.length} ${rows.length === 1 ? 'book' : 'books'}`;
  const updated = longDate(b.as_of);
  // A named list also links the current year (the newest), as Ways in does, whatever its count.
  const newest = Math.max(...b.others.map((o) => o.year));
  const years = b.others.filter((o) => o.year !== year && (o.n >= OTHER_YEAR_MIN || (named && o.year === newest))).sort((x, y) => y.year - x.year);
  // A named list links its sibling lists first, then the years; a year page links the other years only.
  const links = [...(b.lists || []).filter((l) => l.slug !== b.slug).map((l) => [bestPath(l.slug), l.label]), ...years.map((o) => [bestPath(o.year), `Best of ${o.year}`])];
  const lede = named ? b.lede : `The best nonfiction first published in ${year}, ranked on evidence we can cite.`;
  const how = named ? b.how : `books first published in ${year}, ranked by Stoa’s standard evidence rules.`;
  return `    <main id="main">
      <section class="w best" aria-labelledby="best-t">
        <h1 id="best-t">${esc(b.title)}</h1>
        <p class="best-lede">${esc(lede)}</p>
        <p class="best-n">${n}${/so far$/.test(b.title) ? ' so far' : ''}.${updated ? ' Updated weekly.' : ''}</p>
        <h2 class="vh sr-only">The ranking</h2>
        <ol class="rank best-list">${rows.map((r, i) => parts.bookRow(r, { n: i + 1, best: true })).join('')}</ol>
        <p class="best-how">How we choose: ${esc(how)} Nothing is paid for or hand-picked. <a href="/about/ranking">How we rank</a></p>${
          links.length ? `\n        <p class="best-years">${links.map(([href, label]) => `<a href="${esc(href)}">${esc(label)}</a>`).join('')}</p>` : ''
        }
      </section>
    </main>
`;
}

/**
 * /best (Juno, Nov 23): every Best of list on one page, in the groups Discover shows them in (Ways in, By topic) and then
 * the years. `groups` is [{ title, items: [{ href, label, gloss?, n }] }]; each item is one link, its count and its gloss.
 */
export function bestIndexMain(groups) {
  const item = (i) => i.short ? `<li><a href="${esc(i.href)}" aria-label="${esc(i.label)}, ${i.n} ${i.n === 1 ? 'book' : 'books'}">${esc(i.short)}</a></li>` : `<li><a href="${esc(i.href)}"><span class="bi-l">${esc(i.label)}</span><span class="bi-n">${i.n} ${i.n === 1 ? 'book' : 'books'}</span></a>${i.gloss ? `<span class="bi-d">${esc(i.gloss)}</span>` : ''}</li>`;
  const sec = (g, k) => `
        <section class="bi-g" aria-labelledby="bi-${k}"><h2 class="sh" id="bi-${k}">${esc(g.title)}</h2><ul class="best-idx${g.items.some((i) => i.gloss) ? '' : ' bi-years'}">${g.items.map(item).join('')}</ul></section>`;
  return `    <main id="main">
      <section class="w best" aria-labelledby="best-t">
        <h1 id="best-t">All lists</h1>
        <p class="best-lede">Short lists of the books people in tech recommend, ranked on evidence we can cite.</p>${groups.map(sec).join('')}
        <p class="best-how">How we choose: every list takes books from Stoa’s shelf with a cited recommendation, in Stoa score order. Nothing is paid for or hand-picked. <a href="/about/ranking">How we rank</a></p>
      </section>
    </main>
`;
}

// ---- list pages (SPEC-LIST-PAGES, sprint 5) ------------------------------------------------------------------------

export const personPath = (slug) => `/list/${slug}`;
export const likePath = (id) => `/like/${id}`;
// A person's page shows this many rows, then "Show all {n} books" (§1.2). Nothing is cut mid-row.
export const LIST_SHOW = 20;
const monthYear = (iso) => {
  const m = /^(\d{4})-(\d{2})/.exec(iso || '');
  return m ? `${MONTHS[Number(m[2]) - 1].slice(0, 3)} ${m[1]}` : '';
};

/**
 * A pick with no page on Stoa (§1.2): the same row, with the typeset cover, and the title searching for the book. No
 * actions, since there is no book to save (Juno on #491). The muted line says why, as genre pages do (UX-15).
 */
export const NOT_ON_SHELF = 'Not yet on Stoa’s shelf';
const plainRow = (r, parts) =>
  parts.bookRow({ id: '', title: r.title, by: r.by || null, year: null, path: `/browse?q=${encodeURIComponent(r.title)}`, cover: null, subject: null, proof: null, saveable: false, why: r.why || null, note: NOT_ON_SHELF }, {});

/** A source's title as shown: square brackets dropped, their words kept ("… Managers [2026]" reads "… Managers 2026"; UX-15). */
export const sourceTitle = (t) => String(t || '').replace(/\s*\[\s*([^\]]*?)\s*\]/g, (_, x) => (x ? ` ${x}` : '')).replace(/\s+/g, ' ').trim();
const listRow = (r, parts) => (r.plain ? plainRow(r, parts) : parts.bookRow(r, {}));

/** A source's link out: "gatesnotes.com, May 2025 ↗", or "Reported by …" for a report of the person's own post. */
const sourceLink = (g) =>
  `<p class="lp-src"><a href="${esc(g.url)}" rel="noopener noreferrer">${g.reported ? 'Reported by ' : ''}${g.title ? `${esc(g.where)}, ` : ''}${esc(monthYear(g.date))}<span aria-hidden="true">&nbsp;↗</span><span class="vh">, opens the source</span></a></p>`;

/** "From people" and "More people": one card per person, the same build as the Ways in cards (§3). */
export function peopleCards(people, parts) {
  return `<ul class="dh-ways lp-people">${people
    .map(
      (p) =>
        `<li><a class="dh-way" href="${esc(personPath(p.slug))}"><span class="dh-fan" aria-hidden="true">${p.covers
          .map((r) => `<span class="dh-fc">${cover(r, parts, { width: 56 })}</span>`)
          .join('')}</span><span class="dh-wl">${esc(p.name)}</span><span class="lp-n">${count(p.n)}</span></a></li>`,
    )
    .join('')}</ul>`;
}

/** A person's list's <main> (§1): who, the facts line, how it is made, then the books by source, newest first. */
export function personMain(p, parts) {
  let seen = 0;
  const groups = p.groups.map((g, i) => {
    const before = seen;
    seen += g.rows.length;
    return { ...g, i, before };
  });
  const head = (g) => `<h2 id="lp-g${g.i}">${esc(sourceTitle(g.title) || g.where)}</h2>${sourceLink(g)}`;
  // Rows past LIST_SHOW sit in one closed <details> ("Show all {n} books"), so the page works with no script and
  // nothing moves until the reader asks.
  const shown = [];
  const rest = [];
  for (const g of groups) {
    const keep = Math.max(0, Math.min(g.rows.length, LIST_SHOW - g.before));
    if (keep)
      shown.push(`
        <section class="lp-g" aria-labelledby="lp-g${g.i}">${head(g)}
          <ol class="rank lp-list" role="list">${g.rows.slice(0, keep).map((r) => listRow(r, parts)).join('')}</ol>
        </section>`);
    if (keep < g.rows.length)
      rest.push(
        keep
          ? `<ol class="rank lp-list" role="list">${g.rows.slice(keep).map((r) => listRow(r, parts)).join('')}</ol>`
          : `
          <section class="lp-g" aria-labelledby="lp-g${g.i}">${head(g)}
            <ol class="rank lp-list" role="list">${g.rows.map((r) => listRow(r, parts)).join('')}</ol>
          </section>`,
      );
  }
  const more = rest.length
    ? `
        <details class="lp-all"><summary>Show all ${count(p.n)}</summary>${rest.join('')}
        </details>`
    : '';
  const others = p.others.length
    ? `
        <section class="lp-more" aria-labelledby="lp-mp"><h2 class="sh" id="lp-mp">More people</h2>${peopleCards(p.others, parts)}</section>`
    : '';
  return `    <main id="main">
      <section class="w lp" aria-labelledby="lp-t">
        <p class="lp-k">${esc(p.kicker)}</p>
        <h1 id="lp-t">${esc(p.name)}</h1>
        <p class="lp-facts">${esc(p.facts)}</p>
        <p class="lp-how">${esc(p.how)}</p>${shown.join('')}${more}${others}
        ${parts.credit}
      </section>
    </main>
`;
}

/** "If you liked {title}"'s <main> (§2): the book as one small row, its picks with their reasons, then More in. */
export function likeMain(l, parts) {
  const title = String(l.seed.title).split(/:\s/)[0].trim();
  const picks = l.rows.length
    ? `
        <h2 class="vh">Books to read next</h2>
        <ol class="rank lp-list lp-order" role="list">${l.rows.map((r) => parts.bookRow(r, {})).join('')}</ol>`
    : `
        <p class="lp-none">We don’t have enough to go on for this one yet.</p>`;
  const more = l.more?.rows.length
    ? `
        <section class="lp-g" aria-labelledby="lp-mi"><h2 id="lp-mi">${esc(l.more.label)}</h2><p class="lp-src"><a href="${esc(l.more.href)}">See all</a></p>
          <ol class="rank lp-list" role="list">${l.more.rows.map((r) => parts.bookRow(r, {})).join('')}</ol>
        </section>`
    : '';
  return `    <main id="main">
      <section class="w lp lp-like" aria-labelledby="lp-t">
        <h1 id="lp-t">If you liked ${esc(title)}</h1>
        <ol class="rank lp-list lp-seed" role="list">${parts.bookRow({ ...l.seed, saveable: false, proof: null, why: null }, {})}</ol>
        <p class="lp-src lp-from"><a href="/discover#liked">Start from another book</a></p>${picks}${more}
        ${parts.credit}
      </section>
    </main>
`;
}

/**
 * Discover's "A book you liked" field (§3): a search form that works with no script (Enter searches /browse), which
 * like-find.js turns into suggestions that open like pages. A like page's "Start from another book" lands here (#liked).
 */
export const likeFind = () =>
  `<form class="lp-find" action="/browse" role="search" data-liked="/lists/liked.json"><label class="vh" for="lpq">A book you liked</label><span class="lp-row"><input id="lpq" class="lp-q" type="search" name="q" placeholder="A book you liked" autocomplete="off" spellcheck="false" enterkeyhint="search" /><button class="lp-x" type="reset" aria-label="Clear"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></span><ul class="lp-fr" hidden></ul><p class="vh lp-live" aria-live="polite"></p></form><script type="module" src="/like-find.js"></script>`;

/** Discover's "If you liked" (§3): three plain links, each to a book that has a list. */
export const likedLinks = (links) => `<ul class="lp-liked">${links.map((b) => `<li><a href="${esc(likePath(b.id))}">If you liked ${esc(String(b.title).split(/:\s/)[0].trim())}</a></li>`).join('')}</ul>`;
