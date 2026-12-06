// The club guard (one site, sprint-4/SPEC-CLUBS.md §A7; Forge's terms on the club id in the address).
//
// On stoareads.com a club page's address carries the club's id (/clubs/<id>/shelf). The id never chooses the club
// here: the session does, as everywhere. The page sends the id of the club it is showing with each call, in one
// header, and this file refuses the call, before any route reads or writes anything, when the session's open club is
// a different one (someone switched clubs in another tab). So a note meant for one club can't land in another.
//
//   x-stoa-club present, anywhere    must equal the session's open club, or 409 club_mismatch
//   one-site mode, a change          the header is required, unless the route belongs to the account, not a club
//
// The header is a guard and never a selector: no route reads it, and a club the session isn't in is never reached.
// Switching clubs stays what it was, POST /api/me/switch from the page's own script.

import { NO_CLUB, SESSION_COOKIE, readCookie, sha256 } from './auth.js';
import { isOneSite, oneSiteFamily } from './one-site.js';

export const CLUB_HEADER = 'x-stoa-club';

/**
 * Route families whose changes belong to the person's account or sign-in, not to the club they have open, so they
 * need no club id. Every other family is guarded: a new route is covered until someone lists it here.
 */
export const ACCOUNT_FAMILIES = new Set([
  '/api/session/start',
  '/api/session/claim',
  '/api/accounts',
  '/api/auth',
  '/api/login',
  '/api/logout',
  '/api/password',
  '/api/email',
  '/api/unsubscribe',
  '/api/me',
  // Starting a club and joining one: they make or pick a membership, they don't act inside the open club.
  '/api/clubs',
  '/api/join',
  // Readers' own pages, the Society and search: not a club's.
  '/api/readers',
  '/api/society',
  '/api/search',
  '/api/explore',
]);

/**
 * Routes that sit under an account family but act on the club the person has open, so they are guarded like a club
 * family's (Forge, app #297). Exact paths.
 */
export const CLUB_ROUTES = new Set(['/api/me/club-taste']);

/**
 * Routes that sit in a club family but act on no club, so they need no club id (Forge, VB-34, Nov 15). Exact paths.
 * POST /api/picks/ask answers the reader's typed question from the catalog: it reads and writes nothing of any club,
 * and uses the session only for the per-account rate limit. Without this, every signed-in ask on stoareads.com got
 * 400 club_needed, because the site's Ask box sends no club id (it is no club's page).
 */
export const ACCOUNT_ROUTES = new Set(['/api/picks/ask']);

/**
 * The member's own row: PATCH /api/me changes it and DELETE /api/me erases it, and the row is the open club's. Guarded
 * when the session has a club open; an account in no club has nothing to name, so it carries on (Forge, app #297).
 */
const MEMBER_ROW = '/api/me';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The open club of the session on this request, read only: '' for an account in no club, null when signed out. */
async function openClub(db, request) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const row = await db.first(
    'SELECT m.club_id AS club FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.token_hash = ?',
    [await sha256(token)],
  );
  return row ? row.club || NO_CLUB : null;
}

/**
 * Null to carry on, or { status, message, code } to refuse. Called by api.js before any route.
 * A signed-out request is left to the route, which answers 401 as always.
 */
export async function clubGuard(request, db, path) {
  const sent = request.headers.get(CLUB_HEADER);
  const own = path === MEMBER_ROW;
  const needed =
    isOneSite(request) &&
    !SAFE.has(request.method) &&
    (own || CLUB_ROUTES.has(path) || (!ACCOUNT_ROUTES.has(path) && !ACCOUNT_FAMILIES.has(oneSiteFamily(path))));
  if (!sent && !needed) return null;
  const open = await openClub(db, request);
  if (open === null) return null;
  if (!sent && own && open === NO_CLUB) return null;
  if (!sent)
    return {
      status: 400,
      message: 'We couldn’t tell which club this is for. Reload the page and try again.',
      code: 'club_needed',
    };
  if (sent !== open)
    return { status: 409, message: 'You have a different club open now. Reload the page and try again.', code: 'club_mismatch' };
  return null;
}
