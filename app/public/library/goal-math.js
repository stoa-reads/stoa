// The yearly reading goal's arithmetic (UX audit Nov 28 row 5), shared word for word by stoareads.com's My Shelf
// (shared/library/goal-math.js) and the app's public reader page (public/goal-math.js); each repo's test keeps it
// honest. Only the target is stored: progress is always the Read books finished in that year, so it can't drift.
// No DOM and no imports, so it runs in a test as it does in a page.

/** The goal for `year` in a list of { year, target }, or null. */
export const goalFor = (goals, year) => (Array.isArray(goals) ? goals.find((g) => g && g.year === year) : null) || null;

/** Read books finished in `year` (a year-only date counts for its year), newest first. */
export function readIn(books, year) {
  const y = String(year);
  return (books || [])
    .filter((b) => b && b.shelf === 'read' && typeof b.finishedOn === 'string' && b.finishedOn.slice(0, 4) === y)
    .sort((a, b) => (a.finishedOn < b.finishedOn ? 1 : a.finishedOn > b.finishedOn ? -1 : 0));
}

/**
 * Where a reader stands, as numbers and one plain line. `now` is a Date in the reader's own time zone.
 * state: 'done' (target met), 'over' (the year ended short), 'open' (the year is on or to come). No pace words in
 * either direction: "behind pace" nags and "ahead" is noise (Juno, #735). The line is what's left, or what was read.
 */
export function goalStatus({ target, done, year, now = new Date() }) {
  const left = Math.max(0, target - done);
  const thisYear = now.getFullYear();
  if (done >= target) return { state: 'done', left: 0, line: `Goal met. ${done} read in ${year}.` };
  if (year < thisYear) return { state: 'over', left, line: `${done} of ${target} that year.` };
  if (year > thisYear) return { state: 'open', left, line: `Starts January 1. ${left} to go.` };
  return { state: 'open', left, line: `${left} to go by December 31.` };
}

/** How many marks a goal draws: one per book up to 60, else one bar (the marks would be too fine). */
export const MARKS_MAX = 60;
