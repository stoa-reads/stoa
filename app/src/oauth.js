// Signing in with Google or GitHub. Each provider is optional: it switches on only when its client
// ID and secret are set (GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET, GITHUB_CLIENT_ID +
// GITHUB_CLIENT_SECRET), so a Stoa without them works exactly as before. See docs/ACCOUNTS.md.
//
//   GET    /api/auth/:provider/start      ?intent=signin | signup | join&invite=CODE | link | start&ticket=T
//                                         -> redirects to the provider
//   GET    /api/auth/:provider/callback   the provider sends people back here -> redirects into the app
//   POST   /api/auth/choose               { token } -> the clubs to choose from; { token, memberId } -> signed in
//   GET    /api/me/identities             the Google or GitHub accounts you can sign in with
//   DELETE /api/me/identities/:provider   stop signing in with one
//
// The flow is the standard authorization-code flow with PKCE. The `state` value goes to the
// provider and into a short-lived cookie, so a callback only works in the browser that started it.
// Only addresses the provider says are verified are trusted. A person is matched to members by an
// account they linked before, or else by that verified email, and the account is linked from then on.
// On a hosted Stoa, someone nobody knows yet gets a new account with no club (accounts.js), so
// signing in and signing up with Google are the same button.

import { claimAccounts, createSession, currentMember, homeClubOf, randomId, readCookie, sessionCookie, sha256 } from './auth.js';
import { clientIp, hit, MINUTE } from './limits.js';
import { copyMembership, createAccount, enterClub, inClub, preferClubs } from './accounts.js';
import { isHosted } from './signup.js';
import { isBlocked } from './club.js';
import { savableBook, savablePick } from './picks.js';
import { HttpError } from './validate.js';
import { safePath } from '../public/safe-path.js';
import { isOneSite } from './one-site.js';
import { INVITE_CODE, claimInvite, inviteOnly } from './invites.js';
import { sendWelcome } from './welcome-mail.js';

const STATE_COOKIE = 'stoa_oauth';
const STATE_TTL = 10 * MINUTE;
const TICKET_TTL = 15 * MINUTE;
const CHOICE_TTL = 10 * MINUTE;

export const PROVIDERS = {
  google: {
    name: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
    env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    extra: { prompt: 'select_account' },
    async profile(tokens, { clientId, nonce, now }) {
      const claims = decodeJwt(tokens.id_token);
      if (!claims) throw failure('no-id-token', 'Google sent no ID token');
      // The token came straight from Google over TLS, so its signature needs no second check
      // (OpenID Connect Core 3.1.3.7), but it must be for this app, recent and from this sign-in.
      if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss))
        throw failure('wrong-issuer', 'Wrong issuer');
      if (claims.aud !== clientId) throw failure('wrong-audience', 'Wrong audience');
      if (!(claims.exp * 1000 > now)) throw failure('expired-id-token', 'Expired ID token');
      if (claims.nonce !== nonce) throw failure('wrong-nonce', 'Wrong nonce');
      const verified = claims.email_verified === true || claims.email_verified === 'true';
      const email = verified && claims.email ? claims.email.toLowerCase() : null;
      return { subject: String(claims.sub), email, emails: email ? [email] : [], name: claims.name || claims.given_name || null };
    },
  },
  github: {
    name: 'GitHub',
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    scope: 'read:user user:email',
    env: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
    extra: {},
    async profile(tokens, { fetchImpl }) {
      const headers = {
        authorization: `Bearer ${tokens.access_token}`,
        accept: 'application/vnd.github+json',
        'user-agent': 'Stoa',
      };
      const [user, emails] = await Promise.all(
        ['https://api.github.com/user', 'https://api.github.com/user/emails'].map(async (u) => {
          const res = await fetchImpl(u, { headers });
          if (!res.ok) throw failure(`github-${res.status}`, `GitHub answered ${res.status}`);
          return res.json();
        }),
      );
      const verified = (Array.isArray(emails) ? emails : [])
        .filter((e) => e.verified && typeof e.email === 'string' && !e.email.endsWith('@users.noreply.github.com'))
        .sort((a, b) => Number(b.primary) - Number(a.primary))
        .map((e) => e.email.toLowerCase());
      return { subject: String(user.id), email: verified[0] ?? null, emails: verified, name: user.name || user.login || null };
    },
  },
};

/** The providers this Stoa has keys for, such as ['google']. Safe to show anyone. */
export function enabledProviders(env = {}) {
  return Object.keys(PROVIDERS).filter((p) => PROVIDERS[p].env.every((k) => env[k]));
}

function credentials(env, provider) {
  const [id, secret] = PROVIDERS[provider].env;
  return { clientId: env[id], clientSecret: env[secret] };
}

function decodeJwt(jwt) {
  if (typeof jwt !== 'string') return null;
  try {
    const part = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
}

const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

async function pkceChallenge(verifier) {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

/**
 * Where this Stoa is reached, for the redirect URI the provider sends people back to. APP_URL wins
 * when it names the same host (so a Node server behind an https proxy still says https).
 */
export function appOrigin(env, url) {
  try {
    const app = env.APP_URL && new URL(env.APP_URL);
    if (app && app.host === url.host) return app.origin;
  } catch {}
  return url.origin;
}

export const redirectUri = (env, url, provider) => `${appOrigin(env, url)}/api/auth/${provider}/callback`;

// ---- Short-lived records: sign-in states, "start a club" tickets and club choices --------------

/** A list of memberships to choose one from, at /auth#choose=<token>. For password sign-in too. */
export const createChoice = (db, memberIds, now) => putRecord(db, 'choice', { memberIds }, CHOICE_TTL, now);

async function putRecord(db, kind, data, ttl, now) {
  const token = randomId(32);
  await db.run('INSERT INTO auth_states (token_hash, kind, data, expires_at) VALUES (?, ?, ?, ?)', [
    await sha256(`${kind}:${token}`),
    kind,
    JSON.stringify(data),
    now + ttl,
  ]);
  return token;
}

/** Reads a record, and uses it up unless `keep`. Null when it's unknown or expired. */
async function takeRecord(db, kind, token, now, { keep = false } = {}) {
  if (typeof token !== 'string' || !token || token.length > 64) return null;
  const hash = await sha256(`${kind}:${token}`);
  const row = await db.first('SELECT data, expires_at FROM auth_states WHERE token_hash = ? AND kind = ?', [hash, kind]);
  if (!row) return null;
  if (!keep || row.expires_at <= now) await db.run('DELETE FROM auth_states WHERE token_hash = ?', [hash]);
  return row.expires_at > now ? JSON.parse(row.data) : null;
}

/** For the website's "Start a club" form: holds the new club until its organizer comes back from the provider. */
export const createStartTicket = (db, club, now) => putRecord(db, 'ticket', { club }, TICKET_TTL, now);

// ---- Members and linked accounts --------------------------------------------------------------

async function linkIdentity(db, memberId, provider, profile, now) {
  await db.run('DELETE FROM identities WHERE member_id = ? AND provider = ?', [memberId, provider]);
  await db.run('INSERT INTO identities (provider, subject, member_id, email, created_at) VALUES (?, ?, ?, ?, ?)', [
    provider,
    profile.subject,
    memberId,
    profile.email,
    now,
  ]);
}

/** Every member this person is: by an account linked before, or by a verified email. */
async function membersFor(db, provider, profile, clubId = null) {
  const club = clubId ? ' AND m.club_id = ?' : '';
  const extra = clubId ? [clubId] : [];
  const linked = await db.all(
    `SELECT m.* FROM identities i JOIN members m ON m.id = i.member_id WHERE i.provider = ? AND i.subject = ?${club}`,
    [provider, profile.subject, ...extra],
  );
  const byEmail = [];
  for (const address of profile.emails)
    byEmail.push(...(await db.all(`SELECT m.* FROM members m WHERE m.email = ?${club}`, [address, ...extra])));
  const seen = new Set(linked.map((m) => m.id));
  const matched = byEmail.filter((m) => !seen.has(m.id) && seen.add(m.id));
  return { linked, matched, all: [...linked, ...matched] };
}

const memberName = (profile) => (profile.name || profile.email?.split('@')[0] || 'New member').trim().slice(0, 60);

// ---- Routes ------------------------------------------------------------------------------------

function redirect(location, cookies = []) {
  const headers = new Headers({ location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  for (const c of cookies) headers.append('set-cookie', c);
  return new Response(null, { status: 302, headers });
}

function stateCookie(value, request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${STATE_COOKIE}=${value}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=${STATE_TTL / 1000}${secure}`;
}
const clearedStateCookie = () => `${STATE_COOKIE}=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0`;

/**
 * Problems are shown by the app's /auth page, by a short code in the fragment. A wrong state leaves
 * the cookie alone, so a forged callback can't spoil a sign-in that's under way.
 */
const problem = (code, why) =>
  redirect(`/auth#error=${code}${why ? `&why=${why}` : ''}`, code === 'state' ? [] : [clearedStateCookie()]);

/** An error with a short, public reason code, so a failed sign-in can say why without leaking anything. */
const failure = (why, message = why) => Object.assign(new Error(message), { why });

/**
 * The reason code for a failed provider step: a standard OAuth error code (RFC 6749 5.2, such as
 * invalid_client or invalid_grant) or one of ours. Never the provider's free-text description.
 */
export function reasonFor(e) {
  const why = String(e?.why || '');
  return /^[a-z0-9_-]{1,40}$/.test(why) ? why : 'other';
}

async function signedIn(db, request, now) {
  const me = await currentMember(db, request, now);
  if (!me) throw new HttpError(401, 'Please sign in');
  return me;
}

/** Handles the sign-in-with routes, or returns null when the path isn't one of them. */
export async function handleOAuth(request, db, ctx) {
  const { json, env = {}, now: clock = Date.now, fetchImpl = fetch, waitUntil } = ctx;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const now = clock();

  const route = path.match(/^\/api\/auth\/([a-z]+)\/(start|callback)$/);
  if (route && method === 'GET') {
    const [, provider, step] = route;
    if (!PROVIDERS[provider]) throw new HttpError(404, 'Not found');
    if (!enabledProviders(env).includes(provider)) return problem('off');
    return step === 'start'
      ? start(request, db, { env, now, provider, url })
      : callback(request, db, { env, now, provider, url, fetchImpl, waitUntil });
  }

  if (path === '/api/me/identities' && method === 'GET') {
    const me = await signedIn(db, request, now);
    const rows = await db.all('SELECT provider, email, created_at FROM identities WHERE member_id = ? ORDER BY created_at', [
      me.id,
    ]);
    return json({
      identities: rows
        .filter((r) => PROVIDERS[r.provider])
        .map((r) => ({ provider: r.provider, name: PROVIDERS[r.provider].name, email: r.email, linkedAt: r.created_at })),
    });
  }

  const unlink = path.match(/^\/api\/me\/identities\/([a-z]+)$/);
  if (unlink && method === 'DELETE') {
    const me = await signedIn(db, request, now);
    await db.run('DELETE FROM identities WHERE member_id = ? AND provider = ?', [me.id, unlink[1]]);
    return json({ ok: true });
  }

  if (path === '/api/auth/choose' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    await hit(db, [{ key: `auth-choose:ip:${clientIp(request)}`, max: 30, windowMs: 15 * MINUTE }], now);
    const choice = await takeRecord(db, 'choice', body.token, now, { keep: true });
    if (!choice) throw new HttpError(400, 'That took too long. Please sign in again.');
    if (!body.memberId) {
      const rows = [];
      for (const id of choice.memberIds) {
        const m = await db.first(
          'SELECT m.id, m.name, c.name AS club FROM members m LEFT JOIN clubs c ON c.id = m.club_id WHERE m.id = ?',
          [id],
        );
        if (m) rows.push({ ...m, club: m.club || 'No club yet' });
      }
      return json({ choices: rows });
    }
    if (!choice.memberIds.includes(body.memberId)) throw new HttpError(400, 'Choose one of your clubs');
    await takeRecord(db, 'choice', body.token, now); // used up
    const me = await db.first('SELECT * FROM members WHERE id = ?', [body.memberId]);
    if (!me) throw new HttpError(400, 'That membership is gone. Please sign in again.');
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(await createSession(db, me.id, now, request), request) });
  }

  return null;
}

async function start(request, db, { env, now, provider, url }) {
  await hit(db, [{ key: `auth-start:ip:${clientIp(request)}`, max: 30, windowMs: 15 * MINUTE }], now);
  const intent = url.searchParams.get('intent') || 'signin';
  const state = { provider, intent, verifier: randomId(64), nonce: randomId(32) };

  if (intent === 'join') {
    const invite = url.searchParams.get('invite') || '';
    if (!/^[A-Za-z0-9]{1,40}$/.test(invite)) return problem('invite');
    state.invite = invite;
  } else if (intent === 'link') {
    // Linking needs someone signed in.
    const me = await currentMember(db, request, now);
    if (!me) return problem('signed-out');
    state.memberId = me.id;
  } else if (intent === 'start') {
    const ticket = await takeRecord(db, 'ticket', url.searchParams.get('ticket'), now);
    if (!ticket) return problem('ticket');
    state.club = ticket.club;
  } else if (intent === 'signup')
    state.intent = 'signin'; // the same thing: see the top of this file
  else if (intent !== 'signin') return problem('unknown');
  // A Stoa invite (invites.js) from the invite page: used only if Google brings back someone with no account yet.
  if (state.intent === 'signin' && INVITE_CODE.test(url.searchParams.get('invite') || ''))
    state.pass = url.searchParams.get('invite');
  // Someone who tapped "Start a club" on the website goes straight to naming it.
  if (state.intent === 'signin' && url.searchParams.get('next') === 'start') state.next = 'start';
  // Someone who tapped "Join the Stoa Society" on stoareads.com lands on the app's /society.
  if (state.intent === 'signin' && url.searchParams.get('next') === 'society') state.next = 'society';
  // Someone who tapped "Save" on a book goes back to save it once they're in.
  const save = state.intent === 'signin' && savableBook(url.searchParams.get('save'));
  if (save) state.save = save;
  // Someone who tapped "Read with a club" on a book goes back to start a club with it.
  const read = state.intent === 'signin' && !save && savablePick(url.searchParams.get('read'));
  if (read) state.read = read;
  // Someone who tapped "I've read it" on a book at stoareads.com goes back to mark it (WS-36).
  const finished = state.intent === 'signin' && !save && !read && savableBook(url.searchParams.get('finished'));
  if (finished) state.finished = finished;
  // Someone who tapped Sign in on a page goes back to that page (one site: stoareads.com/login?to=<page>).
  // Only a path on this site (safe-path.js, W3-8), and only when nothing above already says where to go.
  const back = state.intent === 'signin' && !save && !read && !finished && !state.next && safePath(url.searchParams.get('to'));
  if (back && back !== '/') state.to = back;

  const value = await putRecord(db, 'state', state, STATE_TTL, now);
  const { clientId } = credentials(env, provider);
  const p = PROVIDERS[provider];
  const to = new URL(p.authorize);
  to.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(env, url, provider),
    response_type: 'code',
    scope: p.scope,
    state: value,
    code_challenge: await pkceChallenge(state.verifier),
    code_challenge_method: 'S256',
    ...(provider === 'google' ? { nonce: state.nonce } : {}),
    ...p.extra,
  }).toString();
  return redirect(to.toString(), [stateCookie(value, request)]);
}

async function callback(request, db, { env, now, provider, url, fetchImpl, waitUntil }) {
  const value = url.searchParams.get('state') || '';
  // The state must be the one this browser was given, which stops forged sign-ins.
  if (!value || readCookie(request, STATE_COOKIE) !== value) return problem('state');
  const state = await takeRecord(db, 'state', value, now);
  if (!state || state.provider !== provider) return problem('state');
  if (url.searchParams.get('error')) return problem('cancelled');
  const code = url.searchParams.get('code');
  if (!code) return problem('cancelled');

  let profile;
  try {
    const { clientId, clientSecret } = credentials(env, provider);
    const res = await fetchImpl(PROVIDERS[provider].token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri(env, url, provider),
        code_verifier: state.verifier,
      }),
    });
    const tokens = await res.json().catch(() => ({}));
    if (!res.ok || tokens.error)
      throw failure(
        typeof tokens.error === 'string' ? tokens.error : `token-${res.status}`,
        tokens.error_description || tokens.error || `token endpoint answered ${res.status}`,
      );
    profile = await PROVIDERS[provider].profile(tokens, { clientId, nonce: state.nonce, now, fetchImpl });
  } catch (e) {
    console.error(`Sign-in with ${provider} failed:`, reasonFor(e), e.message);
    return problem('provider', reasonFor(e));
  }

  // The provider vouches for these addresses, so whoever uses them on Stoa has proven them.
  // Anything someone else set up on such an address before its owner proved it is taken back (SP-08).
  for (const address of profile.emails ?? []) {
    const unproven = await db.all('SELECT id FROM members WHERE email = ? AND email_unconfirmed IS NOT NULL', [address]);
    await claimAccounts(
      db,
      unproven.map((r) => r.id),
      request,
      now,
    );
    await db.run('UPDATE members SET email_unconfirmed = NULL WHERE email = ? AND email_unconfirmed IS NOT NULL', [address]);
  }

  const signIn = async (memberId, to = '/') =>
    redirect(to, [clearedStateCookie(), sessionCookie(await createSession(db, memberId, now, request), request)]);
  // A join lands on the club just joined: the shell's /me?welcome, or on stoareads.com, which serves no /me, /clubs
  // (public/app.js JOINED; dead-ends walk, .com, Nov 14).
  const joinedPath = isOneSite(request) ? '/clubs?joined' : '/me?welcome';

  if (state.intent === 'link') {
    const me = await db.first('SELECT * FROM members WHERE id = ?', [state.memberId]);
    if (!me) return problem('signed-out');
    const taken = await db.first(
      'SELECT 1 FROM identities i JOIN members m ON m.id = i.member_id WHERE i.provider = ? AND i.subject = ? AND m.club_id = ? AND m.id != ?',
      [provider, profile.subject, me.club_id, me.id],
    );
    if (taken) return problem('taken');
    await linkIdentity(db, me.id, provider, profile, now);
    return redirect(`/auth#linked=${provider}`, [clearedStateCookie()]);
  }

  if (state.intent === 'join') {
    const club = await db.first('SELECT * FROM clubs WHERE invite_code = ?', [state.invite]);
    if (!club) return problem('invite');
    if (await isBlocked(db, club.id, profile.email)) return problem('invite');
    // Already in this club? Then joining is just signing in.
    const { all, matched } = await membersFor(db, provider, profile, club.id);
    if (all.length) {
      for (const m of matched) await linkIdentity(db, m.id, provider, profile, now);
      return signIn(all[0].id);
    }
    // An account with no club yet moves into this one, rather than leaving it behind.
    const elsewhere = (await membersFor(db, provider, profile)).all;
    const account = elsewhere.find((m) => !inClub(m));
    if (account) {
      if (await isBlocked(db, club.id, account.email)) return problem('invite');
      const { member } = await enterClub(db, account, club, 'member', now, request);
      await linkIdentity(db, member.id, provider, profile, now);
      return signIn(member.id, joinedPath);
    }
    // Someone in another club already joins as themself: the same profile, password and books, and
    // the new club shows up among their clubs.
    const theirs = elsewhere.find(inClub);
    if (theirs) {
      if (await isBlocked(db, club.id, theirs.email)) return problem('invite');
      const id = await copyMembership(db, theirs, club.id, 'member', now);
      await linkIdentity(db, id, provider, profile, now);
      return signIn(id, joinedPath);
    }
    const id = randomId();
    await db.run('INSERT INTO members (id, club_id, name, email, role, joined_at) VALUES (?, ?, ?, ?, ?, ?)', [
      id,
      club.id,
      memberName(profile),
      profile.email,
      'member',
      now,
    ]);
    await linkIdentity(db, id, provider, profile, now);
    return signIn(id, joinedPath);
  }

  if (state.intent === 'start') {
    if (!profile.email) return problem('no-email');
    const { pass: startPass, ...details } = state.club;
    const club = { ...details, id: randomId(), invite_code: randomId(12) };
    await db.run('INSERT INTO clubs (id, name, tagline, timezone, invite_code, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      club.id,
      club.name,
      club.tagline,
      club.timezone,
      club.invite_code,
      now,
    ]);
    const account = (await membersFor(db, provider, profile)).all.find((m) => !inClub(m));
    if (account) {
      const { member } = await enterClub(db, account, club, 'organizer', now, request);
      await linkIdentity(db, member.id, provider, profile, now);
      return signIn(member.id);
    }
    // Someone new to Stoa (invite-only): the invite checked on the website's form is used now.
    let claim = null;
    if (inviteOnly(env)) {
      try {
        claim = await claimInvite(db, startPass, now);
      } catch {
        return problem(startPass ? 'invite-used' : 'invite-only');
      }
    }
    const id = randomId();
    await db.run('INSERT INTO members (id, club_id, name, email, role, joined_at) VALUES (?, ?, ?, ?, ?, ?)', [
      id,
      club.id,
      memberName(profile),
      profile.email,
      'organizer',
      now,
    ]);
    if (claim) await claim.done(id);
    await linkIdentity(db, id, provider, profile, now);
    return signIn(id);
  }

  // Signing in.
  const found = await membersFor(db, provider, profile);
  for (const m of found.matched) await linkIdentity(db, m.id, provider, profile, now);
  if (!found.all.length) {
    if (!profile.email) return problem('no-email');
    // Nobody here knows them yet: a hosted Stoa makes them an account, and the app takes it from there.
    if (!isHosted(env)) return problem('no-member');
    // Invite-only (invites.js): someone new needs an invite from the invite page; signing in never does.
    let claim = null;
    if (inviteOnly(env)) {
      try {
        claim = await claimInvite(db, state.pass, now);
      } catch {
        return problem(state.pass ? 'invite-used' : 'invite-only');
      }
    }
    const account = await createAccount(db, { name: memberName(profile), email: profile.email }, now);
    if (claim) await claim.done(account.id);
    await linkIdentity(db, account.id, provider, profile, now);
    await sendWelcome(env, { to: profile.email, name: account.name }, { fetchImpl, waitUntil });
    return signIn(
      account.id,
      state.save
        ? `/save/${state.save}`
        : state.finished
          ? `/finished/${state.finished}`
          : state.read
            ? `/read/${state.read}`
            : state.next === 'start'
              ? '/clubs/new?welcome'
              : state.next === 'society'
                ? '/society'
                : (state.to && safePath(state.to)) || '/welcome/subjects', // back to their page, else the first run
    );
  }
  const all = preferClubs(found.all, homeClubOf(request));
  if (all.length === 1)
    return signIn(
      all[0].id,
      state.save
        ? `/save/${state.save}`
        : state.finished
          ? `/finished/${state.finished}`
          : state.read
            ? `/read/${state.read}`
            : state.next === 'start' && !inClub(all[0])
              ? '/clubs/new'
              : state.next === 'society'
                ? '/society'
                : (state.to && safePath(state.to)) || '/',
    );
  const token = await putRecord(db, 'choice', { memberIds: all.map((m) => m.id) }, CHOICE_TTL, now);
  return redirect(`/auth#choose=${token}`, [clearedStateCookie()]);
}
