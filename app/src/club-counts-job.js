// The daily "In clubs" batch (sprint-6 SPEC-IN-CLUBS-BATCH, Rhea draft 2 with Forge's review): reads the clubs,
// memberships and club books once a day, runs club-counts.js, and replaces club_count_labels with the labels it
// returns. GET /api/club-counts serves that table to stoareads.com (Iris) and Discover.
//
// Plain SQL and code: no model, no network, nothing logged but counts. Read-only on every table except
// club_count_labels, which holds a catalog id and its bucket label and nothing else: no times, no counts, no club or
// member ids, and no history (each run replaces the whole set in one batch).
//
// People (Forge's notes):
//   - one person is counted once: memberships are joined, read-only, by reader id, a shared sign-in identity, or a
//     shared confirmed email, transitively (union-find). readerIdFor is never called here, because it writes;
//   - everyone with a pending account deletion is left out, with every membership linked to them;
//   - a QA address (hello+qa…@stoareads.app) is left out even if it opted in, as an extra guard.
// Emails and person keys live in memory for the run only. Nothing here names a club or a person in its result.

import { clubCounts, RULES } from './club-counts.js';
import { currentRead } from './books.js';
import { RANKING_ROWS } from './ranking-data.js';
import { DISCOVER_PICKS } from './picks.js';
import { EXCLUDE_CLUBS } from './club-count-rules.js';

// Clubs never counted, by id (never people): club-count-rules.js.
export { EXCLUDE_CLUBS } from './club-count-rules.js';

/** The QA accounts' addresses: left out even if one ever opted in. */
export const QA_EMAIL = /^hello\+qa[^@]*@stoareads\.app$/i;

/** Over this many memberships the run is skipped and recorded as too_big (spec §3). */
export const MAX_MEMBERS = 50000;

/** The labels the endpoint may serve: exactly the bucket set, so a hand-edited row with anything else never shows. */
export const LABELS = Object.freeze(RULES.buckets.map((b) => `In ${b}+ clubs`));

/** The catalog books that may carry a label: Stoa's shelf (Discover's picks) and the ranked books. Search-only never. */
export const POOL = Object.freeze([...new Set([...DISCOVER_PICKS.map((b) => b.id), ...RANKING_ROWS.map((r) => r[0])])]);

/**
 * One key per human across memberships, read-only. Links: the same reader id, a shared (provider, subject) identity,
 * a shared confirmed email (lower case; an unconfirmed one never links). The key is the smallest member id in the set.
 * Merging can only lower counts, so a shared family address under-counts, the safe way round.
 */
export function personKeys(members, identities) {
  const parent = new Map(members.map((m) => [m.id, m.id]));
  const find = (x) => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r);
    while (parent.get(x) !== r) {
      const next = parent.get(x);
      parent.set(x, r);
      x = next;
    }
    return r;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    if (ra < rb) parent.set(rb, ra);
    else parent.set(ra, rb);
  };
  const joinBy = (pairs) => {
    const first = new Map();
    for (const [key, id] of pairs) {
      if (!key || !parent.has(id)) continue;
      if (first.has(key)) union(first.get(key), id);
      else first.set(key, id);
    }
  };
  joinBy(members.map((m) => [m.reader_id ? `r:${m.reader_id}` : null, m.id]));
  joinBy(identities.map((i) => [`i:${i.provider}\u0000${i.subject}`, i.member_id]));
  joinBy(members.map((m) => [m.email && !m.email_unconfirmed ? `e:${String(m.email).trim().toLowerCase()}` : null, m.id]));
  // The smallest member id in each set (union keeps the smaller root).
  return new Map(members.map((m) => [m.id, find(m.id)]));
}

/** The daily run. Returns counts only, for job_runs: { status, labels } or { status: 'too_big' }. */
export async function runClubCounts(db, { now = Date.now() } = {}) {
  const { n } = await db.first('SELECT COUNT(*) AS n FROM members');
  if (n > MAX_MEMBERS) return { status: 'too_big' };

  const memberRows = await db.all('SELECT id, club_id, reader_id, email, email_unconfirmed, count_books FROM members');
  const identities = await db.all('SELECT provider, subject, member_id FROM identities');
  const pending = new Set((await db.all('SELECT reader_id FROM account_deletions')).map((r) => r.reader_id));
  const key = personKeys(memberRows, identities);

  // Left out everywhere: a pending deletion or a QA address, with every membership joined to that person.
  const excluded = new Set();
  for (const m of memberRows)
    if ((m.reader_id && pending.has(m.reader_id)) || QA_EMAIL.test(String(m.email || ''))) excluded.add(key.get(m.id));

  const clubRows = await db.all('SELECT id, allow_count FROM clubs');
  const counting = clubRows.filter((c) => c.allow_count === 1 && !EXCLUDE_CLUBS.includes(c.id)).map((c) => c.id);
  // Only the club's current read counts among its up-next books (Vera); every past read counts.
  const current = new Map();
  for (const id of counting) current.set(id, await currentRead(db, id, now));
  const bookRows = await db.all(
    "SELECT id, club_id, pick_id, status FROM books WHERE pick_id IS NOT NULL AND status IN ('read', 'up_next')",
  );

  const { books } = clubCounts({
    clubs: clubRows.map((c) => ({ id: c.id, allowCount: c.allow_count === 1 })),
    // The club's own rows are memberships; NO_CLUB rows ('') belong to no club and never count.
    members: memberRows
      .filter((m) => m.club_id)
      .map((m) => ({ club: m.club_id, member: key.get(m.id), reader: key.get(m.id), optedIn: m.count_books === 1 })),
    books: bookRows.map((b) => ({
      club: b.club_id,
      work: b.pick_id,
      status: b.status,
      current: b.status === 'up_next' && current.get(b.club_id) === b.id,
    })),
    pool: POOL,
    excludeClubs: EXCLUDE_CLUBS,
    excludePeople: [...excluded],
  });

  // The whole set at once: no per-book update, no history, no diff.
  const labels = Object.entries(books).filter(([, label]) => LABELS.includes(label));
  await db.batch([
    ['DELETE FROM club_count_labels', []],
    ...labels.map(([work, label]) => ['INSERT INTO club_count_labels (work_id, label) VALUES (?, ?)', [work, label]]),
  ]);
  return { status: 'ok', labels: labels.length };
}

/** GET /api/club-counts: every label, no auth, cacheable for up to 6 hours. No per-book or per-club route. */
export async function handleClubCounts(request, db, { json }) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/club-counts' || request.method !== 'GET') return null;
  const rows = await db.all('SELECT work_id, label FROM club_count_labels ORDER BY work_id');
  const books = {};
  for (const r of rows) if (LABELS.includes(r.label)) books[r.work_id] = r.label;
  return json({ version: RULES.version, books }, 200, { 'cache-control': 'public, max-age=21600' });
}
