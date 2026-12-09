// Stoa's developer API (docs/DEVELOPER-API.md): personal API keys a member makes in Settings, and a small versioned,
// read-only API those keys open, for the Stoa SDK and its embeds. Off unless DEV_API is "on", so a merge ships it dark.
//
// Keys, with the member's own session (stoareads.app, or stoareads.com through one site):
//   GET    /api/me/keys          your keys: name, prefix, scopes, when made and last used. Never the key itself.
//   POST   /api/me/keys          { name, scopes? } -> { key, secret }. The secret is shown once and stored only as a
//                                SHA-256 hash. Needs a sign-in (or password re-entry) in the last 10 minutes.
//   DELETE /api/me/keys/:id      revokes a key at once
//
// The API, with `Authorization: Bearer stoa_sk_...` and never a cookie:
//   GET /api/v1/me               your reader page's handle, address and visibility
//   GET /api/v1/me/shelf         your books (?shelf=want|reading|read), without Did not finish, ratings or what you wrote
//   GET /api/v1/me/goal          this year's goal and how many Read books you finished this year (?year= last/this/next)
//   GET /api/v1/books/:id        a public Stoa book: the same title, authors and year its page shows
//   GET /api/v1/books?ids=a,b    up to 50 of them
//
// Rules (Forge): a key reads only its own reader's books and goal plus public catalog data. Ratings and notes never
// leave through a key, even to their owner, because a key can end up on a server that draws public pages. Nothing
// from the ranking (scores, signals, evidence) is served. Keys stop working while the account waits to be erased and
// are erased with it. Each key has a per-minute and per-day limit, and wrong keys are limited by address.

import { randomId, sha256 } from './auth.js';
import { requireAccount } from './club.js';
import { readerIdFor } from './reading.js';
import { recentlyConfirmed } from './account-delete.js';
import { catalogBook, MAX_IDS } from './catalog.js';
import { isCoverUrl, sourceFor } from './covers.js';
import { amazonSettings, amazonUrl } from './amazon.js';
import { clientIp, hit, retryAfterSeconds, DAY, MINUTE } from './limits.js';
import { siteUrl } from './signup.js';
import { HttpError, ValidationError, readJson, text } from './validate.js';

export const API_VERSION = 'v1';
export const KEY_PREFIX = 'stoa_sk_';
export const SCOPES = ['catalog:read', 'shelf:read', 'goal:read'];
export const MAX_KEYS = 5;
export const PER_MINUTE = 60;
// A low start until there is real use (Forge on #724).
export const PER_DAY = 2_000;
const BAD_KEYS_PER_10_MIN = 20;
// Did not finish stays off the API as it stays off the public page: a key can end up on a server that draws one.
const SHELVES = ['want', 'reading', 'read'];
// A secret is 32 characters of the unambiguous alphabet (auth.js randomId): about 187 bits.
const KEY_SHAPE = /^stoa_sk_[A-Za-z0-9]{32}$/;

export const devApiEnabled = (env = {}) => env.DEV_API === 'on';

const HEADERS = { 'cache-control': 'private, no-store', 'x-stoa-api': API_VERSION };

/** Handles /api/me/keys and /api/v1/*, or returns null. */
export async function handleDevApi(request, db, { json, env = {}, now: clock = Date.now }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const isKeys = path === '/api/me/keys' || path.startsWith('/api/me/keys/');
  const isV1 = path === '/api/v1' || path.startsWith('/api/v1/');
  if (!isKeys && !isV1) return null;
  if (!devApiEnabled(env)) return json({ error: 'Not found' }, 404);
  const now = clock();
  if (isKeys) return keys(request, db, { json, now, path });
  try {
    return await v1(request, db, { json, env, now, url, path });
  } catch (e) {
    // A refused request says when to come back (Vera, Dec 9): Retry-After in seconds, as HTTP clients expect.
    if (e instanceof HttpError && e.status === 429)
      return json({ error: e.message, code: 'rate_limited' }, 429, { ...HEADERS, 'retry-after': String(e.retryAfter ?? 60) });
    throw e;
  }
}

// ---- Keys ---------------------------------------------------------------------------------------------------------

function keyInfo(row) {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    scopes: JSON.parse(row.scopes),
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at ?? null,
  };
}

function cleanScopes(value) {
  if (value === undefined || value === null) return [...SCOPES];
  if (!Array.isArray(value) || !value.length) throw new ValidationError('Pick at least one scope');
  const out = [...new Set(value)];
  for (const s of out) if (!SCOPES.includes(s)) throw new ValidationError(`Scopes are ${SCOPES.join(', ')}`);
  return SCOPES.filter((s) => out.includes(s));
}

async function keys(request, db, { json, now, path }) {
  const me = await requireAccount(db, request, now);
  const readerId = await readerIdFor(db, me);
  const method = request.method;

  if (path === '/api/me/keys' && method === 'GET') {
    const rows = await db.all('SELECT * FROM api_keys WHERE reader_id = ? AND revoked_at IS NULL ORDER BY created_at DESC', [
      readerId,
    ]);
    return json({ keys: rows.map(keyInfo), scopes: SCOPES, max: MAX_KEYS }, 200, HEADERS);
  }

  if (path === '/api/me/keys' && method === 'POST') {
    const body = await readJson(request);
    // A key outlives the session that made it, so making one needs a fresh sign-in, as deleting the account does.
    if (!(await recentlyConfirmed(db, me, now)))
      return json({ error: 'Please confirm it’s you first.', reauth: true, code: 'reauth' }, 403, HEADERS);
    if (await db.first('SELECT 1 FROM account_deletions WHERE reader_id = ?', [readerId]))
      throw new HttpError(409, 'Your account is waiting to be deleted');
    const name = text(body.name, 'Name', { max: 60 }) || 'My key';
    const scopes = cleanScopes(body.scopes);
    const live = await db.first('SELECT COUNT(*) AS n FROM api_keys WHERE reader_id = ? AND revoked_at IS NULL', [readerId]);
    if (live.n >= MAX_KEYS) throw new HttpError(409, `You can have ${MAX_KEYS} keys. Revoke one first.`);
    const secret = `${KEY_PREFIX}${randomId(32)}`;
    const row = {
      id: randomId(),
      reader_id: readerId,
      name,
      prefix: secret.slice(0, KEY_PREFIX.length + 4),
      key_hash: await sha256(secret),
      scopes: JSON.stringify(scopes),
      created_at: now,
    };
    await db.run(
      'INSERT INTO api_keys (id, reader_id, name, prefix, key_hash, scopes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [row.id, row.reader_id, row.name, row.prefix, row.key_hash, row.scopes, row.created_at],
    );
    console.log(JSON.stringify({ event: 'api-key-created', key: row.id }));
    // The one time the secret is shown. It is never stored, logged or shown again.
    return json({ key: keyInfo(row), secret }, 201, HEADERS);
  }

  const one = path.match(/^\/api\/me\/keys\/([A-Za-z0-9]{6,40})$/);
  if (one && method === 'DELETE') {
    const res = await db.run('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND reader_id = ? AND revoked_at IS NULL', [
      now,
      one[1],
      readerId,
    ]);
    if (!changes(res)) throw new HttpError(404, 'No key here by that id');
    console.log(JSON.stringify({ event: 'api-key-revoked', key: one[1] }));
    return json({ revoked: true }, 200, HEADERS);
  }

  return json({ error: 'Not found' }, 404);
}

const changes = (res) => Number(res?.meta?.changes ?? res?.changes ?? 0);

// ---- The API ------------------------------------------------------------------------------------------------------

function bearer(request) {
  const header = request.headers.get('authorization') || '';
  const m = header.match(/^Bearer\s+(\S+)$/i);
  return m ? m[1] : null;
}

const denied = (json, message, status, code) =>
  json({ error: message, code }, status, { ...HEADERS, ...(status === 401 ? { 'www-authenticate': 'Bearer' } : {}) });

/** The key's row when the request carries a live one, or a refusal. Counts the request against its limits. */
async function authorize(request, db, { json, now }) {
  const secret = bearer(request);
  const badLimit = { key: `api-bad:ip:${clientIp(request)}`, max: BAD_KEYS_PER_10_MIN, windowMs: 10 * MINUTE };
  const refuse = async () => {
    // Wrong keys count against the address, so keys can't be guessed; the 429 replaces the 401 once it's spent.
    await hit(db, [badLimit], now);
    return { refusal: denied(json, 'This needs a valid Stoa API key', 401, 'invalid_key') };
  };
  if (!secret || !KEY_SHAPE.test(secret)) return refuse();
  const row = await db.first('SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL', [await sha256(secret)]);
  if (!row) return refuse();
  if (await db.first('SELECT 1 FROM account_deletions WHERE reader_id = ?', [row.reader_id])) return refuse();
  // One row per request (Forge on #724): the day limit counts the same rows over 24 hours (the sweep keeps a day).
  const counted = await sha256(`limit:api:${row.id}`);
  const today = await db.first('SELECT COUNT(*) AS n FROM rate_limits WHERE key = ? AND created_at > ?', [counted, now - DAY]);
  if (today.n >= PER_DAY) {
    const refused = new HttpError(429, 'This key has used its requests for today.');
    const oldest = await db.first('SELECT MIN(created_at) AS t FROM rate_limits WHERE key = ? AND created_at > ?', [
      counted,
      now - DAY,
    ]);
    refused.retryAfter = retryAfterSeconds(oldest?.t, DAY, now);
    throw refused;
  }
  await hit(
    db,
    [{ key: `api:${row.id}`, max: PER_MINUTE, windowMs: MINUTE, message: 'Too many requests. Try again in a minute.' }],
    now,
  );
  // Last used, at most once an hour, so Settings can show a key that's still in use.
  if (!row.last_used_at || now - row.last_used_at > 60 * MINUTE)
    await db.run('UPDATE api_keys SET last_used_at = ? WHERE id = ?', [now, row.id]);
  return { key: { ...row, scopes: JSON.parse(row.scopes) } };
}

function need(key, scope, json) {
  return key.scopes.includes(scope) ? null : denied(json, `This key doesn’t have the ${scope} scope`, 403, 'missing_scope');
}

/** A public catalog book as the API gives it, with its page on stoareads.com. */
export function apiBook(b, site) {
  return { id: b.id, title: b.title, authors: b.authors, year: b.year ?? null, url: site ? `${site}/book/${b.id}` : null };
}

/** One of your books, without its rating, note or the times you touched it. Buy links keep Stoa's Amazon tag. */
export function shelfBook(b, amazon) {
  const authors = b.authors ? JSON.parse(b.authors) : [];
  return {
    id: b.id,
    title: b.title,
    authors,
    year: b.year ?? null,
    isbn: b.isbn ?? null,
    // The cover straight from Open Library or Google Books, a full address: Stoa's own /api/covers path is relative
    // and answers only same-origin, so it 404s or is refused in a developer's code (Vera, Dec 9). None: null.
    cover: b.cover_url && isCoverUrl(b.cover_url) ? sourceFor(b.cover_url, 'M') : null,
    shelf: b.shelf,
    finishedOn: b.finished_on ?? null,
    favourite: Boolean(b.favourite),
    amazonUrl: amazonUrl({ title: b.title, authors, isbn: b.isbn }, amazon),
  };
}

async function v1(request, db, { json, env, now, url, path }) {
  if (request.method === 'OPTIONS' || !['GET', 'HEAD'].includes(request.method))
    return json({ error: 'The Stoa API is read-only: use GET' }, 405, { ...HEADERS, allow: 'GET, HEAD' });
  const auth = await authorize(request, db, { json, now });
  if (auth.refusal) return auth.refusal;
  const { key } = auth;
  const site = siteUrl(env);

  if (path === '/api/v1/me') {
    const reader = await db.first('SELECT handle, public FROM readers WHERE id = ?', [key.reader_id]);
    return json(
      {
        reader: {
          handle: reader?.handle ?? null,
          public: Boolean(reader?.public),
          url: reader?.handle && site ? `${site}/@${reader.handle}` : null,
        },
        key: { id: key.id, name: key.name, scopes: key.scopes },
      },
      200,
      HEADERS,
    );
  }

  if (path === '/api/v1/me/shelf') {
    const refused = need(key, 'shelf:read', json);
    if (refused) return refused;
    const only = url.searchParams.get('shelf');
    if (only !== null && !SHELVES.includes(only)) throw new ValidationError('shelf is want, reading or read');
    const rows = await db.all(
      `SELECT * FROM reader_books WHERE reader_id = ? AND shelf != 'dnf' ${only ? 'AND shelf = ?' : ''}
       ORDER BY CASE shelf WHEN 'reading' THEN 0 WHEN 'want' THEN 1 WHEN 'read' THEN 2 ELSE 3 END,
         CASE WHEN shelf = 'want' THEN position END, finished_on DESC, updated_at DESC`,
      only ? [key.reader_id, only] : [key.reader_id],
    );
    const amazon = amazonSettings(env);
    return json({ books: rows.map((b) => shelfBook(b, amazon)) }, 200, HEADERS);
  }

  if (path === '/api/v1/me/goal') {
    const refused = need(key, 'goal:read', json);
    if (refused) return refused;
    const thisYear = new Date(now).getUTCFullYear();
    const year = url.searchParams.has('year') ? Number(url.searchParams.get('year')) : thisYear;
    if (![thisYear - 1, thisYear, thisYear + 1].includes(year)) throw new ValidationError('year is last year, this year or next');
    const goal = await db.first('SELECT target FROM reader_goals WHERE reader_id = ? AND year = ?', [key.reader_id, year]);
    const read = await db.first(
      "SELECT COUNT(*) AS n FROM reader_books WHERE reader_id = ? AND shelf = 'read' AND substr(finished_on, 1, 4) = ?",
      [key.reader_id, String(year)],
    );
    return json({ goal: { year, target: goal?.target ?? null, read: read.n } }, 200, HEADERS);
  }

  const one = path.match(/^\/api\/v1\/books\/([a-z0-9-]{1,120})$/);
  if (one || path === '/api/v1/books') {
    const refused = need(key, 'catalog:read', json);
    if (refused) return refused;
    if (one) {
      const b = catalogBook(one[1]);
      if (!b) return json({ error: 'No Stoa book by that id', code: 'not_found' }, 404, HEADERS);
      return json({ book: apiBook(b, site) }, 200, HEADERS);
    }
    const ids = [...new Set((url.searchParams.get('ids') || '').split(',').filter(Boolean))];
    if (!ids.length) throw new ValidationError('Send ids=a,b,c');
    if (ids.length > MAX_IDS) throw new ValidationError(`At most ${MAX_IDS} books at a time`);
    return json(
      {
        books: ids
          .map(catalogBook)
          .filter(Boolean)
          .map((b) => apiBook(b, site)),
      },
      200,
      HEADERS,
    );
  }

  return json({ error: 'Not found', code: 'not_found' }, 404, HEADERS);
}
