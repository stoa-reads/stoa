// The Stoa Society on stoareads.com (stoa-society/PLAN.md, Juno's SPEC-SOCIETY.md §3): the public preview at /society,
// and the editions as data (data/society/feed.json, not served) for the app, which vendors it and shows it only to
// signed-in members at its /society. The picks
// come from Rhea's edition rules over the shared ranking (argmax-books, then a sync PR into data/society/editions.json);
// this file only lays them out. A pick without a verified cover or cited evidence never ships (Theo's rule).
// The page is the same for everyone and holds nothing personal, so it can be cached; signed-in state is the cookie hint.

import { existsSync, readFileSync } from 'node:fs';
import { bookRow } from './reading-room.mjs';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const APP = 'https://stoareads.app';
export const NAME = 'The Stoa Society';
/** The lead (Juno, SPEC-PRE-SPRINT B): what the Society is, before the edition starts. N is the edition's real count. */
/** A count in prose (R3-11): under ten spelled out ("five"), ten and up in numerals. Tile counts stay numerals. */
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
export const inProse = (n) => (Number.isInteger(n) && n >= 0 && n < 10 ? WORDS[n] : String(n));
export const leadFor = (n) =>
  `A free weekly edition for members: ${Number.isInteger(n) && n > 0 ? `${inProse(n)} nonfiction ${n === 1 ? 'book' : 'books'}` : 'a few nonfiction books'} worth your time, each with the evidence for it.`;
export const LEAD = leadFor(null);
/** Under the preview, signed out: who gets the rest, and how. Nothing when every pick shows. */
export const membersLine = (m) =>
  m === 1 ? 'The other pick is for members. Join free to see it.' : m > 1 ? `The other ${inProse(m)} picks are for members. Join free to see them.` : '';
export const PREVIEW_MAX = 2; // books shown in full on the preview (SPEC §3.2)
export const PICKS_MIN = 3;
export const PICKS_MAX = 5;
// Joining carries for=society. Sign in comes back here (site.js rewrites data-session-signin links to the one-site
// /login when that mode is on): since ONE_SITE the app's /society only forwards to this page, so no link may point
// there (R3-49, a loop). A member signed in sees the whole edition here, drawn by the Worker (worker/society.js).
export const JOIN_HREF = '/start?for=society';
export const SIGNIN_HREF = '/api/session/start?to=%2Fsociety';

const WEEK = /^\d{4}-\d{2}-\d{2}$/;

/**
 * data/society/editions.json (argmax #60): { v: 1, as_of, engine, editions: [{ n, week: 'YYYY-MM-DD' (its Monday), lead, picks: [work id] }] }.
 * null when there is none yet. Malformed editions are dropped, never guessed at.
 */
export function readEditions(file = new URL('../data/society/editions.json', import.meta.url)) {
  if (!existsSync(file)) return null;
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  if (raw?.v !== 1 || !Array.isArray(raw.editions)) throw new Error('data/society/editions.json: expected { v: 1, editions: [...] }');
  return {
    ...raw,
    editions: raw.editions
      .filter((e) => Number.isInteger(e?.n) && e.n > 0 && WEEK.test(e.week || '') && Array.isArray(e.picks))
      .sort((a, b) => a.n - b.n),
  };
}

/** "Nov 9, 2026" from a YYYY-MM-DD, in UTC: the site's short date (R3-11). */
export const weekOf = (week) =>
  new Date(`${week}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/**
 * Each edition with its picks as rows: only picks with a verified cover and one cited trust line (Theo's rule), at
 * most five, and only editions with at least three left. `row(id)` is the Reading Room row for a work, or null.
 * Returns { editions, dropped } so the build can say what it left out.
 */
export function editionRows(data, row) {
  const dropped = [];
  const editions = [];
  for (const e of data?.editions || []) {
    const picks = [];
    // Rhea's `lead` (argmax #60) goes first: the app shows it as the edition's lead pick.
    const ids = [...new Set(e.picks)];
    if (ids.includes(e.lead)) ids.unshift(...ids.splice(ids.indexOf(e.lead), 1));
    for (const id of ids) {
      const r = row(id);
      // "Editorial pick" is our own say-so, not cited evidence, so it doesn't make an edition (Theo's rule).
      if (!r || !r.coverSrc || !r.trust?.cited) {
        dropped.push({ n: e.n, id, why: !r ? 'not a built book' : !r.coverSrc ? 'no verified cover' : 'no cited evidence' });
        continue;
      }
      if (picks.length < PICKS_MAX) picks.push(r);
    }
    if (picks.length >= PICKS_MIN) editions.push({ n: e.n, week: e.week, picks });
    else dropped.push({ n: e.n, id: null, why: `only ${picks.length} picks with proof and a cover` });
  }
  return { editions, dropped };
}

/**
 * The editions a reader may see on `day` (YYYY-MM-DD, UTC): those whose week has started, newest last. Before the
 * first week starts, the first edition alone, as the one coming up. Later weeks stay out of the page and the feed.
 */
export function releasedEditions(editions, day = new Date().toISOString().slice(0, 10)) {
  const started = editions.filter((e) => e.week <= day);
  return started.length ? started : editions.slice(0, 1);
}

/** How many weeks the export must cover after its own as_of (Atlas, Forge on #293). Rhea's weekly run keeps 12. */
export const SOCIETY_WEEKS_AHEAD = 8;

/** Weeks of editions that start after `day` (YYYY-MM-DD). Past the last one, /society keeps showing the last edition. */
export const weeksAfter = (editions, day) => editions.filter((e) => e.week > day).length;

/** data/society/feed.json: what the app shows its members, the same for every member (no member data). Never served on .com. */
export function editionsFeed(editions, { asOf = '', engine = '' } = {}) {
  return {
    v: 1,
    as_of: asOf,
    engine,
    editions: editions.map((e) => ({
      n: e.n,
      week: e.week,
      picks: e.picks.map((r) => ({ id: r.id, title: r.title, by: r.by, year: r.year ?? null, why: r.why || '', cover: r.coverSrc, path: `https://stoareads.com${r.path}`, trust: r.trust.text })),
    })),
  };
}


/**
 * The Society's <main> (SPEC §3, SPEC-PRE-SPRINT B). The preview, for everyone: heading and lead, the first two books
 * in full, who gets the rest, the join panel. `members`: the whole edition, every pick in the same rows, for the Worker
 * to serve only to a signed-in member (R3-49); it has no join panel and is never a public page.
 */
export function societyMain(edition, { members = false } = {}) {
  const shown = edition ? (members ? edition.picks : edition.picks.slice(0, PREVIEW_MAX)) : [];
  const more = edition ? edition.picks.length - shown.length : 0;
  // The shared book row (SPEC-SHELL §7.3, Juno's N1-1): cover, title, byline, why, the counted proof, Save and I've read it.
  // R3-9: the proof is the same line Discover draws (full names, the prize with its year), stepped down only where it
  // won't fit a phone's row.
  const rows = shown.map((r) => bookRow(r, { fullProof: 'fit' })).join('');
  const books = edition
    ? `
        <h2 class="sh soc-ed" id="soc-ed">Edition ${edition.n}, week of ${esc(weekOf(edition.week))}</h2>
        <ul class="rank soc-list" aria-labelledby="soc-ed">${rows}</ul>`
    : '';
  // Signed in but not shown the edition (the session had ended): sign in again, back to this page.
  const panels = members
    ? ''
    : `
        <div class="invite soc-join" data-signed-out-only><div>${more > 0 ? `<p class="soc-more">${esc(membersLine(more))}</p>` : ''}<a class="sv" href="${JOIN_HREF}">Join the Stoa Society</a><p>Already have an account? <a href="${SIGNIN_HREF}" data-session-signin>Sign in</a></p></div></div>
        <div class="invite soc-join" data-signed-in-only><div><a class="sv" href="${SIGNIN_HREF}" data-session-signin>${edition ? 'Open this week’s edition' : 'Open the Stoa Society'}</a></div></div>`;
  return `    <main id="main">
      <section class="w soc" aria-labelledby="soc-t"${members ? ' data-members' : ''}>
        <h1 id="soc-t">${NAME}</h1>
        <p class="soc-lead">${esc(leadFor(edition?.picks.length))}</p>${books}${panels}
      </section>
    </main>
`;
}
