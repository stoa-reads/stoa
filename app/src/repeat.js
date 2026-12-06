// Repeating gatherings: "every week", "every two weeks", "monthly on the same weekday" (the second
// Tuesday, say) or every three months on the same weekday, for clubs that meet once a quarter. A series keeps one gathering ahead: when one is held, the next is made at the same
// local time in the club's time zone, so it stays at 7 pm across daylight-saving changes.
// A monthly or quarterly series that starts on a fifth weekday is "the last Tuesday", and is stored
// as monthly_last or quarterly_last so it stays last (some months have four, some five).

export const REPEATS = ['weekly', 'biweekly', 'monthly', 'monthly_last', 'quarterly', 'quarterly_last'];

/** How many months a month-based series steps, or 0 for one counted in days. */
const MONTHS = { monthly: 1, monthly_last: 1, quarterly: 3, quarterly_last: 3 };

const DAY = 24 * 60 * 60 * 1000;

/** A repeat value from a request: one of REPEATS, or null for "doesn't repeat". */
export function cleanRepeat(value) {
  if (value === undefined || value === null || value === '' || value === 'none') return null;
  if (!REPEATS.includes(value)) throw new RangeError('Repeat must be weekly, biweekly, monthly or quarterly');
  // The client offers one "monthly" and one "quarterly"; which weekday of the month is settled from the date.
  if (value === 'monthly_last') return 'monthly';
  if (value === 'quarterly_last') return 'quarterly';
  return value;
}

/** The wall-clock parts of an instant in a time zone. */
function partsIn(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(ms));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { y: get('year'), m: get('month'), d: get('day'), H: get('hour'), M: get('minute'), S: get('second') };
}

/** The instant a wall-clock time in a time zone names (the later one if the clocks skip it). */
function instantIn({ y, m, d, H, M }, timeZone) {
  const wanted = Date.UTC(y, m - 1, d, H, M);
  let guess = wanted;
  for (let i = 0; i < 3; i++) {
    const p = partsIn(guess, timeZone);
    const seen = Date.UTC(p.y, p.m - 1, p.d, p.H, p.M);
    if (seen === wanted) break;
    guess += wanted - seen;
  }
  return guess;
}

/** The nth (1-5) given weekday of a month; the 5th falls back to the last when there isn't one. */
function nthWeekday(y, m, weekday, n) {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  let d = 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  while (d > days) d -= 7;
  return d;
}

/** Which of its weekday in the month a date is: 1 for the first Tuesday, 2 for the second... */
export const weekOfMonth = (day) => Math.ceil(day / 7);

/** The next start after `start` in a series, in the club's time zone. */
export function nextStart(start, repeat, timeZone) {
  const p = partsIn(start, timeZone);
  if (repeat === 'weekly' || repeat === 'biweekly') {
    const step = repeat === 'weekly' ? 7 : 14;
    const date = new Date(Date.UTC(p.y, p.m - 1, p.d) + step * DAY);
    return instantIn({ y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate(), H: p.H, M: p.M }, timeZone);
  }
  if (MONTHS[repeat]) {
    const weekday = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
    const n = repeat.endsWith('_last') ? 5 : weekOfMonth(p.d);
    const index = p.m - 1 + MONTHS[repeat];
    const y = p.y + Math.floor(index / 12);
    const m = (index % 12) + 1;
    return instantIn({ y, m, d: nthWeekday(y, m, weekday, n), H: p.H, M: p.M }, timeZone);
  }
  throw new RangeError(`Unknown repeat ${repeat}`);
}

/**
 * The repeat a series keeps from this start on: "monthly" from a fifth weekday becomes
 * monthly_last, so the series stays on the last one rather than drifting to the fourth.
 */
export function settleRepeat(repeat, start, timeZone) {
  if (repeat !== 'monthly' && repeat !== 'quarterly') return repeat;
  return weekOfMonth(partsIn(start, timeZone).d) === 5 ? `${repeat}_last` : repeat;
}

/** The first start in the series that's after `now`, so a series nobody looked at for a while catches up. */
export function nextStartAfter(start, repeat, timeZone, now) {
  let next = nextStart(start, repeat, timeZone);
  for (let i = 0; next <= now && i < 200; i++) next = nextStart(next, repeat, timeZone);
  return next;
}

/** "Repeats every week", "Repeats monthly on the second Saturday", "Repeats every three months on the last Thursday". */
export function repeatLabel(repeat, start, timeZone) {
  if (!repeat) return null;
  if (repeat === 'weekly') return 'Repeats every week';
  if (repeat === 'biweekly') return 'Repeats every two weeks';
  const p = partsIn(start, timeZone);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long' }).format(new Date(start));
  const nth = ['first', 'second', 'third', 'fourth', 'last'][repeat.endsWith('_last') ? 4 : weekOfMonth(p.d) - 1];
  return `Repeats ${MONTHS[repeat] === 3 ? 'every three months' : 'monthly'} on the ${nth} ${weekday}`;
}
