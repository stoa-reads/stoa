// Collection, prize and Best of pages in the app (queue item 6): the same <main> stoareads.com draws, from the same
// rows.json, through the shared renderers (public/collections/, copied by scripts/collections-sync.js; never edit
// them here). This file is the app's side: the parts the renderers take, which pages the app has, and Save and
// "I've read it" in place. test/collections.test.js checks that every page drawn here is .com's own page, link for
// link, apart from where Save and "I've read it" go.

import { shelfPath } from './shelf-name.js';
import { check, handMain, pathMain, prizeMain, bestMain, esc, PER_PAGE } from './collections/collections.mjs';
import { coverSrc, surnameOf, mainTitle, coverStep, coverFit, coverInitial, softHyphens } from './discover/cover-box.js';
import { curlHtml } from './discover/typo.js';
import { namesOf } from './discover/fit.js';
import { bylineForms } from './onboarding/onboarding.js';
import { stoaGrade } from './discover/stoa-grade.mjs';

const I_SAVE =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 4h10v16l-5-3.5L7 20z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';

const OL = 'https://covers.openlibrary.org/';
const GB = 'https://books.google.com/';

/** The app's Save page for a row (/save/<id>?from=<path>), as .com's appLink builds it, but on this site. */
export const saveHref = (r) => `/save/${encodeURIComponent(r.id)}?from=${encodeURIComponent(r.path).replace(/%2F/g, '/')}`;

const shortName = (title) => String(title).split(':')[0].trim();

/** The never-blank cover box (scripts/cover-tone.mjs coverBox on .com): toned title block, the real cover on top. */
function coverBox({ src, title, by, subject, width, cls, eager = false }) {
  const tone = `cvt-${subject || 'none'}`;
  const sur = surnameOf(by);
  const step = coverStep(title);
  const ini = coverInitial(title);
  const name = step.includes('cv-hy') ? softHyphens(mainTitle(title)) : mainTitle(title);
  const block = `<span class="cv-none" aria-hidden="true"><b class="${step}${coverFit(title)}">${esc(name)}</b>${sur ? `<i>${esc(sur)}</i>` : ''}${ini ? `<em class="cv-ini">${esc(ini)}</em>` : ''}</span>`;
  if (!src) return `<span class="${cls} ${tone}" role="img" aria-label="${esc(title)}">${block}</span>`;
  return `<span class="${cls} ${tone}">${block}<img class="cv" src="${esc(src)}" alt="Cover of ${esc(title)}" width="${width}" height="${Math.round(width * 1.5)}"${eager ? '' : ' loading="lazy"'} decoding="async" /></span>`;
}

/** The one status control (F3, as .com since site #730): Want to read as a link, for a row the app can save; nothing for one it can't. */
export function saveReadLinks(r) {
  if (!r.saveable) return '';
  const href = saveHref(r);
  const name = esc(shortName(r.title));
  return `<a class="sv-s" href="${esc(href)}" aria-label="Want to read ${name}">${I_SAVE}<span>Want to read</span></a>`;
}

/** The status control for a row the app can save; an empty slot for one it can't (as .com). */
function saveRead(r, { always = true } = {}) {
  if (!r.saveable) return always ? '<div class="sv-ri"></div>' : '';
  return `<div class="sv-ri">${saveReadLinks(r)}</div>`;
}

/** A row's Stoa grade on its own line under the byline (rows.json's `grade`, as .com's reading-room.mjs), or nothing. */
const gradeLine = (r) => {
  const g = stoaGrade(r.grade);
  return g ? `<p class="stg-l">${g}</p>` : '';
};

/** The parts the shared renderers take, in the app. */
export const PARTS = {
  cover({ src, title, by = '', subject = null, width = 184, eager = false }) {
    // A Google jacket checked only at zoom 1 is soft wider than a tile (gallery.mjs coverHtml).
    const small = Boolean(src) && width > 184 && /^https:\/\/books\.google\.com\/books\/content\?.*&zoom=1$/.test(src);
    return coverBox({ src, title, by, subject, width: small ? 150 : width, cls: `cov cv-box${small ? ' cov-sm' : ''}`, eager });
  },
  coverSrc,
  acts: (r) => saveRead(r),
  bookRow(r, { n = null, fullProof = false, best = false } = {}) {
    const by = [r.by, r.year].filter(Boolean).map(esc).join(', ');
    // The byline is one line: the fullest form drawn, the §7.2a ladder in data-forms for fit.js (reading-room.mjs).
    const forms = bylineForms(namesOf(r.by)).map((f) => [f, r.year].filter(Boolean).join(', '));
    const formsAttr = forms.length > 1 ? ` data-forms="${esc(JSON.stringify(forms))}"` : '';
    const cv = coverBox({ src: coverSrc(r.cover || ''), title: r.title, by: r.by, subject: r.subject, width: 80, cls: 'cv-box' });
    // Elsewhere the whole proof line only where the page asks for it (fullProof).
    // A Best of row (bestMain's best): .com's measured line from rows.json's tr, the phone's form under 600 px.
    const tr = best && r.proof ? r.tr || { n: r.proof, w: r.proof } : null;
    const proof = tr
      ? tr.n === tr.w
        ? `<p class="tr"><span>${esc(tr.w)}</span></p>`
        : `<p class="tr${tr.n ? '' : ' tr-wide'}">${tr.n ? `<span class="tr-n">${esc(tr.n)}</span>` : ''}<span class="tr-w">${esc(tr.w)}</span></p>`
      : r.proof && fullProof
        ? `<p class="tr"><span>${esc(r.proof)}</span></p>`
        : '';
    return `<li class="brow" data-book-id="${esc(r.id)}" data-proof="${r.proof ? esc(r.proof) : ''}">${n == null ? '' : `<span class="n" aria-hidden="true">${n}</span>`}<a class="cv-a" href="${esc(r.path)}" tabindex="-1" aria-hidden="true">${cv}</a><div class="rt"><h3 title="${esc(r.title)}">${n == null ? '' : `<span class="n-in" aria-hidden="true">${n} </span>`}<a class="t-a" href="${esc(r.path)}">${esc(r.title)}</a></h3><p class="by" title="${by}"${formsAttr}>${by}</p>${gradeLine(r)}${r.why ? `<p class="why">${esc(r.why)}</p>` : ''}${proof}</div>${saveRead(r, { always: false })}</li>`;
  },
  credit: '<p class="cover-credit"></p>',
};

/** The cover credit for the hosts a page shows, as .com's covers.mjs creditFor words it, or '' for none. */
export function creditFor(html) {
  const ol = html.includes(`src="${OL}`);
  const gb = html.includes(`src="${GB}`);
  const link = (href, name) => `<a href="${href}">${name}</a>`;
  if (!ol && !gb) return '';
  const who = [
    ol && link('https://openlibrary.org', 'Open Library'),
    gb && link('https://books.google.com', 'Google Books'),
  ].filter(Boolean);
  return `<p class="cover-credit">Covers from ${who.join(' and ')}.</p>`;
}

export { collectionAddress } from './routes.js';

export const rowsUrl = ({ kind, slug }) => `/collections/rows/${kind}/${slug}.json`;

/**
 * One page's markup, as a wrapper element's class and inner HTML: the renderer's <main> without the <main> tag
 * itself (the app has its own), curled as .com curls every page, with the credit for the covers it shows.
 * null for a page number past the end.
 */
export function pageHtml(rows, page = 1) {
  const data = check(rows);
  let html;
  if (data.kind === 'hand') {
    if (page > Math.max(1, Math.ceil(data.rows.length / PER_PAGE))) return null;
    html = handMain(data, PARTS, page);
  } else if (page !== 1) return null;
  else html = { path: pathMain, prize: prizeMain, best: bestMain }[data.kind](data, PARTS);
  html = curlHtml(html);
  const credit = creditFor(html);
  html =
    data.kind === 'best'
      ? html.replace(/<\/main>/, `${credit ? `<div class="wrap">${credit}</div>` : ''}</main>`)
      : html.replace('<p class="cover-credit"></p>', credit);
  const inner = /<main id="main">([\s\S]*)<\/main>/.exec(html)[1];
  return { cls: data.kind === 'best' ? 'coll-best' : 'coll', html: inner };
}

const CHEVRON = '<svg class="st-v" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg>';
const I_READ =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** The four states, in the sheet's words (status-control.js STATES; .com's status.js). */
const WORD = { want: 'Want to read', reading: 'Reading now', read: 'Read', dnf: 'Didn’t finish' };

/**
 * A row's one status control for where the book is on My Shelf (F3, as .com's status.js), in the same slot so nothing
 * shifts. Not on My Shelf: the page's own Want to read. On it: its state, Want to read, Reading now, Read or Didn't
 * finish, with a chevron; a signed-in tap opens the status sheet (collections-view.js), and the link opens the book on
 * My Shelf without script.
 */
export function slotHtml(fresh, entry, title) {
  if (!entry) return fresh;
  const mine = `${shelfPath()}/${encodeURIComponent(entry.id)}`;
  const name = esc(String(title).split(':')[0].trim());
  const word = WORD[entry.shelf] || WORD.want;
  const read = entry.shelf === 'read';
  return `<a class="sv-s st-on${read ? ' st-read' : ''}" href="${mine}" aria-haspopup="dialog" aria-label="${esc(word)}: ${name}. Change">${read ? I_READ : I_SAVE}<span>${esc(word)}</span>${CHEVRON}</a>`;
}
