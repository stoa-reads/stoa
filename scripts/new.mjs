// New nonfiction (PLAN.md row 4; Juno's catalog-scale spec §D):
//   /books/new                 first published in the 12 months before the as-of date, newest first,
//                              in month groups
//   /books/new/<subject>       the same, for one subject (a work shows under its home subject only)
//   /books/new/<year>          everything first published in that year (archives)
//   …/page/<n>                 25 rows a page (scripts/paging.mjs)
// and newIn(), the "New in <subject>" block for subject pages.
//
// "New" is always the WORK's first publication (first_published, else a pick's year). An edition's
// date is never read, so a reprint can't look new (PLAN §7 AC 2). An upcoming work appears only with a
// dated source (`due`), in its own "Coming soon" group. The as-of date is the data's date (the newest
// catalog run), not the day of the build, so `books.mjs --check` is stable and the page says what it is.
// Pages that would be empty aren't built.

import { firstOf, firstLabel, monthName, rowHtml, lineOf, defaultRecognitionLine } from './row.mjs';
import { paging, pagesOf, pageHref, PER_PAGE } from './paging.mjs';
import { within } from './subjects.mjs';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const FIRST_YEAR = 2000;

const plural = (n) => `${n} ${n === 1 ? 'book' : 'books'}`;

/** "3 Nov 2026" from "2026-11-03": a day matters on a list of new books (Juno, #85). */
export const longDate = (iso) => `${Number(iso.slice(8, 10))} ${monthName(Number(iso.slice(5, 7))).slice(0, 3)} ${iso.slice(0, 4)}`;

const defaultPath = (t, b) => `/books/${t.id}/${b.id}`;

/**
 * Every work once, with what a row needs: the picks on each topic (under their home topic, the first
 * that lists them in `books`) and the catalog works (under subjects.home, at /book/<id>).
 * opts: { bookPath, catalog: parsed catalog works, labelOf(subjectId), recognitionLine }.
 */
export function worksOf(topics, { bookPath = defaultPath, catalog = [], labelOf, recognitionLine = defaultRecognitionLine, canSave = () => true, timeRow } = {}) {
  const label = (id) => topics.find((t) => t.id === id)?.label || (labelOf && labelOf(id)) || id;
  const seen = new Set();
  const out = [];
  const due = (b) => {
    if (!b.due || !b.due.source || !/^\d{4}-\d{2}/.test(String(b.due.date || ''))) return null;
    const y = Number(String(b.due.date).slice(0, 4));
    return firstOf({ first_published: { year: y, date: b.due.date } });
  };
  for (const t of topics)
    for (const b of t.books) {
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      const first = firstOf(b);
      if (!first) continue;
      out.push({ ...b, authors: b.author || '', first, due: due(b), subject: { id: t.id, label: t.label }, path: b.path || bookPath(t, b), pick: true, save: canSave(b), line: lineOf(b, recognitionLine) });
    }
  for (const w of catalog) {
    if (seen.has(w.id)) continue;
    seen.add(w.id);
    // first_published.level 'edition' is only the earliest edition anyone found, which can be a
    // reprint's date, so these lists can't place the work in time (Cooper, #85; ingest/SCHEMA.md).
    if (w.first_published?.level === 'edition') continue;
    const first = firstOf(w);
    if (!first) continue;
    const home = w.subjects?.home;
    out.push({
      ...w,
      authors: (w.authors || []).map((a) => a.name || a).join(', '),
      first,
      due: due(w),
      subject: { id: home, label: label(home) },
      path: `/book/${w.id}`,
      pick: false,
      time: timeRow ? timeRow(w) : undefined,
      line: lineOf(w, recognitionLine),
    });
  }
  return out;
}

const ym = (y, m) => y * 12 + (m - 1);

/**
 * Is a work new on the as-of date? One rule for every page: Iris's within() (scripts/subjects.mjs;
 * PLAN v2 §10.1, AC 13), given the same fields the subject filter gets (books.mjs timeRow(): day,
 * needs_check, year sources, edition dates). A book still coming (sourced due date after the as-of
 * date) is never new.
 */
export function isNew(w, asOf) {
  if (w.due) return false;
  return within(w.time || { year: w.first.year, month: w.first.month, day: w.first.date ? Number(w.first.date.slice(8, 10)) : null }, 12, asOf);
}

/** Still to come: a sourced due date after the as-of date (by day when known, else by month). */
export function isComing(w, asOf) {
  if (!w.due) return false;
  if (w.due.date) return w.due.date > asOf;
  return ym(w.due.year, w.due.month || 12) > ym(Number(asOf.slice(0, 4)), Number(asOf.slice(5, 7)));
}

/** Out by the as-of date: a known day on or before it, else a month or year not after its month. */
const outBy = (first, asOf) =>
  first.date ? first.date <= asOf : ym(first.year, first.month || 1) <= ym(Number(asOf.slice(0, 4)), Number(asOf.slice(5, 7)));

/**
 * The works as of a date: a book whose due date has passed is simply out (its due is dropped, and it's
 * new or not by its first publication); anything dated after the as-of date without a sourced due
 * date is shown nowhere.
 */
function asOfDate(works, asOf) {
  return works.map((w) => (w.due && !isComing(w, asOf) ? { ...w, due: null } : w)).filter((w) => w.due || outBy(w.first, asOf));
}

/** Newest first: by month (year-only works after every dated one of their year), then A to Z. */
export function newestFirst(a, b) {
  const ka = a.first.month ? ym(a.first.year, a.first.month) : ym(a.first.year, 1) - 0.5;
  const kb = b.first.month ? ym(b.first.year, b.first.month) : ym(b.first.year, 1) - 0.5;
  return kb - ka || a.title.localeCompare(b.title);
}

/** Group label for a work: "October 2026", or "2026, month not known". */
export const groupOf = (w) => (w.first.month ? `${monthName(w.first.month)} ${w.first.year}` : `${w.first.year}, month not known`);

/**
 * The rows of one page in month groups. A group that started on the previous page says "(continued)".
 * coming: works for a final "Coming soon" group (on the last page only).
 */
function groupsHtml(rows, { before, from, coming = [] }) {
  const groups = [];
  for (const w of rows) {
    const g = groupOf(w);
    if (!groups.length || groups[groups.length - 1].label !== g) groups.push({ label: g, rows: [] });
    groups[groups.length - 1].rows.push(w);
  }
  const html = groups.map(
    (g, i) => `<section class="new-group" aria-labelledby="g-${i}">
          <h2 id="g-${i}">${esc(g.label)}${i === 0 && before && groupOf(before) === g.label ? ' <span class="new-cont">(continued)</span>' : ''}</h2>
          <ul class="find-list new-list" role="list">
            ${g.rows.map((w) => rowHtml(w, { variant: 'full', from })).join('\n            ')}
          </ul>
        </section>`,
  );
  if (coming.length)
    html.push(`<section class="new-group" aria-labelledby="g-coming">
          <h2 id="g-coming">Coming soon</h2>
          <ul class="find-list new-list" role="list">
            ${coming.map((w) => rowHtml(w, { variant: 'full', from })).join('\n            ')}
          </ul>
        </section>`);
  return html.join('\n        ');
}

/** The subject links above the list, #83's link-group pattern: "Subject  All  History  Science". */
function subjectNav(subjects, current) {
  const item = (href, label, on) => `<li><a href="${href}"${on ? ' aria-current="true"' : ''}>${esc(label)}</a></li>`;
  return `<nav class="list-filter new-subjects" aria-label="Subject">
          <span class="list-filter-name">Subject</span>
          <ul role="list">
            ${[item('/books/new', 'All', !current), ...subjects.map((s) => item(`/books/new/${s.id}`, s.label, s.id === current))].join('\n            ')}
          </ul>
        </nav>`;
}

/** One listing (all of /books/new, one subject, or one year), split into pages. */
function listing({ base, title, h1, lede, description, works, coming = [], nav, foot, asOf, parts, fallback = [], empty = '' }) {
  const { head, header, footer } = parts;
  // Nothing new (yet, or any more): the page stays, says so, and shows the newest on the list instead.
  const quiet = !works.length && !coming.length;
  const pages = quiet ? [fallback.slice(0, PER_PAGE)] : pagesOf(works);
  const out = {};
  pages.forEach((rows, k) => {
    const page = k + 1;
    const path = pageHref(base, page);
    const suffix = pages.length > 1 ? ` (page ${page} of ${pages.length})` : '';
    // Page 1 is the list's address (spec §C, Paging). Numbered pages come and go as books are added;
    // sitemap.mjs never records /page/<n> as published, the same rule as the subject pages (Forge, #80).
    const html = head({ title: `${title}${suffix}`, description, path });
    out[`site${path}/index.html`] = `${html}${header}    <main id="main">
      <header class="page-head books-head">
        <div class="wrap">
          <p class="kicker"><a href="/books">Books</a></p>
          <h1 id="title">${esc(h1)}</h1>
          ${quiet ? '' : `<p class="lede">${esc(lede)}</p>\n          `}<p class="new-asof">Updated ${longDate(asOf)}. ${quiet ? esc(empty) : `${plural(works.length)}${pages.length > 1 ? `, page ${page} of ${pages.length}` : ''}.`}</p>
        </div>
      </header>
      <div class="wrap books-body">
        ${nav}
        ${quiet ? (rows.length ? `<h2 class="new-quiet">The newest on our list</h2>
        <ul class="find-list new-list" role="list">
            ${rows.map((w) => rowHtml(w, { variant: 'full', from: base })).join('\n            ')}
          </ul>` : '') : groupsHtml(rows, { before: k ? pages[k - 1][pages[k - 1].length - 1] : null, from: base, coming: page === pages.length ? coming : [] })}
        ${paging({ base, page, pages: pages.length })}
        ${foot}${parts.note ? `\n        ${parts.note}` : ''}
      </div>
    </main>
${footer}`;
  });
  return out;
}

/**
 * Every /books/new page. topics: the site's topics (picks and, once loaded, catalog works);
 * parts: { head, header, footer, bookPath }; asOf: "YYYY-MM-DD", the data's date.
 */
export function newPages(topics, { asOf, catalog = [], labelOf, recognitionLine, canSave, timeRow, ...parts }) {
  if (!asOf) return {};
  // A date after the as-of date with no sourced due date isn't shown anywhere, not even as a
  // subject's newest: it may be a guess, or an edition's date in the wrong field.
  const works = asOfDate(worksOf(topics, { bookPath: parts.bookPath, catalog, labelOf, recognitionLine, canSave, timeRow }), asOf);
  const fresh = works.filter((w) => isNew(w, asOf)).sort(newestFirst);
  const coming = works.filter((w) => isComing(w, asOf)).sort((a, b) => -newestFirst({ ...a, first: a.due }, { ...b, first: b.due }));
  const year = Number(asOf.slice(0, 4));
  const files = {};
  // Year archives: every year from 2000 with anything first published in it, newest first. The floor
  // is fixed, not "the last five years", so a year page once published stays (published-urls test).
  const years = [...new Set(works.map((w) => w.first.year))].filter((y) => y <= year && y >= FIRST_YEAR).sort((a, b) => b - a);
  const earlier = (y) => years.find((x) => x < y);
  const later = (y) => [...years].reverse().find((x) => x > y);
  const yearLink = (y, text) => (y ? `<a href="/books/new/${y}">${text}</a>` : '');
  // Every subject with any work gets a page, in the site's order, then the catalog's other subjects.
  // A page stays when nothing in it is new any more: it says so and shows that subject's newest.
  const subjects = [];
  for (const w of [...topics.map((t) => ({ subject: { id: t.id, label: t.label } })), ...works])
    if (works.some((x) => x.subject.id === w.subject.id) && !subjects.some((s) => s.id === w.subject.id)) subjects.push(w.subject);
  const byNewest = works.filter((w) => !w.due).sort(newestFirst);
  // The links above the list: subjects with something new now, plus the one whose page this is.
  const live = (current) => subjects.filter((s) => s.id === current || fresh.some((w) => w.subject.id === s.id));
  // The year archives, newest three, under each list: "By year: 2026 2025 2024 →".
  const byYear = years.length ? `<p class="new-earlier"><span>By year:</span> ${years.slice(0, 3).map((y) => yearLink(y, String(y))).join(' ')}${years.length > 3 ? ` ${yearLink(years[3], 'Earlier →')}` : ''}</p>` : '';
  const foot = () => byYear;
  Object.assign(
    files,
    listing({
      base: '/books/new',
      title: 'New nonfiction',
      h1: 'New nonfiction',
      lede: 'First published in the last 12 months, newest first.',
      description: `Nonfiction first published in the 12 months to ${longDate(asOf)}, newest first, by subject.`,
      works: fresh,
      coming,
      nav: subjectNav(live(null), null),
      foot: foot(year + 1),
      asOf,
      parts,
      fallback: byNewest,
      empty: 'Nothing on our list was first published in the last 12 months.',
    }),
  );
  for (const s of subjects)
    Object.assign(
      files,
      listing({
        base: `/books/new/${s.id}`,
        title: `New ${s.label} books`,
        h1: `New nonfiction: ${s.label}`,
        lede: 'First published in the last 12 months, newest first.',
        description: `${s.label}: nonfiction first published in the 12 months to ${longDate(asOf)}, newest first.`,
        works: fresh.filter((w) => w.subject.id === s.id),
        nav: subjectNav(live(s.id), s.id),
        foot: foot(year + 1),
        asOf,
        parts,
        fallback: byNewest.filter((w) => w.subject.id === s.id),
        empty: `Nothing on ${s.label} was first published in the last 12 months.`,
      }),
    );
  for (const y of years) {
    const list = works.filter((w) => w.first.year === y && !w.due).sort(newestFirst);
    if (!list.length) continue;
    Object.assign(
      files,
      listing({
        base: `/books/new/${y}`,
        title: `Nonfiction first published in ${y}`,
        h1: `Nonfiction first published in ${y}`,
        lede: 'Newest first. Reprints and new editions are listed under the year a book first came out.',
        description: `Nonfiction on our list first published in ${y}, by month.`,
        works: list,
        nav: '',
        foot: `<p class="new-years">${[yearLink(later(y), `← ${later(y)}`), yearLink(earlier(y), `${earlier(y)} →`), '<a href="/books/new">New nonfiction →</a>'].filter(Boolean).join(' ')}</p>`,
        asOf,
        parts,
      }),
    );
  }
  return files;
}

/**
 * "New in <subject>" for a subject page (spec §C.5): up to 5 compact rows, newest first, from the
 * subject's own works (its picks, and `works`: the catalog works whose home it is) first published in
 * the last 12 months that have a line. '' with fewer than 2, or with no as-of date.
 */
export function newIn(topic, works = [], asOf, opts = {}) {
  if (!asOf) return '';
  const list = asOfDate(worksOf([topic], { ...opts, catalog: works.filter((w) => w.subjects?.home === topic.id) }), asOf)
    .filter((w) => isNew(w, asOf) && w.line)
    .sort(newestFirst);
  if (list.length < 2) return '';
  return `<section class="new-in" aria-labelledby="new-in-${topic.id}">
          <h2 id="new-in-${topic.id}">New in ${esc(topic.label)}</h2>
          <ul class="find-list new-list" role="list">
            ${list
              .slice(0, 5)
              .map((w) => rowHtml(w, { variant: 'compact', from: `/books/${topic.id}`, subject: topic.id }))
              .join('\n            ')}
          </ul>
          <p class="new-all"><a href="/books/new/${topic.id}">All new ${esc(topic.label)} books →</a></p>
        </section>`;
}

export { PER_PAGE, firstLabel };
