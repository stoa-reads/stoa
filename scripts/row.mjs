// The book row (Juno's catalog-scale spec §A), as static HTML for lists the build writes: /books/new,
// year pages and "New in <subject>". site/search.js draws the same row in the browser (rowFor), so a
// book looks the same in a search result and in a list.
//
//   Title                      a.find-title, named "Title by Author"
//   Author · Sep 2026          p.find-by, separate spans; the WORK's first publication, never an edition's
//   <line>                     p.find-why: the pick's why, else a prize or expert line, else a sourced
//                              description's first sentence; none renders when there's none
//   History  Stoa pick         p.find-meta
//                       Save   full rows, picks only (the app handoff)

import { appLink } from './entry.mjs';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (m) => MONTHS[m - 1];

/** The same title always gets the same cloth (scripts/books.mjs tone(), site/search.js tone()). */
function tone(title = '') {
  let n = 0;
  for (const ch of title) n = (n * 31 + ch.codePointAt(0)) >>> 0;
  return String(n % 4);
}

/**
 * When a work was first published, from the record: { year, month, date? } (month 1–12 or null;
 * date only when the day is known). Catalog
 * works carry first_published { year, date }; picks carry year. An edition's date is never read.
 */
export function firstOf(b) {
  const f = b.first_published || {};
  const year = Number(f.year ?? b.year);
  if (!Number.isInteger(year)) return null;
  const date = String(f.date || '');
  const m = date.match(/^(-?\d{1,4})-(\d{2})/);
  const month = m && Number(m[1]) === year && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? Number(m[2]) : null;
  // The full day when the record has one ("2026-11-01"): then "new" tests the date itself.
  const day = month && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  return day ? { year, month, date: day } : { year, month };
}

/** "Sep 2026", or "2026" when the month isn't known. */
export function firstLabel(first) {
  if (!first) return '';
  const y = first.year < 0 ? `${-first.year} BCE` : String(first.year);
  return first.month ? `${MONTHS[first.month - 1].slice(0, 3)} ${y}` : y;
}

/** PLAN row 5's wording (books.mjs recognitionLine passes in its own; this is the same). */
export function defaultRecognitionLine(r) {
  const verb = { winner: 'Winner of', shortlist: 'Shortlisted for', longlist: 'Longlisted for', finalist: 'Finalist for' }[r.status];
  return `${verb} the ${r.year} ${r.prize}${pendingAsOf(r) ? ` (as of ${houseDate(r.checked)})` : ''}`;
}

/**
 * Juno's as-of rule (#571): a line that isn't a win says "(as of <checked>)" only while its result may still
 * change: its result_date is after the day we checked, or, with no result_date, the prize year is the checked
 * year or the one before. Once the result date has passed the line is final and carries no qualifier.
 */
export function pendingAsOf(r) {
  if (r.status === 'winner' || !r.checked) return false;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (day.test(r.result_date || '') && day.test(r.checked)) return r.result_date > r.checked;
  const checkedYear = Number(/\d{4}/.exec(r.checked)?.[0]);
  return Boolean(checkedYear) && r.year >= checkedYear - 1;
}

/** "2026-11-14" written the house way, "Nov 14, 2026"; anything else (such as "Nov 2026") as given. */
export function houseDate(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
  return m ? `${MONTHS[Number(m[2]) - 1].slice(0, 3)} ${Number(m[3])}, ${m[1]}` : d;
}

/** The row's one line, in the spec's order, or '' (then curated blocks skip the book). */
export function lineOf(b, recognitionLine = defaultRecognitionLine) {
  if (b.why) return b.why;
  const r = (b.recognition || [])[0];
  if (r) return recognitionLine(r);
  // A description counts only with its source (catalog SCHEMA: { text, source, url }).
  const d = b.description && b.description.text && b.description.source && b.description.url ? b.description.text : '';
  const first = d.match(/^.*?[.!?](?=\s|$)/);
  return first ? first[0] : '';
}

/**
 * One row. work: { id, title, authors, first, subject: { id, label }, path, pick, pages, due, ...book }.
 * variant: 'full' (long lists: cover from 700px, Save on picks) or 'compact' (curated blocks).
 * from: the page path, for the Save link.
 */
// `subject`: the page's own subject. A row on that subject's page leaves its subject out (Juno, #93).
export function rowHtml(w, { variant = 'full', from = '/books', subject = null } = {}) {
  const line = w.line ?? lineOf(w);
  const when = w.due ? `Due ${firstLabel(w.due)}` : firstLabel(w.first);
  const meta = [w.subject?.id === subject ? '' : w.subject?.label, w.pick ? 'Stoa pick' : '', variant === 'full' && w.pages ? `${w.pages} pages` : ''].filter(Boolean);
  const save =
    variant === 'full' && w.pick && w.save !== false
      ? `\n              <a class="find-save" href="${esc(appLink('save', w.id, from))}" aria-label="Want to read ${esc(w.title)}">Want to read</a>`
      : '';
  return `<li class="find-item${variant === 'compact' ? ' find-compact' : ''}">
              <span class="cloth find-cover" data-tone="${tone(w.title)}" aria-hidden="true"></span>
              <div class="find-body">
                <a class="find-title" href="${esc(w.path)}" aria-label="${esc(w.title)}${w.authors ? ` by ${esc(w.authors)}` : ''}">${esc(w.title)}</a>
                <p class="find-by">${[w.authors, when].filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join('')}</p>${line ? `\n                <p class="find-why">${esc(line)}</p>` : ''}
                <p class="find-meta">${meta.map((t) => `<span>${esc(t)}</span>`).join('')}</p>
              </div>${save}
            </li>`;
}
