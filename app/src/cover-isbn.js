// Google Books, by exact ISBN-13, for the catalog's cover work.
//   GET /api/cover/isbn/:isbn13
// Answers { isbn13, volume_id, title, language, image_links } for the one Google Books volume whose
// industryIdentifiers hold exactly that ISBN-13, or 404 { isbn13, found: false }. Never a title search
// and never another provider: a volume that only resembles the book is no answer.
//
// The key (GOOGLE_BOOKS_API_KEY) is only ever used server-side, in the request to Google. It is never in
// a response, a log line or an error: image links are rebuilt from the volume id, never passed through.
// Every answer, a hit or a miss, is kept in D1 for 30 days as { found, volume_id } only: no title, language or
// image links from Google are stored (Google's API terms on caching; Forge and Theo, Nov 8). A kept answer's image
// links are rebuilt from the volume id when it's read, and its title and language come back null. Google is called at most DAILY_CAP times
// a UTC day across all requests (each lookup is a search and then a volume read: two calls). Past the
// cap the answer is 503 and nothing is stored, so a later day can still look the ISBN up. One address gets
// 30 fresh lookups an hour (429 past that), so no one visitor can spend the day's cap.

import { HOUR, clientIp, hit } from './limits.js';
import { HttpError } from './validate.js';

const GOOGLE_BOOKS = 'https://www.googleapis.com/books/v1/volumes';
export const KEEP_FOR = 30 * 24 * 60 * 60 * 1000;
export const DAILY_CAP = 200;
const SIZES = ['smallThumbnail', 'thumbnail', 'small', 'medium', 'large', 'extraLarge'];
const ZOOM = { smallThumbnail: 5, thumbnail: 1, small: 2, medium: 3, large: 4, extraLarge: 6 };
const VOLUME_ID = /^[A-Za-z0-9_-]{6,20}$/;

/** True for a 13-digit ISBN (978/979) whose check digit is right. */
export function isIsbn13(s) {
  if (!/^97[89]\d{10}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(s[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(s[12]);
}

/** A volume's image links, rebuilt as https books.google.com URLs from its id: nothing passed through. */
export function imageLinks(volumeId, links = {}) {
  if (!VOLUME_ID.test(volumeId || '')) return {};
  const out = {};
  for (const size of SIZES)
    if (links[size])
      out[size] = `https://books.google.com/books/content?id=${volumeId}&printsec=frontcover&img=1&zoom=${ZOOM[size]}`;
  return out;
}

/**
 * What a kept answer stores: whether there was a volume, its id, and which cover sizes it has (names only, so a
 * coverless volume never gets Google's "image not available" placeholder; Vera). Nothing else from Google.
 */
export const stored = (r) =>
  r.found && VOLUME_ID.test(r.volume_id || '')
    ? { found: true, volume_id: r.volume_id, sizes: SIZES.filter((s) => r.image_links?.[s]) }
    : { found: false };

/** A kept answer's sizes as imageLinks() takes them; a row without sizes has no cover links. */
const keptSizes = (r) =>
  Object.fromEntries((Array.isArray(r.sizes) ? r.sizes : []).filter((s) => SIZES.includes(s)).map((s) => [s, true]));

/** The volume among Google's answers that carries exactly this ISBN-13, or null. */
export function exactVolume(items, isbn13) {
  return (
    (items || []).find(
      (it) =>
        VOLUME_ID.test(it?.id || '') &&
        (it.volumeInfo?.industryIdentifiers || []).some((x) => x?.type === 'ISBN_13' && String(x.identifier) === isbn13),
    ) || null
  );
}

const day = (now) => new Date(now).toISOString().slice(0, 10);

/** Takes `n` of today's Google calls if they're left; false when the cap is reached. */
async function spend(db, now, n) {
  const d = day(now);
  await db.run('INSERT OR IGNORE INTO gbooks_calls (day, n) VALUES (?, 0)', [d]);
  // One conditional update, so two requests at once can't both pass the cap (Vera, #198).
  const row = await db.first('UPDATE gbooks_calls SET n = n + ? WHERE day = ? AND n + ? <= ? RETURNING n', [n, d, n, DAILY_CAP]);
  return Boolean(row);
}

// The key goes in the x-goog-api-key header, never the URL, so no trace of a subrequest URL holds it (Vera, #198).
// Once per isolate, the Cache-Control Google sends on a 200, so we can see the real TTL (Forge). Only that value.
let toldCacheControl = false;
async function getJson(url, fetchImpl, env) {
  const headers = { accept: 'application/json' };
  if (env.GOOGLE_BOOKS_API_KEY) headers['x-goog-api-key'] = env.GOOGLE_BOOKS_API_KEY;
  try {
    const res = await fetchImpl(url, { headers });
    if (res.ok && !toldCacheControl) {
      toldCacheControl = true;
      console.log(`Google Books cache-control: ${res.headers?.get?.('cache-control') ?? '(none)'}`);
    }
    return res.ok ? await res.json() : { failed: res.status };
  } catch {
    return { failed: 'network' };
  }
}

/** Looks one ISBN-13 up at Google Books: { found, ...answer }, or { unavailable } when Google failed. */
export async function lookupIsbn(isbn13, { env = {}, fetchImpl = fetch } = {}) {
  const search = new URL(GOOGLE_BOOKS);
  search.searchParams.set('q', `isbn:${isbn13}`);
  search.searchParams.set('maxResults', '5');
  search.searchParams.set('printType', 'books');
  const found = await getJson(search, fetchImpl, env);
  if (found.failed) return { unavailable: true };
  const vol = exactVolume(found.items, isbn13);
  if (!vol) return { found: false };
  // The volume read carries the larger image sizes a search leaves out; the search's links stand if it fails.
  const read = new URL(`${GOOGLE_BOOKS}/${vol.id}`);
  const full = await getJson(read, fetchImpl, env);
  const info = full.failed ? vol.volumeInfo : { ...vol.volumeInfo, ...full.volumeInfo };
  return {
    found: true,
    volume_id: vol.id,
    title: typeof info.title === 'string' ? info.title.slice(0, 300) : null,
    language: typeof info.language === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(info.language) ? info.language : null,
    image_links: imageLinks(vol.id, {
      ...(vol.volumeInfo?.imageLinks || {}),
      ...(full.failed ? {} : full.volumeInfo?.imageLinks || {}),
    }),
  };
}

// A fresh lookup answers with everything Google said; a kept one with its id, rebuilt thumbnails and no title or language.
const answer = (isbn13, r) =>
  r.found
    ? {
        status: 200,
        body: {
          isbn13,
          volume_id: r.volume_id,
          title: r.title ?? null,
          language: r.language ?? null,
          image_links: r.image_links ?? imageLinks(r.volume_id, keptSizes(r)),
        },
      }
    : { status: 404, body: { isbn13, found: false } };

export async function handleCoverIsbn(request, db, { env = {}, now: clock = Date.now, fetchImpl = fetch } = {}) {
  const url = new URL(request.url);
  const m = url.pathname.match(/^\/api\/cover\/isbn\/([^/]*)\/?$/);
  if (!m) return null;
  if (request.method !== 'GET') throw new HttpError(405, 'Only GET');
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  };
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });
  const isbn13 = m[1];
  if (!isIsbn13(isbn13)) return reply(400, { error: 'Give a 13-digit ISBN.' });

  const now = clock();
  const kept = await db.first('SELECT result, checked_at FROM gbooks_isbn WHERE isbn13 = ?', [isbn13]);
  if (kept && now - kept.checked_at < KEEP_FOR) {
    const a = answer(isbn13, JSON.parse(kept.result));
    return reply(a.status, a.body);
  }
  // One address can't burn the day's cap: 30 fresh lookups an hour each (Forge, #198). Cached answers don't count.
  await hit(db, [{ key: `gbooks:ip:${clientIp(request)}`, max: 30, windowMs: HOUR }], now);
  if (!(await spend(db, now, 2)))
    return reply(503, { error: 'Today’s Google Books lookups are used up. Try again tomorrow (UTC).' });
  const r = await lookupIsbn(isbn13, { env, fetchImpl });
  if (r.unavailable) return reply(503, { error: 'Google Books didn’t answer. Try again later.' });
  await db.run('INSERT OR REPLACE INTO gbooks_isbn (isbn13, result, checked_at) VALUES (?, ?, ?)', [
    isbn13,
    JSON.stringify(stored(r)),
    now,
  ]);
  const a = answer(isbn13, r);
  return reply(a.status, a.body);
}
