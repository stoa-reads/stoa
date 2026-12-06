// A club's own address on a hosted Stoa. stoareads.app hosts many clubs, and a club can also be
// reached at its own domain (Charlotte Books & Bourbon at cltbb.com). Same Worker, same database,
// same accounts: someone signs in on either address with the same email, password or Google
// account, and sees the same club. On the club's own address:
//   - signed-out visitors see the club's members-only door, in the club's look, with its About
//   - signing in opens that club, whichever club the person had open last
//   - an account outside the club sees a "not a member yet" door, never another club
//   - links in emails about the club point at its own address
//
// Set it in wrangler.toml, one table per address:
//   [vars.CLUB_SITES."cltbb.com"]
//   club = "gkqfrNGynQ"        the club's id
//   about = """..."""          optional: a few lines for the signed-out page
//   logo = "cltbb-owl"         optional: a logo shipped in src/club-logos.js, worn on this address
//                              instead of the one uploaded in Settings

import { NO_CLUB, SESSION_COOKIE, readCookie, sha256, setHomeClub } from './auth.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const cache = new WeakMap();

/** CLUB_SITES as { host: { club, about } }, from a wrangler.toml table or a JSON string. */
export function clubSites(env = {}) {
  const raw = env.CLUB_SITES;
  if (!raw) return {};
  if (typeof raw === 'object' && cache.has(raw)) return cache.get(raw);
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('The CLUB_SITES variable is not valid JSON');
    }
  }
  if (!isObject(parsed)) throw new Error('The CLUB_SITES variable must be a table of addresses');
  const sites = {};
  for (const [host, site] of Object.entries(parsed)) {
    if (!isObject(site) || typeof site.club !== 'string' || !site.club)
      throw new Error(`CLUB_SITES."${host}" needs the club's id`);
    sites[host.toLowerCase()] = {
      host: host.toLowerCase(),
      club: site.club,
      about: typeof site.about === 'string' && site.about.trim() ? site.about : null,
      logo: typeof site.logo === 'string' && site.logo ? site.logo : null,
    };
  }
  if (typeof raw === 'object') cache.set(raw, sites);
  return sites;
}

/** The club site a request came in on, or null on the Stoa's own address. */
export const clubSiteFor = (env, url) => clubSites(env)[new URL(url).hostname.toLowerCase()] || null;

/** A club's own address (https://cltbb.com), or null when it has none. */
export function clubSiteUrl(env, clubId) {
  for (const site of Object.values(clubSites(env))) if (site.club === clubId) return `https://${site.host}`;
  return null;
}

/**
 * The settings for a request on a club's own address: private, the club's About, links to that
 * address, and HOME_CLUB naming the club. Elsewhere the settings as they are.
 */
export function envForSite(env, site) {
  if (!site) return env;
  return {
    ...env,
    PRIVATE: 'true',
    ABOUT: site.about ?? '',
    // Where the rest of this Stoa lives, for "your other clubs" links.
    HOME_APP_URL: env.APP_URL || null,
    APP_URL: `https://${site.host}`,
    HOME_CLUB: site.club,
    HOME_LOGO: site.logo,
  };
}

/**
 * On a club's own address, the session opens that club: a session left on another membership of
 * the same person moves to their membership here. Someone with no membership here stays where they
 * are, and requireMember keeps them out of the club's pages (club.js).
 */
export async function openHomeClub(db, request, home) {
  setHomeClub(request, home);
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return;
  const hash = await sha256(token);
  const me = await db.first(
    'SELECT m.id, m.club_id, m.reader_id FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.token_hash = ?',
    [hash],
  );
  if (!me || me.club_id === home) return;
  // The same person: one reader (memberships made from one account), or one Google or GitHub
  // account. Never the same email alone, which joining a club doesn't prove.
  const here = await db.first(
    `SELECT m.id FROM members m
      WHERE m.club_id = ? AND m.club_id != ? AND (
        (? IS NOT NULL AND m.reader_id = ?) OR m.id IN (
          SELECT j.member_id FROM identities i
            JOIN identities j ON j.provider = i.provider AND j.subject = i.subject
           WHERE i.member_id = ?))
      LIMIT 1`,
    [home, NO_CLUB, me.reader_id, me.reader_id, me.id],
  );
  if (here) await db.run('UPDATE sessions SET member_id = ? WHERE token_hash = ?', [here.id, hash]);
}
