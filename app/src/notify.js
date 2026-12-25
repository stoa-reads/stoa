// Email updates for the club, sent by a timer: every 15 minutes on Cloudflare (a cron trigger in
// wrangler.toml) and on the Node server. Each email goes out once, recorded in notifications_sent.
//   - a gathering's date is set          "Saturday, March 14 at 7 PM: Meditations"   (gatherings)
//   - two weeks before, if the date was set earlier than that      "In two weeks: …" (gatherings)
//   - a week before, if the date was set earlier than that              "Next week: …" (gatherings)
//     (these and "Tomorrow" skip members who answered Can't go, and ask anyone who hasn't answered to say)
//   - three days before, to members who haven't RSVP'd       "Are you coming to …?" (rsvp)
//   - two days before, to members coming who haven't rated the book  "Rate it before we meet: …" (ratings)
//   - the day before a gathering         "Tomorrow: Meditations"                   (gatherings)
//     (with a line to rate the book for anyone coming who hasn't yet)
//   - an organizer posts an announcement                                        (announcements)
//   - a vote opens                                                                      (votes)
//   - a date poll opens, to everyone but who planned it  "Pick your dates: …"                    (gatherings)
//   - 2 days before answers close (1 for a short poll), to who hasn't answered  "Still to answer: …" (gatherings)
//   - to organizers, a date poll's answers have closed  "Pick the date: …"                         (gatherings)
//   - to organizers, a date poll ended without a date   "No date found: …"                        (gatherings)
// Members with no email address, who switched email updates off, or who switched off that kind of
// email (prefs.js) get none. Every email ends with a one-tap unsubscribe link for its kind.
// Links point at stoareads.com (SITE_URL) in the house layout (mail.js, SPEC-CLUB-EMAILS): HTML with a plain-text twin,
// "{Club} via StoaReads" as the sender, first names, and a calendar file for a gathering. A club with its own address
// (cltbb.com) gets the same: Stoa's look and stoareads.com links (the owner, Dec 25).
// Members who turned on phone notifications (push.js) also get each one on their devices, under the same per-kind
// switches but not the email master switch: built from the email (pushMessage), or from an item's own push(m).
// Members whose number replied YES (sms.js) get the same message as a text too.
// Not yet for a club with its own address: nothing there offers the switch.

import { emailEnabled, sendEmail } from './email.js';
import { sweep } from './limits.js';
import { EMAIL_KINDS, emailPrefs, unsubscribeToken, wantsEmail } from './prefs.js';
import { devicesFor, pushEnabled, pushToDevices } from './push.js';
import { numbersFor, sendSms, smsEnabled, smsText } from './sms.js';
import { clubSiteUrl } from './club-sites.js';
import { pendingMemberSql } from './pending.js';
import { QUESTIONS } from './books-data.js';
import { AUTO_PICK, AUTO_SET_LINE, DEADLINE_ON_CLUB_SITES, futureRanked, pickBy, tiedAtTop } from './poll-deadline.js';
import {
  CLUB_SITE_EMAILS,
  clubFrom,
  clubLink,
  dayShort,
  firstWords,
  fromAddress,
  fromHeader,
  gatheringIcs,
  greeting,
  icsAttachment,
  renderEmail,
  siteBase,
  subjectLine,
  whenLong,
  whenShort,
} from './mail.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const RECENT = 2 * DAY; // announcements and votes older than this are not news any more

export function formatWhen(ms, timeZone) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  })
    .format(ms)
    .replace(':00', '');
}

/** Records the key, or returns false when it was already recorded (sent before, or by a parallel run). */
async function claim(db, key, now) {
  try {
    await db.run('INSERT INTO notifications_sent (key, sent_at) VALUES (?, ?)', [key, now]);
    return true;
  } catch (e) {
    if (/UNIQUE|constraint/i.test(String(e?.message))) return false;
    throw e;
  }
}

/** The end of every club email: why it came, and how to get fewer. */
async function footer(db, club, m, kind, appUrl) {
  if (!appUrl) return `\n\n— ${club.name} on Stoa\nTo get fewer emails, open Settings in the app.`;
  const token = await unsubscribeToken(db, m);
  const stop = `${appUrl}/unsubscribe/${token}?kind=${kind}`;
  return {
    text: `\n\n— ${club.name} on Stoa\nStop emails like this (${EMAIL_KINDS[kind].toLowerCase()}): ${stop}\nChoose which emails you get: ${appUrl}/settings`,
    // One-click unsubscribe for mail apps (RFC 8058): they POST to the API address.
    headers: {
      'List-Unsubscribe': `<${appUrl}/api/unsubscribe/${token}?kind=${kind}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

/** What Settings calls each kind, for "Stop {kind} emails" (Juno §7). */
const KIND_WORD = {
  gatherings: 'gathering',
  rsvp: 'RSVP reminder',
  ratings: 'rating reminder',
  announcements: 'announcement',
  votes: 'vote',
};

/**
 * The house footer and one-click headers. The unsubscribe page takes its token after "#" (Forge): a fragment never
 * goes out in a Referer or an analytics beacon. Mail apps POST to the API address, which is never redirected.
 */
async function lookFooter(db, env, club, m, kind) {
  // Settings and unsubscribe on stoareads.com for every club, a club with its own address too (the owner, Dec 25).
  const site = siteBase(env).replace(/\/+$/, '');
  const token = await unsubscribeToken(db, m);
  return {
    footer: [
      `You get this because you’re in ${club.name}.`,
      { text: `Stop ${KIND_WORD[kind]} emails`, href: `${site}/unsubscribe#${token}&kind=${kind}` },
      { text: 'Choose your emails', href: `${site}/settings` },
    ],
    headers: {
      'List-Unsubscribe': `<${site}/api/unsubscribe/${token}?kind=${kind}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

/**
 * Works out what's due and sends it. Returns the emails it sent, for tests and logs.
 * @returns {Promise<{ key: string, to: string, subject: string }[]>}
 */
export async function runNotifications(db, { env = {}, now = Date.now(), fetchImpl = fetch } = {}) {
  // The same timer clears out expired sessions, sign-in links and old rate-limit counts.
  // A failed sweep or one club's error is logged and skipped, so it never holds up everyone else's emails.
  await sweep(db, now).catch((e) => console.error('Could not clear out old rows:', e?.message || e));
  // When the timer last ran, for /api/health: a monitor can tell a stuck timer from a quiet one.
  await db
    .run("INSERT OR REPLACE INTO stoa_meta (key, value) VALUES ('cron:last', ?)", [String(now)])
    .catch((e) => console.error('Could not note the timer run:', e?.message || e));
  if (!emailEnabled(env) && !pushEnabled(env) && !smsEnabled(env)) return [];
  const sent = [];
  // Each club on its own: a hosted Stoa has many.
  for (const club of await clubsWithNews(db, now)) {
    try {
      sent.push(...(await notifyClub(db, club, { env, now, fetchImpl })));
    } catch (e) {
      console.error(`Could not work out emails for club ${club.id}:`, e?.message || e);
    }
  }
  return sent;
}

/**
 * The clubs that may have an email due: the only ones worth looking at closely. Each club costs
 * several queries, and a Worker gets about a thousand per run, so checking every quiet club would
 * one day leave the newest clubs (last in line) with no reminders at all. This is a superset of
 * what notifyClub can send: a cancellation in the last two days, a set gathering within two weeks or
 * not yet announced, an announcement, a vote opened or ratings revealed in the last two days. If it fails, every club
 * is checked, as before.
 */
export async function clubsWithNews(db, now) {
  try {
    return await db.all(
      `SELECT c.* FROM clubs c WHERE
         EXISTS (SELECT 1 FROM gatherings g WHERE g.club_id = c.id AND g.starts_at > ? AND (
           (g.status = 'cancelled' AND g.cancelled_at > ?) OR
           (g.status = 'set' AND (g.starts_at <= ? OR NOT EXISTS (
             SELECT 1 FROM notifications_sent n WHERE n.key = 'set:' || g.id || ':' || g.starts_at)))))
         OR EXISTS (SELECT 1 FROM posts p WHERE p.club_id = c.id AND p.kind = 'announcement' AND p.created_at > ?)
         OR EXISTS (SELECT 1 FROM votes v WHERE v.club_id = c.id AND v.status = 'open' AND v.created_at > ?)
         OR EXISTS (SELECT 1 FROM gatherings g JOIN venn_polls vp ON vp.gathering_id = g.id WHERE g.club_id = c.id
           AND g.status = 'proposing' AND vp.deadline <= ? AND vp.deadline > ?)
         OR EXISTS (SELECT 1 FROM gatherings g WHERE g.club_id = c.id AND g.status = 'undated' AND g.undated_at > ?)
         OR EXISTS (SELECT 1 FROM gatherings g JOIN venn_polls vp ON vp.gathering_id = g.id WHERE g.club_id = c.id
           AND g.status = 'proposing' AND (g.created_at > ? OR (vp.deadline > ? AND vp.deadline <= ?)))
         OR EXISTS (SELECT 1 FROM books b WHERE b.club_id = c.id AND b.ratings_revealed_at > ?)
       ORDER BY c.created_at`,
      [
        now,
        now - 2 * DAY,
        now + 14 * DAY,
        now - RECENT,
        now - RECENT,
        now,
        now - RECENT,
        now - RECENT,
        now - RECENT,
        now,
        now + 2 * DAY,
        now - RECENT,
      ],
    );
  } catch (e) {
    console.error('Could not narrow the clubs to check, so checking them all:', e?.message || e);
    return db.all('SELECT * FROM clubs ORDER BY created_at');
  }
}

const NOTES_IN_EMAIL = 600;

/** Up to `max` characters, cut at the end of a sentence where there is one, else at a word with a full stop. */
function cutAtSentence(text, max) {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.\n'), head.lastIndexOf('? '), head.lastIndexOf('! '));
  if (end > max / 2) return head.slice(0, end + 1);
  const at = head.lastIndexOf(' ');
  return `${(at > 0 ? head.slice(0, at) : head).replace(/[\s,;:.!?–—-]+$/u, '')}.`;
}

/** An author's name as shown in a subject or headline: their first name (SPEC §3), or the whole name if it is one word. */
const cleanName = (name) => String(name).trim().split(/\s+/)[0];

/**
 * What the week-before and day-before reminders say to get ready (W2-1): the organizer's notes,
 * how many questions there are to think about, and that it's fine to come without finishing,
 * the same as the gathering's "Before we meet" steps (gatherings.js) and the /guide.
 */
export function getReady(g) {
  const own = g.questions ? JSON.parse(g.questions) : [];
  const count = own.length || (typeof g.book_pick_id === 'string' ? (QUESTIONS[g.book_pick_id]?.length ?? 0) : 0);
  const notes = (g.notes || '').trim();
  const lines = [];
  if (notes) {
    const short = notes.length > NOTES_IN_EMAIL ? `${notes.slice(0, NOTES_IN_EMAIL).trimEnd()}…` : notes;
    lines.push(`From the organizer:\n${short}`);
  }
  if (count) lines.push(`${count} ${count === 1 ? 'question' : 'questions'} to think about, on the gathering's page.`);
  return {
    text: lines.length ? `\n\n${lines.join('\n\n')}` : '',
    comeAnyway: g.book_title ? " Come even if you haven't finished." : '',
  };
}

async function notifyClub(db, club, { env, now, fetchImpl }) {
  // A club with its own address (club-sites.js) gets links to it, and today's plain emails while they are held.
  const own = clubSiteUrl(env, club.id);
  const look = !(own && !CLUB_SITE_EMAILS) && Boolean(siteBase(env));
  const appUrl = (env.APP_URL || '').replace(/\/+$/, '');
  const from = look ? fromHeader(env, clubFrom(club)) : undefined;
  // A club with its own address gets Stoa's look like every club, since its emails link to stoareads.com (the owner, Dec 25).
  // Every club's emails link to stoareads.com, a club with its own address too (the owner, Dec 25: "to stoa main").
  const itemLink = (inner = '') => clubLink(env, club.id, inner);
  const gatheringUrl = (g, hash = '') => `${itemLink(`/gatherings/${g.id}`)}${hash}`;
  const icsFor = (g, m, method, sequence) =>
    icsAttachment(
      gatheringIcs({ g, club, method, sequence, to: m.email, from: fromAddress(env), url: gatheringUrl(g), now }),
      method,
    );
  const setKeys = async (g) =>
    (
      await db.all("SELECT key FROM notifications_sent WHERE key LIKE ? ESCAPE '\\'", [
        `set:${g.id.replace(/[%_\\]/g, '\\$&')}:%`,
      ])
    ).length;
  const link = (path) => (appUrl ? `\n\n${appUrl}${path}` : '');
  // Only addresses their owner has shown they hold: confirmed by a link (email_unconfirmed), and not
  // someone an organizer typed in who has never signed in (invited_at, cleared by createSession).
  // Otherwise a throwaway organizer could turn a club into a mailer to strangers.
  const members = await db.all(
    "SELECT id, name, email, role, email_updates, email_prefs, unsubscribe_token, reader_id FROM members WHERE club_id = ? AND email IS NOT NULL AND email != '' AND email_unconfirmed IS NULL AND invited_at IS NULL AND (reader_id IS NULL OR reader_id NOT IN (SELECT reader_id FROM account_deletions))",
    [club.id],
  );
  const due = [];

  // A cancelled gathering that people had been told about: one short note, soon after.
  const cancelled = await db.all(
    "SELECT * FROM gatherings WHERE club_id = ? AND status = 'cancelled' AND starts_at > ? AND cancelled_at > ?",
    [club.id, now, now - 2 * DAY],
  );
  for (const g of cancelled) {
    const announced = await db.first('SELECT 1 FROM notifications_sent WHERE key = ?', [`set:${g.id}:${g.starts_at}`]);
    if (!announced) continue;
    if (look) {
      const sequence = await setKeys(g);
      due.push({
        key: `cancel:${g.id}:${g.starts_at}`,
        kind: 'gatherings',
        subject: subjectLine('Cancelled', g.title, dayShort(g.starts_at, club.timezone)),
        mail: (m) => ({
          headline: 'Cancelled',
          hi: greeting(m.name),
          blocks: [
            {
              p: `${g.title}, on ${dayShort(g.starts_at, club.timezone)}, is off. The organizers will share a new date when there is one.`,
            },
          ],
          button: { label: 'See the club', href: itemLink() },
          attachments: [icsFor(g, m, 'CANCEL', sequence)],
        }),
      });
      continue;
    }
    due.push({
      key: `cancel:${g.id}:${g.starts_at}`,
      kind: 'gatherings',
      subject: `Cancelled: ${g.title}, ${formatWhen(g.starts_at, club.timezone)}`,
      text: (m) =>
        `Hi ${m.name},\n\n${g.title} on ${formatWhen(g.starts_at, club.timezone)} is cancelled. The organizers will share a new date when there is one.${link(`/gatherings/${g.id}`)}`,
    });
  }

  const gatherings = await db.all(
    `SELECT g.*, b.title AS book_title, b.pick_id AS book_pick_id, b.ratings_sealed AS book_sealed, b.authors AS book_authors, h.name AS host_name FROM gatherings g
     LEFT JOIN books b ON b.id = g.book_id LEFT JOIN members h ON h.id = g.host_member_id
     WHERE g.club_id = ? AND g.status = 'set' AND g.starts_at > ?`,
    [club.id, now],
  );
  for (const g of gatherings) {
    const when = formatWhen(g.starts_at, club.timezone);
    const where = [g.place, g.video_url].filter(Boolean).join(', ');
    const details = [when, where, g.host_name ? `Hosted by ${g.host_name}` : '', g.book_title ? `Reading: ${g.book_title}` : '']
      .filter(Boolean)
      .join('\n');
    const ready = getReady(g);
    const answers = await db.all('SELECT member_id, answer FROM rsvps WHERE gathering_id = ?', [g.id]);
    const going = answers.filter((r) => r.answer === 'going').length;
    const goingLine = going ? `\n\n${going} ${going === 1 ? 'person is' : 'people are'} going so far.` : '';
    // Reminders skip anyone who said they can't come (I-07); the date-set email still goes to all.
    const cantCome = new Set(answers.filter((r) => r.answer === 'no').map((r) => r.member_id));
    const coming = (m) => !cantCome.has(m.id);
    const answeredIds = new Set(answers.map((r) => r.member_id));
    // Rating the book before the meeting (owner, Dec 20): who coming hasn't rated the gathering's book yet.
    const ratedIds = g.book_id
      ? new Set(
          (await db.all('SELECT member_id FROM reviews WHERE book_id = ? AND rating_halves IS NOT NULL', [g.book_id])).map(
            (r) => r.member_id,
          ),
        )
      : null;
    const toRate = (m) => Boolean(ratedIds) && !ratedIds.has(m.id) && coming(m);
    const until = g.starts_at - now;
    const setKey = `set:${g.id}:${g.starts_at}`;
    const sentAt = async (key) => (await db.first('SELECT sent_at FROM notifications_sent WHERE key = ?', [key]))?.sent_at;
    const setAt = await sentAt(setKey);
    const rsvpKey = `rsvp:${g.id}:${g.starts_at}`;
    // The rating nudge two days before, once the RSVP nudge is at least half a day old, so nobody gets two at once.
    const rateDue = async () => {
      if (!g.book_id || until > 2 * DAY) return false;
      const rsvpAt = await sentAt(rsvpKey);
      return rsvpAt !== undefined && now - rsvpAt >= 12 * HOUR;
    };
    const sealedLine = g.book_sealed === 1 ? ' Nobody sees your rating until the club reveals them all at once.' : '';
    if (look) {
      const lookDetails = [
        whenLong(g.starts_at, g.ends_at, club.timezone),
        ...(g.place ? [g.place] : []),
        ...(g.video_url ? [{ text: 'Join online', href: g.video_url }] : []),
        ...(g.host_name ? [`Hosted by ${g.host_name}`] : []),
        ...(g.book_title && g.book_title !== g.title ? [`Reading: ${g.book_title}`] : []),
      ];
      const goingP = going ? [{ p: `${going} going so far.` }] : [];
      const autoP = g.auto_set_at ? [{ p: AUTO_SET_LINE }] : [];
      const preheader = `${whenShort(g.starts_at, club.timezone)}${g.place ? ` at ${g.place}` : ''}.${going ? ` ${going} going.` : ''}`;
      const own = g.questions ? JSON.parse(g.questions) : [];
      const notes = (g.notes || '').trim();
      const before = { label: 'Before we meet', href: gatheringUrl(g, '#before') };
      const calendarLink = { label: 'Add to calendar', href: gatheringUrl(g) };
      const rateLink = { label: 'Rate the book', href: itemLink(`/books/${g.book_id}#reviews`) };
      // "Before we meet" in the email itself (the owner, Dec 25: the reminder gave too little context): your steps, the
      // organizer's notes and the questions, the same as the gathering page's steps. The button is your next step.
      const authors = (() => {
        try {
          return (JSON.parse(g.book_authors || '[]') || []).filter(Boolean);
        } catch {
          return [];
        }
      })();
      const byLine = authors.length ? ` by ${authors.length > 2 ? `${authors[0]} and others` : authors.join(' and ')}` : '';
      const questions = own.length ? own : typeof g.book_pick_id === 'string' ? (QUESTIONS[g.book_pick_id] ?? []) : [];
      const answerOf = new Map(answers.map((r) => [r.member_id, r.answer]));
      const ANSWER_LINE = { going: 'You’re going.', maybe: 'You said maybe.', no: 'You said you can’t come.' };
      const beforeBlocks = (m) => {
        const steps = [
          ANSWER_LINE[answerOf.get(m.id)] || 'Say if you’re coming.',
          ...(g.book_title ? [`Read ${g.book_title}${byLine}. Come even if you haven’t finished.`] : []),
          ...(g.book_id && coming(m) ? [ratedIds?.has(m.id) ? 'You’ve rated it.' : `Rate it before we meet.${sealedLine}`] : []),
          ...(questions.length
            ? [questions.length === 1 ? 'Think over the question below.' : `Think over the ${questions.length} questions below.`]
            : []),
        ];
        const shown = questions.slice(0, 3);
        return [
          { heading: 'Before we meet' },
          { list: steps.map((line, i) => `${i + 1}. ${line}`) },
          ...(notes ? [{ quote: cutAtSentence(notes, NOTES_IN_EMAIL), by: `From ${g.host_name || 'the organizer'}` }] : []),
          ...(shown.length
            ? [
                {
                  list: [
                    ...shown.map((q) => `• ${q}`),
                    ...(questions.length > shown.length
                      ? [`and ${questions.length - shown.length} more on the gathering page`]
                      : []),
                  ],
                },
              ]
            : []),
        ];
      };
      // The button is the next thing to do: answer, then rate, then the gathering's page.
      const nextStep = (m) =>
        !answerOf.has(m.id)
          ? {
              button: { label: 'Say if you’re coming', href: gatheringUrl(g, '#before') },
              ...(toRate(m) ? { link: rateLink } : {}),
            }
          : toRate(m)
            ? { button: rateLink, link: before }
            : { button: before };
      const ahead = (lead) => ({
        only: coming,
        subject: subjectLine(lead, g.title),
        mail: (m) => ({
          headline: lead,
          hi: greeting(m.name),
          blocks: [{ strong: g.title }, { details: lookDetails }, ...goingP, ...beforeBlocks(m)],
          ...nextStep(m),
          preheader,
        }),
      });
      if (until <= DAY) {
        due.push({
          key: `reminder:${g.id}:${g.starts_at}`,
          kind: 'gatherings',
          only: coming,
          subject: subjectLine('Tomorrow', g.title),
          mail: (m) => ({
            headline: 'Tomorrow',
            hi: greeting(m.name),
            blocks: [{ strong: g.title }, { details: lookDetails }, ...goingP, ...beforeBlocks(m)],
            ...nextStep(m),
            preheader,
          }),
        });
        continue;
      }
      if (setAt === undefined) {
        const earlier = await setKeys(g);
        const sequence = earlier;
        due.push({
          key: setKey,
          kind: 'gatherings',
          subject: subjectLine(earlier ? 'New time' : 'Date set', g.title, dayShort(g.starts_at, club.timezone)),
          mail: (m) =>
            earlier
              ? {
                  headline: `New time for ${g.title}`,
                  hi: greeting(m.name),
                  blocks: [
                    {
                      p: `${g.title} moved to ${whenLong(g.starts_at, g.ends_at, club.timezone)}. Your reply still stands. Change it on the gathering page if you need to.`,
                    },
                    { details: lookDetails },
                  ],
                  button: { label: 'See the gathering', href: gatheringUrl(g) },
                  link: calendarLink,
                  preheader,
                  attachments: [icsFor(g, m, 'PUBLISH', sequence)],
                }
              : {
                  headline: 'The date is set',
                  hi: greeting(m.name),
                  blocks: [{ strong: g.title }, { details: lookDetails }, ...autoP, ...goingP],
                  button: { label: 'Are you coming?', href: gatheringUrl(g) },
                  link: calendarLink,
                  preheader,
                  attachments: [icsFor(g, m, 'PUBLISH', sequence)],
                },
        });
        continue;
      }
      if (until <= 3 * DAY && now - setAt >= DAY) {
        if (await rateDue()) {
          due.push({
            key: `rate:${g.id}:${g.starts_at}`,
            kind: 'ratings',
            only: toRate,
            subject: subjectLine('Rate it before we meet', g.book_title),
            mail: (m) => ({
              headline: 'Rate it before we meet',
              hi: greeting(m.name),
              blocks: [
                { strong: g.book_title },
                {
                  p: `${club.name} meets ${dayShort(g.starts_at, club.timezone)}. Rate the book now, so every rating is in for the meeting.${sealedLine}`,
                },
                { details: lookDetails },
              ],
              button: rateLink,
              preheader: `Rate ${g.book_title} before ${dayShort(g.starts_at, club.timezone)}.`,
            }),
          });
        }
        due.push({
          key: rsvpKey,
          kind: 'rsvp',
          only: (m) => !answeredIds.has(m.id),
          subject: subjectLine('Are you coming to', g.title).replace(/^Are you coming to: /, 'Are you coming to ') + '?',
          mail: (m) => ({
            headline: 'Are you coming?',
            hi: greeting(m.name),
            blocks: [
              { p: `${club.name} meets on ${dayShort(g.starts_at, club.timezone)}, and we don’t have your answer yet.` },
              { details: lookDetails },
              ...goingP,
            ],
            button: { label: 'Reply on the gathering page', href: gatheringUrl(g) },
            preheader,
          }),
        });
      } else if (until <= 7 * DAY && now - setAt >= 2 * DAY) {
        due.push({ key: `week:${g.id}:${g.starts_at}`, kind: 'gatherings', ...ahead('Next week') });
      } else if (until <= 14 * DAY && until > 9 * DAY && now - setAt >= 2 * DAY) {
        // Two weeks out, ending at nine days, so it never lands within two days of "Next week".
        due.push({ key: `fortnight:${g.id}:${g.starts_at}`, kind: 'gatherings', ...ahead('In two weeks') });
      }
      continue;
    }

    const plainAsk = (m) =>
      answeredIds.has(m.id) ? '' : "\n\nWe don't have your answer yet. Say if you're coming on the gathering page.";
    const plainRate = (m) =>
      toRate(m)
        ? `\n\nYou haven't rated ${g.book_title} yet. Rate it before we meet.${sealedLine}${link(`/books/${g.book_id}#reviews`)}`
        : '';
    if (until <= DAY) {
      due.push({
        key: `reminder:${g.id}:${g.starts_at}`,
        kind: 'gatherings',
        only: coming,
        subject: `Tomorrow: ${g.title}`,
        text: (m) =>
          `Hi ${m.name},\n\nA reminder that ${club.name} meets soon.${ready.comeAnyway}\n\n${details}${ready.text}${plainAsk(m)}${plainRate(m)}${goingLine}${link(`/gatherings/${g.id}#before`)}`,
      });
      continue;
    }
    if (setAt === undefined) {
      due.push({
        key: setKey,
        kind: 'gatherings',
        subject: `${when}: ${g.title}`,
        text: (m) =>
          `Hi ${m.name},\n\nThe date is set for ${g.title}.\n\n${details}${g.auto_set_at ? `\n\n${AUTO_SET_LINE}` : ''}\n\nLet everyone know if you're coming.${link(`/gatherings/${g.id}`)}`,
      });
      continue;
    }
    // Later reminders only when the date was announced a while ago, so nobody gets two at once.
    if (until <= 3 * DAY && now - setAt >= DAY) {
      if (await rateDue()) {
        due.push({
          key: `rate:${g.id}:${g.starts_at}`,
          kind: 'ratings',
          only: toRate,
          subject: `Rate it before we meet: ${g.book_title}`,
          text: (m) =>
            `Hi ${m.name},\n\n${club.name} meets ${formatWhen(g.starts_at, club.timezone)}. Rate ${g.book_title} now, so every rating is in for the meeting.${sealedLine}\n\n${details}${link(`/books/${g.book_id}#reviews`)}`,
        });
      }
      due.push({
        key: rsvpKey,
        kind: 'rsvp',
        only: (m) => !answeredIds.has(m.id),
        subject: `Are you coming? ${g.title}, ${when}`,
        text: (m) =>
          `Hi ${m.name},\n\n${club.name} meets in a few days and we don't know yet if you're coming.\n\n${details}${goingLine}\n\nTap Going, Maybe or Can't on the gathering's page.${link(`/gatherings/${g.id}`)}`,
      });
    } else if (until <= 7 * DAY && now - setAt >= 2 * DAY) {
      due.push({
        key: `week:${g.id}:${g.starts_at}`,
        kind: 'gatherings',
        only: coming,
        subject: `Next week: ${g.title}`,
        text: (m) =>
          `Hi ${m.name},\n\n${club.name} meets in a week.${ready.comeAnyway}\n\n${details}${ready.text}${plainAsk(m)}${goingLine}${link(`/gatherings/${g.id}#before`)}`,
      });
    } else if (until <= 14 * DAY && until > 9 * DAY && now - setAt >= 2 * DAY) {
      due.push({
        key: `fortnight:${g.id}:${g.starts_at}`,
        kind: 'gatherings',
        only: coming,
        subject: `In two weeks: ${g.title}`,
        text: (m) =>
          `Hi ${m.name},\n\n${club.name} meets in two weeks.${ready.comeAnyway}\n\n${details}${ready.text}${plainAsk(m)}${goingLine}${link(`/gatherings/${g.id}#before`)}`,
      });
    }
  }

  const announcements = await db.all(
    `SELECT p.id, p.body, p.member_id, m.name AS author FROM posts p LEFT JOIN members m ON m.id = p.member_id
     WHERE p.club_id = ? AND p.kind = 'announcement' AND p.created_at > ?`,
    [club.id, now - RECENT],
  );
  for (const a of announcements) {
    if (look) {
      due.push({
        key: `announce:${a.id}`,
        kind: 'announcements',
        only: (m) => m.id !== a.member_id,
        subject: `${a.author ? cleanName(a.author) : 'An organizer'}: ${firstWords(a.body)}`,
        mail: (m) => ({
          headline: `From ${a.author ? cleanName(a.author) : 'an organizer'}`,
          hi: greeting(m.name),
          blocks: [{ p: a.body }],
          // To the club home's talk section, where announcements are (Juno, follow-up 5).
          button: { label: 'Read it in the club', href: itemLink('#talk') },
        }),
      });
      continue;
    }
    due.push({
      key: `announce:${a.id}`,
      kind: 'announcements',
      only: (m) => m.id !== a.member_id,
      subject: `${club.name}: an announcement from ${a.author ?? 'an organizer'}`,
      text: (m) => `Hi ${m.name},\n\n${a.body}${link('/')}`,
    });
  }

  // The reveal (reveal.js): once an organizer turns the club's ratings over, everyone hears the result, by email,
  // phone and text, under Announcements. The club average and how many rated, never who gave what.
  const revealed = await db.all(
    `SELECT b.id, b.title, (SELECT AVG(r.rating_halves) FROM reviews r WHERE r.book_id = b.id AND r.rating_halves IS NOT NULL) AS avg,
            (SELECT COUNT(*) FROM reviews r WHERE r.book_id = b.id AND r.rating_halves IS NOT NULL) AS n
       FROM books b WHERE b.club_id = ? AND b.ratings_revealed_at > ?`,
    [club.id, now - RECENT],
  );
  for (const b of revealed) {
    if (!b.n) continue;
    const average = `The club's average for ${b.title} is ${(b.avg / 2).toFixed(1)} of 5, from ${b.n} rating${b.n === 1 ? '' : 's'}.`;
    due.push({
      key: `revealed:${b.id}`,
      kind: 'announcements',
      subject: `Ratings revealed: ${b.title}`,
      ...(look
        ? {
            mail: (m) => ({
              headline: 'The ratings are in',
              hi: greeting(m.name),
              blocks: [{ p: average }],
              button: { label: 'See how the club rated it', href: itemLink(`/books/${b.id}#reviews`) },
            }),
          }
        : { text: (m) => `Hi ${m.name},\n\n${average}${link(`/books/${b.id}#reviews`)}` }),
    });
  }

  // S2 (SPEC-SCHEDULING-VENN): the organizers' two poll emails. New, so a club's own address waits for the owner.
  if (look && (!own || DEADLINE_ON_CLUB_SITES)) {
    const organizer = (m) => m.role === 'organizer';
    // S1: a date poll is open. Everyone but whoever planned it hears once (poll:{id}); then one reminder to members who
    // haven't answered (S3's poll_answers), 2 days before answers close, or 1 day when the poll runs under 4 days.
    const open = await db.all(
      `SELECT g.id, g.title, g.created_at, g.created_by, b.title AS book_title, c.name AS planner, v.deadline, v.responses
       FROM gatherings g JOIN venn_polls v ON v.gathering_id = g.id
       LEFT JOIN books b ON b.id = g.book_id
       LEFT JOIN members c ON c.id = g.created_by AND NOT ${pendingMemberSql('c.id')}
       WHERE g.club_id = ? AND g.status = 'proposing' AND g.cancelled_at IS NULL AND (v.deadline IS NULL OR v.deadline > ?)`,
      [club.id, now],
    );
    for (const g of open) {
      const first = (g.planner || '').trim().split(/\s+/)[0];
      const closes = g.deadline ? `Answers close ${whenShort(g.deadline, club.timezone)}.` : null;
      const pick = { label: 'Pick your dates', href: gatheringUrl(g) };
      if (now - g.created_at < RECENT)
        due.push({
          key: `poll:${g.id}`,
          kind: 'gatherings',
          only: (m) => m.id !== g.created_by,
          subject: subjectLine('Pick your dates', g.title),
          mail: (m) => ({
            headline: 'When can you make it?',
            hi: greeting(m.name),
            blocks: [
              {
                p: `${first || 'Your club'} is finding a date for ${g.title}. Tap the times that work for you.`,
              },
              ...(g.book_title ? [{ p: `Reading: ${g.book_title}` }] : []),
              ...(closes ? [{ p: closes }] : []),
            ],
            button: pick,
            preheader: `${first || 'Your club'} is finding a date. It takes a minute.`,
          }),
        });
      const lead = g.deadline && g.deadline - g.created_at >= 4 * DAY ? 2 * DAY : DAY;
      if (g.deadline && g.deadline - g.created_at >= 2 * DAY && now >= g.deadline - lead) {
        const answered = new Set(
          (await db.all('SELECT member_id FROM poll_answers WHERE gathering_id = ?', [g.id])).map((r) => r.member_id),
        );
        // Venn's count includes answers Stoa couldn't match to a member; Stoa's own record may be newer.
        const n = Math.max(g.responses || 0, answered.size);
        due.push({
          key: `poll-remind:${g.id}`,
          kind: 'gatherings',
          only: (m) => !answered.has(m.id),
          subject: subjectLine('Still to answer', g.title),
          mail: (m) => ({
            headline: 'Still to answer',
            hi: greeting(m.name),
            blocks: [
              {
                p: n
                  ? `${n} ${n === 1 ? 'person has' : 'people have'} picked their times for ${g.title}. ${closes}`
                  : `${closes} Be the first to pick.`,
              },
            ],
            button: pick,
          }),
        });
      }
    }
    // Answers have closed: the best times so far, in club time, each a link that preselects it (?pick= is the UTC start).
    const closed = await db.all(
      `SELECT g.id, g.title, v.responses, v.ranked, v.deadline, v.options FROM gatherings g JOIN venn_polls v ON v.gathering_id = g.id
       WHERE g.club_id = ? AND g.status = 'proposing' AND v.deadline <= ? AND v.deadline > ?`,
      [club.id, now, now - RECENT],
    );
    for (const g of closed) {
      const top = futureRanked(g, now).slice(0, 3);
      const line = (o) =>
        `${whenShort(o.start, club.timezone)} (${[o.yes ? `${o.yes} can` : '', o.ifNeeded ? `${o.ifNeeded} if needed` : ''].filter(Boolean).join(', ')})`;
      const n = g.responses || 0;
      due.push({
        key: `poll-pick:${g.id}`,
        kind: 'gatherings',
        only: organizer,
        subject: subjectLine('Pick the date', g.title),
        mail: (m) => ({
          headline: 'Pick the date',
          hi: greeting(m.name),
          blocks: [
            {
              p: `Answers for ${g.title} have closed. ${n ? `${n} ${n === 1 ? 'person' : 'people'} answered.` : 'Nobody answered yet.'}`,
            },
            ...(top.length
              ? [
                  { details: top.map((o) => ({ text: line(o), href: gatheringUrl(g, `?pick=${o.start}`) })) },
                  ...(tiedAtTop(top) ? [{ p: `Tied with ${whenShort(top[1].start, club.timezone)}.` }] : []),
                ]
              : []),
            // The nudge before auto-pick (the owner's yes): what happens if the organizer leaves it.
            ...(AUTO_PICK
              ? [
                  {
                    p: `Pick by ${whenShort(pickBy(g, now), club.timezone)}, or ${top[0]?.yes ? 'Stoa sets the best time for you' : 'the poll ends without a date'}.`,
                  },
                ]
              : []),
          ],
          button: {
            label: 'Pick the date',
            href: top.length ? gatheringUrl(g, `?pick=${top[0].start}`) : gatheringUrl(g),
          },
        }),
      });
    }
    // The poll ended without a date: say so, and offer to plan again.
    const undated = await db.all("SELECT id, title FROM gatherings WHERE club_id = ? AND status = 'undated' AND undated_at > ?", [
      club.id,
      now - RECENT,
    ]);
    for (const g of undated) {
      due.push({
        key: `poll-undated:${g.id}`,
        kind: 'gatherings',
        only: organizer,
        subject: subjectLine('No date found', g.title),
        mail: (m) => ({
          headline: 'No date found',
          hi: greeting(m.name),
          blocks: [{ p: `The poll for ${g.title} closed without a date.` }],
          button: { label: 'Plan again', href: itemLink(`/gatherings/new?from=${g.id}`) },
        }),
      });
    }
  }

  const votes = await db.all("SELECT * FROM votes WHERE club_id = ? AND status = 'open' AND created_at > ?", [
    club.id,
    now - RECENT,
  ]);
  for (const v of votes) {
    if (look) {
      let ids = [];
      try {
        ids = JSON.parse(v.book_ids || '[]');
      } catch {}
      const titles = ids.length
        ? (
            await db.all(`SELECT id, title FROM books WHERE club_id = ? AND id IN (${ids.map(() => '?').join(', ')})`, [
              club.id,
              ...ids,
            ])
          )
            .sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id))
            .map((b) => b.title)
        : [];
      const shown = titles.slice(0, 5);
      const more = titles.length - shown.length;
      due.push({
        key: `vote:${v.id}`,
        kind: 'votes',
        subject: subjectLine('Vote open', v.title),
        mail: (m) => ({
          headline: `Vote: ${v.title}`,
          hi: greeting(m.name),
          blocks: [
            {
              p: `Rank the books you’d like to read next.${v.closes_at ? ` The vote closes ${whenShort(v.closes_at, club.timezone)}.` : ''}`,
            },
            ...(shown.length ? [{ list: more > 0 ? [...shown, `and ${more} more`] : shown }] : []),
          ],
          button: { label: 'Rank the books', href: itemLink(`/votes/${v.id}`) },
        }),
      });
      continue;
    }
    const closes = v.closes_at ? ` It closes ${formatWhen(v.closes_at, club.timezone)}.` : '';
    due.push({
      key: `vote:${v.id}`,
      kind: 'votes',
      subject: `Vote: ${v.title}`,
      text: (m) =>
        `Hi ${m.name},\n\nA vote is open in ${club.name}: ${v.title}. Rank the books you'd like to read.${closes}${link(`/votes/${v.id}`)}`,
    });
  }

  const sent = [];
  const mailing = emailEnabled(env);
  // Phone devices by reader (push.js), looked up once per club and only when something is due.
  const devices = new Map();
  if (due.length && !own && pushEnabled(env))
    for (const d of await devicesFor(
      db,
      members.map((m) => m.reader_id),
      now,
    ))
      devices.set(d.reader_id, [...(devices.get(d.reader_id) || []), d]);
  // Numbers that replied YES (sms.js): club news goes by email and text both (the owner, Dec 20).
  const phones = due.length && smsEnabled(env) ? await numbersFor(db, club.id) : new Map();
  // A member whose number replied YES gets texts even without an email Stoa may write to: an organizer may add the
  // number of someone who hasn't signed in yet, and the YES is their consent (sms.js). Texts only for them.
  const mailable = new Set(members.map((m) => m.id));
  const textOnly = [...phones.keys()].some((id) => !mailable.has(id))
    ? (
        await db.all(
          'SELECT id, name, email, role, email_updates, email_prefs, unsubscribe_token, reader_id FROM members WHERE club_id = ? AND (reader_id IS NULL OR reader_id NOT IN (SELECT reader_id FROM account_deletions))',
          [club.id],
        )
      )
        .filter((m) => phones.has(m.id) && !mailable.has(m.id))
        .map((m) => ({ ...m, textOnly: true }))
    : [];
  for (const item of due) {
    if (!(await claim(db, item.key, now))) continue;
    for (const m of [...members, ...textOnly]) {
      if (!emailPrefs(m)[item.kind] || (item.only && !item.only(m))) continue;
      const mine = !m.textOnly && devices.get(m.reader_id);
      if (mine) {
        const message = pushMessage(item, m, club, appUrl);
        if (await pushToDevices(db, env, mine, message, { fetchImpl, now }))
          sent.push({ key: item.key, push: m.id, subject: message.title });
      }
      const phone = phones.get(m.id);
      if (phone && (await sendSms(env, phone, smsText(club, pushMessage(item, m, club, appUrl)), { fetchImpl })))
        sent.push({ key: item.key, sms: m.id, subject: item.subject });
      if (m.textOnly || !mailing || !wantsEmail(m, item.kind)) continue;
      try {
        if (item.mail) {
          const { attachments, ...view } = item.mail(m);
          const end = await lookFooter(db, env, club, m, item.kind);
          const { html, text } = renderEmail({ brand: club.name, onStoa: true, footer: end.footer, ...view });
          const ok = await sendEmail(
            env,
            { to: m.email, from, subject: item.subject, text, html, headers: end.headers, attachments },
            fetchImpl,
          );
          if (ok) sent.push({ key: item.key, to: m.email, subject: item.subject });
          continue;
        }
        const end = await footer(db, club, m, item.kind, appUrl);
        const tail = typeof end === 'string' ? { text: end } : end;
        await sendEmail(
          env,
          { to: m.email, subject: item.subject, text: item.text(m) + tail.text, headers: tail.headers },
          fetchImpl,
        );
        sent.push({ key: item.key, to: m.email, subject: item.subject });
      } catch (e) {
        console.error(`Could not email ${m.email}:`, e.message);
      }
    }
  }
  return sent;
}

/** The phone notification for one due item: its own push(m), or its email's subject, first lines and button. */
export function pushMessage(item, m, club, appUrl) {
  if (item.push) return item.push(m);
  const tag = item.key.split(':').slice(0, 2).join(':');
  if (item.mail) {
    const view = item.mail(m);
    const lines = [];
    for (const b of view.blocks || []) {
      if (b.strong) lines.push(b.strong);
      else if (b.p) lines.push(b.p);
      else if (b.details) lines.push(...b.details.map((d) => (typeof d === 'string' ? d : d.text)));
      if (lines.length >= 2) break;
    }
    const body = lines.slice(0, 2).join('\n');
    return {
      title: item.subject,
      body: body.length > 180 ? `${body.slice(0, 179)}…` : body,
      url: view.button?.href || appUrl || '/clubs',
      tag,
    };
  }
  return { title: item.subject, body: club.name, url: appUrl || '/clubs', tag };
}
