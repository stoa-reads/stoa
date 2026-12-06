// "In clubs" counts for Discover and book pages (sprint-6 SPEC-MY-SHELF-AND-CLUBS §3c, Rhea's rules of Nov 14).
//
// Pure code: no database, no network, no model. The caller reads the rows once a day (a daily batch, never live),
// passes them in, and stores or serves only the buckets this returns. Nothing here ever returns a club name,
// a member, a rating or an exact small count: a book either gets a bucket label ("In 3+ clubs") or nothing.
//
// A book counts for a club only when all of these hold:
//   - the book is the club's current read or one of its past reads (status 'read'); nominated and queued
//     books never count, because a nomination is one member's proposal;
//   - the book came from Stoa's catalog (pick_id); typed-in or searched books are never matched by title;
//   - the book is in the pool the caller passes (shelf or ranked books only, the like-2 rule);
//   - the club's organiser turned on "Let Stoa count our shelf" (allowCount);
//   - the club has at least RULES.minClubMembers members once QA and excluded people are left out;
//   - the club is not excluded (QA clubs, and Books & Bourbon, whose picks are largely the owner's).
// A book gets a bucket only when at least RULES.minClubs such clubs and at least RULES.minMembers different
// opted-in people across them back it. A person in several clubs is counted once (by reader id).
//
// Display only: these counts never feed ranking. Changing that needs an argmax objective change with an eval.

/** The thresholds. A change goes to Rhea first and bumps version. */
export const RULES = Object.freeze({
  version: 'club-counts-1',
  minClubs: 3,
  minMembers: 5,
  minClubMembers: 3,
  // Ascending. The largest bucket a book reaches is the one shown.
  buckets: Object.freeze([3, 5, 10]),
});

/** The label for a club count, or null when it is under the smallest bucket. */
export function bucketLabel(clubs, rules = RULES) {
  let at = null;
  for (const b of rules.buckets) if (clubs >= b) at = b;
  return at == null ? null : `In ${at}+ clubs`;
}

/**
 * Bucketed "In clubs" counts per catalog book.
 *
 * @param {object} input
 * @param {{id: string, allowCount: boolean}[]} input.clubs every club; allowCount is the organiser switch
 * @param {{club: string, member: string, reader?: string|null, optedIn: boolean}[]} input.members
 *   one row per membership; optedIn is the member's own switch
 * @param {{club: string, work: string|null, status: string, current?: boolean}[]} input.books
 *   club books; work is the book's pick_id, current marks the club's current read
 * @param {Iterable<string>} input.pool catalog ids that may be shown (shelf or ranked)
 * @param {Iterable<string>} [input.excludeClubs] QA clubs and Books & Bourbon
 * @param {Iterable<string>} [input.excludePeople] reader or member ids left out everywhere
 * @returns {{version: string, books: Record<string, string>}} catalog id → bucket label, only books that qualify
 */
export function clubCounts({ clubs, members, books, pool, excludeClubs = [], excludePeople = [] }, rules = RULES) {
  const poolSet = new Set(pool);
  const noClub = new Set(excludeClubs);
  const noPerson = new Set(excludePeople);
  const person = (m) => m.reader || m.member;

  // Each eligible club's opted-in people. A club is eligible when its organiser allows counting, it is not
  // excluded, and it has enough members after QA and excluded people are left out.
  const size = new Map();
  const backers = new Map();
  for (const m of members) {
    if (noClub.has(m.club) || noPerson.has(person(m)) || noPerson.has(m.member)) continue;
    size.set(m.club, (size.get(m.club) || 0) + 1);
    if (m.optedIn === true) {
      if (!backers.has(m.club)) backers.set(m.club, new Set());
      backers.get(m.club).add(person(m));
    }
  }
  const eligible = new Set();
  for (const c of clubs) {
    if (c.allowCount !== true || noClub.has(c.id)) continue;
    if ((size.get(c.id) || 0) < rules.minClubMembers) continue;
    if (!backers.get(c.id)?.size) continue;
    eligible.add(c.id);
  }

  // Per book: the eligible clubs that read it or are reading it, and the people behind them.
  const byBook = new Map();
  for (const b of books) {
    if (!b.work || !poolSet.has(b.work) || !eligible.has(b.club)) continue;
    if (!(b.status === 'read' || b.current === true)) continue;
    if (!byBook.has(b.work)) byBook.set(b.work, { clubs: new Set(), people: new Set() });
    const e = byBook.get(b.work);
    e.clubs.add(b.club);
    for (const p of backers.get(b.club)) e.people.add(p);
  }

  const out = {};
  for (const [work, e] of [...byBook].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (e.clubs.size < rules.minClubs || e.people.size < rules.minMembers) continue;
    const label = bucketLabel(e.clubs.size, rules);
    if (label) out[work] = label;
  }
  return { version: rules.version, books: out };
}
