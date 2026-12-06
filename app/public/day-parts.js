// SPEC-SCHEDULING-VENN S5: polls by days and parts of the day. Venn's "parts" layout is an options poll whose every
// option is exactly one part of one day in the poll's zone (sephmard/venn public/core.js DAY_PARTS): members mark the
// mornings, afternoons or evenings they're free. Shared by the form (public/gatherings.js) and the server
// (src/gatherings.js), so both agree on what a part is.

import { clubMinute, fromClubMinute } from './times.js';

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** Venn's parts, in minutes after midnight in the club's zone, and the time Stoa offers when the date is set. */
export const PARTS = {
  evening: { start: 1080, end: 1320, usual: 1140, label: 'evening', plural: 'Evenings', hours: '6–10 PM' },
  afternoon: { start: 720, end: 1020, usual: 840, label: 'afternoon', plural: 'Afternoons', hours: '12–5 PM' },
  morning: { start: 540, end: 720, usual: 600, label: 'morning', plural: 'Mornings', hours: '9 AM–12 PM' },
};

/** The most days one poll may hold (Juno, S5). */
export const MAX_DAYS = 14;

/** One Venn option per picked day ("2026-11-17"), for the part, on the club's clock. */
export function partOptions(dates, part, timeZone) {
  const p = PARTS[part];
  if (!p) throw new Error('Unknown part of the day');
  return [...new Set(dates)].sort().map((d) => ({
    start: fromClubMinute(`${d}T${hhmm(p.start)}`, timeZone),
    end: fromClubMinute(`${d}T${hhmm(p.end)}`, timeZone),
  }));
}

/** The part ("evening") a time covers exactly on the club's clock, or null. */
export function partOf({ start, end }, timeZone) {
  const [da, ta] = clubMinute(start, timeZone).split('T');
  const [db, tb] = clubMinute(end, timeZone).split('T');
  if (da !== db) return null;
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return Object.keys(PARTS).find((k) => PARTS[k].start === toMin(ta) && PARTS[k].end === toMin(tb)) ?? null;
}

/** The part's usual start on that day, as a datetime-local value for the time field ("2026-11-17T19:00"). */
export function usualStart(option, part, timeZone) {
  return `${clubMinute(option.start, timeZone).split('T')[0]}T${hhmm(PARTS[part].usual)}`;
}

/** The part's usual start on that day, in ms (auto-pick). */
export const usualStartMs = (option, part, timeZone) => fromClubMinute(usualStart(option, part, timeZone), timeZone);

/** "Members mark the evenings they’re free (6–10 PM, club time)." */
export const partHint = (part) =>
  `Members mark the ${PARTS[part].plural.toLowerCase()} they’re free (${PARTS[part].hours}, club time).`;

/** "3 days picked", "1 day picked", or at the cap "14 days picked, the most a poll can hold." */
export function pickedLine(n) {
  if (n >= MAX_DAYS) return `${MAX_DAYS} days picked, the most a poll can hold.`;
  return `${n} ${n === 1 ? 'day' : 'days'} picked`;
}

/** "2026-11-17" plus n days. */
export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** The 14 days of a grid page: from the Monday of today's week, `page` two-week pages on. */
export function gridDays(today, page = 0) {
  const [y, m, d] = today.split('-').map(Number);
  const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday 0
  const first = addDays(today, -weekday + page * 14);
  return Array.from({ length: 14 }, (_, i) => addDays(first, i));
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const monthName = (date) => MONTHS[Number(date.slice(5, 7)) - 1];

/** "November", or "November–December" when the page spans two months. */
export function monthLabel(days) {
  const a = monthName(days[0]);
  const b = monthName(days[days.length - 1]);
  return a === b ? a : `${a}–${b}`;
}
