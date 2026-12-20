// Gatherings: planning one with Venn, finding the date, RSVPs and calendars.

import { canShare, loadRound, picksRow, roundsHere, whatWeRead } from './rounds.js';
import { audit2Held, audit3Held, door, doorHeld, keepTime, partsHeld, pollCloseHeld, pollExtrasHeld } from './door-hold.js';
import {
  MAX_DAYS,
  PARTS,
  gridDays,
  monthLabel,
  monthName,
  partHint,
  partOf,
  partOptions,
  pickedLine,
  usualStart,
} from './day-parts.js';
import { AUTO_SET_LINE, answeredLine, countLine, defaultClose, shownAtFirst } from './poll-close.js';
import {
  h,
  api,
  readSoon,
  form,
  field,
  avatar,
  copy,
  countTag,
  STOA_QUESTIONS_TITLE,
  STOA_QUESTIONS_SOURCE,
  authorList,
} from './ui.js';
import { cover } from './shelf.js';
import { threadSection, myLaurels } from './talk.js';
import { wallNotesSection } from './wall.js';
import { pitchesSection } from './pitches.js';
import { startingTime, nextTime, pastByYear, clubMinute, fromClubMinute, clubHour, clubZoneLine } from './times.js';

/** The Book select's empty choice. Juno's U14 copy; a club's own address keeps the old words until Seph's yes. */
const noBookLabel = () => (partsHeld() ? 'No book (a social, or still choosing)' : 'No book yet');

const HOUR = 3_600_000;

/** "Tuesday, November 10, 7:00 – 9:30 PM": a gathering's date and hours in one line. */
export function whenRange(start, end, timeZone, opts = {}) {
  const f = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
    ...opts,
  });
  return keepTime(end && end > start ? f.formatRange(new Date(start), new Date(end)) : f.format(new Date(start)));
}

export function when(ms, timeZone, opts = {}) {
  return keepTime(
    new Date(ms).toLocaleString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone,
      ...opts,
    }),
  );
}

/** "Tue, Nov 17": a day on the club's clock (S5's parts polls). */
const dayLabel = (ms, timeZone) =>
  new Date(ms).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone });

// A function, so the club door's hold (door-hold.js) is read when the control is drawn, not when the module loads.
const RSVP_LABEL = () => ({ going: 'Going', maybe: 'Maybe', no: door('Can’t go') });

const peopleList = (label, list, extra) =>
  list.length || extra
    ? h(
        'div',
        {},
        h('h3', {}, label, countTag(list.length + (extra || 0))),
        h(
          'ul',
          {},
          list.map((m) => h('li', {}, avatar(m, 28), h('span', {}, m.name))),
          extra
            ? h(
                'li',
                { class: 'muted' },
                list.length ? `+ ${extra} more` : `${extra} ${extra === 1 ? 'person' : 'people'}, names not recorded`,
              )
            : null,
        ),
      )
    : null;

/**
 * Who was invited and what they said, for a gathering with a date. It stays after the gathering,
 * in the past tense, with who came once an organizer records it.
 */
function attendeeList(g, organizer, reload) {
  if (g.status !== 'set' && g.status !== 'held') return null;
  const past = g.status === 'held';
  const by = (answer) => g.rsvps.filter((r) => r.answer === answer).map((r) => r.member);
  // C7 (Juno's audit): the host is coming by definition, so never "Not replied yet".
  const noReply = (g.noReply ?? []).filter((m) => !g.host || m.id !== g.host.id);
  const attended = g.attended ?? [];
  const recorded = attended.length > 0 || g.headcount != null;
  const others = recorded && g.headcount != null ? Math.max(0, g.headcount - attended.length) : 0;
  const box = h('div', { class: 'attendance' });
  const groups = [
    past && recorded ? peopleList('Came', attended, others) : null,
    peopleList(past ? 'Said yes' : 'Going', by('going')),
    peopleList(past ? 'Said maybe' : 'Maybe', by('maybe')),
    peopleList(past ? 'Said no' : door('Can’t go'), by('no')),
    peopleList(past ? 'Didn’t reply' : 'Not replied yet', noReply),
  ].filter(Boolean);
  box.append(
    ...[
      groups.length
        ? h('div', { class: 'attendees' }, groups)
        : h('p', { class: 'muted small' }, past ? 'No RSVPs were recorded here.' : 'No one has replied yet.'),
      past && organizer
        ? h(
            'button',
            { type: 'button', class: 'link-button tap-a2', onclick: () => openAttendance(g, box, reload) },
            recorded ? 'Change who came' : 'Record who came',
          )
        : null,
    ].filter(Boolean),
  );
  return box;
}

/** The organizer's form for who came: a tick for each member, and a count that can include guests. */
async function openAttendance(g, box, reload) {
  if (box.querySelector('form')) return box.querySelector('input')?.focus();
  const { members } = await api('GET', '/api/club');
  const came = new Set((g.attended ?? []).map((m) => m.id));
  const said = new Map(g.rsvps.map((r) => [r.member.id, r.answer]));
  // With nothing recorded yet, start from who said yes.
  if (!came.size && g.headcount == null) for (const [id, a] of said) if (a === 'going') came.add(id);
  const count = h('input', {
    type: 'number',
    name: 'headcount',
    min: '0',
    max: '1000',
    inputmode: 'numeric',
    value: g.headcount ?? '',
    placeholder: 'Optional',
  });
  const status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const sheet = h(
    'form',
    {
      method: 'post',
      class: 'attendance-form',
      onsubmit: async (e) => {
        e.preventDefault();
        const memberIds = [...sheet.querySelectorAll('input[name=came]:checked')].map((i) => i.value);
        try {
          await api('PUT', `/api/gatherings/${g.id}/attendance`, {
            memberIds,
            headcount: count.value === '' ? null : count.value,
          });
          reload();
        } catch (err) {
          status.textContent = err.message;
          status.classList.add('error');
        }
      },
    },
    h(
      'fieldset',
      {},
      h('legend', {}, 'Who came'),
      h(
        'ul',
        { class: 'tick-list' },
        members.map((m) =>
          h(
            'li',
            {},
            h(
              'label',
              {},
              h('input', { type: 'checkbox', name: 'came', value: m.id, checked: came.has(m.id) }),
              avatar(m, 28),
              h('span', {}, m.name),
            ),
          ),
        ),
      ),
    ),
    field('How many came in all', count, 'Optional. Count guests and anyone not on Stoa yet.'),
    status,
    h(
      'div',
      { class: 'actions' },
      h('button', { type: 'submit' }, 'Save'),
      h('button', { type: 'button', class: 'secondary', onclick: () => sheet.remove() }, 'Cancel'),
    ),
  );
  box.append(sheet);
  sheet.querySelector('input')?.focus();
}

function rsvpButtons(g, onDone) {
  return h(
    'div',
    { class: 'rsvp', role: 'group', 'aria-label': 'Your RSVP' },
    Object.entries(RSVP_LABEL()).map(([answer, label]) =>
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': String(g.myRsvp === answer),
          onclick: async () => {
            await api('PUT', `/api/gatherings/${g.id}/rsvp`, { answer });
            onDone();
          },
        },
        label,
      ),
    ),
  );
}

/** A gathering's date as a carved block: month, a large day, weekday. Decorative; the full date is always in text nearby. */
export function dateStone(ms, timeZone, undated = false) {
  if (!ms)
    return h(
      'span',
      { class: 'stone pending', 'aria-hidden': 'true' },
      h('span', {}, 'Date'),
      h('strong', {}, undated ? '–' : '?'),
      h('span', {}, undated ? 'none' : 'to pick'),
    );
  const part = (opts) => new Date(ms).toLocaleString(undefined, { timeZone, ...opts });
  return h(
    'span',
    { class: 'stone', 'aria-hidden': 'true' },
    h('span', {}, part({ month: 'short' })),
    h('strong', {}, part({ day: 'numeric' })),
    h('span', {}, part({ weekday: 'short' })),
  );
}

/**
 * The porch card's one line on replies (I-07): going first, then everyone else as one count.
 * "3 going", "3 going, 2 others replied", "No one going yet, 2 replied", "No one has replied yet".
 */
export function repliesLine(going = 0, replied = 0) {
  const others = Math.max(0, replied - going);
  if (going) return others ? `${going} going, ${others} ${others === 1 ? 'other' : 'others'} replied` : `${going} going`;
  return replied ? `No one going yet, ${replied} replied` : 'No one has replied yet';
}

/** The porch's "Next gathering" card. */
/** SPEC-CLUBS A2: a gathering with no date yet, in words. "Date not set yet. 3 of 12 have answered." */
/**
 * F2 (club-e2e): how many have answered, as the page's "Not answered yet" list counts them: the members Stoa matched.
 * Held club addresses keep the larger of Venn's count and Stoa's (S4).
 */
export const answeredCount = (venn, held = audit3Held()) =>
  !held && venn?.matched != null ? venn.matched : (venn?.responses ?? 0);

/** F2: answers on Venn that Stoa couldn't match to a member, said once under the count rather than counted. */
export const unmatchedLine = (n) => (n > 0 ? `${n} ${n === 1 ? 'answer' : 'answers'} we couldn’t match to a member.` : null);

export function noDateLine(answered = 0, total = 0) {
  return `Date not set yet. ${answered}${total ? ` of ${total}` : ''} ${answered === 1 ? 'has' : 'have'} answered.`;
}

/** stoareads.app's plain club pages (app.js sets the class); a club's own site reads as it always has. */
const plain = () => Boolean(globalThis.document?.documentElement?.classList?.contains('club-plain'));

export function nextGatheringCard(me, upcoming, past = [], total = 0) {
  const tz = me.club.timezone;
  const organizer = me.member.role === 'organizer';
  // For a week after a gathering, the porch points to what's next from it (SP-05).
  const recent = past.find((x) => (x.endsAt ?? x.startsAt ?? 0) > Date.now() - 7 * 864e5);
  const afterNote = recent
    ? h(
        'p',
        { class: 'after-note' },
        `After ${recent.title}: `,
        // The link stays whole when the line wraps (Juno, PA3): a no-break space.
        h('a', { href: `/gatherings/${recent.id}#after`, 'data-link': true }, 'what’s\u00a0next'),
      )
    : null;
  // A cancelled gathering stays in the list, marked (S-M03). The card shows the next one that's on,
  // and says plainly that an earlier one is off, so nobody turns up to a cancelled evening.
  const g = upcoming.find((x) => x.status !== 'cancelled');
  const off = upcoming.find((x) => x.status === 'cancelled' && (!g || !g.startsAt || (x.startsAt ?? 0) < g.startsAt));
  const offDay = off?.startsAt ? whenRange(off.startsAt, null, tz, { hour: undefined, minute: undefined }) : null;
  if (!g && off) {
    const stone = dateStone(off.startsAt, tz);
    stone.classList.add('cancelled');
    return h(
      'section',
      { class: 'card next-gathering feature', 'aria-labelledby': 'next-gathering' },
      stone,
      h(
        'div',
        { class: 'feature-body' },
        afterNote,
        h('p', { class: 'eyebrow', id: 'next-gathering' }, 'Cancelled'),
        h('h2', {}, h('a', { href: `/gatherings/${off.id}`, 'data-link': true }, off.title)),
        off.startsAt ? h('p', { class: 'when' }, whenRange(off.startsAt, off.endsAt, tz)) : null,
        h('p', { class: 'muted' }, 'Nothing else is planned yet.'),
        organizer ? h('a', { href: '/gatherings/new', 'data-link': true, class: 'button' }, 'Plan a gathering') : null,
      ),
    );
  }
  // A club that has met, with nothing planned (W3-2): say when it last met, and steer the organizer
  // to the next one in the same rhythm, so the first meeting isn't the last. Members get no promise of an
  // email: email can be off for the install or for them, so the card only says where it will show.
  const last = past[0];
  if (!g && last) {
    const day = (ms) => whenRange(ms, null, tz, { hour: undefined, minute: undefined });
    const suggested = organizer ? rhythmNext(last, past) : null;
    return h(
      'section',
      { class: 'card next-gathering empty after-met', 'aria-labelledby': 'next-gathering' },
      h('h2', { id: 'next-gathering' }, 'Next gathering'),
      h(
        'p',
        { class: 'last-time' },
        'Last time: ',
        h('a', { href: `/gatherings/${last.id}`, 'data-link': true }, last.title),
        last.startsAt ? `, ${day(last.startsAt)}` : '',
        recent ? ['. ', h('a', { href: `/gatherings/${recent.id}#after`, 'data-link': true }, 'What’s next')] : '',
      ),
      organizer
        ? [
            h(
              'p',
              { class: 'muted' },
              suggested
                ? `Nothing planned yet. Keep your rhythm: around ${day(suggested)}.`
                : 'Nothing planned yet. Plan the next one while it’s fresh.',
            ),
            h('a', { href: `/gatherings/new?from=${last.id}`, 'data-link': true, class: 'button' }, 'Plan the next one'),
          ]
        : h('p', { class: 'muted' }, 'Nothing planned yet. The next one shows here once an organizer sets it.'),
    );
  }
  if (!g)
    return h(
      'section',
      { class: 'card next-gathering empty' },
      h('h2', {}, 'Next gathering'),
      afterNote,
      // P2 7 (Juno): one string for organisers and members; organisers also get the way to plan one. Held on a club's
      // own address until Seph's yes (door-hold.js).
      h(
        'p',
        { class: 'muted' },
        !doorHeld()
          ? 'Nothing planned yet.'
          : organizer
            ? 'Nothing on the calendar. Propose a few dates and Venn finds the one that suits most people.'
            : 'Nothing on the calendar yet.',
      ),
      organizer ? h('a', { href: '/gatherings/new', 'data-link': true, class: 'button' }, 'Plan a gathering') : null,
    );
  const set = g.status === 'set';
  const asked = g.questions?.length || g.book?.stoaQuestions?.length || 0;
  const card = h(
    'section',
    { class: 'card next-gathering feature', 'aria-labelledby': 'next-gathering' },
    dateStone(set ? g.startsAt : null, tz),
    h(
      'div',
      { class: 'feature-body' },
      off
        ? h(
            'p',
            { class: 'cancel-note' },
            h('span', { class: 'badge cancelled' }, 'Cancelled'),
            ' ',
            h('a', { href: `/gatherings/${off.id}`, 'data-link': true }, off.title),
            offDay ? `, ${offDay}` : '',
          )
        : null,
      // Plain pages: the title is the heading, with no small label over it (Juno, #299).
      plain() ? null : h('p', { class: 'eyebrow', id: 'next-gathering' }, 'Next gathering'),
      h('h2', { id: plain() ? 'next-gathering' : null }, h('a', { href: `/gatherings/${g.id}`, 'data-link': true }, g.title)),
      set
        ? [
            h('p', { class: 'when' }, whenRange(g.startsAt, g.endsAt, tz)),
            g.place ? h('p', { class: 'muted' }, g.place) : null,
            h('p', { class: 'going' }, repliesLine(g.going, g.replied)),
            // One line into the page's Before we meet card (SP-05); never a second copy of it here.
            h(
              'p',
              { class: 'prep-line' },
              // The heading already names the book when the gathering is titled after it (Juno, lifecycle #6).
              g.book && g.book.title !== g.title ? [h('em', {}, g.book.title), ': '] : null,
              h(
                'a',
                { href: `/gatherings/${g.id}#before`, 'data-link': true },
                asked ? `${asked} ${asked === 1 ? 'question' : 'questions'} to think about` : 'Before we meet',
              ),
            ),
          ]
        : [
            h(
              'p',
              { class: 'muted' },
              // A club's own site reads as it always has (Atlas, Nov 11).
              plain()
                ? noDateLine(answeredCount(g.venn), total)
                : `Finding a date with Venn. ${g.venn?.responses ?? 0} answered so far.`,
            ),
            g.venn
              ? h(
                  'a',
                  g.venn.framed
                    ? { href: `/gatherings/${g.id}`, 'data-link': true, class: 'button' }
                    : { href: g.venn.pollUrl, class: 'button', rel: 'noopener' },
                  'Pick your dates',
                )
              : null,
          ],
      // Reply right here (S-M01): the member's answer shows pressed, and one tap saves it in place.
      set
        ? [
            rsvpButtons(g, async () => {
              const { upcoming: u, past: p } = await api('GET', '/api/gatherings');
              const fresh = nextGatheringCard(me, u, p);
              card.replaceWith(fresh);
              // Keep the keyboard where it was: on the answer just chosen.
              fresh.querySelector('.rsvp [aria-pressed="true"]')?.focus();
            }),
            afterNote,
            h('a', { href: `/gatherings/${g.id}`, 'data-link': true, class: 'details-link tap' }, 'Details'),
          ]
        : afterNote,
    ),
  );
  return card;
}

export async function gatheringsPage(me, { render, memberCount = null }) {
  // Plain pages: the same line as Home for a gathering with no date, "N of M have answered" (Vera, #299).
  const total = plain() && memberCount ? (await memberCount()) || 0 : 0;
  const { upcoming, past, calendarUrl, undated = [] } = await api('GET', '/api/gatherings');
  // S2: an organizer sees a poll that ended without a date here for two weeks, to plan again.
  const ended = me.member.role === 'organizer' ? undated : [];
  const showPast = new URLSearchParams(location.search).has('past') && past.length > 0;
  const tz = me.club.timezone;
  const organizer = me.member.role === 'organizer';
  const status = h('span', { class: 'muted', role: 'status' });
  const row = (g) =>
    h(
      'li',
      {},
      h(
        'a',
        { href: `/gatherings/${g.id}`, 'data-link': true, class: 'gathering-row' },
        dateStone(g.startsAt, tz, g.status === 'undated'),
        h(
          'span',
          {},
          h('strong', {}, g.title),
          h(
            'span',
            { class: 'muted' },
            g.status === 'cancelled'
              ? 'Cancelled'
              : g.status === 'undated'
                ? 'No date found'
                : g.startsAt
                  ? g.status === 'held'
                    ? // Past: the day is enough, then how many came.
                      whenRange(g.startsAt, null, tz, { hour: undefined, minute: undefined }) + (g.came ? `, ${g.came} came` : '')
                    : whenRange(g.startsAt, g.endsAt, tz) + (g.came ? `. ${g.came} came` : '')
                  : plain()
                    ? noDateLine(answeredCount(g.venn), total)
                    : `Finding a date, ${g.venn?.responses ?? 0} answered`,
          ),
        ),
      ),
    );
  render(
    h(
      'section',
      { class: 'porch-head' },
      h('h1', {}, 'When we meet'),
      organizer
        ? h(
            'div',
            { class: 'actions' },
            h('a', { href: '/gatherings/new', 'data-link': true, class: 'button' }, 'Plan a gathering'),
          )
        : null,
    ),
    // Upcoming and Past, one at a time, once there is a past (PLAN §4, PR 2).
    past.length
      ? h(
          'nav',
          { class: 'gathering-views', 'aria-label': 'Gatherings' },
          h('a', { href: '/gatherings', 'data-link': true, 'aria-current': showPast ? null : 'page' }, 'Upcoming'),
          h(
            'a',
            { href: '/gatherings?past', 'data-link': true, 'aria-current': showPast ? 'page' : null },
            `Past (${past.length})`,
          ),
        )
      : null,
    showPast
      ? null
      : h(
          'section',
          { class: past.length && !audit2Held() ? 'shelf-section after-tabs' : 'shelf-section' },
          // PA4: with the Upcoming and Past tabs showing, the tab names the list, so the heading is for screen readers
          // only. A club's own address keeps it on screen until Seph says yes (DOOR_AUDIT2).
          h('h2', { class: past.length && !audit2Held() ? 'sr-only' : null }, 'Coming up'),
          upcoming.length || ended.length
            ? h('ul', { class: 'gathering-list' }, [...upcoming, ...ended].map(row))
            : h(
                'p',
                { class: 'muted empty' },
                organizer && doorHeld()
                  ? 'Nothing planned yet. Plan a gathering and Venn will help everyone find a date.'
                  : organizer
                    ? 'Nothing planned yet.'
                    : // Club empty states (Iris): a member's next step is the calendar link below.
                      'Nothing planned yet. Subscribe below and the next date lands in your calendar by itself.',
              ),
        ),
    past.length && showPast
      ? h(
          'section',
          { class: 'shelf-section' },
          h('h2', {}, 'Past gatherings'),
          pastByYear(past, tz).flatMap(([year, list], i, all) => [
            all.length > 1 ? h('h3', { class: 'year-head' }, year) : null,
            h('ul', { class: 'gathering-list' }, list.map(row)),
          ]),
        )
      : null,
    h(
      'section',
      { class: 'card calendar-feed' },
      h('h2', {}, 'Add every gathering to your calendar'),
      h(
        'p',
        { class: 'muted' },
        'Subscribe to this link in Google Calendar, Apple Calendar or Outlook and new dates appear by themselves. The link is yours alone, so don’t share it. It stops working if you leave the club.',
      ),
      // C12 (Juno's audit): on stoareads.com, one tap subscribes (webcal: opens the calendar app), and copying the link is
      // the small extra for a calendar that wants it pasted.
      plain()
        ? h(
            'div',
            { class: 'row calendar-subscribe' },
            h('a', { class: 'button', href: calendarUrl.replace(/^https?:/, 'webcal:') }, 'Subscribe in my calendar'),
            h(
              'button',
              {
                type: 'button',
                class: 'link-button tap calendar-copy',
                onclick: async () =>
                  (status.textContent = (await copy(calendarUrl)) ? 'Link copied' : 'Couldn’t copy. Try again.'),
              },
              'Copy link',
            ),
          )
        : h(
            'div',
            { class: 'row' },
            h('input', { value: calendarUrl, readonly: true, 'aria-label': 'Calendar link', onfocus: (e) => e.target.select() }),
            h(
              'button',
              {
                type: 'button',
                onclick: async () => (status.textContent = (await copy(calendarUrl)) ? 'Copied' : 'Select the link and copy it'),
              },
              'Copy',
            ),
          ),
      status,
    ),
  );
}

/**
 * The date that keeps the club's rhythm after gathering g: the same gap after it as it was after the
 * gathering before it (four weeks if there's none), on the same weekday and hour, moved on until
 * it's in the future. Null when g has no date.
 */
export function rhythmNext(g, all = [], now = Date.now()) {
  if (!g?.startsAt) return null;
  const DAY = 24 * HOUR;
  const before = all
    .map((x) => x.startsAt)
    .filter((t) => t && t < g.startsAt)
    .sort((a, b) => b - a);
  let gap = before.length ? g.startsAt - before[0] : 28 * DAY;
  if (gap < 7 * DAY || gap > 400 * DAY) gap = 28 * DAY;
  gap = Math.round(gap / (7 * DAY)) * 7 * DAY; // whole weeks keep the weekday
  let next = g.startsAt + gap;
  while (next < now + DAY) next += gap;
  return next;
}

/** The part of the day ("evening") a start falls in on the club's clock, or null. */
export function partAt(start, tz) {
  if (!start) return null;
  const t = clubMinute(start, tz).slice(11);
  const m = Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return Object.keys(PARTS).find((k) => m >= PARTS[k].start && m < PARTS[k].end) ?? null;
}

/** "Plan the next one": the gathering to copy, and times that keep the club's rhythm. */
async function copyFrom(id) {
  if (!id) return null;
  try {
    const [{ gathering }, { upcoming, past }] = await Promise.all([
      api('GET', `/api/gatherings/${id}`),
      api('GET', '/api/gatherings'),
    ]);
    const next = rhythmNext(gathering, [...upcoming, ...past]);
    if (!next) return { gathering, times: null };
    const DAY = 24 * HOUR;
    return { gathering, times: [next, next + DAY, next + 7 * DAY] };
  } catch {
    return null;
  }
}

export async function newGatheringPage(me, { render, navigate }) {
  const [{ books, currentId }, { members }, copy, round] = await Promise.all([
    api('GET', '/api/books'),
    api('GET', '/api/club'),
    copyFrom(new URLSearchParams(location.search).get('from')),
    loadRound(),
  ]);
  // A book-less gathering takes an undated own-pick round's theme as its title (src/gatherings.js; Juno, lifecycle #16).
  const roundTitle = round && !round.gathering && round.theme;
  const from = copy?.gathering;
  // Typed times are on the club's clock, as on the edit form and everywhere a time is shown.
  const tz = me.club.timezone;
  const zoneNote = clubZoneNote(tz, 'new-zone-note');
  const candidates = books.filter((b) => b.status !== 'read');
  // ?book= comes from a vote's results (UX-034): plan a gathering for the book the club just chose.
  const asked = new URLSearchParams(location.search).get('book');
  const upNext =
    candidates.find((b) => b.id === asked) ||
    // The club's current read first, so a new gathering is about the book everyone is on (I-03).
    candidates.find((b) => b.id === currentId && b.id !== from?.book?.id) ||
    candidates.find((b) => b.status === 'up_next' && b.id !== from?.book?.id);

  const times = h('ol', { class: 'times' });
  // The remove button's name says which time it removes, so a screen reader can tell the rows apart (Juno).
  const removeName = (v) => (v ? `Remove ${when(fromClubMinute(v, tz), tz)}` : 'Remove this time');
  const addTime = (value) => {
    const remove = h(
      'button',
      { type: 'button', class: 'icon', 'aria-label': removeName(value), onclick: (e) => e.target.closest('li').remove() },
      // Under 360 px the button sits under its field and reads "Remove" (styles.css).
      h('span', { class: 'remove-x', 'aria-hidden': 'true' }, '×'),
      h('span', { class: 'remove-word', 'aria-hidden': 'true' }, 'Remove'),
    );
    const input = h('input', {
      type: 'datetime-local',
      name: 'time',
      value,
      'aria-label': 'A time that could work',
      required: true,
      oninput: () => remove.setAttribute('aria-label', removeName(input.value)),
    });
    times.append(h('li', {}, input, remove));
  };
  // F4 (Juno): Plan the next one picks the next run of days, starting on the suggested one (Home's "around …").
  const DAY = 24 * HOUR;
  const nextRun = copy?.times && !audit3Held() ? [0, 1, 2].map((i) => copy.times[0] + i * DAY) : copy?.times;
  if (nextRun) nextRun.forEach((t) => addTime(clubHour(t, tz)));
  else [0, 1, 2].forEach((i) => addTime(startingTime(Date.now(), i)));
  const lengthMinutes = from?.startsAt && from?.endsAt ? Math.round((from.endsAt - from.startsAt) / 60_000) : 120;

  // S2: when answers close. It follows the proposed times until the organizer changes it, and on a club's own
  // address it waits for Seph (poll-close.js), so the poll there closes only once its times have passed.
  // S5: Evenings (the default), Afternoons, Mornings, or the exact-times list. A club's own address keeps the list.
  let part = partsHeld() ? null : 'evening';
  // F4: the copied gathering's part of the day, or exact times when it sat outside every part.
  const copying = Boolean(nextRun) && !audit3Held() && !partsHeld();
  if (copying) part = partAt(from.startsAt, tz);
  const grid = partsHeld()
    ? null
    : dayGrid(
        tz,
        () => part,
        () => followTimes(),
        copying && part ? nextRun.map((t) => clubMinute(t, tz).slice(0, 10)) : [],
      );
  if (grid && !part) grid.el.hidden = true;
  const proposed = () =>
    part
      ? partOptions(grid.days(), part, tz).map((o) => o.start)
      : [...times.querySelectorAll('input')]
          .map((i) => i.value)
          .filter(Boolean)
          .map((v) => fromClubMinute(v, tz));
  let closeTouched = false;
  const closeInput = h('input', {
    type: 'datetime-local',
    name: 'answersClose',
    oninput: () => (closeTouched = true),
  });
  // S6: the organizer's own answer, sent with the poll, so it starts with one answer. Yes unless they change it.
  const mine = new Map();
  const hostRows = h('ul', { class: 'host-answers-list' });
  const hostBox = pollExtrasHeld()
    ? null
    : h(
        'details',
        { class: 'host-answers' },
        h('summary', {}, 'Which of these work for you?'),
        h('p', { class: 'hint' }, 'Your answer goes in the poll, so you don’t have to answer it again.'),
        hostRows,
      );
  const drawMine = () => {
    if (!hostBox) return;
    const starts = proposed();
    hostBox.hidden = !starts.length;
    hostRows.replaceChildren(
      ...starts.map((start) => {
        const label = part ? `${dayLabel(start, tz)}, ${PARTS[part].label}` : when(start, tz);
        return h(
          'li',
          {},
          h('span', {}, label),
          h(
            'select',
            { 'aria-label': label, onchange: (e) => mine.set(start, Number(e.target.value)) },
            [
              [2, 'Yes'],
              [1, 'If needed'],
              [0, 'No'],
            ].map(([v, t]) => h('option', { value: v, selected: (mine.get(start) ?? 2) === v }, t)),
          ),
        );
      }),
    );
  };
  const hostAvailability = () => {
    const out = {};
    for (const start of proposed()) if ((mine.get(start) ?? 2) > 0) out[start] = mine.get(start) ?? 2;
    return out;
  };
  const followTimes = () => {
    const starts = proposed();
    if (!closeTouched && starts.length) closeInput.value = clubMinute(defaultClose(starts, Date.now()), tz);
    drawMine();
  };
  times.addEventListener('input', followTimes);
  times.addEventListener('click', () => queueMicrotask(followTimes));
  // C8 (Juno): on stoareads.com "Answers close" is a few presets; "Pick a time" opens the exact field.
  const quick = plain();
  const closePreset = quick
    ? h(
        'select',
        {
          name: 'closePreset',
          'aria-label': 'Answers close',
          onchange: (e) => {
            const days = e.target.value;
            closeInput.hidden = days !== 'pick';
            if (days === 'pick') return closeInput.focus();
            closeTouched = Boolean(days);
            if (days) closeInput.value = clubMinute(Math.ceil((Date.now() + Number(days) * DAY) / HOUR) * HOUR, tz);
            else followTimes();
          },
        },
        [
          ['', 'When Stoa suggests'],
          ['2', 'In 2 days'],
          ['3', 'In 3 days'],
          ['7', 'In a week'],
          ['pick', 'Pick a time'],
        ].map(([v, t]) => h('option', { value: v }, t)),
      )
    : null;
  if (quick) closeInput.hidden = true;
  const closeField = pollCloseHeld()
    ? null
    : quick
      ? field(
          'Answers close',
          h('div', { class: 'close-presets' }, closePreset, closeInput),
          'Then you pick the date. If you don’t, Stoa sets the best time.',
        )
      : field('Answers close', closeInput, 'Then you pick the date. If you don’t, Stoa sets the best time.');

  // C8: on stoareads.com most organizers know the date, so that comes first and the poll is the other choice.
  let mode = quick ? 'fixed' : 'poll';
  const exactHint = 'Suggest a few times. Stoa makes a Venn poll, everyone taps the ones that work, and you pick the best.';
  const exactPart = h(
    'div',
    { class: 'when-exact', hidden: Boolean(part) },
    times,
    h(
      'button',
      {
        type: 'button',
        class: 'link-button tap',
        onclick: () => addTime(nextTime([...times.querySelectorAll('input')].pop()?.value, Date.now())),
      },
      '+ Add another time',
    ),
  );
  const hint = h('p', { class: 'muted', id: 'poll-hint' }, part ? partHint(part) : exactHint);
  // Juno (#489): the hint sits under "When in the day"; "Pick days" heads the grid and goes with it.
  const daysLabel = grid ? h('p', { class: 'label', id: 'days-label', hidden: !part }, 'Pick days') : null;
  const partChoice = grid
    ? h(
        'div',
        { class: 'part-choice' },
        h('p', { class: 'label', id: 'part-label' }, 'When in the day'),
        h(
          'div',
          { class: 'segmented part-segmented', role: 'group', 'aria-labelledby': 'part-label' },
          [...Object.keys(PARTS).map((k) => [k, PARTS[k].plural]), [null, 'Exact times']].map(([key, label]) =>
            h(
              'button',
              {
                type: 'button',
                'aria-pressed': String(key === part),
                onclick: (e) => {
                  part = key;
                  for (const b of e.currentTarget.parentElement.children)
                    b.setAttribute('aria-pressed', String(b === e.currentTarget));
                  grid.el.hidden = !part;
                  daysLabel.hidden = !part;
                  exactPart.hidden = Boolean(part);
                  hint.textContent = part ? partHint(part) : exactHint;
                  grid.refresh();
                  followTimes();
                },
              },
              label,
            ),
          ),
        ),
      )
    : null;
  const pollPart = h('div', { class: 'when-poll' }, partChoice, hint, daysLabel, grid?.el, exactPart, hostBox, closeField);
  followTimes();
  if (quick) pollPart.hidden = true;
  const fixedPart = h(
    'div',
    { class: 'when-fixed', hidden: !quick },
    field(
      'Date and time',
      h('input', {
        type: 'datetime-local',
        name: 'startsAt',
        value: copy?.times ? clubHour(copy.times[0], tz) : quick ? startingTime(Date.now(), 0) : null,
      }),
    ),
  );
  const modeSwitch = h(
    'div',
    { class: 'mode', role: 'radiogroup', 'aria-label': 'How to choose the date' },
    (quick
      ? [
          ['fixed', 'I know the date'],
          ['poll', 'Let the club pick'],
        ]
      : [
          ['poll', 'Let the club pick'],
          ['fixed', 'I already know the date'],
        ]
    ).map(([value, label]) =>
      h(
        'label',
        { class: 'check' },
        h('input', {
          type: 'radio',
          name: 'mode',
          value,
          checked: value === mode,
          onchange: () => {
            mode = value;
            pollPart.hidden = mode !== 'poll';
            fixedPart.hidden = mode !== 'fixed';
          },
        }),
        ` ${label}`,
      ),
    ),
  );

  const lengthField = field(
    'Length',
    h(
      'select',
      { name: 'length' },
      [...new Set([60, 90, 120, 180, lengthMinutes])]
        .sort((a, b) => a - b)
        .map((m) =>
          h(
            'option',
            { value: m, selected: m === lengthMinutes },
            m < 120 ? `${m} minutes` : `${Math.round((m / 60) * 10) / 10} hours`,
          ),
        ),
    ),
  );

  render(
    h(
      'section',
      { class: 'narrow' },
      h('p', { class: 'eyebrow' }, 'Gatherings'),
      h('h1', {}, from ? 'Plan the next one' : 'Plan a gathering'),
      from
        ? h(
            'p',
            { class: 'lede' },
            copy.times || audit3Held()
              ? `Copied from ${from.title}: the place, host and notes, with times that keep the same rhythm. Change anything you like.`
              : `Copied from ${from.title}: the place, host and notes. Change anything you like.`,
          )
        : null,
      form(
        { class: 'card' },
        [
          // F11 (club-e2e): during an open own-pick round the gathering is the round's, so the Book says so, as text.
          round && !round.gathering && !audit3Held()
            ? h(
                'div',
                { class: 'field' },
                h('p', { class: 'label' }, 'Book'),
                h('p', { class: 'field-static' }, `This round: ${round.theme || 'your own pick'}`),
                h('input', { type: 'hidden', name: 'bookId', value: '' }),
                h('p', { class: 'hint' }, 'Everyone brings their own pick. The gathering links to the round.'),
              )
            : field(
                'Book',
                h(
                  'select',
                  { name: 'bookId' },
                  h('option', { value: '' }, noBookLabel()),
                  candidates.map((b) =>
                    h(
                      'option',
                      { value: b.id, selected: b.id === upNext?.id },
                      `${b.title}${b.status === 'up_next' ? ' (next book)' : ''}`,
                    ),
                  ),
                ),
              ),
          field(
            'Title',
            h('input', {
              name: 'title',
              maxlength: 120,
              placeholder: roundTitle ? 'Defaults to the round’s theme' : 'Defaults to the book title',
              enterkeyhint: 'next',
            }),
          ),
          h(
            'fieldset',
            { class: 'when-set', 'aria-describedby': zoneNote ? zoneNote.id : null },
            h('legend', {}, 'When'),
            zoneNote,
            modeSwitch,
            pollPart,
            fixedPart,
          ),
          quick ? null : lengthField,
          quick ? null : repeatField(from?.repeat),
          field(
            'Where',
            h('input', {
              name: 'place',
              maxlength: 200,
              placeholder: 'An address, or “Online”',
              value: from?.place || '',
              enterkeyhint: 'next',
            }),
          ),
          // The rest is optional, so on a phone it folds away and the form stays short.
          h(
            'details',
            { class: 'more-fields', open: Boolean(from?.videoUrl || from?.notes || (quick && from?.repeat)) },
            quick
              ? h('summary', {}, 'More options') // no hint: it pushed the chevron to its own line at 375 (Juno, #707)
              : h('summary', {}, 'More details', h('span', { class: 'muted' }, 'video link, host, questions, notes')),
            // Plan the next one keeps the series too (W3-2): a fortnightly club stays fortnightly.
            quick ? lengthField : null,
            quick ? repeatField(from?.repeat) : null,
            field(
              'Video link',
              h('input', {
                name: 'videoUrl',
                type: 'url',
                inputmode: 'url',
                autocapitalize: 'off',
                placeholder: 'https://',
                value: from?.videoUrl || '',
              }),
              'Optional, for anyone joining online.',
            ),
            field(
              'Host',
              h(
                'select',
                { name: 'hostMemberId' },
                members.map((m) => h('option', { value: m.id, selected: m.id === (from?.host?.id || me.member.id) }, m.name)),
              ),
            ),
            field(
              'Discussion questions',
              h('textarea', { name: 'questions', rows: 4, placeholder: 'One per line' }),
              'Optional. You can add them later.',
            ),
            field(
              'Notes',
              h(
                'textarea',
                { name: 'notes', rows: 2, maxlength: 2000, placeholder: 'Parking, what to bring' },
                from?.notes || '',
              ),
            ),
          ),
          h('div', { class: 'form-submit' }, h('button', { type: 'submit' }, 'Create the gathering')),
        ],
        async (data, statusEl) => {
          const length = Number(data.length) * 60_000;
          const body = {
            bookId: data.bookId || undefined,
            title: data.title || undefined,
            place: data.place,
            videoUrl: data.videoUrl,
            hostMemberId: data.hostMemberId,
            notes: data.notes,
            questions: data.questions
              .split('\n')
              .map((q) => q.trim())
              .filter(Boolean),
            repeat: data.repeat || null,
          };
          if (mode === 'fixed') {
            if (!data.startsAt) throw new Error('Pick the date and time');
            Object.assign(body, { startsAt: fromClubMinute(data.startsAt, tz), durationMinutes: Number(data.length) });
          } else if (part) {
            const days = grid.days();
            if (!days.length) throw new Error('Pick at least one day');
            Object.assign(body, {
              options: partOptions(days, part, tz),
              layout: 'parts',
              durationMinutes: Number(data.length),
            });
            if (closeField && closeTouched && data.answersClose) body.answersCloseAt = fromClubMinute(data.answersClose, tz);
          } else {
            const starts = [...times.querySelectorAll('input')]
              .map((i) => i.value)
              .filter(Boolean)
              .map((v) => fromClubMinute(v, tz));
            if (!starts.length) throw new Error('Suggest at least one time');
            body.options = starts.map((start) => ({ start, end: start + length }));
            // Left as it was, the server works out the same default from the same times.
            if (closeField && closeTouched && data.answersClose) body.answersCloseAt = fromClubMinute(data.answersClose, tz);
          }
          if (mode !== 'fixed') {
            if (hostBox) body.hostAvailability = hostAvailability();
            // S8: the next one of a series links its poll to the last one's.
            if (from) body.nextOf = from.id;
          }
          statusEl.textContent = mode === 'fixed' ? 'Saving…' : 'Making the Venn poll…';
          const { gathering } = await api('POST', '/api/gatherings', body);
          navigate(`/gatherings/${gathering.id}`);
        },
      ),
    ),
  );
}

/**
 * S5: two weeks of days to tap, Monday first, in the club's time zone. Up to MAX_DAYS picked across pages; ‹ and ›
 * page through six weeks. Days whose part has already started are off. `part()` says which part is chosen.
 */
function dayGrid(tz, part, changed, initial = []) {
  const today = clubMinute(Date.now(), tz).slice(0, 10);
  const picked = new Set();
  let page = 0;
  const LAST_PAGE = 2;
  // F4: days to start with (Plan the next one), on the grid's pages only; it opens on the page of the first.
  const pageOf = (d) => [0, 1, 2].find((p) => gridDays(today, p).includes(d));
  for (const d of initial) if (d > today && pageOf(d) != null && picked.size < MAX_DAYS) picked.add(d);
  if (picked.size) page = pageOf([...picked].sort()[0]);
  const label = h('p', { class: 'day-month', 'aria-live': 'polite' });
  const count = h('p', { class: 'day-count muted', 'aria-live': 'polite' });
  const cells = h('div', { class: 'day-grid', role: 'group', 'aria-labelledby': 'days-label' });
  const earlier = h('button', { type: 'button', class: 'day-nav', 'aria-label': 'Earlier weeks', onclick: () => go(-1) }, '‹');
  const later = h('button', { type: 'button', class: 'day-nav', 'aria-label': 'Later weeks', onclick: () => go(1) }, '›');
  const started = (d) => {
    const p = part();
    return !p || partOptions([d], p, tz)[0].start <= Date.now();
  };
  const dayName = (d) =>
    new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(
      new Date(`${d}T12:00:00Z`),
    );
  const draw = () => {
    const days = gridDays(today, page);
    label.textContent = monthLabel(days);
    earlier.disabled = page === 0;
    later.disabled = page === LAST_PAGE;
    const full = picked.size >= MAX_DAYS;
    cells.replaceChildren(
      ...['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w) => h('span', { class: 'day-weekday', 'aria-hidden': 'true' }, w)),
      ...days.map((d) => {
        const on = picked.has(d);
        const n = Number(d.slice(8));
        return h(
          'button',
          {
            type: 'button',
            class: d === today ? 'day today' : 'day',
            'aria-pressed': String(on),
            'aria-label': dayName(d),
            'data-date': d,
            disabled: d < today || started(d) || (full && !on),
            onclick: () => {
              if (picked.has(d)) picked.delete(d);
              else if (picked.size < MAX_DAYS) picked.add(d);
              draw();
              changed();
            },
          },
          n === 1 ? h('span', { class: 'day-month-short' }, monthName(d).slice(0, 3)) : null,
          String(n),
        );
      }),
    );
    count.textContent = pickedLine(picked.size);
  };
  const go = (step) => {
    page = Math.min(LAST_PAGE, Math.max(0, page + step));
    draw();
  };
  draw();
  return {
    el: h('div', { class: 'day-picker' }, h('div', { class: 'day-head' }, earlier, label, later), cells, count),
    days: () => [...picked].sort(),
    // A new part: days whose part has started come off.
    refresh: () => {
      for (const d of [...picked]) if (started(d)) picked.delete(d);
      draw();
    },
  };
}

/**
 * A gathering's Venn poll in a frame. Venn tells the page how tall the poll is and when someone
 * answers (its docs/EMBED.md); only messages from Venn, about this frame, count. `onAnswer` runs
 * after an answer or a picked date, so the page can show the new count without reloading the poll.
 */
export function vennFrame(src, g, onAnswer) {
  const origin = new URL(src).origin;
  const frame = h('iframe', {
    class: 'venn-frame',
    src,
    title: `Pick your dates for ${g.title}`,
    allow: 'clipboard-write',
    loading: 'lazy',
  });
  const listen = (e) => {
    if (!frame.isConnected) return removeEventListener('message', listen);
    if (e.origin !== origin || e.source !== frame.contentWindow || e.data?.venn !== 1) return;
    if (e.data.type === 'height' && e.data.height > 0) frame.style.height = `${Math.min(e.data.height, 6000)}px`;
    if (e.data.type === 'answered' || e.data.type === 'picked') onAnswer().catch(() => {});
  };
  addEventListener('message', listen);
  return frame;
}

/** One step of a gathering's checklist. A done step says so in words too, not only with its tick. */
const step = (done, title, ...rest) =>
  h(
    'li',
    { class: done ? 'done' : null },
    h('p', { class: 'step-title' }, title, done ? h('span', { class: 'sr-only' }, ' (done)') : null),
    ...rest,
  );

/** Jump to a section of this page and give it focus, so a keyboard or screen reader follows. */
/** A link to a section on this page. With `field`, it lands in that field of the section (a textarea) instead. */
const jump = (id, text, field = null) =>
  h(
    'a',
    {
      href: `#${id}`,
      onclick: (e) => {
        const section = document.getElementById(id);
        if (!section) return;
        e.preventDefault();
        // Land on the section's heading, so its label (and the questions' source line) is read first.
        const to = (field && section.querySelector(field)) || section.querySelector('h2') || section;
        // A heading takes focus only by tabindex -1; a field already takes it, and -1 would drop it from the tab order.
        if (to.tagName !== 'TEXTAREA' && !to.hasAttribute('tabindex')) to.setAttribute('tabindex', '-1');
        // Scroll to the heading either way, so the sticky header never covers what the field is for.
        (section.querySelector('h2') || to).scrollIntoView({ block: 'start', behavior: 'smooth' });
        to.focus({ preventScroll: true });
      },
    },
    text,
  );

const ANSWERED = { going: 'You’re going.', maybe: 'You might come.', no: 'You can’t make it.' };

/**
 * Before we meet (SP-05): what a member does ahead of a gathering with a date, in order. Reply,
 * read the book, think over the questions, and, if they can't be sure of coming, leave a note.
 */
export function beforeSteps(g, reload, round = null) {
  // With none of its own, a gathering on one of Stoa's picks still has Stoa's questions (SP-02).
  const stoaCount = g.book?.stoaQuestions?.length || 0;
  const away = g.myRsvp === 'no' || g.myRsvp === 'maybe';
  // F7 (club-e2e): a Your own pick gathering starts with the pick, done once you've picked (or sat it out). Held club
  // addresses keep the steps as they were.
  const mine = round && !audit3Held() ? round.mine : undefined;
  const pickStep =
    round && !audit3Held()
      ? step(
          Boolean(mine),
          !mine
            ? h('a', { href: '/shelf/own', 'data-link': true }, 'Pick your book')
            : mine.skipped
              ? 'You’re sitting this one out'
              : `Your pick: ${mine.book.title}`,
        )
      : null;
  return h(
    'ol',
    { class: 'before-steps' },
    pickStep,
    step(
      Boolean(g.myRsvp),
      g.myRsvp ? ANSWERED[g.myRsvp] : 'Say if you’re coming',
      rsvpButtons(g, reload),
      h('p', {}, h('a', { class: 'tap', href: `/api/gatherings/${g.id}/event.ics` }, 'Add to my calendar')),
    ),
    g.book
      ? step(
          false,
          // Titled after the book, the page's heading already names it (Juno, lifecycle #6).
          g.book.title === g.title
            ? h('a', { href: `/books/${g.book.id}`, 'data-link': true }, 'Read the book')
            : h('span', {}, 'Read ', h('a', { href: `/books/${g.book.id}`, 'data-link': true }, g.book.title)),
          g.notes ? h('p', { class: 'muted' }, g.notes) : null,
          // W2-2: a public-domain pick can be read free, so everyone has time to get the book.
          g.book.freeUrl
            ? h(
                'p',
                {},
                h(
                  'a',
                  { class: 'tap', href: g.book.freeUrl, target: '_blank', rel: 'noopener' },
                  'Read it free',
                  h('span', { 'aria-hidden': 'true' }, ' ↗'),
                  h('span', { class: 'sr-only' }, ' (opens in a new tab)'),
                ),
                ' on Project Gutenberg',
              )
            : null,
        )
      : null,
    g.questions.length
      ? step(
          false,
          jump(
            'questions',
            g.questions.length === 1 ? 'Think over the question' : `Think over the ${g.questions.length} questions`,
          ),
        )
      : stoaCount
        ? step(false, jump('stoa-questions', `Think over Stoa’s ${stoaCount} questions`))
        : null,
    away
      ? step(
          false,
          g.myRsvp === 'no' ? 'Sorry to miss you' : 'In case you can’t come',
          h('p', { class: 'away-nudge' }, jump('wall', 'Leave a note for the gathering'), ' and it will be read out there.'),
        )
      : null,
  );
}

/**
 * "What stuck with you" after a gathering (FINISH-PLAN P1 #4) on a club's own address (cltbb.com). Off until Seph says
 * yes to the before/after stills: there, the wall and What's next stay as they were. On his yes, set it to true.
 */
export const STUCK_ON_CLUB_SITES = true;

/**
 * After a gathering (SP-05): the next step is plain. Rate the book, say what stuck, and see when
 * the club meets next, or, for an organizer with nothing planned, plan it.
 */
export async function afterSteps(me, g, organizer, { stuck = true, round = null } = {}) {
  const tz = me.club.timezone;
  const endedAt = g.startsAt ?? g.endsAt ?? 0;
  const [reviews, list, notes] = await Promise.all([
    g.book ? api('GET', `/api/books/${g.book.id}/reviews`).catch(() => null) : null,
    api('GET', '/api/gatherings').catch(() => null),
    stuck && !round ? api('GET', `/api/notes?on=${encodeURIComponent(`gathering:${g.id}`)}`).catch(() => null) : null,
  ]);
  // Done once the member has said what stuck, after the gathering ended (lifecycle #8).
  const saidStuck = Boolean(notes?.notes?.some((n) => n.member?.id === me.member.id && n.createdAt >= endedAt));
  // In an own-pick round, the share-back is the step (Juno, lifecycle #14); none when the member has nothing to share.
  const told = round?.mine?.shareback;
  const stuckStep = round
    ? canShare(round) || told
      ? step(
          Boolean(told),
          told
            ? `You told the club about ${round.mine.book.title}`
            : jump('what-we-read', `Tell the club about ${round.mine.book.title}`, 'textarea'),
        )
      : null
    : step(
        saidStuck,
        saidStuck
          ? 'You said what stuck with you'
          : stuck
            ? jump('wall', 'Say what stuck with you', 'textarea')
            : jump('talk', 'Say what stuck with you'),
      );
  const mine = reviews?.mine;
  const next = list?.upcoming?.find((x) => x.status !== 'cancelled');
  return h(
    'section',
    { class: 'card after-steps', id: 'after', 'aria-labelledby': 'after-h' },
    h('h2', { id: 'after-h' }, 'What’s next'),
    h(
      'ol',
      { class: 'before-steps' },
      g.book
        ? step(
            Boolean(mine?.rating),
            mine?.rating
              ? h('span', {}, `You rated ${g.book.title} `, myLaurels(mine.rating))
              : h('span', {}, 'Rate ', h('a', { href: `/books/${g.book.id}#reviews`, 'data-link': true }, g.book.title)),
            mine?.rating
              ? h('p', {}, h('a', { href: `/books/${g.book.id}#reviews`, 'data-link': true }, 'Change your rating or review'))
              : h('p', { class: 'muted' }, 'A few words help your club remember it.'),
          )
        : null,
      // Into the wall's one box once the gathering has met (P1 #4), not the plans thread.
      stuckStep,
      next
        ? step(
            false,
            h('span', {}, 'Next: ', h('a', { href: `/gatherings/${next.id}`, 'data-link': true }, next.title)),
            h(
              'p',
              { class: 'muted' },
              next.status === 'set' && next.startsAt
                ? whenRange(next.startsAt, next.endsAt, tz)
                : 'Finding a date. Pick the ones that suit you.',
            ),
          )
        : step(
            false,
            'Nothing planned yet',
            organizer
              ? h(
                  'p',
                  {},
                  h('a', { href: `/gatherings/new?from=${g.id}`, 'data-link': true, class: 'button' }, 'Plan the next one'),
                )
              : h('p', { class: 'muted' }, 'It shows on Home once an organizer sets it.'),
          ),
    ),
  );
}

export async function gatheringPage(me, id, { render, navigate, config = {}, memberCount = null }) {
  // The page's parts need only the id, so their reads start with the gathering's, not after it (goal 6). The
  // sections below ask for the same paths and take these answers.
  const on = encodeURIComponent(`gathering:${id}`);
  readSoon(`/api/posts?on=${on}`);
  readSoon(`/api/notes?on=${on}`);
  readSoon('/api/books');
  if (roundsHere(config)) readSoon(`/api/club/round?gathering=${encodeURIComponent(id)}`);
  const { gathering: g } = await api('GET', `/api/gatherings/${encodeURIComponent(id)}`);
  // The meeting brief (room.js briefPage): one page to run the gathering from, on a phone or printed.
  if (new URLSearchParams(location.search).has('brief'))
    return (await import('./room.js')).briefPage(me, g, { render, whenRange });
  // The wrap-up (wrap.js): ratings, lines and quotes, live at the meeting, then published to the club.
  if (new URLSearchParams(location.search).has('wrap') && g.book)
    return (await import('./wrap.js')).wrapPage(me, g, { render, whenRange });
  // P1 #4 after it has met, held on a club's own address (cltbb.com) until Seph's yes (STUCK_ON_CLUB_SITES).
  // Club walk 11-24 (Juno): it has met once its start time has passed, so "What stuck with you" opens then, not at
  // the end. Times are instants, so the switch falls at the start in the gathering's own time zone.
  const met = g.status === 'held' || (g.status === 'set' && g.startsAt != null && g.startsAt <= Date.now());
  const stuck = met && (STUCK_ON_CLUB_SITES || !config.home);
  const tz = me.club.timezone;
  const organizer = me.member.role === 'organizer';
  const reload = () => navigate(`/gatherings/${g.id}`);
  const myAnswer = g.myRsvp;
  const upcoming = g.status === 'proposing' || g.status === 'set';
  const away = myAnswer === 'no' || myAnswer === 'maybe';
  // C7 (Juno's audit): stoareads.com's plain pages have one writing box before a gathering, not two.
  const oneBox = plain() && upcoming;
  // The page's parts read at once, not one after another (first-visit weight: four reads in a row were about 0.7 s
  // on a slow phone). Each depends only on the gathering.
  // Your own pick (B6): the picks members chose to show, so the host can go round the table. Only for this gathering's
  // round, and never on a club's own address unless rounds are on there (rounds.js roundsHere).
  const roundRead = roundsHere(config) && g.status !== 'cancelled' ? loadRound(g.id) : Promise.resolve(null);
  // In an own-pick round "What stuck" is the share-back, drawn only once it's held (afterSteps), so until then this
  // thread keeps its box: never a page with nowhere to write mid-meeting (Vera, #710).
  const quiet = stuck && (g.status === 'held' || !(await roundRead));
  const [total, talk, wall, pitches, round] = await Promise.all([
    // Plain pages say the same line as Home while the date is open: "Date not set yet. 3 of 12 have answered."
    plain() && memberCount && g.venn ? memberCount().then((n) => n || 0) : 0,
    threadSection(me, `gathering:${g.id}`, {
      title: 'About this gathering',
      // Once it has met, "What stuck with you" is the one box, on the wall (P1 #4): this thread keeps its posts but
      // loses its input (club walk 11-24, Juno). Before, it asks its own question, never "What stuck with you?".
      intro: quiet ? 'What the club said before you met.' : 'Plans, who’s bringing what, and anything else for the club.',
      say: met ? undefined : 'Anything to share before you meet?',
      write: !quiet,
      // C7 (Juno's audit): on stoareads.com one writing box before the gathering, which can pin a post for the group.
      pinNote: oneBox && !met,
      onPinned: reload,
    }),
    g.status === 'cancelled'
      ? null
      : roundRead.then((r) =>
          wallNotesSection(me, `gathering:${g.id}`, {
            away,
            upcoming,
            host: g.host?.id === me.member.id ? null : g.host?.name,
            // Once it has met: "What stuck with you", with the notes from before kept read-only (P1 #4).
            endedAt: stuck ? (g.startsAt ?? g.endsAt ?? 0) : null,
            // In an own-pick round the share-back is the one writing box once it has met (Juno, lifecycle #14).
            write: !r,
            // What's next marks "Say what stuck with you" done, so the page draws again after a share (lifecycle #8).
            onShared: reload,
            pinBelow: oneBox,
            intro: upcoming
              ? 'Can’t come, or want something raised? Pin a note. Notes from members who are away are marked, so the group hears them.'
              : 'What people wanted said, including those who couldn’t be there.',
          }),
        ),
    pitchesSection(me, g, { navigate, reload }),
    roundRead,
  ]);
  talk.id = 'talk';
  const shown = round ? picksRow(round.picks) : null;
  const sharing = shown
    ? h(
        'section',
        { class: 'round-sharing', 'aria-labelledby': 'sharing-h' },
        h('h2', { id: 'sharing-h' }, 'What we’re sharing'),
        shown,
      )
    : null;
  const status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const fail = (e) => {
    status.textContent = e.message;
    status.classList.add('error');
  };

  let whenBlock;
  if (g.status === 'proposing') {
    const best = g.venn?.bestTime;
    const embed = g.venn.embedUrl;
    // The poll itself, in the club's look, right on the page (Venn's white label, src/venn-brand.js).
    const frame = embed
      ? vennFrame(embed, g, async () => {
          // S3: this member answered (only that is kept), then the poll is read again.
          await api('POST', `/api/gatherings/${g.id}/answered`).catch(() => {});
          await api('POST', `/api/gatherings/${g.id}/sync`);
          const fresh = (await api('GET', `/api/gatherings/${g.id}`)).gathering;
          summary.replaceWith((summary = progress(fresh.venn, true, fresh.pollAnswers, fresh.pollRanked)));
          const nextRanked = rankedBox(fresh.pollRanked);
          if (rankedEl && nextRanked) rankedEl.replaceWith((rankedEl = nextRanked));
        })
      : null;
    let rankedEl = null;
    const progress = (venn, inStoa, answers, ranked) =>
      h(
        'div',
        { class: 'poll-progress' },
        h(
          'p',
          {},
          // S3: who in the club has answered, from Stoa's own record (never sent on a club's own address until Seph's yes).
          answers
            ? answeredLine(answeredCount({ matched: answers.matched, responses: answers.answered }), answers.members)
            : plain()
              ? noDateLine(venn.responses ?? 0, total)
              : venn.responses
                ? `${venn.responses} ${venn.responses === 1 ? 'person has' : 'people have'} answered${inStoa ? '' : ' on Venn'}.`
                : 'No answers yet.',
        ),
        answers && !audit3Held() && answers.matched != null
          ? (() => {
              const line = unmatchedLine((venn.responses ?? 0) - answers.matched);
              return line ? h('p', { class: 'muted poll-unmatched' }, line) : null;
            })()
          : null,
        answers?.mine
          ? h(
              'p',
              { class: 'muted' },
              venn.answersCloseAt && venn.answersCloseAt > Date.now()
                ? `You’ve answered. You can change your times until ${when(venn.answersCloseAt, tz)}.`
                : 'You’ve answered.',
            )
          : null,
        // A club's own address keeps "Best so far"; elsewhere the ranked list (S4) sits under the actions.
        venn.bestTime && !ranked
          ? h(
              'p',
              {},
              'Best so far: ',
              h('strong', {}, when(venn.bestTime.start, tz)),
              `, ${venn.bestTime.yes} yes${venn.bestTime.ifNeeded ? ` and ${venn.bestTime.ifNeeded} if needed` : ''}`,
            )
          : null,
        // S2: when answers close (never on a club's own address until Seph's yes: the server sends none there).
        // Once this member has answered, the line above already says when answers close.
        venn.answersCloseAt && !(answers?.mine && venn.answersCloseAt > Date.now())
          ? h(
              'p',
              { class: 'muted' },
              venn.answersCloseAt > Date.now()
                ? `Answers close ${when(venn.answersCloseAt, tz)}.`
                : `Answers closed ${when(venn.answersCloseAt, tz)}.${organizer ? ' Pick the date.' : ''}`,
            )
          : null,
      );
    // S4: the ranked times. The organizer sets any of them in place: the row opens to "Set {time}? This tells everyone."
    // Only one row is open at a time. ?pick=<start> (the deadline email's links) opens that row on load.
    let pickAsked = Number(new URLSearchParams(location.search).get('pick')) || null;
    const rankedTimes = (list) => {
      let open = null;
      const close = (row, refocus = true) => {
        row.classList.remove('open');
        row.querySelector('.ranked-confirm').hidden = true;
        const set = row.querySelector('.ranked-set');
        set.hidden = false;
        if (refocus) set.focus();
        if (open === row) open = null;
      };
      const rows = list.map((o) => {
        // S5: a poll by parts of the day names the part ("Tue, Nov 17, evening") and asks for the time in it.
        const part = g.venn.layout === 'parts' ? partOf(o, tz) : null;
        const label = part ? `${dayLabel(o.start, tz)}, ${PARTS[part].label}` : when(o.start, tz);
        const timeInput = part
          ? h('input', {
              type: 'time',
              class: 'ranked-time',
              value: usualStart(o, part, tz).slice(11),
              'aria-label': `Time on ${dayLabel(o.start, tz)}`,
              oninput: () => (question.textContent = ask()),
            })
          : null;
        const at = () =>
          timeInput?.value ? fromClubMinute(`${usualStart(o, part, tz).slice(0, 10)}T${timeInput.value}`, tz) : null;
        const ask = () => `Set ${part ? (at() ? when(at(), tz) : dayLabel(o.start, tz)) : label}? This tells everyone.`;
        const question = h('p', {}, ask());
        const confirmBox = organizer
          ? h(
              'div',
              { class: 'ranked-confirm', hidden: true },
              part
                ? h(
                    'div',
                    { class: 'ranked-when' },
                    h('label', { for: `t-${o.start}` }, `What time on ${dayLabel(o.start, tz)}?`),
                    Object.assign(timeInput, { id: `t-${o.start}` }),
                  )
                : null,
              question,
              h(
                'div',
                { class: 'actions' },
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'ranked-go',
                    onclick: async (e) => {
                      // Kept before the await: by the time finalize answers, e.currentTarget is null (Vera).
                      const button = e.currentTarget;
                      if (part && !at()) return fail(new Error('Pick a time'));
                      button.disabled = true;
                      try {
                        await api('POST', `/api/gatherings/${g.id}/finalize`, {
                          start: o.start,
                          ...(part ? { at: at() } : {}),
                        });
                        reload();
                      } catch (err) {
                        button.disabled = false;
                        fail(err);
                        button.focus();
                      }
                    },
                  },
                  'Set the date',
                ),
                h('button', { type: 'button', class: 'link-button tap', onclick: () => close(row) }, 'Not yet'),
              ),
            )
          : null;
        const row = h(
          'li',
          { class: 'ranked-row', 'data-start': String(o.start) },
          h(
            'div',
            { class: 'ranked-main' },
            h('strong', {}, label),
            h('span', { class: o.yes || o.ifNeeded ? 'ranked-count' : 'ranked-count muted' }, countLine(o)),
          ),
          organizer
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'secondary ranked-set',
                  'aria-label': `Set this date: ${label}`,
                  onclick: () => openRow(row),
                },
                'Set this date',
              )
            : null,
          confirmBox,
        );
        if (organizer)
          row.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && row.classList.contains('open')) {
              e.preventDefault();
              close(row);
            }
          });
        return row;
      });
      const openRow = (row, { scroll = false } = {}) => {
        if (open && open !== row) close(open, false);
        row.hidden = false;
        row.classList.add('open');
        row.querySelector('.ranked-set').hidden = true;
        row.querySelector('.ranked-confirm').hidden = false;
        open = row;
        if (scroll) row.scrollIntoView({ block: 'center' });
        (row.querySelector('.ranked-time') || row.querySelector('.ranked-go')).focus({ preventScroll: scroll });
      };
      const first = shownAtFirst(rows.length);
      rows.slice(first).forEach((r) => (r.hidden = true));
      const more =
        first < rows.length
          ? h(
              'button',
              {
                type: 'button',
                class: 'link-button tap ranked-more',
                onclick: (e) => {
                  rows.forEach((r) => (r.hidden = false));
                  e.currentTarget.remove();
                  rows[first].querySelector('.ranked-set')?.focus();
                },
              },
              `Show all ${rows.length} times`,
            )
          : null;
      const box = h('div', { class: 'ranked' }, h('ol', { class: 'ranked-list', 'aria-label': 'Times, best first' }, rows), more);
      // The deadline email's link: open that time's row, unless it has passed (then the list shows as usual).
      const asked = organizer && pickAsked ? rows.find((r) => r.dataset.start === String(pickAsked)) : null;
      pickAsked = null;
      if (asked) {
        if (asked.hidden) {
          rows.forEach((r) => (r.hidden = false));
          more?.remove();
        }
        requestAnimationFrame(() => box.isConnected && openRow(asked, { scroll: true }));
      }
      return box;
    };
    let summary = progress(g.venn, Boolean(embed), g.pollAnswers, g.pollRanked);
    // S4 (Juno): the member's action comes first, then "How it's going" with every time, best first.
    const rankedBox = (ranked) =>
      ranked?.length
        ? h(
            'div',
            { class: 'poll-ranked' },
            h('h3', { class: 'poll-ranked-h' }, 'How it’s going'),
            rankedTimes(ranked),
            clubZoneNote(tz, 'poll-zone-note'),
          )
        : null;
    rankedEl = rankedBox(g.pollRanked);
    whenBlock = [
      embed
        ? h(
            'section',
            { class: 'venn-poll', 'aria-labelledby': 'pick-dates' },
            h('h2', { id: 'pick-dates' }, 'Pick your dates'),
            frame,
          )
        : null,
      h(
        'section',
        { class: 'card' },
        h('h2', {}, embed && !g.pollRanked ? 'How it’s going' : 'Finding a date'),
        summary,
        h(
          'div',
          { class: 'actions' },
          embed ? null : h('a', { href: g.venn.pollUrl, class: 'button', rel: 'noopener' }, 'Pick your dates on Venn'),
          organizer && best && !g.pollRanked
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'secondary',
                  onclick: async () => {
                    if (!confirm(`Set the gathering for ${when(best.start, tz)}?`)) return;
                    try {
                      await api('POST', `/api/gatherings/${g.id}/finalize`, { start: best.start });
                      reload();
                    } catch (e) {
                      fail(e);
                    }
                  },
                },
                'Set this date',
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              class: 'link-button tap',
              onclick: async () => {
                await api('POST', `/api/gatherings/${g.id}/sync`);
                reload();
              },
            },
            'Refresh',
          ),
        ),
        rankedEl,
        // S3: for organizers, who still has to answer, laid out like "Not replied yet" in the RSVP list.
        organizer && g.pollAnswers?.waiting?.length
          ? h('div', { class: 'attendees' }, peopleList('Not answered yet', g.pollAnswers.waiting))
          : null,
        // With the ranked list (S4) this link lives in Manage, as "Open the poll on Venn".
        organizer && g.venn.organizerUrl && !g.pollRanked
          ? h(
              'p',
              // A gap under "Not answered yet" when that list is there (Juno, C's cltbb stills); today's cltbb unchanged.
              { class: g.pollAnswers?.waiting?.length ? 'muted small after-list' : 'muted small' },
              'You can also pick another time, or see everyone’s answers, from ',
              h('a', { href: g.venn.organizerUrl, rel: 'noopener' }, 'the poll’s organizer page'),
              '.',
            )
          : null,
      ),
    ];
  } else {
    whenBlock = [
      h(
        'section',
        { class: 'card', id: g.status === 'set' ? 'before' : null, 'aria-labelledby': 'when-h' },
        h(
          'h2',
          { id: 'when-h' },
          g.status === 'held'
            ? 'We met'
            : g.status === 'cancelled'
              ? 'Cancelled'
              : g.status === 'undated'
                ? 'No date found'
                : 'Before we meet',
        ),
        // S2 auto-pick: Stoa set this date from the poll, and the organizer can still change it (Manage).
        g.status === 'set' && g.autoSetAt ? h('p', { class: 'muted small' }, AUTO_SET_LINE) : null,
        g.status === 'set' ? beforeSteps(g, reload, round) : null,
        // S2: the poll closed without a date. Members see the line; the organizer can plan again from it.
        g.status === 'undated'
          ? [
              h('p', {}, `The poll for ${g.title} closed without a date.`),
              organizer
                ? h(
                    'div',
                    { class: 'actions' },
                    h('a', { href: `/gatherings/new?from=${g.id}`, 'data-link': true, class: 'button' }, 'Plan again'),
                  )
                : null,
            ]
          : attendeeList(g, organizer, reload),
      ),
      g.status === 'held' ? await afterSteps(me, g, organizer, { stuck, round }) : null,
    ];
  }

  const editArea = h('div', { class: 'edit-area' });
  const openEdit = async () => {
    if (editArea.firstChild) return editArea.querySelector('input, textarea')?.focus();
    const [{ members }, { books }] = await Promise.all([api('GET', '/api/club'), api('GET', '/api/books')]);
    editArea.append(editGatheringForm(g, members, books, tz, reload));
    editArea.querySelector('input, textarea')?.focus();
    editArea.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  // Organizer actions live in one "Manage" menu at the head of the page, so no row of buttons wraps.
  const manage = organizer
    ? h(
        'details',
        { class: 'review-menu manage-menu' },
        h('summary', {}, 'Manage'),
        h(
          'div',
          { class: 'review-menu-panel' },
          g.status !== 'cancelled'
            ? h(
                'button',
                { type: 'button', class: 'link-button', onclick: () => openEdit() },
                g.status === 'held' ? 'Write the recap' : 'Edit',
              )
            : null,
          g.status === 'set' || g.status === 'held'
            ? h('a', { href: `/gatherings/new?from=${g.id}`, 'data-link': true, class: 'link-button' }, 'Plan the next one')
            : null,
          // S4: for anything the ranked list can't do, the poll's own organizer page.
          g.status === 'proposing' && g.pollRanked && g.venn?.organizerUrl
            ? h(
                'a',
                { href: g.venn.organizerUrl, class: 'link-button', target: '_blank', rel: 'noopener' },
                'Open the poll on Venn',
              )
            : null,
          g.status === 'proposing' || g.status === 'set'
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'link-button danger-link',
                  onclick: async () => {
                    const told = g.status === 'set' ? ' Everyone who gets gathering emails hears about it.' : '';
                    const series =
                      g.repeat && g.startsAt
                        ? ' The series carries on with the next one. To end the series instead, edit this gathering and choose Doesn’t repeat.'
                        : '';
                    if (!confirm(`Cancel ${g.title}? It stays on the calendar, marked cancelled.${told}${series}`)) return;
                    try {
                      await api('POST', `/api/gatherings/${g.id}/cancel`);
                      reload();
                    } catch (e) {
                      fail(e);
                    }
                  },
                },
                'Cancel gathering',
              )
            : null,
          g.status === 'cancelled'
            ? [
                g.startsAt
                  ? h(
                      'button',
                      {
                        type: 'button',
                        class: 'link-button',
                        onclick: async () => {
                          try {
                            await api('POST', `/api/gatherings/${g.id}/restore`);
                            reload();
                          } catch (e) {
                            fail(e);
                          }
                        },
                      },
                      'It’s back on',
                    )
                  : null,
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'link-button danger-link',
                    onclick: async () => {
                      if (!confirm('Delete this gathering and its conversation for good?')) return;
                      await api('DELETE', `/api/gatherings/${g.id}`);
                      navigate('/gatherings');
                    },
                  },
                  'Delete for good',
                ),
              ]
            : null,
        ),
      )
    : null;
  manage?.addEventListener('click', (e) => {
    if (e.target.closest('.review-menu-panel a, .review-menu-panel button')) manage.open = false;
  });

  render(
    h(
      'section',
      { class: `narrow gathering${g.status === 'cancelled' ? ' is-cancelled' : ''}` },
      h(
        'div',
        { class: 'gathering-head' },
        dateStone(g.startsAt, tz, g.status === 'undated'),
        h(
          'div',
          {},
          h('h1', {}, g.title),
          g.place ? h('p', { class: 'lede' }, g.place) : null,
          g.startsAt && g.status !== 'proposing'
            ? h(
                'p',
                { class: 'gathering-when' },
                whenRange(g.startsAt, g.endsAt, tz, {
                  weekday: 'short',
                  month: 'short',
                  year: new Date(g.startsAt).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
                }),
              )
            : null,
        ),
        manage,
      ),
      g.book
        ? h(
            'a',
            {
              href: `/books/${g.book.id}`,
              'data-link': true,
              class: 'picked book-link',
              // With the title line left out, the link still says which book it opens.
              'aria-label': g.book.title === g.title ? `Reading ${g.book.title}` : null,
            },
            cover(g.book),
            h(
              'div',
              {},
              h('p', { class: 'muted' }, 'Reading'),
              // The h1 is the book's title when the gathering is named after it: once as a heading is enough (Juno,
              // lifecycle #6). F15 (club-e2e): the row still names the book in text, so it never rests on the cover;
              // held club addresses keep the row without it.
              g.book.title !== g.title
                ? h('h2', {}, g.book.title)
                : audit3Held()
                  ? null
                  : h('p', { class: 'picked-title' }, g.book.title),
              h('p', { class: 'muted' }, authorList(g.book.authors, ', ')),
            ),
          )
        : g.clubReading && plain()
          ? // C7 (Juno's audit): no book of its own, so the club's current read, said as that.
            h(
              'a',
              { href: `/books/${g.clubReading.id}`, 'data-link': true, class: 'picked book-link' },
              cover(g.clubReading),
              h(
                'div',
                {},
                h('p', { class: 'muted' }, 'The club is reading'),
                h('p', { class: 'picked-title' }, g.clubReading.title),
                h('p', { class: 'muted' }, authorList(g.clubReading.authors, ', ')),
              ),
            )
          : null,
      sharing,
      round ? whatWeRead(round, { onShared: reload }) : null,
      whenBlock,
      // The meeting brief, for whoever runs it: organizers and the host, while it's coming up or under way.
      (organizer || g.host?.id === me.member.id) && g.status !== 'cancelled' && g.status !== 'held'
        ? h(
            'p',
            { class: 'brief-link' },
            h('a', { href: `/gatherings/${g.id}?brief`, 'data-link': true }, 'Meeting brief'),
            h('span', { class: 'muted small' }, ': questions, where everyone is and the reveal, on one page to print'),
          )
        : null,
      // The wrap-up: whoever runs the gathering opens it from its start; every member once it's published.
      g.book &&
        g.status !== 'cancelled' &&
        (g.wrapPublishedAt || ((organizer || g.host?.id === me.member.id) && g.startsAt && g.startsAt <= Date.now() + 3600e3))
        ? h(
            'section',
            { class: 'wrap-link', 'aria-labelledby': 'wrap-link-h' },
            h('h2', { id: 'wrap-link-h' }, 'The wrap-up'),
            h(
              'p',
              { class: 'muted' },
              g.wrapPublishedAt
                ? 'How we rated it, what we said and the lines we loved.'
                : 'Show the club’s ratings, lines and quotes live at the meeting, then publish it.',
            ),
            h(
              'p',
              {},
              h(
                'a',
                { href: `/gatherings/${g.id}?wrap`, 'data-link': true },
                g.wrapPublishedAt ? 'Read the wrap-up' : 'Open the wrap-up',
              ),
            ),
          )
        : null,
      g.questions.length
        ? h(
            'section',
            { id: 'questions', 'aria-labelledby': 'questions-title' },
            h('h2', { id: 'questions-title', tabindex: '-1' }, 'Questions to think about'),
            h('p', { class: 'muted' }, 'Saved by your organizer.'),
            h(
              'ol',
              { class: 'questions' },
              g.questions.map((q) => h('li', {}, q)),
            ),
          )
        : null,
      stoaQuestions(g, organizer, reload),
      h(
        'dl',
        { class: 'facts' },
        g.repeat && g.startsAt ? [h('dt', {}, 'Repeats'), h('dd', {}, repeatText(g, tz))] : null,
        g.videoUrl ? [h('dt', {}, 'Online'), h('dd', {}, h('a', { href: g.videoUrl, rel: 'noopener' }, 'Join the call'))] : null,
        g.host ? [h('dt', {}, 'Host'), h('dd', {}, g.host.name)] : null,
        // The notes sit in Before we meet's reading step when there is one, so they aren't said twice.
        g.notes && !(g.status === 'set' && g.book) ? [h('dt', {}, 'Notes'), h('dd', {}, g.notes)] : null,
      ),
      organizer && g.book && config.questions && g.status !== 'cancelled' ? questionDrafter(g, reload) : null,
      g.recap ? h('section', { class: 'recap' }, h('h2', {}, 'What we talked about'), h('p', { class: 'prose' }, g.recap)) : null,
      pitches,
      wall,
      organizer ? editArea : null,
      status,
      talk,
    ),
  );
  if (focusAfterLoad) {
    document.getElementById(focusAfterLoad)?.focus();
    focusAfterLoad = null;
  }
}

const REPEATS = [
  ['', 'Doesn’t repeat'],
  ['weekly', 'Every week'],
  ['biweekly', 'Every two weeks'],
  ['monthly', 'Monthly, same weekday'],
  ['quarterly', 'Every three months, same weekday'],
];

/** The Repeats field, for a gathering with a date. */
export function repeatField(value = '') {
  return field(
    'Repeats',
    h(
      'select',
      { name: 'repeat' },
      REPEATS.map(([v, label]) => h('option', { value: v, selected: v === (value || '').replace(/_last$/, '') }, label)),
    ),
    'After each one, Stoa sets up the next at the same time.',
  );
}

/** "Every week", "Every month, on the second Tuesday" or "Every three months, on the last Thursday". */
export function repeatText(g, timeZone) {
  if (!g.repeat) return null;
  if (g.repeat === 'weekly') return 'Every week';
  if (g.repeat === 'biweekly') return 'Every two weeks';
  const day = Number(new Date(g.startsAt).toLocaleString('en-US', { timeZone, day: 'numeric' }));
  const weekday = new Date(g.startsAt).toLocaleString('en-US', { timeZone, weekday: 'long' });
  const nth = g.repeat.endsWith('_last') ? 5 : Math.ceil(day / 7);
  const every = g.repeat.startsWith('quarterly') ? 'Every three months' : 'Every month';
  return `${every}, on the ${['first', 'second', 'third', 'fourth', 'last'][nth - 1]} ${weekday}`;
}

/** Where focus goes once the gathering page has drawn again after a change (one-shot). */
let focusAfterLoad = null;

/**
 * Stoa's questions for a picked book (SP-02): the three on its stoareads.com page, written by hand
 * and reviewed, so a club reading one of Stoa's picks has questions without anyone drafting them.
 * Labelled as Stoa's, never as the club's. Members see them while the gathering has none of its own;
 * organizers can add them to the gathering, where they're edited like any other question. No AI call.
 */
function stoaQuestions(g, organizer, reload) {
  const qs = g.book?.stoaQuestions || [];
  if (!qs.length || g.status === 'cancelled') return null;
  const missing = qs.filter((q) => !g.questions.includes(q));
  // Already on the gathering, or the club has its own and this member can't add them: nothing to show.
  if (!missing.length || (g.questions.length && !organizer)) return null;
  const status = h('p', { class: 'form-status error', role: 'status' });
  return h(
    'section',
    { class: 'stoa-questions', id: 'stoa-questions', 'aria-labelledby': 'stoa-questions-title' },
    h('h2', { id: 'stoa-questions-title' }, STOA_QUESTIONS_TITLE),
    // Body size, not small: this is the line that tells someone mid-book they're still welcome.
    h('p', { class: 'muted' }, STOA_QUESTIONS_SOURCE),
    h(
      'ol',
      { class: 'questions' },
      qs.map((q) => h('li', {}, q)),
    ),
    // F10 (club-e2e): once the gathering is over there is nothing to add them to; held club addresses keep the button.
    organizer && (audit3Held() || !(g.status === 'held' || (g.endsAt && g.endsAt <= Date.now())))
      ? h(
          'p',
          { class: 'actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'secondary',
              onclick: async (e) => {
                const button = e.currentTarget;
                button.disabled = true;
                try {
                  await api('PATCH', `/api/gatherings/${g.id}`, { questions: [...g.questions, ...missing] });
                  // They now show under "Questions to think about", editable under Edit gathering. Focus
                  // goes there after the reload, so a screen reader hears where they went.
                  focusAfterLoad = 'questions-title';
                  reload();
                } catch (err) {
                  button.disabled = false;
                  status.textContent = err.message || 'Couldn’t add them. Try again.';
                }
              },
            },
            g.questions.length ? 'Add them to this gathering' : 'Use these for this gathering',
          ),
        )
      : null,
    status,
  );
}

/**
 * Organizers: "Draft discussion questions" for the gathering's book (src/questions.js). The draft
 * stays on this page until the organizer edits it and adds it to the gathering or posts it in talk.
 */
// A question's box grows to fit its words, so the whole question shows without scrolling inside it.
const fit = (el) => {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`;
};

function questionDrafter(g, reload) {
  const box = h('section', { class: 'drafter', 'aria-labelledby': 'drafter-title' });
  let drafts = [];
  let lastNote = '';
  const list = h('ol', { class: 'drafter-list' });
  const results = h('div', { class: 'drafter-results', 'aria-live': 'polite' });

  const move = (i, by) => {
    const j = i + by;
    if (j < 0 || j >= drafts.length) return;
    [drafts[i], drafts[j]] = [drafts[j], drafts[i]];
    drawList(j, by < 0 ? 'up' : 'down');
  };
  const drawList = (focusAt, which) => {
    list.replaceChildren(
      ...drafts.map((q, i) =>
        h(
          'li',
          {},
          h(
            'textarea',
            {
              rows: 2,
              maxlength: 300,
              'aria-label': `Question ${i + 1}`,
              oninput: (e) => {
                drafts[i] = e.target.value;
                fit(e.target);
              },
            },
            q,
          ),
          h(
            'div',
            { class: 'drafter-tools' },
            h(
              'button',
              {
                type: 'button',
                class: 'icon-button',
                'data-move': 'up',
                'aria-label': `Move question ${i + 1} up`,
                disabled: i === 0,
                onclick: () => move(i, -1),
              },
              '↑',
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'icon-button',
                'data-move': 'down',
                'aria-label': `Move question ${i + 1} down`,
                disabled: i === drafts.length - 1,
                onclick: () => move(i, 1),
              },
              '↓',
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'icon-button',
                'aria-label': `Remove question ${i + 1}`,
                onclick: () => {
                  drafts.splice(i, 1);
                  drafts.length
                    ? drawList()
                    : results.replaceChildren(h('p', { class: 'muted' }, 'All removed. Draft again for new ones.'));
                },
              },
              '✕',
            ),
          ),
        ),
      ),
    );
    requestAnimationFrame(() => list.querySelectorAll('textarea').forEach(fit));
    if (focusAt !== undefined) list.children[focusAt]?.querySelector(`[data-move=${which}]:not([disabled])`)?.focus();
  };

  const kept = () => drafts.map((q) => q.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const act = (label, cls, run) =>
    h(
      'button',
      {
        type: 'button',
        class: cls,
        onclick: async (e) => {
          const qs = kept();
          if (!qs.length) return;
          e.target.disabled = true;
          status.textContent = '';
          status.classList.remove('error');
          try {
            await run(qs);
            reload();
          } catch (err) {
            status.textContent = err.message;
            status.classList.add('error');
            e.target.disabled = false;
          }
        },
      },
      label,
    );

  const draft = async (note, again, button) => {
    button.disabled = true;
    results.replaceChildren(h('p', { class: 'muted drafter-wait' }, 'Drafting… this takes a few seconds.'));
    try {
      const answer = await api('POST', `/api/gatherings/${g.id}/questions/draft`, { note, again });
      drafts = answer.questions;
      lastNote = note;
      drawList();
      results.replaceChildren(
        ...(answer.note ? [h('p', { class: 'drafter-note' }, answer.note)] : []),
        list,
        h(
          'div',
          { class: 'actions drafter-actions' },
          act('Add to the gathering', '', (qs) =>
            api('PATCH', `/api/gatherings/${g.id}`, { questions: [...g.questions, ...qs] }),
          ),
          act('Post in About this gathering', 'secondary', (qs) =>
            api('POST', '/api/posts', {
              on: `gathering:${g.id}`,
              body: `Questions for ${g.book.title}:\n\n${qs.map((q, i) => `${i + 1}. ${q}`).join('\n')}\n\nDrafted with Claude from the book’s title and author, then picked by the organizer.`,
            }),
          ),
          h('button', { type: 'button', class: 'link-button', onclick: (e) => draft(lastNote, true, e.target) }, 'Draft again'),
        ),
        status,
      );
    } catch (err) {
      results.replaceChildren(h('p', { class: 'form-status error' }, err.message));
    } finally {
      button.disabled = false;
    }
  };

  const start = form(
    { class: 'drafter-form' },
    [
      field(
        'Anything Claude should know?',
        h('input', { name: 'note', maxlength: 200, autocomplete: 'off', placeholder: 'We’re at chapter 8. Keep it light.' }),
        'Optional. Say how far the club has read. Until you say everyone’s finished, the ending stays out.',
      ),
      h('button', { type: 'submit', class: 'secondary' }, 'Draft questions'),
      h(
        'p',
        { class: 'drafter-fine muted' },
        'Sent to Claude with the book’s title and author to draft questions. Don’t include personal details. Nothing is shared until you post it.',
      ),
    ],
    async ({ note }) => draft(String(note || '').trim(), false, start.querySelector('button[type=submit]')),
  );

  box.append(
    h(
      'details',
      { class: 'disclosure drafter-fold' },
      h('summary', { id: 'drafter-title' }, 'Draft discussion questions'),
      start,
      results,
    ),
  );
  return box;
}

/**
 * "Times are in New York time, the club's time zone." Only for someone whose device is on another
 * clock (I-01): in the club's own zone the times need no explaining.
 */
function clubZoneNote(tz, id) {
  const line = clubZoneLine(tz);
  return line ? h('p', { class: 'hint club-zone', id }, line) : null;
}

/**
 * S7: a date poll's times, which can change until someone other than the organizer answers. Exact times are typed; a
 * poll by parts of the day keeps its part and takes days. `options()` is null when nothing changed.
 */
/** "Tue" for a date field's "2026-11-17"; empty while the field is. */
export const shortWeekday = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value || '')
    ? new Date(`${value}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
    : '';

/** "Thursday 19 November" for a date field's "2026-11-19". */
export const longDay = (value) =>
  new Date(`${value}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

function timesEditor(g, tz) {
  const was = g.venn.options || [];
  const part = g.venn.layout === 'parts' && was.length ? partOf(was[0], tz) : null;
  const label = () => h('p', { class: 'label' }, part ? `${PARTS[part].plural} in the poll` : 'Times in the poll');
  // Juno (#499): once someone has answered, the label stays and the reason sits under it in soft ink.
  if (!g.venn.canChangeTimes)
    return {
      el: h(
        'div',
        { class: 'change-times' },
        label(),
        h('p', { class: 'hint' }, 'People have answered, so the times can’t change. Cancel and plan again if you need to.'),
      ),
      options: () => null,
    };
  const length = was.length ? was[0].end - was[0].start : 120 * 60_000;
  const list = h('ol', { class: 'times' });
  const add = (value) => {
    const input = h('input', {
      type: part ? 'date' : 'datetime-local',
      name: 'pollTime',
      value,
      required: true,
      'aria-label': part ? 'A day that could work' : 'A time that could work',
    });
    const remove = h(
      'button',
      { type: 'button', class: 'icon', 'aria-label': part ? 'Remove this day' : 'Remove this time', onclick: () => li.remove() },
      h('span', { class: 'remove-x', 'aria-hidden': 'true' }, '×'),
      h('span', { class: 'remove-word', 'aria-hidden': 'true' }, 'Remove'),
    );
    // Juno (P3): a parts poll's days show their weekday, soft, between the date and its remove button.
    const day = part ? h('span', { class: 'times-day', 'aria-hidden': 'true' }) : null;
    if (day) {
      // The weekday is aria-hidden, so the remove button names the whole date: "Remove Thursday 19 November".
      const show = () => {
        day.textContent = shortWeekday(input.value);
        remove.setAttribute('aria-label', input.value ? `Remove ${longDay(input.value)}` : 'Remove this day');
      };
      input.addEventListener('input', show);
      show();
    }
    const li = h('li', { class: day ? 'has-day' : null }, input, day, remove);
    list.append(li);
  };
  for (const o of was) add(part ? clubMinute(o.start, tz).slice(0, 10) : clubMinute(o.start, tz));
  const el = h(
    'div',
    { class: 'change-times' },
    label(),
    h('p', { class: 'hint' }, 'You can change these until someone else answers.'),
    list,
    h(
      'button',
      { type: 'button', class: 'link-button tap', onclick: () => add('') },
      part ? '+ Add another day' : '+ Add another time',
    ),
  );
  return {
    el,
    options: () => {
      const values = [...list.querySelectorAll('input')].map((i) => i.value).filter(Boolean);
      if (!values.length) throw new Error(part ? 'Keep at least one day' : 'Keep at least one time');
      const next = part
        ? partOptions(values, part, tz)
        : [...new Set(values.map((v) => fromClubMinute(v, tz)))]
            .sort((a, b) => a - b)
            .map((start) => ({ start, end: start + length }));
      const same = next.length === was.length && next.every((o, i) => o.start === was[i].start && o.end === was[i].end);
      return same ? null : next;
    },
  };
}

/** Organizers: change a gathering's details, its date once it has one, and write the recap after. */
function editGatheringForm(g, members, books, tz, done) {
  const dated = g.status === 'set' || g.status === 'held';
  const changeTimes = g.status === 'proposing' && g.venn && !pollExtrasHeld() ? timesEditor(g, tz) : null;
  const minutes = g.startsAt && g.endsAt ? Math.round((g.endsAt - g.startsAt) / 60_000) : 120;
  return form(
    { class: 'card edit-gathering' },
    [
      h('h2', {}, g.status === 'held' ? 'The recap' : 'Edit the gathering'),
      g.status === 'held'
        ? field(
            'What we talked about',
            h('textarea', { name: 'recap', rows: 6, maxlength: 5000 }, g.recap || ''),
            'A few lines for the club’s record: the best argument, a quote, who changed their mind.',
          )
        : null,
      field('Title', h('input', { name: 'title', value: g.title, maxlength: 120, required: true })),
      field(
        'Book',
        h(
          'select',
          { name: 'bookId' },
          h('option', { value: '' }, noBookLabel()),
          books
            .filter((b) => b.status !== 'read' || b.id === g.book?.id)
            .map((b) => h('option', { value: b.id, selected: b.id === g.book?.id }, b.title)),
        ),
      ),
      dated && g.status !== 'held'
        ? h(
            'div',
            { class: 'row' },
            field(
              'Starts',
              h('input', { type: 'datetime-local', name: 'startsAt', value: clubMinute(g.startsAt, tz), required: true }),
              clubZoneNote(tz)?.textContent,
            ),
            field(
              'Length',
              h(
                'select',
                { name: 'minutes' },
                [60, 90, 120, 150, 180, 240].map((n) =>
                  h(
                    'option',
                    { value: n, selected: n === minutes },
                    n % 60 ? `${Math.floor(n / 60)}h ${n % 60}m` : `${n / 60} hours`.replace(/^1 hours/, '1 hour'),
                  ),
                ),
              ),
            ),
          )
        : null,
      dated && g.status !== 'held' ? repeatField(g.repeat) : null,
      changeTimes?.el ?? null,
      field('Place', h('input', { name: 'place', value: g.place || '', maxlength: 200 })),
      field('Video link', h('input', { name: 'videoUrl', type: 'url', value: g.videoUrl || '', placeholder: 'https://' })),
      field(
        'Host',
        h(
          'select',
          { name: 'hostMemberId' },
          h('option', { value: '' }, 'No host'),
          members.map((m) => h('option', { value: m.id, selected: g.host?.id === m.id }, m.name)),
        ),
      ),
      field('Notes', h('textarea', { name: 'notes', rows: 3, maxlength: 2000 }, g.notes || '')),
      field('Questions to think about', h('textarea', { name: 'questions', rows: 4 }, g.questions.join('\n')), 'One per line.'),
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'submit' }, 'Save'),
        h('button', { type: 'button', class: 'link-button', onclick: (e) => e.target.closest('form').remove() }, 'Never mind'),
      ),
    ],
    async (data) => {
      const body = {
        title: data.title,
        place: data.place,
        videoUrl: data.videoUrl,
        hostMemberId: data.hostMemberId || null,
        bookId: data.bookId || null,
        notes: data.notes,
        questions: String(data.questions || '')
          .split('\n')
          .map((q) => q.trim())
          .filter(Boolean),
      };
      if ('recap' in data) body.recap = data.recap;
      if ('repeat' in data) body.repeat = data.repeat || null;
      if (data.startsAt) {
        const start = fromClubMinute(data.startsAt, tz);
        const moved = start !== g.startsAt || Number(data.minutes) !== minutes;
        if (moved) {
          body.startsAt = start;
          body.endsAt = start + Number(data.minutes) * 60_000;
        }
      }
      const options = changeTimes?.options();
      if (options) body.options = options;
      await api('PATCH', `/api/gatherings/${g.id}`, body);
      done();
    },
  );
}
