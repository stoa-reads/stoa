// SPEC-SCHEDULING-VENN S2: every date poll ends. A poll gets a time its answers close ("Answers close", Venn's
// `deadline`), and Stoa's own pass, on the */15 timer, does the work at and after it, because Venn's deadline only
// closes answers and emails the organizer: it sends no webhook and picks nothing (VENN-NOW.md, Part 2).
//   - Every proposed time has started, with no date set: the gathering is "No date found" (status 'undated') at once.
//     It leaves Home, Explore and the book's Up next, which only count a gathering that is proposing or set.
//   - The deadline passes: the poll is read once more, so the organizer's "Pick the date" email has the latest
//     answers (notify.js sends it).
//   - 48 hours after the deadline (sooner if that leaves the next time under a day's notice; pickBy) with nobody
//     answered: "No date found" as well.
//   - 48 hours after the deadline with answers: Stoa sets the best future time with at least one yes itself, through
//     Venn's finalize like the organizer's button. With no such time, "No date
//     found". If Venn is down, the pick is tried again on the next run. The organizer can still change the date.
// Each step runs once per gathering (keys in notifications_sent), so a slow or repeated timer run never repeats it.

import {
  AUTO_SET_LINE,
  MIN_AHEAD,
  MAX_AHEAD,
  POLL_CLOSE_ON_CLUB_SITES,
  defaultClose as defaultCloseFor,
} from '../public/poll-close.js';

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

/** the owner's card (Atlas, 16:27 UTC Nov 14): yes, after a nudge. Stoa sets the date itself 48 hours after the deadline. */
export const AUTO_PICK = true;

/** On a club's own address the deadline and the organizer's emails wait for the owner (public/poll-close.js). */
export const DEADLINE_ON_CLUB_SITES = POLL_CLOSE_ON_CLUB_SITES;

export const GRACE = 2 * DAY; // after the deadline, before "nobody answered" ends the poll
export { AUTO_SET_LINE, MIN_AHEAD, MAX_AHEAD };

/** The default close for these options (public/poll-close.js, which the form uses too). */
export const defaultClose = (options, now) =>
  defaultCloseFor(
    options.map((o) => o.start),
    now,
  );

/** The organizer's "Answers close", on the minute, or the default. Throws a message for the form. */
export function cleanClose(value, options, now) {
  if (value === undefined || value === null || value === '') return defaultClose(options, now);
  const at = Number(value);
  // A minute's slack, for a form filled in a minute before it was sent.
  if (!Number.isInteger(at) || at < now + MIN_AHEAD - 60_000 || at > now + MAX_AHEAD)
    return { error: 'Answers close between an hour and 30 days from now' };
  return at;
}

/**
 * Proposed times ranked by the answers: most yes, then most if needed, then earliest. Times that have started are
 * left out (Juno 1.1: past times never count), and so are times nobody can make.
 * Each participant's `availability` maps an option's start (ms, as a string) to 2 (yes) or 1 (if needed).
 */
export function rankOptions(options, participants, now = -Infinity) {
  const out = [];
  for (const o of options) {
    if (o.start <= now) continue;
    let yes = 0;
    let ifNeeded = 0;
    for (const p of participants) {
      const a = p.availability?.[o.start] ?? p.availability?.[String(o.start)];
      if (a === 2) yes++;
      else if (a === 1) ifNeeded++;
    }
    if (yes + ifNeeded) out.push({ start: o.start, end: o.end, yes, ifNeeded });
  }
  return out.sort((a, b) => b.yes - a.yes || b.ifNeeded - a.ifNeeded || a.start - b.start);
}

/** Whether the top two are level, so the organizer's email can say it's a tie. */
export const tiedAtTop = (ranked) =>
  ranked.length > 1 && ranked[0].yes === ranked[1].yes && ranked[0].ifNeeded === ranked[1].ifNeeded;

/** The stored ranking, minus anything that has started since it was stored. */
export function futureRanked(row, now) {
  let list = [];
  try {
    list = JSON.parse(row?.ranked || '[]');
  } catch {}
  return Array.isArray(list) ? list.filter((o) => o.start > now) : [];
}

/**
 * When Stoa acts if the organizer hasn't picked: 48 hours after the deadline, or sooner so that the first time still
 * to come gets a day's notice (never before the deadline). With the default close, 2 days before the earliest time,
 * that is a day after it.
 */
export function pickBy(row, now) {
  let options = [];
  try {
    options = JSON.parse(row?.options || '[]');
  } catch {}
  const next = (Array.isArray(options) ? options : []).map((o) => o.start).filter((s) => s > now);
  const by = row.deadline + GRACE;
  return next.length ? Math.min(by, Math.max(row.deadline, Math.min(...next) - DAY)) : by;
}

/** True once every proposed time has started. Unknown options (an old poll not yet read again) never are. */
export function allStarted(row, now) {
  let options = null;
  try {
    options = JSON.parse(row?.options || 'null');
  } catch {}
  return Array.isArray(options) && options.length > 0 && options.every((o) => o.start <= now);
}

/** "No date found": out of every "next" list straight away. Only a gathering still proposing moves. */
export async function markUndated(db, gatheringId, now) {
  await db.run("UPDATE gatherings SET status = 'undated', undated_at = ? WHERE id = ? AND status = 'proposing'", [
    now,
    gatheringId,
  ]);
}

async function once(db, key, now) {
  try {
    await db.run('INSERT INTO notifications_sent (key, sent_at) VALUES (?, ?)', [key, now]);
    return true;
  } catch (e) {
    if (/UNIQUE|constraint/i.test(String(e?.message))) return false;
    throw e;
  }
}

/**
 * The timer's pass over open date polls. `syncPoll(g)` reads a poll from Venn into venn_polls (gatherings.js), and
 * `pick(g, start)` sets its date the way the organizer's button does, and `held(g)` skips a poll altogether. Never
 * throws; returns what it did, for tests.
 */
export async function runPollDeadlines(db, { now = Date.now(), syncPoll, pick, autoPick = AUTO_PICK, held = () => false } = {}) {
  const done = [];
  let open;
  try {
    open = await db.all(
      `SELECT g.id, g.club_id, g.status, g.book_id, g.starts_at, v.venn_id, v.admin_token, v.options, v.deadline,
              v.responses, v.ranked, v.synced_at
       FROM gatherings g JOIN venn_polls v ON v.gathering_id = g.id
       WHERE g.status = 'proposing' AND g.cancelled_at IS NULL`,
    );
  } catch (e) {
    console.error('Could not list open polls:', e?.message || e);
    return done;
  }
  for (let g of open) {
    // A club on its own address (cltbb.com) waits for the owner: none of this pass touches its polls (Forge, #479).
    if (held(g)) continue;
    try {
      // An older poll whose times Stoa never kept: read it once, so the rules below can see them.
      if (g.options == null && syncPoll && (await once(db, `poll-options:${g.id}`, now))) {
        await syncPoll(g);
        g =
          (await db.first(
            'SELECT g.id, g.club_id, g.status, g.book_id, g.starts_at, v.venn_id, v.admin_token, v.options, v.deadline, v.responses, v.ranked, v.synced_at FROM gatherings g JOIN venn_polls v ON v.gathering_id = g.id WHERE g.id = ?',
            [g.id],
          )) ?? g;
        if (g.status !== 'proposing') continue;
      }
      if (allStarted(g, now)) {
        await markUndated(db, g.id, now);
        done.push({ id: g.id, step: 'all-started' });
        continue;
      }
      if (g.deadline == null || now < g.deadline) continue;
      if (syncPoll && (await once(db, `poll-closed:${g.id}`, now))) {
        await syncPoll(g);
        g = { ...g, ...(await db.first('SELECT responses, ranked, options FROM venn_polls WHERE gathering_id = ?', [g.id])) };
        const status = (await db.first('SELECT status FROM gatherings WHERE id = ?', [g.id]))?.status;
        done.push({ id: g.id, step: 'closed' });
        if (status !== 'proposing') continue;
      }
      if (now < pickBy(g, now)) continue;
      if (!g.responses) {
        await markUndated(db, g.id, now);
        done.push({ id: g.id, step: 'nobody-answered' });
        continue;
      }
      if (!autoPick || !pick) continue;
      const best = futureRanked(g, now)[0];
      if (!best || best.yes < 1) {
        await markUndated(db, g.id, now);
        done.push({ id: g.id, step: 'no-time' });
        continue;
      }
      const key = `poll-autopick:${g.id}`;
      if (!(await once(db, key, now))) continue;
      try {
        await pick(g, best);
      } catch (e) {
        // Venn down, say: let the next run try again.
        await db.run('DELETE FROM notifications_sent WHERE key = ?', [key]);
        throw e;
      }
      done.push({ id: g.id, step: 'auto-picked', start: best.start });
    } catch (e) {
      console.error(`Poll deadline step failed for ${g.id}:`, e?.name || 'Error');
    }
  }
  return done;
}
