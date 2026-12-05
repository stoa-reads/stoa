// For you on Discover (DZ-3, Juno's spec at the end of sprint-6/DISCOVER-REVIEW.md; source confirmed by Rhea): a
// signed-in reader sees up to 10 books ranked for them, as a Home rail, under the search block. The order and whether
// there is a row at all are the app's GET /api/me/for-you (Stoa's engine, personalOrder over the Discover picks): no
// model, nothing sent anywhere. The app answers it private, no-store.
//
// The build draws the section's frame, never shown by itself (scripts/gallery-browse.mjs forYouSlot): its head, a
// skeleton rail, the Tune link and one tile as a <template>, drawn by the rails' own railTile (shared/discover/home.mjs)
// with the rails' own actions, so every tile here is the shared card. CSS shows the frame, with its skeleton, from
// first paint only on a signed-in page whose last visit drew the row (the one flag below, read by session-state.js
// before paint), so the row lands in space already held. Without the flag a row that would land inside the screen
// after it has painted is not drawn on this visit; the flag is set and it shows, in place, from the next one (Juno).
// Nothing told yet (empty) or personal picks off (off): the section stays, with Stoa's best from the build's own
// template (the shipped ranking, best first, no member data) and a line on what makes it the reader's (Juno, Nov 29).
// Anything else (done, an error, a lapsed session) removes the section and the flag.

import { coverBox, coverSrc, mainTitle } from './cover-box.js';
import { stoaGrade } from './stoa-grade.js';
import { lookFor } from './look.js';

/** The most books on the row, as many as the app sends (src/foryou.js FOR_YOU_COUNT). */
export const FOR_YOU_MAX = 10;
/** The one thing kept on this browser: "the row was drawn last time" ('1', or 'best' for Stoa's best), never a pick or an id. */
export const FY_FLAG = 'stoa.fy';
const TILE_WIDTH = 168; // the Home rail's cover (shared/discover/home.mjs railTile)

/** For you's line before it is the reader's own (Juno, Nov 29): [words, link words, href] by the endpoint's state. */
export const FY_SUB = {
  empty: ['Start with Stoa’s best. Mark a few books as read and this list becomes yours.'],
  off: ['Stoa’s best. Personal picks are off in ', 'Settings', '/settings', '.'],
};
/** The state whose row is Stoa's best, or null. */
export const bestState = (answer) => (answer && Object.hasOwn(FY_SUB, answer.state) ? answer.state : null);

/** The section's line for a best state: text, and the Settings link when personal picks are off. */
export function subLine(p, state, doc = globalThis.document) {
  const [words, link, href, end] = FY_SUB[state];
  const a = link ? Object.assign(doc.createElement('a'), { href, textContent: link }) : null;
  p.replaceChildren(...[words, a, end].filter(Boolean));
  p.hidden = false;
}

/** The picks to draw, or null for no row: only a ready answer with picks (the endpoint's state decides). */
export function forYouPicks(answer) {
  if (!answer || answer.state !== 'ready' || !Array.isArray(answer.picks)) return null;
  const picks = answer.picks.filter((p) => p && typeof p.title === 'string' && p.title.trim()).slice(0, FOR_YOU_MAX);
  return picks.length ? picks : null;
}

const authorsOf = (p) => (Array.isArray(p.authors) ? p.authors.map(String).filter(Boolean) : String(p.author || p.authors || '').split(/,\s*/).filter(Boolean));
// As the build's own HTML escapes (shared/discover/home.mjs esc2).
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * The template's tile with this pick's fields in place of the build's marks (__ID__, __PATH__, __FROM__, __TITLE__,
 * __T__, __NAME__, __BY__, __LEAD__), every value escaped. A pick that is a book on this site opens its page and keeps
 * its actions; any other opens For you, with none.
 */
export function tileHtml(tpl, p, { ours = false } = {}) {
  const id = String(p.id || '');
  const path = ours ? `/book/${encodeURIComponent(id)}` : '/for-you';
  const title = p.title.trim();
  const short = mainTitle(title);
  const lead = typeof p.lead === 'string' ? p.lead.trim() : '';
  let html = tpl;
  if (!ours) html = html.replace(/(<div class="sv-ri">)[\s\S]*?(<\/div><\/li>)$/, '$1$2');
  if (!lead) html = html.replace(/<p class="tr">[\s\S]*?<\/p>/, '');
  const fill = { __ID__: esc(encodeURIComponent(id)), __PATH__: esc(path), __FROM__: esc(path), __TITLE__: esc(title), __T__: esc(short), __NAME__: esc(short), __BY__: esc(authorsOf(p).join(', ')), __LEAD__: esc(lead) };
  return html.replace(/__(?:ID|PATH|FROM|TITLE|T|NAME|BY|LEAD)__/g, (m) => fill[m]);
}

/**
 * One tile as a node: the template filled, then this site's cover box (the canonical cover-box.js, as search draws
 * it) in the cover's place, and the byline wrapping between words, as the build's bylines do (R3-29).
 * `look` is search/look.json's map (id → [cover token, subjects, label]).
 */
export function tileFor(p, { tpl, look = {}, doc = globalThis.document } = {}) {
  const id = String(p.id || '');
  const row = id && Object.hasOwn(look, id) ? look[id] : null;
  const box = doc.createElement('template');
  box.innerHTML = tileHtml(tpl, p, { ours: Boolean(row) });
  const li = box.content.firstElementChild;
  const authors = authorsOf(p);
  li.querySelector('[data-fy-cover]')?.replaceWith(coverBox({ src: row ? coverSrc(row[0] || '') : '', title: p.title.trim(), by: authors.join(', '), subjects: row?.[1] || [], width: TILE_WIDTH }));
  // The lead's forms, fullest first (the app's LEAD_FORMS), and every reason's when there are more (alts): fitLeads
  // draws the first that takes 2 lines here, said once along the row.
  const span = li.querySelector('.tr span');
  if (span && Array.isArray(p.alts) && p.alts.length && p.alts.every(strings)) span.dataset.alts = JSON.stringify(p.alts);
  else if (span) span.dataset.leads = JSON.stringify(strings(p.leads) ? p.leads : [span.textContent]);
  // The Stoa grade (SPEC-STOA-GRADE): first in the proof slot, from look.json's fourth field when the book has one.
  const grade = stoaGrade(row?.[3]);
  if (grade) li.querySelector('.pf')?.insertAdjacentHTML('afterbegin', `<p class="stg-l">${grade}</p>`);
  const by = li.querySelector('.by');
  if (by) by.textContent = authors.join(',\u00a0'); // wraps between words; the next name keeps its comma (R3-29)
  return li;
}

/** A lead's lines: its height over its line height (as the app's public/lead-fit.js measures). */
const linesOf = (el, win = globalThis.window) => {
  const lh = parseFloat(win.getComputedStyle(el).lineHeight);
  return lh > 0 ? Math.round(el.getBoundingClientRect().height / lh) : 1;
};

const parse = (s) => {
  try {
    return JSON.parse(s || '');
  } catch {
    return null;
  }
};
const strings = (f) => Array.isArray(f) && f.length > 0 && f.every((x) => typeof x === 'string');
/** A lead's reasons, each its forms fullest first: data-alts, else data-leads as the one reason. */
const reasonsOf = (el) => {
  const alts = parse(el.dataset.alts);
  if (Array.isArray(alts) && alts.length && alts.every(strings)) return alts;
  const forms = parse(el.dataset.leads);
  return strings(forms) ? [forms] : null;
};
/** Draws a reason's fullest form that fits, else its last, whole; returns the words shown. */
const fit = (el, forms, lines, measure) => {
  for (const [i, f] of forms.entries()) {
    if (el.textContent !== f) el.textContent = f;
    if (i === forms.length - 1 || measure(el) <= lines) return f;
  }
};

/**
 * Each lead in at most 2 lines at the width it really has (Juno, DZ-3; the fit.js pattern): the fullest form that fits,
 * else the last, whole. Measured, never counted in characters. Said once along the row (Juno on app #506, as the app's
 * public/lead-fit.js): a tile whose shown words a tile before it shows falls through to its book's next reason, and
 * shows no lead only when nothing else is left.
 */
export function fitLeads(root, { lines = 2, measure = linesOf } = {}) {
  const shown = new Set();
  for (const el of root.querySelectorAll('[data-leads],[data-alts]')) {
    const reasons = reasonsOf(el);
    if (!reasons) continue;
    const box = el.closest?.('.tr') || el;
    box.hidden = false;
    let words = null;
    for (const forms of reasons) {
      const w = fit(el, forms, lines, measure);
      if (!shown.has(w)) {
        words = w;
        break;
      }
    }
    if (words === null) {
      el.textContent = '';
      box.hidden = true;
    } else shown.add(words);
  }
}

const getJson = (url, fetchImpl) =>
  fetchImpl(url, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : Promise.reject(Object.assign(new Error(String(r.status)), { status: r.status }))));

/** Sets or clears the flag; storage that refuses (a private window) leaves the page as it is. */
export function flag(on, store = globalThis.localStorage, value = '1') {
  try {
    if (on) store.setItem(FY_FLAG, value);
    else store.removeItem(FY_FLAG);
  } catch {}
}

/**
 * Whether drawing the row now would move what the reader already sees: no room was held (no flag), the page has
 * painted, and the row's place starts inside the screen. Then it waits for the next visit (Juno, DZ-3).
 */
export function wouldShift(sec, { doc = globalThis.document, win = globalThis.window } = {}) {
  if (doc.documentElement.hasAttribute('data-fy')) return false;
  const painted = (win.performance?.getEntriesByType?.('paint') || []).length > 0;
  if (!painted) return false;
  const at = (sec.nextElementSibling || sec.parentElement)?.getBoundingClientRect?.().top;
  return typeof at === 'number' && at < win.innerHeight;
}

/** Fills Discover's For you section, or removes it. Returns true when a row was drawn. */
export async function forYouRow(sec, { fetchImpl = globalThis.fetch, doc = globalThis.document, win = globalThis.window, store = globalThis.localStorage } = {}) {
  if (!sec) return false;
  const rail = sec.querySelector('.fy-rail');
  const tpl = sec.querySelector('template.fy-tile')?.innerHTML.trim() || '';
  const drop = (keep = false) => (flag(keep, store), sec.remove(), false);
  try {
    const answer = await getJson('/api/me/for-you', fetchImpl);
    const picks = forYouPicks(answer);
    const best = picks ? null : bestState(answer);
    const bestTpl = sec.querySelector('template.fy-best');
    if (best && rail && bestTpl?.content.childElementCount) {
      if (wouldShift(sec, { doc, win })) return drop(true);
      rail.replaceChildren(bestTpl.content.cloneNode(true));
      rail.removeAttribute('aria-busy');
      const sub = sec.querySelector('.fy-sub');
      if (sub) subLine(sub, best, doc);
      sec.classList.add('fy-in');
      flag(true, store, 'best');
      doc.dispatchEvent(new CustomEvent('stoa:rows'));
      return true;
    }
    if (!picks || !rail || !tpl) return drop();
    // A first row that would push the page down: shown from the next visit, in its held place.
    if (wouldShift(sec, { doc, win })) return drop(true);
    // Covers and pages from this site's catalog (one file); without it the tiles keep their typeset covers.
    // look.json has the shelf books; a search-only pick's entry comes from its small shard (look.js; Forge, Nov 21).
    const look = await getJson('/search/look.json', fetchImpl)
      .then((d) => (d?.look && typeof d.look === 'object' ? lookFor(d.look, picks.map((p) => String(p.id || '')), (u) => getJson(u, fetchImpl), d.h || null) : {}))
      .catch(() => ({}));
    if (wouldShift(sec, { doc, win })) return drop(true);
    rail.replaceChildren(...picks.map((p) => tileFor(p, { tpl, look, doc })));
    rail.removeAttribute('aria-busy');
    fitLeads(rail);
    let queued = false;
    const refit = () => (queued ? null : ((queued = true), requestAnimationFrame(() => ((queued = false), fitLeads(rail)))));
    win.addEventListener?.('resize', refit, { passive: true });
    doc.fonts?.ready.then(refit);
    sec.classList.add('fy-in');
    flag(true, store);
    // site.js marks books already on the list and keeps the app's links on this site, as after a search draw.
    doc.dispatchEvent(new CustomEvent('stoa:rows'));
    return true;
  } catch {
    return drop();
  }
}
