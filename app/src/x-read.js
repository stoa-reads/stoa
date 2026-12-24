// Reading one X post through X's own API, on demand (the owner 03:49 UTC Dec 23: "absolutely necessary to be able to
// read a post see its engagement comments", "accessible permanently for the algorithm not only one time").
//
//   - On only while X_READ = "on", the X_BEARER_TOKEN secret is set, X_API_MONTHLY_USD_CAP is set (never above
//     x-api.js MAX_MONTHLY_USD) and X_READ_SHA256 holds the SHA-256 of the squad's bearer token (its own token, never
//     another route's).
//   - One read is at most two calls: X's post lookup (the post, its public metrics, its author's handle and its media
//     types) and one recent search for its replies (conversation_id:<id>, at most X_READ_MAX_REPLIES). Recent search
//     only covers the last 7 days, so a read of an older post says its replies are partial.
//   - Each read reserves its worst case against the X API's monthly cap (provider_usage 'xapi', shared with every X
//     job) and settles to the posts and users X returned. At most X_READ_DAILY_MAX reads a day; a post read in the
//     last hour is answered from D1 without a call.
//   - Post and reply text is read in memory only, to match it against the catalog's titles (x-api.js
//     catalogMatcher), and is never stored, logged, returned or sent to a model. Kept: the post's id, author id and
//     handle, date, public metrics, image count, and the catalog books it or a reply names (with that reply's id and
//     author id). Deletion: docs/X-DELETION.md.
//   - A post whose only clue is an image is marked needs_image_read; Grok's X read handles those (x-post-books.js).
//   - Books not in the catalog (Theo's ruling, Forge's guardrails, Dec 23): book-shaped lines only ("Title by Author",
//     a list line with an author, or a quoted title followed by "by Author"), title at most 16 words and 120
//     characters, author at most 6 words and 80, 20 at most a read; kept as {title, author, line index} with the post
//     or reply id, never the line around it. Internal leads, never shown.

import { CATALOG_ROWS } from './catalog-data.js';
import { titleKey } from './x-sweep.js';
import { MAX_MONTHLY_USD, PROVIDER, USD_PER_POST, catalogMatcher, xApiKeyPresent, xApiMonthlyCap } from './x-api.js';
import { LOOKUP_URL, USD_PER_USER } from './x-lookup.js';
import { SEARCH_URL } from './x-api.js';
import { reserve, settle } from './usage.js';
import { clientIp, hit } from './limits.js';

export const ROUTE = '/api/x-read';
export const DEFAULT_MAX_REPLIES = 50;
export const MAX_REPLIES = 100;
export const DEFAULT_DAILY_MAX = 40;
export const MAX_DAILY = 200;
export const REREAD_MS = 60 * 60_000;
export const RECENT_SEARCH_MS = 7 * 24 * 60 * 60_000;
export const LIST_LIMIT = 50;
export const MAX_LEADS = 20;
const TITLE_WORDS = 16;
const TITLE_CHARS = 120;
const AUTHOR_WORDS = 6;
const AUTHOR_CHARS = 80;
const TIMEOUT_MS = 20_000;
const DAY_MS = 24 * 60 * 60_000;
const ID = /^[0-9]{1,20}$/;
const HANDLE = /^[A-Za-z0-9_]{1,15}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const METRICS = [
  ['likes', 'like_count'],
  ['reposts', 'retweet_count'],
  ['replies', 'reply_count'],
  ['quotes', 'quote_count'],
  ['bookmarks', 'bookmark_count'],
  ['impressions', 'impression_count'],
];

const intIn = (v, def, max) => {
  if (v === undefined || v === '') return def;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= max ? n : null;
};

/** The settings, or null when anything is missing or out of range. */
export function xReadSettings(env = {}) {
  if (env.X_READ !== 'on' || !xApiKeyPresent(env)) return null;
  const monthlyCap = xApiMonthlyCap(env);
  if (monthlyCap === null || monthlyCap > MAX_MONTHLY_USD) return null;
  const hash = String(env.X_READ_SHA256 || '').toLowerCase();
  if (!HEX64.test(hash)) return null;
  // Its own token: never the one that guarded the free x-post-books read (Forge, #43).
  if (hash === String(env.X_POST_BOOKS_READ_SHA256 || '').toLowerCase()) return null;
  const maxReplies = intIn(env.X_READ_MAX_REPLIES, DEFAULT_MAX_REPLIES, MAX_REPLIES);
  const dailyMax = intIn(env.X_READ_DAILY_MAX, DEFAULT_DAILY_MAX, MAX_DAILY);
  if (maxReplies === null || dailyMax === null || maxReplies < 10) return null;
  return { monthlyCap, hash, maxReplies, dailyMax, worstUsd: USD_PER_POST + USD_PER_USER + maxReplies * USD_PER_POST };
}

/** A post id from an id or an x.com / twitter.com status link; null for anything else. */
export function postIdOf(ref) {
  const s = String(ref ?? '').trim();
  if (ID.test(s)) return s;
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (!/^(www\.|mobile\.)?(x|twitter)\.com$/i.test(u.hostname) || u.protocol !== 'https:') return null;
  const m = /^\/(?:[A-Za-z0-9_]{1,15}|i(?:\/web)?)\/status\/([0-9]{1,20})\/?$/.exec(u.pathname);
  return m ? m[1] : null;
}

/** X's post lookup for one post: metrics, conversation, entities, long text, media types and the author's handle. */
export function readLookupUrl(id) {
  const u = new URL(LOOKUP_URL);
  u.searchParams.set('ids', id);
  u.searchParams.set('tweet.fields', 'created_at,author_id,conversation_id,public_metrics,entities,note_tweet,attachments,lang');
  u.searchParams.set('expansions', 'author_id,attachments.media_keys');
  u.searchParams.set('user.fields', 'username');
  u.searchParams.set('media.fields', 'type');
  return u.toString();
}

/** The replies search: the conversation's posts of the last 7 days, no retweets, ids, dates and author ids only. */
export function repliesUrl(conversationId, max) {
  const u = new URL(SEARCH_URL);
  u.searchParams.set('query', `conversation_id:${conversationId} -is:retweet`);
  u.searchParams.set('max_results', String(max));
  u.searchParams.set('tweet.fields', 'created_at,author_id,conversation_id');
  return u.toString();
}

async function call(env, url, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${env.X_BEARER_TOKEN}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { status: 'error' };
  }
  if (res.status === 401 || res.status === 403) return { status: 'refused', billed: false };
  if (res.status === 402) return { status: 'no_credit', billed: false };
  if (res.status === 429) return { status: 'rate_limited', billed: false };
  if (res.status < 200 || res.status >= 300) return { status: 'error' };
  try {
    return { status: 'ok', data: await res.json() };
  } catch {
    return { status: 'error' };
  }
}

/**
 * Catalog titles often carry a subtitle ("How Innovation Works: And Why It Flourishes in Freedom") that a post or reply
 * never writes out, so the full title alone misses them (Theo, Dec 24). This also matches each title's main part, the
 * text before ':', ' - ', ' – ', ' — ' or '(': a main part only beside one of the book's author surnames unless it has four or
 * more words with two distinct non-stopwords, which match alone (an author written in another script, such as 村上春樹, has no Latin surname to find).
 */
const STOPWORDS = new Set(
  'a an and are as at be but by can do does for from how i if in is it its me more my no not of on or our out so that the this to up was we what when where who why will with you your'.split(
    ' ',
  ),
);
const contentWords = (text) =>
  titleKey(text)
    .split(' ')
    .filter((w) => w && !STOPWORDS.has(w));
export const mainTitle = (title) =>
  String(title || '')
    .split(/\s*(?::|\s[-–—]\s|\()\s*/)[0]
    .trim();
export function subtitleAwareMatcher(rows = CATALOG_ROWS) {
  const full = catalogMatcher(rows);
  const mains = rows.flatMap(([id, title, authors]) => {
    const main = mainTitle(title);
    return main && main !== String(title).trim() ? [[id, main, authors]] : [];
  });
  // A long main part goes alone only if it has two or more distinct non-stopword words; "How to Do Nothing" or "The
  // Molecule of More" read as ordinary phrases in a reply, so they need the surname too (Vera on #50).
  const alone = ([, m]) => m.split(/\s+/).length >= 4 && new Set(contentWords(m)).size >= 2;
  const long = catalogMatcher(mains.filter(alone));
  const short = catalogMatcher(
    mains.filter((r) => !alone(r)),
    { needAuthor: true },
  );
  return (text) => [...new Set([...full(text), ...long(text), ...short(text)])];
}

let defaultMatcher;
const matcher = () => (defaultMatcher ??= subtitleAwareMatcher());
let titles;
const bookOf = (id) => {
  titles ??= new Map(CATALOG_ROWS.map(([bid, title, authors]) => [bid, { title, authors: authors || [] }]));
  return titles.get(id) || null;
};

/** The texts a post carries, in memory only: its text, its long-post text and the titles of the pages it links. */
function textsOf(p) {
  const out = [String(p?.text || ''), String(p?.note_tweet?.text || '')];
  for (const u of Array.isArray(p?.entities?.urls) ? p.entities.urls : []) if (typeof u?.title === 'string') out.push(u.title);
  return out.join('\n');
}

// A name: 1 to 6 words, the first and last capitalised (initials allowed), small particles between.
const NAME_WORD = /^(?:\p{Lu}[\p{L}'’.-]*|\p{Lu}\.)$/u;
const PARTICLE = /^(?:de|da|van|von|der|del|la|le|di|du|bin|al|el|y|and|&)$/i;
function cleanAuthor(a) {
  const s = String(a)
    .replace(/[([{].*$/, '')
    // A sentence ends after a word of two letters or more ("Scott. Next"), never after an initial ("C. Scott").
    .replace(/(\p{L}{2,})\.\s.*$/u, '$1')
    .replace(/[\s,;:!?.…"“”'‘’)*_~-]+$/u, '')
    .replace(/^[\s"“”'‘’*_~-]+/u, '')
    .trim();
  const words = s.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > AUTHOR_WORDS || s.length > AUTHOR_CHARS) return null;
  if (!NAME_WORD.test(words[0]) || !NAME_WORD.test(words[words.length - 1])) return null;
  if (!words.every((w) => NAME_WORD.test(w) || PARTICLE.test(w))) return null;
  return s;
}
function cleanTitle(t) {
  const s = String(t)
    .replace(/^[\s"“”'‘’*_~📚📖👉•·-]+/u, '')
    .replace(/[\s"“”'‘’*_~,;:–—-]+$/u, '')
    .trim();
  const words = s.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > TITLE_WORDS || s.length > TITLE_CHARS) return null;
  if (!/\p{L}/u.test(s) || /https?:|@|#/.test(s)) return null;
  return s;
}
// Title case: most of the title's longer words start with a capital ("The Mom Test", not "This was written").
function titleCased(t) {
  const long = String(t)
    .replace(/["“”]/g, '')
    .split(/\s+/)
    .filter((w) => w.replace(/\P{L}/gu, '').length >= 4);
  return (
    long.length > 0 &&
    long.filter((w) => /^\p{Lu}/u.test(w)).length * 2 > long.length &&
    /^\p{Lu}/u.test(String(t).replace(/^["“]/, ''))
  );
}
const LIST_MARK = /^\s*(?:\d{1,3}[.)]|[-–—•·*▪◦➤→]|\p{Extended_Pictographic}\uFE0F?)\s*/u;
const QUOTED_BY = /["“]([^"“”]{1,140})["”]\s*,?\s+by\s+([^,;!?()\n]{1,90})/gu;

/**
 * Book-shaped lines in a text, in memory: a quoted title followed by "by Author" anywhere; and, on a list line (or a
 * line that is nothing but the pair), "Title by Author" or "Title – Author". Each as { title, author, line }.
 */
export function bookLines(text) {
  const out = [];
  const lines = String(text || '').split(/\r?\n/);
  lines.forEach((raw, line) => {
    let found = false;
    for (const m of raw.matchAll(QUOTED_BY)) {
      const title = cleanTitle(m[1]);
      const author = cleanAuthor(m[2]);
      if (title && author) {
        out.push({ title, author, line });
        found = true;
      }
    }
    if (found) return;
    const isList = LIST_MARK.test(raw);
    const body = raw.replace(LIST_MARK, '').trim();
    const m = /^(.+?)\s+(?:by|–|—|-)\s+(.+)$/u.exec(body);
    if (!m) return;
    // A plain sentence ("I was moved by Jane Doe") is not a list line: only a list line, or a short line that is the
    // pair and nothing else, counts.
    if (!isList && body.split(/\s+/).length > TITLE_WORDS + AUTHOR_WORDS) return;
    // A title is title-cased on any line, list or not (Vera: "- I honestly hate this new update by Elon Musk").
    if (!titleCased(m[1])) return;
    const title = cleanTitle(m[1]);
    const author = cleanAuthor(m[2]);
    if (title && author) out.push({ title, author, line });
  });
  return out;
}

const numOrNull = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.max(0, Math.floor(Number(v))) : null);

/**
 * Reads one post (and its recent replies) within the caps, stores what it may keep, and returns the stored read.
 * Never throws on a provider failure; the answer holds ids, metrics, counts and catalog books only.
 */
export async function readPost(db, postId, { env = {}, now = Date.now(), fetchImpl = fetch, match = matcher() } = {}) {
  const s = xReadSettings(env);
  if (!s) return { status: 'disabled' };
  if (!ID.test(String(postId || ''))) return { status: 'bad_post' };
  const prev = await db.first('SELECT read_at FROM x_reads WHERE post_id = ?', [postId]);
  if (prev && now - Number(prev.read_at) < REREAD_MS) return { status: 'cached', read: await storedRead(db, postId) };
  const today = await db.first("SELECT COUNT(*) AS n FROM x_read_calls WHERE at > ? AND status <> 'cached'", [now - DAY_MS]);
  if ((Number(today?.n) || 0) >= s.dailyMax) return { status: 'daily_cap' };
  const resv = await reserve(db, PROVIDER, { usd: s.worstUsd, maxUsdPerMonth: s.monthlyCap }, now);
  if (!resv) return { status: 'month_cap' };

  const finish = async (status, cost, extra = {}) => {
    const usd = Math.round(cost * 1e6) / 1e6;
    await settle(db, resv, { usd }, now);
    await db.run('INSERT OR IGNORE INTO x_read_calls (post_id, at, status, cost_usd) VALUES (?, ?, ?, ?)', [
      postId,
      now,
      status,
      usd,
    ]);
    if (status !== 'ok') console.error(`X read ${postId}: ${status}`);
    return { status, cost_usd: usd, ...extra };
  };

  const look = await call(env, readLookupUrl(postId), fetchImpl);
  if (look.billed === false) return finish(look.status, 0);
  if (look.status !== 'ok') return finish('error', USD_PER_POST + USD_PER_USER);
  const p = Array.isArray(look.data?.data) ? look.data.data.find((x) => String(x?.id) === postId) : null;
  if (!p) {
    // X says the post is gone (deleted, or not public): forget what we kept about it.
    await forgetPost(db, postId);
    return finish('not_found', 0);
  }
  const users = Array.isArray(look.data?.includes?.users) ? look.data.includes.users : [];
  const author = users.find((u) => String(u?.id) === String(p.author_id));
  const media = Array.isArray(look.data?.includes?.media) ? look.data.includes.media : [];
  const keys = new Set(Array.isArray(p.attachments?.media_keys) ? p.attachments.media_keys : []);
  const images = media.filter((m) => keys.has(m?.media_key) && m?.type === 'photo').length;
  let cost = USD_PER_POST + (author ? USD_PER_USER : 0);

  const authorId = ID.test(String(p.author_id || '')) ? String(p.author_id) : null;
  const handle = HANDLE.test(String(author?.username || '')) ? String(author.username).toLowerCase() : null;
  const postedAt = typeof p.created_at === 'string' && !Number.isNaN(Date.parse(p.created_at)) ? p.created_at : null;
  const conv = ID.test(String(p.conversation_id || '')) ? String(p.conversation_id) : postId;
  const m = p.public_metrics || {};
  const found = []; // [book_id, source_post_id, source, source_author_id]
  for (const b of match(textsOf(p))) found.push([b, postId, 'post', authorId]);
  const leads = []; // [title, author, line, source_post_id, source, source_author_id]
  const addLeads = (text, src, source, srcAuthor) => {
    for (const l of bookLines(text)) {
      if (leads.length >= MAX_LEADS) return;
      if (match(`${l.title} by ${l.author}`).length) continue; // in the catalog: it is a book row above
      if (leads.some((x) => x[3] === src && x[0].toLowerCase() === l.title.toLowerCase())) continue;
      leads.push([l.title, l.author, l.line, src, source, srcAuthor]);
    }
  };
  addLeads(textsOf(p), postId, 'post', authorId);

  // Replies: one recent search. A failure after sending keeps the worst case, since X may have billed it.
  let repliesRead = 0;
  let repliesStatus = 'ok';
  const rep = await call(env, repliesUrl(conv, s.maxReplies), fetchImpl);
  if (rep.status === 'ok') {
    const posts = (Array.isArray(rep.data?.data) ? rep.data.data : []).filter(
      (r) => r && ID.test(String(r.id)) && String(r.id) !== postId,
    );
    repliesRead = posts.length;
    cost += Math.min(posts.length, s.maxReplies) * USD_PER_POST;
    for (const r of posts) {
      const rAuthor = ID.test(String(r.author_id || '')) ? String(r.author_id) : null;
      for (const b of match(textsOf(r))) found.push([b, String(r.id), 'reply', rAuthor]);
      addLeads(textsOf(r), String(r.id), 'reply', rAuthor);
    }
  } else {
    repliesStatus = rep.status;
    if (rep.billed !== false) cost += s.maxReplies * USD_PER_POST;
  }
  const replyCount = numOrNull(m.reply_count);
  const old = postedAt ? now - Date.parse(postedAt) > RECENT_SEARCH_MS : true;
  const partial = repliesStatus !== 'ok' || old || (replyCount !== null && replyCount > repliesRead) ? 1 : 0;
  const postBooks = found.filter((f) => f[2] === 'post').length;
  const needsImage = images > 0 && postBooks === 0 ? 1 : 0;

  const writes = [
    [
      `INSERT OR REPLACE INTO x_reads (post_id, author_id, handle, posted_at, conversation_id, likes, reposts, replies,
         quotes, bookmarks, impressions, images, needs_image_read, replies_read, replies_status, replies_partial, read_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        postId,
        authorId,
        handle,
        postedAt,
        conv,
        ...METRICS.map(([, k]) => numOrNull(m[k])),
        images,
        needsImage,
        repliesRead,
        repliesStatus,
        partial,
        now,
      ],
    ],
    ['DELETE FROM x_read_books WHERE post_id = ?', [postId]],
    ['DELETE FROM x_read_leads WHERE post_id = ?', [postId]],
  ];
  for (const [title, author, line, src, source, srcAuthor] of leads)
    writes.push([
      `INSERT OR IGNORE INTO x_read_leads (post_id, source_post_id, line, title, author, source, source_author_id, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [postId, src, line, title, author, source, srcAuthor, now],
    ]);
  const seen = new Set();
  for (const [book, src, source, srcAuthor] of found) {
    const k = `${book}|${src}`;
    if (seen.has(k)) continue;
    seen.add(k);
    writes.push([
      'INSERT OR IGNORE INTO x_read_books (post_id, book_id, source_post_id, source, source_author_id, at) VALUES (?, ?, ?, ?, ?, ?)',
      [postId, book, src, source, srcAuthor, now],
    ]);
  }
  await db.batch(writes);
  const out = await finish(repliesStatus === 'ok' ? 'ok' : `replies_${repliesStatus}`, cost);
  return { ...out, read: await storedRead(db, postId) };
}

/** Removes everything kept from one post's reads, including books its replies named. */
export async function forgetPost(db, postId) {
  await db.batch([
    ['DELETE FROM x_read_books WHERE post_id = ? OR source_post_id = ?', [postId, postId]],
    ['DELETE FROM x_read_leads WHERE post_id = ? OR source_post_id = ?', [postId, postId]],
    ['DELETE FROM x_reads WHERE post_id = ?', [postId]],
  ]);
}

/** One stored read, as the API shows it: ids, metrics, counts and catalog books; null when never read. */
export async function storedRead(db, postId) {
  const r = await db.first('SELECT * FROM x_reads WHERE post_id = ?', [postId]);
  if (!r) return null;
  const rows = await db.all(
    'SELECT book_id, source_post_id, source FROM x_read_books WHERE post_id = ? ORDER BY source DESC, book_id, source_post_id',
    [postId],
  );
  const books = new Map();
  for (const b of rows) {
    const meta = bookOf(b.book_id);
    if (!meta) continue;
    const e = books.get(b.book_id) || {
      book_id: b.book_id,
      title: meta.title,
      authors: meta.authors,
      in_post: false,
      replies: [],
    };
    if (b.source === 'post') e.in_post = true;
    else e.replies.push(b.source_post_id);
    books.set(b.book_id, e);
  }
  const unmatched = (
    await db.all(
      'SELECT source_post_id, source, title, author FROM x_read_leads WHERE post_id = ? ORDER BY source DESC, source_post_id, line',
      [postId],
    )
  ).map((l) => ({ title: l.title, author: l.author, in_post: l.source === 'post', post_id: l.source_post_id }));
  return {
    post_id: r.post_id,
    url: `https://x.com/${r.handle || 'i'}/status/${r.post_id}`,
    handle: r.handle,
    author_id: r.author_id,
    posted_at: r.posted_at,
    metrics: Object.fromEntries(METRICS.map(([k]) => [k, r[k] ?? null])),
    images: Number(r.images) || 0,
    needs_image_read: Boolean(r.needs_image_read),
    replies_read: Number(r.replies_read) || 0,
    replies_status: r.replies_status,
    replies_partial: Boolean(r.replies_partial),
    read_at: new Date(Number(r.read_at)).toISOString(),
    unmatched,
    books: [...books.values()].sort((a, b) => Number(b.in_post) - Number(a.in_post) || b.replies.length - a.replies.length),
  };
}

async function sha256Hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Equal strings, compared in time that does not depend on where they differ. */
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/**
 * /api/x-read, for a bearer token whose SHA-256 is X_READ_SHA256 (anything else answers 404, the same as no route):
 *   - POST {"post": "<id or x.com link>"}: reads the post now (or answers from a read in the last hour).
 *   - GET ?post=<id or link>: that post's stored read. GET alone: the latest reads.
 */
export async function handleXRead(request, db, { json, env = {}, now: clock = Date.now, fetchImpl = fetch }) {
  const url = new URL(request.url);
  if (url.pathname.replace(/\/+$/, '') !== ROUTE) return null;
  const headers = { 'cache-control': 'no-store' };
  const notFound = () => json({ error: 'Not found' }, 404, headers);
  const s = xReadSettings(env);
  if (!s || !['GET', 'POST'].includes(request.method)) return notFound();
  await hit(db, [{ key: `x-read:ip:${clientIp(request)}`, max: 60, windowMs: 3_600_000 }], clock());
  const m = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(request.headers.get('authorization') || '');
  if (!m || !same(await sha256Hex(m[1]), s.hash)) return notFound();
  if (request.method === 'POST') {
    let body;
    try {
      body = await request.json();
    } catch {
      body = null;
    }
    const id = postIdOf(body?.post);
    if (!id) return json({ error: 'Give "post": a post id or an x.com status link.' }, 400, headers);
    const r = await readPost(db, id, { env, now: clock(), fetchImpl });
    return json(r, r.status === 'ok' || r.status === 'cached' || r.status.startsWith('replies_') ? 200 : 409, headers);
  }
  const ref = url.searchParams.get('post');
  if (ref !== null) {
    const id = postIdOf(ref);
    if (!id) return json({ error: 'Bad post' }, 400, headers);
    return json({ read: await storedRead(db, id) }, 200, headers);
  }
  const ids = await db.all('SELECT post_id FROM x_reads ORDER BY read_at DESC LIMIT ?', [LIST_LIMIT]);
  const reads = [];
  for (const { post_id } of ids) reads.push(await storedRead(db, post_id));
  return json({ reads }, 200, headers);
}
