// Public data for Stoa's embeds (docs/DEVELOPER-API.md, @stoa/embed in stoa-reads/stoa-sdk): no key and no cookie, so
// nothing secret ever sits in a web page (Forge on #724). Off with the developer API (DEV_API).
//
//   GET /api/embed/readers/:handle   what a signed-out visitor sees on stoareads.com/@handle: the reader's name, this
//                                    year's goal and their Want, Reading and Read books. Only when the page is public.
//   GET /api/embed/books/:id         a public Stoa book: title, authors, year and its page
//
// Rules: the request's cookie is never read, so a signed-in viewer gets exactly what anyone else gets. A private page
// (seen by club mates only), an account waiting to be erased and a private Stoa answer 404, the same as a page that
// doesn't exist. Never ratings, notes, Did not finish, the times a book was touched, or anything from the ranking.
// Any site may read it (CORS *), so it is limited by address and by handle.

import { catalogBook } from './catalog.js';
import { isCoverUrl, sourceFor } from './covers.js';
import { amazonSettings } from './amazon.js';
import { clientIp, hit, MINUTE } from './limits.js';
import { siteUrl } from './signup.js';
import { HttpError, ValidationError } from './validate.js';
import { apiBook, devApiEnabled, shelfBook, API_VERSION } from './dev-api.js';

export const EMBED_PER_MINUTE_IP = 120;
export const EMBED_PER_MINUTE_HANDLE = 600;
/** The most books an embed draws per shelf; a shelf longer than that links to the page. */
export const EMBED_MAX_BOOKS = 60;
const SHELVES = ['reading', 'want', 'read'];

const HEADERS = {
  'access-control-allow-origin': '*',
  'cache-control': 'public, max-age=300',
  'x-stoa-api': API_VERSION,
  'x-content-type-options': 'nosniff',
};

/** Handles /api/embed/*, or returns null. */
export async function handleEmbed(request, db, { json, env = {}, now: clock = Date.now, waitUntil, edgeCache }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  if (path !== '/api/embed' && !path.startsWith('/api/embed/')) return null;
  if (!devApiEnabled(env)) return json({ error: 'Not found' }, 404);
  const answer = (body, status = 200, extra = {}) => json(body, status, { ...HEADERS, ...extra });
  if (request.method === 'OPTIONS')
    return new Response(null, {
      status: 204,
      headers: { ...HEADERS, 'access-control-allow-methods': 'GET, HEAD', 'access-control-max-age': '86400' },
    });
  if (!['GET', 'HEAD'].includes(request.method))
    return answer({ error: 'Embeds are read-only: use GET' }, 405, { allow: 'GET, HEAD' });
  // Cloudflare's edge cache in front of the 200s (Forge on #726): a repeat view costs no database work and no limit
  // row, so a busy page is free and a reader's handle bucket can't be drained through cached views. Keyed on the
  // full address only; the answer is the same for everyone. A page made private can show for up to 5 minutes.
  const cache = edgeCache === undefined ? globalThis.caches?.default : edgeCache;
  const key = cache && request.method === 'GET' ? new Request(url.href, { method: 'GET' }) : null;
  if (key) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }
  try {
    const res = await route(request, db, { answer, env, now: clock(), url, path });
    if (key && res.status === 200) {
      const put = cache.put(key, res.clone());
      if (waitUntil) waitUntil(put);
      else await put;
    }
    return res;
  } catch (err) {
    // Every answer carries CORS, errors too, so a widget can say why instead of failing blind.
    if (err instanceof HttpError || err instanceof ValidationError)
      return answer({ error: err.message }, err.status ?? 400, { 'cache-control': 'no-store' });
    throw err;
  }
}

async function route(request, db, { answer, env, now, url, path }) {
  const site = siteUrl(env);
  const limits = [
    {
      key: `embed:ip:${clientIp(request)}`,
      max: EMBED_PER_MINUTE_IP,
      windowMs: MINUTE,
      message: 'Too many requests. Try again in a minute.',
    },
  ];

  const book = path.match(/^\/api\/embed\/books\/([a-z0-9-]{1,120})$/);
  if (book) {
    await hit(db, limits, now);
    const b = catalogBook(book[1]);
    if (!b) return answer({ error: 'No Stoa book by that id', code: 'not_found' }, 404);
    return answer({ book: apiBook(b, site) });
  }

  const page = path.match(/^\/api\/embed\/readers\/([A-Za-z0-9-]{1,40})$/);
  if (page) {
    const handle = page[1].toLowerCase();
    await hit(
      db,
      [
        ...limits,
        {
          key: `embed:handle:${handle}`,
          max: EMBED_PER_MINUTE_HANDLE,
          windowMs: MINUTE,
          message: 'Too many requests. Try again in a minute.',
        },
      ],
      now,
    );
    const only = url.searchParams.get('shelf');
    if (only !== null && !SHELVES.includes(only)) throw new ValidationError('shelf is want, reading or read');
    const gone = () => answer({ error: 'There’s no public reader page here by that name', code: 'not_found' }, 404);
    // A private Stoa shows reader pages only to people signed in to it, and an embed is never signed in.
    if (env.PRIVATE === true || env.PRIVATE === 'true') return gone();
    const row = await db.first('SELECT id, handle, public FROM readers WHERE handle = ?', [handle]);
    if (!row || !row.public) return gone();
    if (await db.first('SELECT 1 FROM account_deletions WHERE reader_id = ?', [row.id])) return gone();
    const person = await db.first(
      'SELECT name FROM members WHERE reader_id = ? ORDER BY (id = reader_id) DESC, joined_at DESC LIMIT 1',
      [row.id],
    );
    if (!person) return gone();
    const year = new Date(now).getUTCFullYear();
    const goal = await db.first('SELECT target FROM reader_goals WHERE reader_id = ? AND year = ?', [row.id, year]);
    const read = await db.first(
      "SELECT COUNT(*) AS n FROM reader_books WHERE reader_id = ? AND shelf = 'read' AND substr(finished_on, 1, 4) = ?",
      [row.id, String(year)],
    );
    const amazon = amazonSettings(env);
    const books = [];
    const counts = {};
    for (const shelf of only ? [only] : SHELVES) {
      const rows = await db.all(
        `SELECT * FROM reader_books WHERE reader_id = ? AND shelf = ?
         ORDER BY CASE WHEN shelf = 'want' THEN position END, finished_on DESC, updated_at DESC`,
        [row.id, shelf],
      );
      counts[shelf] = rows.length;
      // The cover straight from Open Library or Google Books: Stoa's own cover address answers only same-origin
      // (CORP), and someone else's page is another origin. No stored cover means the widget sets the title in type.
      books.push(
        ...rows.slice(0, EMBED_MAX_BOOKS).map((b) => ({
          ...shelfBook(b, amazon),
          cover: b.cover_url && isCoverUrl(b.cover_url) ? sourceFor(b.cover_url, 'M') : null,
        })),
      );
    }
    return answer({
      reader: { handle: row.handle, name: person.name, url: site ? `${site}/@${row.handle}` : null },
      goal: { year, target: goal?.target ?? null, read: read.n },
      counts,
      books,
    });
  }

  return answer({ error: 'Not found', code: 'not_found' }, 404);
}
