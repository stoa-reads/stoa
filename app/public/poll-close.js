// When a date poll's answers close by default (SPEC-SCHEDULING-VENN S2): five days from now, or two days before the
// earliest proposed time if that's sooner, on the hour, kept between an hour and 30 days from now (Venn's own limits). The form
// shows it and the server uses it (src/poll-deadline.js), so the two never disagree.

// On a club's own address (cltbb.com), the "Answers close" field and the organizer's two poll emails wait for the owner like
// every other change there (Juno, 16:07 UTC Nov 14). The owner said yes on cltbb card 2 (20:03 UTC Nov 14), so it's on
// there too. The past-times rule and "No date found" apply everywhere.
export const POLL_CLOSE_ON_CLUB_SITES = true;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
export const MIN_AHEAD = HOUR;
export const MAX_AHEAD = 30 * DAY;

/** `starts` are the proposed times' starts, in UTC ms. */
export function defaultClose(starts, now) {
  // On the hour, as people say it ("Thursday at 11"), never sooner than an hour away.
  const at = Math.ceil(Math.min(now + 5 * DAY, Math.min(...starts) - 2 * DAY) / HOUR) * HOUR;
  return Math.min(Math.max(at, Math.ceil((now + MIN_AHEAD) / HOUR) * HOUR), now + MAX_AHEAD);
}

/** Said wherever a date Stoa set itself shows: the date-set email and the gathering page (S2 auto-pick). */
export const AUTO_SET_LINE = 'Set automatically from the poll. The organizer can change it.';

/** S3: "3 of 12 have answered", "1 of 6 has answered", or "No one has answered yet". */
export function answeredLine(answered = 0, members = 0) {
  if (!answered) return 'No one has answered yet.';
  return `${answered} of ${members} ${answered === 1 ? 'has' : 'have'} answered.`;
}

/** S4: one ranked time's answers, "3 can, 1 if needed", "3 can", "1 if needed" or "No one yet". */
export function countLine({ yes = 0, ifNeeded = 0 } = {}) {
  if (!yes && !ifNeeded) return 'No one yet';
  if (!ifNeeded) return `${yes} can`;
  if (!yes) return `${ifNeeded} if needed`;
  return `${yes} can, ${ifNeeded} if needed`;
}

/** S4: how many rows the ranked list shows before "Show all {n} times": all of them up to 6, else the top 5. */
export const shownAtFirst = (n) => (n > 6 ? 5 : n);
