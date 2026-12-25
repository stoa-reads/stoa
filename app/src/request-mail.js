// The emails sent at once from a request, in the new look (sprint-6/SPEC-CLUB-EMAILS.md §5 and §6, Juno). Each builder
// returns a message for sendEmail: { to, subject, text, html, from }. Every link goes to stoareads.com (SITE_URL), the
// one site since ONE_SITE; the token stays after #, so it never reaches a server log. The callers keep today's plain
// email whenever `useLook` is false: no SITE_URL, or a club with its own address before the owner says yes.

import { clubSiteUrl } from './club-sites.js';
import { loadBrand, logoImagePath } from './brand.js';
import { clubButton, greeting, lookMessage, requestLook, siteBase } from './mail.js';
import { INVITES_EACH, inviteOnly } from './invites.js';

/** Whether this email, for this club (if any), uses the new look. */
export const useLook = (env, clubId) => requestLook(env, { clubId, clubSiteUrl });

/** Where a link goes: the club's own address once the owner says yes for it, otherwise stoareads.com. */
export const base = (env, clubId) => (clubId ? clubSiteUrl(env, clubId) : null)?.replace(/\/+$/, '') || siteBase(env);
/**
 * A club's own door, for an email that starts there (Juno 13:13): its name alone as the wordmark, its accent on the
 * button when that passes AA, and "{club}, {host}" in the footer. Null for a club with no address of its own.
 */
export async function clubDoor(db, env, clubId) {
  const site = clubId ? clubSiteUrl(env, clubId) : null;
  if (!site) return null;
  const { brand } = await loadBrand(db, env, clubId);
  const logoPath = logoImagePath(brand);
  return {
    host: new URL(site).host,
    buttonBg: clubButton(brand.colors?.light?.accent),
    // Its uploaded logo, from its own address, beside the wordmark (Juno, 16:00 Nov 14). None uploaded, none shown.
    logo: logoPath ? `${site.replace(/\/+$/, '')}${logoPath}` : undefined,
  };
}

const loginLink = (env, token, to = '', clubId) => `${base(env, clubId)}/login${to}#${token}`;

/**
 * Sign in with email: a link and, for the home-screen app, a code on its own line (§6 Sign-in link; Juno 13:10). A club
 * membership's link is a club email: "Sign in to {club}" (or "Your link to sign in" past 60 characters, never cutting
 * the name) under the "{club} on Stoa" header. A Stoa sign-in with no club keeps the StoaReads header.
 */
export function signInMail(env, { to, name, club, token, next = '', code, clubId, door }) {
  const named = club ? `Sign in to ${club}` : '';
  return lookMessage(env, {
    to,
    club: club || undefined,
    own: Boolean(door),
    buttonBg: door?.buttonBg,
    logo: door?.logo,
    subject: named && named.length <= 60 ? named : 'Your link to sign in',
    headline: 'Sign in',
    hi: greeting(name),
    blocks: [
      { p: 'This link signs you in once, within the next hour.' },
      { p: 'Using Stoa from your home screen? Choose “Sign in with a code” and type this code. It works for 10 minutes.' },
      { code },
    ],
    button: { label: 'Sign in', href: loginLink(env, token, next, clubId) },
    footer: ['Didn’t ask for this? You can ignore this email.', door ? `${club}, ${door.host}` : 'StoaReads, stoareads.com'],
    preheader: `Your code is ${code}.`,
  });
}

/** A reader account made on stoareads.com (§6 Welcome). */
/**
 * The welcome email (after Hardcover's "Welcome to Community"): what Stoa is and what a new
 * member can do, one short section each, in the house look. With a `token` (the website's sign-up form) the button
 * signs them in once; without one (Google, already signed in) it opens Stoa. `invites` is how many they can send.
 */
export const WELCOME_SUBJECT = 'Welcome to StoaReads';
export function welcomeOverview(env, { invites = INVITES_EACH } = {}) {
  const site = siteBase(env);
  const feature = (mark, title, p, link) => ({
    feature: { mark, title, p, ...(link ? { link: { text: link[0], href: `${site}${link[1]}` } } : {}) },
  });
  const invite = inviteOnly(env);
  const parts = [
    {
      p: 'Stoa is where great minds meet: the best nonfiction for business, life and thinking, ranked in the open, and the people to read it with.',
    },
    feature(
      'I',
      'Books worth your time',
      'Every book on Stoa’s shelves is ranked from cited recommendations by founders, operators, investors, scientists and writers, and by how well it has lasted. Each gets a Stoa grade, and you can see who recommends it and why.',
      ['Discover books', '/discover'],
    ),
    feature(
      'II',
      'A book a day, and one a month',
      'Today’s book changes every morning. The Book of the Month is the one we’d read first, and clubs can read it together.',
      ['See today’s book', '/today'],
    ),
    feature(
      'III',
      'Your shelf',
      'Save what you want to read, mark what you’ve finished, rate books in laurels and set a goal for the year. Your ratings are only ever shown to you.',
      ['Open My Shelf', '/me/shelf'],
    ),
    feature(
      'IV',
      'Read with a club',
      'Start a club or join one with its invite link. Plan gatherings, pick the next book together, and reveal everyone’s ratings at once.',
      ['Explore clubs', '/explore'],
    ),
    invite &&
      feature(
        'V',
        invites === null
          ? 'Invite the people you read with'
          : `${invites === 1 ? 'One invite' : `${NUMBER_WORDS[invites] || invites} invites`} to share`,
        invites === null
          ? 'Stoa is invite-only. Send an invite to anyone you’d like to read with.'
          : `Stoa is invite-only for now. You have ${invites} ${invites === 1 ? 'invite' : 'invites'} to send to people you’d like to read with. Each link works once.`,
        ['Invite friends', '/settings#invites'],
      ),
    feature(
      invite ? 'VI' : 'V',
      'Your account, your settings',
      'Choose who can see your shelf, which emails reach you, and how you sign in. You can delete your account at any time.',
      ['Review your settings', '/settings'],
    ),
    { heading: 'Your next book starts here' },
    { p: 'Start with today’s book, or tell Stoa what you’d like to learn and see what it finds.' },
  ];
  // The invites part only while Stoa is invite-only (INVITE_ONLY on): with it off, nobody has invites to send.
  return parts.filter(Boolean);
}

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

export function welcomeMail(env, { to, name, token, next = '', invites = INVITES_EACH }) {
  return lookMessage(env, {
    to,
    subject: WELCOME_SUBJECT,
    headline: 'Welcome to Stoa',
    hi: greeting(name),
    preheader: 'The best nonfiction, ranked in the open, and the people to read it with.',
    blocks: welcomeOverview(env, { invites }),
    button: token
      ? { label: 'Sign in to Stoa', href: loginLink(env, token, next) }
      : { label: 'Open Stoa', href: `${siteBase(env)}/` },
    footer: [
      ...(token
        ? ['The button above signs you in once, within the next week. After that, sign in with this email address.']
        : []),
      'StoaReads, stoareads.com',
    ],
  });
}

/** "Start a club" on stoareads.com (§5 Club ready). */
export function clubReadyMail(env, { to, name, club, token }) {
  return lookMessage(env, {
    to,
    club,
    subject: `${club} is ready`,
    headline: `${club} is ready`,
    hi: greeting(name),
    blocks: [{ p: 'Sign in to invite everyone. This link works once, within the next week.' }],
    button: { label: 'Sign in and invite', href: loginLink(env, token) },
    footer: ['StoaReads, stoareads.com'],
  });
}

/** Joining with an email, or changing it (§6 Confirm email). */
export function confirmMail(env, { to, name, token, clubId }) {
  return lookMessage(env, {
    to,
    subject: 'Confirm your email',
    headline: 'Confirm your email',
    hi: greeting(name),
    // Say what the address is for: it may be a new account's, or a change made in Settings (the audit, Dec 25).
    blocks: [
      {
        p: 'You asked to use this address for your StoaReads account. Confirm it within a day, so your sign-in links and club emails reach you here.',
      },
    ],
    button: { label: 'Confirm', href: `${base(env, clubId)}/confirm-email#${token}` },
    footer: ['Didn’t ask for this? You can ignore this email.', 'StoaReads, stoareads.com'],
  });
}

/** To the old address, when the email changes (§6 Email changing). */
export function emailChangingMail(env, { to, name, address, clubId, inAClub = false }) {
  return lookMessage(env, {
    to,
    subject: 'Your email is changing',
    headline: 'Your email is changing',
    hi: greeting(name),
    blocks: [
      {
        p: `Someone signed in to your StoaReads account and asked to change its email to ${address}. It changes once that address is confirmed. If this wasn’t you, sign in, sign out your other devices in Settings${inAClub ? ', and tell your organizer' : ''}.`,
      },
    ],
    button: { label: 'Sign in', href: `${base(env, clubId)}/login` },
  });
}

/** Forgot password (§6 Reset password). */
export function resetMail(env, { to, name, token, choose, clubId }) {
  return lookMessage(env, {
    to,
    subject: 'Reset your password',
    headline: 'Reset your password',
    hi: greeting(name),
    blocks: [
      {
        p: `Open this link within the hour to ${choose ? 'choose a password' : 'reset your password'}. If you didn’t ask, ignore this email and nothing changes.`,
      },
    ],
    button: { label: 'Reset password', href: `${base(env, clubId)}/reset-password#${token}` },
  });
}

/** A password set or changed (§6 Password changed). "Tell your organizer" only to someone who has one (S-A05). */
export function passwordChangedMail(env, { to, name, inAClub, clubId }) {
  return lookMessage(env, {
    to,
    subject: 'Your password changed',
    headline: 'Your password changed',
    hi: greeting(name),
    blocks: [
      {
        p: `Your other devices were signed out. If this wasn’t you, ask for a sign-in link, set a new password in Settings${inAClub ? ', and tell your organizer' : ''}.`,
      },
    ],
    button: { label: 'Go to Settings', href: `${base(env, clubId)}/settings` },
  });
}

/** An organizer adds a new person by email (§5 Added to a club). */
export function addedMail(env, { to, name, club, by, token, clubId, card = null }) {
  const site = clubId ? clubSiteUrl(env, clubId) : null;
  return lookMessage(env, {
    to,
    club,
    own: Boolean(site),
    subject: `You’re in ${club}`,
    headline: `You’re in ${club}`,
    hi: greeting(name),
    blocks: [
      { p: `${by} added you to ${club} on StoaReads, where the club plans its gatherings, picks books and talks about them.` },
      ...(card ? [{ card }] : []),
      { p: 'This link signs you in once, within the next week.' },
    ],
    button: { label: 'Sign in', href: loginLink(env, token, '', clubId) },
    footer: [
      'Not expecting this? You can ignore this email.',
      site ? `${club}, ${new URL(site).host}` : 'StoaReads, stoareads.com',
    ],
  });
}

/** An organizer adds an address that already has an account (§5 Invited). Always "Hi,". */
export function invitedMail(env, { to, club, by, link, card = null }) {
  return lookMessage(env, {
    to,
    club,
    subject: `${by} invited you to ${club}`,
    headline: `Join ${club}`,
    hi: 'Hi,',
    // C2 (Juno's audit): who invited you, then the club itself: its image, its book and when it next meets.
    blocks: [{ p: `${by} invited you to ${club} on StoaReads.` }, ...(card ? [{ card }] : [])],
    button: { label: 'Join the club', href: link },
    footer: ['Not interested? You can ignore this email.', 'StoaReads, stoareads.com'],
  });
}

/** An organizer deletes the club; to each other member (§5 Club deleted). No reply line: addresses are never shared. */
export function clubDeletedMail(env, { to, name, club, by, hosted }) {
  return lookMessage(env, {
    to,
    club,
    subject: `${club} was deleted`,
    headline: `${club} was deleted`,
    hi: greeting(name),
    blocks: [
      {
        p: `${by}, an organizer, deleted ${club} on StoaReads. Its books, votes, gatherings, reviews and talk are gone, and its invite link no longer works.`,
      },
      { p: hosted ? 'Your StoaReads account and your own books are still here.' : 'Your sign-in for the club has ended.' },
    ],
    ...(hosted ? { button: { label: 'Go to StoaReads', href: `${siteBase(env)}/` } } : {}),
    footer: ['StoaReads, stoareads.com'],
  });
}
