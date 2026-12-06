// The Stoa Society (stoa-society/PLAN.md, Juno's SPEC-SOCIETY.md §2): a short weekly edition of books worth
// reading, each with the evidence for it, for signed-in members at /society. The editions are the same for
// every member and come from stoareads.com's build (src/society-data.js, scripts/society.js); stoareads.com
// shows only a preview of the current one. Nothing here reads member data, and no model is called.
//
//   GET /api/society             -> { edition | null, past: [{ n, week }] }   this week's edition, past newest first
//   GET /api/society/edition/:n  -> { edition, past }                         one edition, 404 if there's none
//
// Members only, and never cached by anyone else: requireAccount, `Cache-Control: private, no-store`.
// Each pick's title, authors and year come from the catalog (DR-3), never from the feed; a pick the
// catalog doesn't know is still shown, without Save.

import { requireAccount } from './club.js';
import { catalogBook } from './catalog.js';
import { pickById } from './picks.js';
import { HttpError } from './validate.js';
import { SOCIETY_EDITIONS } from './society-data.js';

const PRIVATE = { 'cache-control': 'private, no-store', vary: 'Cookie' };

/** One pick as the page shows it. */
export function societyPick(p) {
  const hand = pickById.get(p.id);
  const known = hand || catalogBook(p.id);
  return {
    id: p.id,
    title: known?.title || p.title,
    authors: known ? [...known.authors] : [],
    by: p.by,
    year: known ? (known.year ?? null) : (p.year ?? null),
    ...(hand ? { shelf: hand.shelf, pages: hand.pages ?? null, yearLabel: hand.yearLabel } : { catalog: true }),
    why: p.why,
    trust: p.trust,
    coverUrl: p.cover,
    path: p.path,
    canSave: Boolean(known),
  };
}

const shaped = (e) => ({ n: e.n, week: e.week, picks: e.picks.map(societyPick) });

const today = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * The editions a member may see on `day` (YYYY-MM-DD, UTC): those whose week has started. Before the first week
 * starts, the first edition alone, as the one coming up. Later weeks are never shown, listed or served (Vera, #206).
 */
export function releasedEditions(editions, day) {
  const started = editions.filter((e) => e.week <= day);
  return started.length ? started : editions.slice(0, 1);
}

/** The answer for edition n (this week's when n is null), with the others as links, newest first. */
export function societyAnswer(n = null, all = SOCIETY_EDITIONS, day = today(Date.now())) {
  const editions = releasedEditions(all, day);
  const current = n === null ? editions.at(-1) : editions.find((e) => e.n === n);
  if (n !== null && !current) return null;
  return {
    edition: current ? shaped(current) : null,
    past: editions
      .filter((e) => e !== current)
      .map((e) => ({ n: e.n, week: e.week }))
      .reverse(),
  };
}

export async function handleSociety(request, db, { json, now: clock = Date.now, editions = SOCIETY_EDITIONS }) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  const one = path.match(/^\/api\/society\/edition\/(\d{1,4})$/);
  if (path !== '/api/society' && !one) return null;
  if (request.method !== 'GET') throw new HttpError(405, 'Use GET');
  await requireAccount(db, request, clock());
  const body = societyAnswer(one ? Number(one[1]) : null, editions, today(clock()));
  if (!body) throw new HttpError(404, 'There’s no edition with that number.');
  return json(body, 200, PRIVATE);
}
