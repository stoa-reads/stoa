// Invite-only Stoa: a member's one-time invite link, stoareads.com/invite/<code>, and the
// signed-out landing page at /. The Worker fills the invite template (scripts/sign-in.mjs inviteFiles) from the app's
// public GET /api/stoa-invite/<code>, which says only who sent it. Pure, tested in node.

export const INVITE_TEMPLATE = '/_invite';
export const INVITE_GONE = '/_invite/gone';
/** The landing page's per-day files (scripts/landing.mjs), never served on their own address. */
export const LANDING_DIR = '/_welcome';

/** An invite code: 12 letters and digits, the app's shape (stoareads-app src/invites.js INVITE_CODE). */
const CODE = /^\/invite\/([A-Za-z0-9]{12})$/;

/** The invite code of /invite/<code>, or null. */
export const inviteCodeOf = (path) => CODE.exec(path)?.[1] ?? null;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The block at the card's top: who invited you, and what Stoa is in one line. */
export function inviteBlock(invite) {
  const name = String(invite?.inviter?.name || '').trim().slice(0, 60);
  const who = name ? `${esc(name)} invited you to Stoa` : 'You’re invited to Stoa';
  return `<header class="auth-head invite-head"><p class="join-k">An invite to Stoa</p><h1 id="join-title">${who}</h1><p class="auth-lede">The best nonfiction, ranked in the open, with the people who recommend each book. Make your account to keep a shelf, rate what you read and join clubs.</p></header>`;
}

/** The filled invite page: the template's holes, every value escaped. Function replacers, so a $ in a name stays text. */
export function fillInvite(template, code, invite) {
  const name = String(invite?.inviter?.name || '').trim().slice(0, 60);
  return template
    .replace('{{TITLE}}', () => (name ? `${esc(name)} invited you, StoaReads` : 'Your invite, StoaReads'))
    .replaceAll('{{CODE}}', () => esc(code))
    .replace('{{INVITE}}', () => inviteBlock(invite));
}
