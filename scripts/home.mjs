// The home page (web sprint, WS-7 direction A; IA.md §3 and §6): one line on what Stoa is, a search
// field with a few ways in, the newest nonfiction, this year's prize lists, the subjects, and one
// line on what an account adds. Everything listed comes from the build; nothing is hand-counted.

import { worksOf, newestFirst } from './new.mjs';
import { firstLabel } from './row.mjs';
import { coverOf } from './covers.mjs';
import { appLink } from './entry.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const HOME_START = '<!-- books:home -->';
export const HOME_END = '<!-- /books:home -->';

// One site (ONE_SITE on since Nov 13; R3-39, Vera B VB-21): the app's pages live on this site, so its links are this
// site's own paths, with no hop through stoareads.app's forward. The page modules read the empty meta the same way.
const APP = '';

// The link to "For you" in the app (Wren, IA §8). One switch, so it can come out in one change.
export const FOR_YOU_LINK = true;

// Theo's taxonomy §1a: the subjects with at least 20 visible works, in his order, with his glosses.
export const HOME_SUBJECTS = [
  ['history', 'How the past happened, and why it still matters.'],
  ['science', 'How the natural world works, from atoms to galaxies.'],
  ['society', 'How people live together, from early humans to modern cities.'],
  ['politics', 'How power is won, used and argued over.'],
  ['economics', 'How wealth is made, lost and shared.'],
  ['lives', 'Biography and memoir: one life, seen up close.'],
  ['arts', 'How art, music, books and food make a culture.'],
  ['philosophy', 'What we can know, what matters, and how to live.'],
  ['mind', 'How we think, decide and fool ourselves.'],
  ['technology', 'The tools we build, and what they do to us.'],
  ['health', 'Bodies, illness and what keeps us well.'],
];

// A subject is promoted on home only once it has this many shelved books (Theo §1a), so no near-empty shelf.
export const HOME_SUBJECT_MIN = 20;

// Ways in under the search field: plain searches that each find at least 10 books today
// (test/home-tries.test.mjs checks them against the built index; Vera, #161: "the Cold War" found one).
export const HOME_TRIES = ['empire', 'capitalism', 'China', 'the brain', 'memoir'];

/**
 * argmax-books' ranking export (data/rank/ranking.json; DR-22), or null when there is none: the page then
 * shows no ranking line at all. The site never computes a ranking. The search index reads it here too.
 */
export function readRanking(path = fileURLToPath(new URL('../data/rank/ranking.json', import.meta.url))) {
  if (!existsSync(path)) return null;
  const r = JSON.parse(readFileSync(path, 'utf8'));
  if (r.version !== 1 || typeof r.works !== 'object') throw new Error(`ranking.json: unknown format (version ${r.version})`);
  return r;
}

/** One short, sourced reason, as a plain fact (CONTRACT §7; no superlatives). */
export function basisLine(entry) {
  if (entry?.kind === 'said') return entry.text;
  if (entry?.kind === 'prize') {
    const [prize, year] = String(entry.award_id || '').split('|');
    if (!prize) return '';
    return `${entry.result === 'won' ? 'Won' : 'Shortlisted for'} the ${prize}${year ? ` ${year}` : ''}`;
  }
  if (entry?.kind === 'recommendation' && entry.name) return `Recommended by ${entry.name}`;
  // Staying power (Stoa score v2, engine 48): Open Library's edition count and years in print, as counted.
  // first is a confirmed first-publication year (argmax signals.mjs); without it, the count only.
  if (entry?.kind === 'staying' && Number.isInteger(entry.editions) && !entry.ol_early)
    return Number.isInteger(entry.first) ? `First published ${entry.first}, in ${entry.editions} editions` : `In ${entry.editions} editions`;
  return '';
}

/** Names as a reader says them: "A", "A and B", "A, B and C", then "A, B and 2 others" (Juno, #166). */
export function nameList(names) {
  if (names.length <= 1) return names.join('');
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} others`;
}

/**
 * Every reason a work is ranked on, strongest first as the export orders them, with the recommenders
 * merged into one line where the first of them stood. Reasons of different kinds join with "; " where shown.
 */
export function basisLines(basis = []) {
  const out = [];
  const names = [];
  let at = -1;
  for (const entry of basis) {
    if (entry?.kind === 'recommendation' && entry.name) {
      if (at < 0) at = out.push('') - 1;
      if (!names.includes(entry.name)) names.push(entry.name);
      continue;
    }
    const line = basisLine(entry);
    if (line && !out.includes(line)) out.push(line);
  }
  if (at >= 0) out[at] = `Recommended by ${nameList(names)}`;
  return out;
}

export const isRanked = (e) => Boolean(e) && Number.isInteger(e.order) && e.order >= 1;

/**
 * A card's ranking slot, as the search rows have it (Juno, WS-7 card rule; AC J7 c1): "Ranked on: ..."
 * for a ranked work with a card line, "Not yet ranked" for one the export doesn't rank, nothing when
 * there is no export (or a ranked work has no line yet, as on /search).
 */
export function standingLine(w, ranking) {
  if (!ranking) return '';
  const e = ranking.works[w.id];
  if (!isRanked(e)) return 'Not yet ranked';
  const line = basisLines(e.basis)[0];
  return line ? `Ranked on: ${line}` : '';
}

export const NOT_RANKED = 'Not yet ranked. We haven\u2019t gathered enough evidence on this book yet.';

/**
 * The book page's ranking area (SPEC §1, Juno's panel .rank): "Stoa ranking" (or "Stoa top tier" once
 * the export marks one top) and either what it was ranked on or "Not yet ranked". An order only: never a
 * number, rank, bar or score. Nothing when there is no export.
 */
export function rankArea(id, ranking, pad = '') {
  if (!ranking) return '';
  const e = ranking.works[id];
  const ranked = isRanked(e);
  const lines = ranked ? basisLines(e.basis) : [];
  const body = ranked ? (lines.length ? `Ranked on: ${lines.map((l, i) => (i ? l[0].toLowerCase() + l.slice(1) : l)).join('; ')}` : '') : NOT_RANKED;
  const head = ranked && e.top === true ? 'Stoa top tier' : 'Stoa ranking';
  return `\n${pad}<p class="book-rank"><strong>${head}</strong>${body ? `<br />${esc(body)}` : ''}</p>`;
}

const standingHtml = (w, ranking, pad) => {
  const t = standingLine(w, ranking);
  return t ? `\n${pad}<p class="find-standing">${esc(t)}</p>` : '';
};

const ym = (y, m) => y * 12 + (m - 1);
const outBy = (first, asOf) =>
  first.date ? first.date <= asOf : ym(first.year, first.month || 1) <= ym(Number(asOf.slice(0, 4)), Number(asOf.slice(5, 7)));

// Six tones for typographic covers, picked from the title so a book always gets the same one.
const tone = (title) => [...String(title)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 6;

/** A cover: Open Library's or Google Books' when we have one, over a typographic cover that shows if it fails. */
function cover(w, size = 'M', lazy = true) {
  const src = coverOf(w.cover, size) || null;
  const img = src ? `<img src="${esc(src)}" alt="" width="180" height="270"${lazy ? ' loading="lazy"' : ''} decoding="async" />` : '';
  return `<span class="cover" data-tone="${tone(w.title)}" aria-hidden="true"><span class="cover-type"><span class="cover-title">${esc(w.title)}</span><span class="cover-by">${esc(w.authors || '')}</span></span>${img}</span>`;
}

const when = (w) => (w.first.month ? firstLabel(w.first) : String(w.first.year));

/** The newest books out by the as-of date, newest first (the Recent page's own order). */
export function recentWorks(works, asOf, n = 6) {
  return works.filter((w) => !w.due && outBy(w.first, asOf)).sort(newestFirst).slice(0, n);
}

/**
 * "Prize-shortlisted this year" (SPEC §1, Sage): works on a shortlist, finalist list or winners' list
 * dated in the as-of year. Winners first, then shortlists; a longlist doesn't count. It states a fact
 * about each book and claims no ranking. No Pulitzer row until it has a primary cite (Theo §2, DR-29).
 */
/**
 * The prize year the slot reads: the as-of year, except in January to March, when most nonfiction prizes
 * haven't named a shortlist yet, so the slot keeps last year's (the Jan 1 run left it empty).
 */
export function prizeYear(asOf) {
  const year = Number(asOf.slice(0, 4));
  return Number(asOf.slice(5, 7)) <= 3 ? year - 1 : year;
}

export function prizeWorks(works, asOf, n = 5) {
  const year = prizeYear(asOf);
  const rank = { winner: 0, shortlist: 1, finalist: 1 };
  const best = (w) =>
    (w.recognition || []).filter((r) => r.year === year && r.status in rank && r.url && !/pulitzer/i.test(r.prize)).sort((a, b) => rank[a.status] - rank[b.status])[0];
  return works
    .map((w) => ({ w, r: best(w) }))
    .filter((x) => x.r)
    .sort((a, b) => rank[a.r.status] - rank[b.r.status] || newestFirst(a.w, b.w))
    .slice(0, n);
}

/** Shelf counts as /search's Browse list has them: picks plus catalog works filed under the subject. */
export function subjectCounts(topics, catalog) {
  const n = new Map();
  for (const w of catalog) for (const s of new Set([w.subjects.home, ...(w.subjects.also || [])])) n.set(s, (n.get(s) || 0) + 1);
  for (const t of topics) n.set(t.id, (n.get(t.id) || 0) + t.books.length);
  return n;
}

const plural = (n) => `${n.toLocaleString('en-US')} book${n === 1 ? '' : 's'}`;

export const SAVE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h10v16l-5-3.5L7 20z"/></svg>';

export function homeMain(topics, { catalog = [], asOf, labelOf = (id) => id, recognitionLine, total, canSave = () => true, ranking = null, visibleIds = null }) {
  const works = worksOf(topics, { catalog, labelOf, recognitionLine, bookPath: (t, b) => `/books/${t.id}/${b.id}` });
  const recent = asOf ? recentWorks(works, asOf) : [];
  const prizes = asOf ? prizeWorks(works, asOf) : [];
  const counts = subjectCounts(topics, catalog);
  // Every book with a public page (picks and catalog works), the set "All N books" counts.
  const ids = visibleIds || new Set(works.map((w) => w.id));
  const rankedCount = ranking ? [...ids].filter((id) => isRanked(ranking.works[id])).length : 0;
  const visible = ids.size;
  // Once on the page, from the build's real count (Juno, #161): how much of the list is ranked so far.
  const coverage = ranking ? `\n          <p class="find-coverage">Ranked so far: ${rankedCount.toLocaleString('en-US')} of ${visible.toLocaleString('en-US')} books</p>` : '';
  const label = (id) => topics.find((t) => t.id === id)?.label || labelOf(id);

  const tries = HOME_TRIES.map((q) => `<li><a href="/search?q=${encodeURIComponent(q)}">${esc(q)}</a></li>`).join('');

  const recentBlock = recent.length
    ? `
      <section class="home-block" aria-labelledby="recent-title">
        <div class="wrap">
          <div class="block-head">
            <h2 id="recent-title">Recent nonfiction</h2>
            <a class="block-all" href="/books/new">All recent books <span aria-hidden="true">→</span></a>
          </div>${coverage}
          <ul class="cards" role="list">
            ${recent
              .map(
                (w, i) => `<li class="card${i >= 4 ? ' card-wide' : ''}">
              <a class="card-link" href="${esc(w.path)}">${cover(w, 'M')}<span class="card-title">${esc(w.title)}</span></a>
              <p class="card-by">${esc(w.authors)}</p>
              <p class="card-meta">${esc(when(w))}${w.subject?.label ? `, ${esc(w.subject.label)}` : ''}</p>${standingHtml(w, ranking, '              ')}${
                canSave(w) ? `\n              <a class="card-save" href="${esc(appLink('save', w.id, '/'))}" aria-label="Want to read ${esc(w.title)}">${SAVE_ICON}<span>Want to read</span></a>` : ''
              }
            </li>`,
              )
              .join('\n            ')}
          </ul>
        </div>
      </section>`
    : '';

  const prizeBlock = prizes.length
    ? `
      <section class="home-block" aria-labelledby="prizes-title">
        <div class="wrap">
          <div class="block-head">
            <h2 id="prizes-title">On this year’s prize lists</h2>
            <p class="block-note">Books shortlisted for, or winning, a ${prizeYear(asOf)} nonfiction prize. Each line links to the prize.</p>
          </div>
          <ol class="rows" role="list">
            ${prizes
              .map(
                ({ w, r }) => `<li class="row">
              ${cover(w, 'S')}
              <div class="row-body">
                <a class="row-title" href="${esc(w.path)}">${esc(w.title)}</a>
                <p class="row-by">${esc(w.authors)}, ${esc(String(w.first.year))}</p>
                <p class="row-proof"><a href="${esc(r.url)}">${esc(recognitionLine(r))}</a></p>${standingHtml(w, ranking, '                ')}
              </div>
            </li>`,
              )
              .join('\n            ')}
          </ol>
        </div>
      </section>`
    : '';

  const subjects = HOME_SUBJECTS.filter(([id]) => (counts.get(id) || 0) >= HOME_SUBJECT_MIN)
    .map(
      ([id, gloss]) => `<li>
              <a href="/books/${id}"><span class="subject-name">${esc(label(id))}</span><span class="subject-count">${plural(counts.get(id))}</span></a>
              <p>${esc(gloss)}</p>
            </li>`,
    )
    .join('\n            ');

  const forYou = FOR_YOU_LINK ? ` <a href="${APP}/for-you">See picks ordered for you</a>.` : '';

  return `${HOME_START}
      <section class="home-hero" aria-labelledby="title">
        <div class="wrap">
          <h1 id="title">Where great minds meet.</h1>
          <p class="home-lede">Books on history, science, ideas and lives. Search and browse without an account.</p>
          <form class="home-search" action="/search" method="get" role="search">
            <label class="visually-hidden" for="home-q">Search books</label>
            <input id="home-q" type="search" name="q" placeholder="Title, author or subject" autocomplete="off" enterkeyhint="search" />
            <button class="button" type="submit">Search</button>
          </form>
          <div class="home-tries"><span id="tries-label">Try</span><ul role="list" aria-labelledby="tries-label">${tries}</ul></div>
        </div>
      </section>${recentBlock}${prizeBlock}
      <section class="home-block" aria-labelledby="subjects-title">
        <div class="wrap">
          <div class="block-head">
            <h2 id="subjects-title">Subjects</h2>
            <a class="block-all" href="/books">All ${plural(total ?? ids.size)} <span aria-hidden="true">→</span></a>
          </div>
          <ul class="subjects" role="list">
            ${subjects}
          </ul>
        </div>
      </section>
      <section class="home-account" aria-label="What an account adds">
        <div class="wrap">
          <p><strong>Keep a reading list across your devices.</strong> Save books and start or join a book club. Free.${forYou}</p>
          <a class="button secondary" href="/start">Create an account</a>
        </div>
      </section>
      ${HOME_END}`;
}
