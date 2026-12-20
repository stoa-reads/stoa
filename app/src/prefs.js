// Which club emails a member wants, and unsubscribing from them without signing in.
// Each member has a master switch (members.email_updates) and a switch per kind of email
// (members.email_prefs, JSON; a missing kind is on). Every club email carries a link with the
// member's own unsubscribe token, which turns one kind off, or all of them, from any device.
//   GET    /api/unsubscribe/:token            { name, club, kind label, what is on } for the page
//   POST   /api/unsubscribe/:token?kind=x     turn off one kind, or everything with no kind.
//                                            Also the one-click target of the List-Unsubscribe header.
//   POST   /api/unsubscribe/:token/undo?kind=x turn it back on

import { randomId } from './auth.js';
import { HttpError, ValidationError } from './validate.js';

/** The kinds of club email, in the order Settings lists them. */
export const EMAIL_KINDS = {
  gatherings: 'Gathering dates and reminders',
  rsvp: 'A nudge when you haven’t said if you’re coming',
  ratings: 'A nudge to rate the book before you meet',
  announcements: 'Announcements from organizers',
  votes: 'New votes on the next book',
};

/** A member's switches, every kind present: { gatherings: true, ... }. */
export function emailPrefs(member) {
  let saved = {};
  try {
    saved = member?.email_prefs ? JSON.parse(member.email_prefs) : {};
  } catch {}
  return Object.fromEntries(Object.keys(EMAIL_KINDS).map((k) => [k, saved[k] !== false]));
}

/** Whether a member gets this kind of email at all. */
export const wantsEmail = (member, kind) => member.email_updates !== 0 && emailPrefs(member)[kind];

/** Merges { kind: boolean } from a request into a member's switches, as JSON for the database. */
export function mergePrefs(member, changes) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes))
    throw new ValidationError('Email preferences must be an object');
  const next = emailPrefs(member);
  for (const [k, v] of Object.entries(changes)) {
    if (!(k in EMAIL_KINDS)) throw new ValidationError(`Unknown kind of email: ${k}`);
    next[k] = Boolean(v);
  }
  return JSON.stringify(next);
}

/** The member's unsubscribe token, made the first time an email needs one. */
export async function unsubscribeToken(db, member) {
  if (member.unsubscribe_token) return member.unsubscribe_token;
  const token = randomId(32);
  await db.run('UPDATE members SET unsubscribe_token = ? WHERE id = ? AND unsubscribe_token IS NULL', [token, member.id]);
  const row = await db.first('SELECT unsubscribe_token FROM members WHERE id = ?', [member.id]);
  member.unsubscribe_token = row.unsubscribe_token;
  return member.unsubscribe_token;
}

const kindFrom = (url) => {
  const kind = url.searchParams.get('kind');
  if (kind && !(kind in EMAIL_KINDS)) throw new ValidationError('Unknown kind of email');
  return kind || null;
};

/** Handles the unsubscribe routes, or returns null when the path isn't one of them. */
// No rate limit: the token is 32 random characters, and mail providers' one-click requests
// can arrive many at once from the same address.
export async function handleUnsubscribe(request, db, { json }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const match = path.match(/^\/api\/unsubscribe\/([A-Za-z0-9]{32})(\/undo)?$/);
  if (!match) return null;
  const method = request.method;
  if (method !== 'GET' && method !== 'POST') return null;

  const member = await db.first(
    'SELECT m.*, c.name AS club_name FROM members m JOIN clubs c ON c.id = m.club_id WHERE m.unsubscribe_token = ?',
    [match[1]],
  );
  if (!member) throw new HttpError(404, 'This link no longer works. Sign in and choose your emails in Settings.');
  const kind = kindFrom(url);
  const state = (m) => ({
    name: m.name,
    club: m.club_name,
    kind,
    kindLabel: kind ? EMAIL_KINDS[kind] : null,
    emailUpdates: m.email_updates !== 0,
    prefs: emailPrefs(m),
  });

  if (method === 'GET') return json(state(member));

  const on = Boolean(match[2]);
  if (kind) {
    const prefs = mergePrefs(member, { [kind]: on });
    // Turning one kind back on also turns email back on, or the undo would do nothing.
    const updates = on ? 1 : member.email_updates;
    await db.run('UPDATE members SET email_prefs = ?, email_updates = ? WHERE id = ?', [prefs, updates, member.id]);
    return json(state({ ...member, email_prefs: prefs, email_updates: updates }));
  }
  await db.run('UPDATE members SET email_updates = ? WHERE id = ?', [on ? 1 : 0, member.id]);
  return json(state({ ...member, email_updates: on ? 1 : 0 }));
}
