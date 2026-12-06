// Suggested times on the new-gathering form, as datetime-local values ("2026-11-12T19:00").

import { keepTime } from './door-hold.js';

const pad = (n) => String(n).padStart(2, '0');

/** A local datetime-local value for a time, on the hour. */
export function localInput(ms) {
  const d = new Date(ms);
  d.setMinutes(0, 0, 0);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

/** The first suggestion: a week from now at 7 PM, then a day apart for each one after. */
export function startingTime(now, i = 0) {
  const d = new Date(now);
  d.setDate(d.getDate() + 7 + i);
  d.setHours(19, 0, 0, 0);
  return localInput(d.getTime());
}

/**
 * What "+ Add another time" fills in (UX-047): the day after the last suggestion, at its time,
 * so a poll steps through the week instead of repeating one day. With none left, start afresh.
 */
export function nextTime(lastValue, now) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(lastValue || '');
  if (!m) return startingTime(now);
  const d = new Date(+m[1], +m[2] - 1, +m[3] + 1, +m[4], +m[5]);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Past gatherings grouped by year, newest first, in the club's time zone. A club that has met for a
 * few years then reads "2025" above last year's rows instead of dates with no year at all.
 */
export function pastByYear(past, timeZone) {
  const yearOf = (ms) => (ms ? new Intl.DateTimeFormat('en', { year: 'numeric', timeZone }).format(new Date(ms)) : '');
  const groups = [];
  for (const g of past) {
    const y = yearOf(g.startsAt);
    const last = groups[groups.length - 1];
    if (last && last[0] === y) last[1].push(g);
    else groups.push([y, [g]]);
  }
  return groups;
}

/** "Thu, Nov 5, 4:28 PM", with the year only when it isn't this year. */
export function closesText(ms, now = Date.now()) {
  const date = new Date(ms);
  const thisYear = date.getFullYear() === new Date(now).getFullYear();
  return keepTime(
    date.toLocaleString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      ...(thisYear ? {} : { year: 'numeric' }),
      hour: 'numeric',
      minute: '2-digit',
    }),
  );
}

/** A datetime-local value for a time on the club's clock, to the minute. */
export function clubMinute(ms, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** The moment a datetime-local value means on the club's clock. */
export function fromClubMinute(value, timeZone) {
  const [d, t] = value.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [hh, mi] = t.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, da, hh, mi);
  let guess = wall;
  // Twice, so a guess on the far side of a daylight-saving change settles.
  for (let i = 0; i < 2; i++) {
    const shown = clubMinute(guess, timeZone);
    const [sd, st] = shown.split('T');
    const [sy, smo, sda] = sd.split('-').map(Number);
    const [shh, smi] = st.split(':').map(Number);
    guess += wall - Date.UTC(sy, smo - 1, sda, shh, smi);
  }
  return guess;
}

/** A suggested time on the club's clock, on the hour, like localInput but in the club's zone. */
export function clubHour(ms, timeZone) {
  return clubMinute(ms, timeZone).replace(/:\d\d$/, ':00');
}

/** "New York" for America/New_York: the city a time zone is named after. */
/**
 * "Times are in New York time, the club's time zone.", or null when the device is already on the club's clock (I-01).
 * The gathering form and the vote sheet say it the same way (Juno, lifecycle #5).
 */
export function clubZoneLine(timeZone) {
  if (Intl.DateTimeFormat().resolvedOptions().timeZone === timeZone) return null;
  return `Times are in ${zoneCity(timeZone)} time, the club’s time zone.`;
}

export function zoneCity(timeZone) {
  return String(timeZone || '')
    .split('/')
    .pop()
    .replace(/_/g, ' ');
}
