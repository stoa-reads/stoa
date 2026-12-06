// Starting a club from the StoaReads website. When SITE_URL is set (stoareads.app sets it to
// https://stoareads.com), this Stoa hosts many clubs: anyone can start one from the website's
// "Start a club" form, and the app itself is only for signed-in members.
//
//   OPTIONS /api/clubs      CORS preflight from the website
//   GET     /api/clubs      { providers } : the "Continue with Google" style buttons the form can show
//   POST    /api/clubs      { clubName, tagline?, timezone, name, email, password? } -> { signInUrl }
//   POST    /api/clubs      { clubName, tagline?, timezone, provider: 'google' } -> { authUrl }
//
// With a provider, the club is made only once its organizer comes back signed in (oauth.js), and
// their name and verified email come from that account.
//
// The website can't set this app's cookie, so the answer is a one-time sign-in link on the app.
// The website sends the new organizer straight to it, and it's emailed to them too when email is on.
// A self-hosted Stoa without SITE_URL keeps one club, made on its own setup page.

import { createLoginLink, randomId, sha256 } from './auth.js';
import { emailEnabled, sendEmail } from './email.js';
import { clubReadyMail, useLook } from './request-mail.js';
import { createStartTicket, enabledProviders } from './oauth.js';
import { setPassword, signupPassword } from './password.js';
import { HttpError, email as cleanEmail, readJson, text, timezone } from './validate.js';
import { isOneSite } from './one-site.js';
import { INVITE_GONE_MESSAGE, INVITE_ONLY_MESSAGE, inviteForNewAccount, inviteOnly, openInvite } from './invites.js';

const SIGNUPS_PER_HOUR = 5;
const HOUR = 60 * 60 * 1000;

/** The website that starts clubs here, or null for a single-club Stoa. */
export function siteUrl(env = {}) {
  const raw = (env.SITE_URL || '').trim().replace(/\/+$/, '');
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

export const isHosted = (env) => siteUrl(env) !== null;

/** The site's origin and its www twin (or bare twin), the only origins allowed to start clubs. */
function allowedOrigins(env) {
  const site = siteUrl(env);
  if (!site) return [];
  const url = new URL(site);
  const twin = url.hostname.startsWith('www.') ? url.hostname.slice(4) : `www.${url.hostname}`;
  return [site, `${url.protocol}//${twin}${url.port ? `:${url.port}` : ''}`];
}

/** CORS headers for the website's own pages, or null for any other origin. */
export function corsHeaders(request, env) {
  const origin = request.headers.get('origin');
  if (!origin || !allowedOrigins(env).includes(origin)) return null;
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

/**
 * True when a browser says the request came from another site's page: an Origin that is neither the address the
 * request came in on nor the website's. The one origin rule for the routes the website may call (Forge, one-site
 * step 1): no wildcard, and nothing is allowed that isn't on the list above.
 */
export function foreignOrigin(request, env) {
  const origin = request.headers.get('origin');
  return Boolean(origin) && origin !== new URL(request.url).origin && !allowedOrigins(env).includes(origin);
}

/** Handles /api/clubs, or returns null when the path isn't it. */
export async function handleSignup(request, db, { json, env = {}, now: clock = Date.now, fetchImpl = fetch, waitUntil }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  if (path !== '/api/clubs') return null;
  if (!isHosted(env)) throw new HttpError(404, 'Not found');

  const headers = corsHeaders(request, env);
  if (request.method === 'OPTIONS') {
    if (!headers) return new Response(null, { status: 403 });
    return new Response(null, { status: 204, headers });
  }
  if (request.method === 'GET') return json({ providers: enabledProviders(env) }, 200, headers ?? {});
  if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  // Only the website's own form, or a same-origin page, can start a club.
  if (foreignOrigin(request, env)) throw new HttpError(403, 'Start your club from the StoaReads website');

  const reply = (data, status = 200) => json(data, status, headers ?? {});
  try {
    const now = clock();
    const body = await readJson(request);
    // A field people never see. Bots fill it in; pretend it worked and do nothing.
    if (body.website) return reply({ signInUrl: null }, 201);

    const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'unknown';
    const ipHash = await sha256(`signup:${ip}`);
    const recent = await db.first('SELECT COUNT(*) AS n FROM signups WHERE ip_hash = ? AND created_at > ?', [ipHash, now - HOUR]);
    if (recent.n >= SIGNUPS_PER_HOUR) throw new HttpError(429, 'That is a lot of new clubs. Please try again in an hour.');

    const club = {
      id: randomId(),
      name: text(body.clubName, 'Club name', { max: 80, required: true }),
      tagline: text(body.tagline, 'Tagline', { max: 140 }),
      timezone: timezone(body.timezone),
      invite_code: randomId(12),
    };
    const appUrl = (env.APP_URL || url.origin).replace(/\/+$/, '');

    if (body.provider !== undefined) {
      if (!enabledProviders(env).includes(body.provider)) throw new HttpError(400, 'That way of signing in is not set up here');
      // Invite-only (invites.js): the invite is checked now and used only if Google brings back someone new (oauth.js).
      if (inviteOnly(env) && !(await openInvite(db, body.invite)))
        throw new HttpError(403, body.invite ? INVITE_GONE_MESSAGE : INVITE_ONLY_MESSAGE);
      await db.run('INSERT INTO signups (ip_hash, created_at) VALUES (?, ?)', [ipHash, now]);
      const ticket = await createStartTicket(
        db,
        { name: club.name, tagline: club.tagline, timezone: club.timezone, ...(inviteOnly(env) ? { pass: body.invite } : {}) },
        now,
      );
      return reply({ authUrl: `${appUrl}/api/auth/${body.provider}/start?intent=start&ticket=${ticket}` }, 201);
    }

    const name = text(body.name, 'Your name', { max: 60, required: true });
    const address = cleanEmail(body.email);
    if (!address) throw new HttpError(400, 'Your email is required, so you can always sign back in');
    const password = signupPassword(body, address);
    // Invite-only (invites.js): someone new to Stoa uses an invite; an email that already has an account doesn't.
    const known = await db.first('SELECT 1 FROM members WHERE email = ? LIMIT 1', [address]);
    const pass = known ? null : await inviteForNewAccount(db, env, body.invite, now);

    await db.run('INSERT INTO clubs (id, name, tagline, timezone, invite_code, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      club.id,
      club.name,
      club.tagline,
      club.timezone,
      club.invite_code,
      now,
    ]);
    const memberId = randomId();
    await db.run('INSERT INTO members (id, club_id, name, email, role, joined_at) VALUES (?, ?, ?, ?, ?, ?)', [
      memberId,
      club.id,
      name,
      address,
      'organizer',
      now,
    ]);
    if (pass) await pass.done(memberId);
    // Typed, not proven: only the welcome email goes there until its owner opens a link from it.
    await db.run('UPDATE members SET email_unconfirmed = 1 WHERE id = ?', [memberId]);
    if (password) await setPassword(db, memberId, password, now, env);
    await db.run('INSERT INTO signups (ip_hash, created_at) VALUES (?, ?)', [ipHash, now]);
    await db.run('DELETE FROM signups WHERE created_at < ?', [now - 24 * HOUR]);

    // One site: the browser carries on at stoareads.com; the emailed link keeps APP_URL until step 4.
    // F1 (club-e2e): it lands on the new club's Home, where "Get your club going" is, not on the reader's own Home.
    const signInUrl = `${isOneSite(request) ? url.origin : appUrl}/login?to=%2Fclub#${await createLoginLink(db, memberId, now)}`;
    if (emailEnabled(env)) {
      const token = await createLoginLink(db, memberId, now, undefined, { emailed: true });
      const emailed = `${appUrl}/login#${token}`;
      const send = sendEmail(
        env,
        useLook(env)
          ? clubReadyMail(env, { to: address, name, club: club.name, token })
          : {
              to: address,
              subject: `${club.name} is ready`,
              text: `Hi ${name},\n\nYour club ${club.name} is ready on Stoa. Sign in here to invite everyone. The link works once, for a week:\n\n${emailed}\n\nAfter that, ask for a new sign-in link at ${appUrl} with this email address.`,
            },
        fetchImpl,
      ).catch((e) => console.error('Could not send the welcome email:', e.message));
      if (waitUntil) waitUntil(send);
      else await send;
    }
    return reply({ club: { name: club.name }, signInUrl }, 201);
  } catch (e) {
    // Errors need the CORS headers too, or the website can't show what went wrong.
    if (e instanceof HttpError || e?.name === 'ValidationError')
      return reply({ error: e.message }, e instanceof HttpError ? e.status : 400);
    throw e;
  }
}
