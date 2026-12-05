// Spine colours for the shelf (SPEC-SHELF-v3 §6, slice 1). One colour per catalog book, never an image.
//
// A book's spine takes its cover's main ground colour. This script reads each cover once at the size its host
// allows for a tile (Open Library M, Google Books zoom 1), picks the colour, and keeps nothing else: the image is
// never written to disk, cached or uploaded. The result is site/spine-colours.json,
// { "<book id>": { "c": "#22304f", "src": "openlibrary" | "googlebooks", "k": "<src>:<cover id>" } }, committed
// (k names the cover the colour was read from, so a changed cover is read again; "a": 1 is added when a pale
// neutral ground gave way to a saturated accent, see pickInfo; "p": 1 is added when the colour is still pale
// neutral, and such a book draws as its pigment, see spineColour). The site build only reads it.
// A book with no entry (no cover, a reader's own book, or before the read has run) gets a fixed pigment by its id.
//
// The read runs by hand, never in the site build or the tests:
//   node scripts/spine-colours.mjs --read            every book that has a cover and no entry for that cover yet
//   node scripts/spine-colours.mjs --read --limit 50 the first 50 of those
//   node scripts/spine-colours.mjs --check           the contrast check alone (the tests run this too)
// It asks one cover a second with a generic client name, only from the two cover hosts the catalog already uses,
// reads each host's robots.txt first and skips a path it disallows, never retries a refusal, and stops after
// three 403, 429 or 5xx answers in a row. A redirect is followed only to the host's own image store, three hops at most, and
// only where that store's robots.txt allows it;
// each cover has a 20 second limit, must be a JPEG, PNG, GIF or WebP of 2 MB or less, and the page that decodes it
// has no network. Decoding needs a browser: it loads Playwright from the machine
// (PLAYWRIGHT_FROM names the folder that holds it; the manual GitHub job installs it outside the repo), so the
// repo gains no dependency.
//
// SPINE_COVERS: the one-line switch (Atlas, 17:42 Nov 11). "off" means every book takes a pigment: readers of the
// file get no entries, whatever the file holds.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { coverUrl, gbCoverUrl, validCover } from './covers.mjs';

export const SPINE_COVERS = 'on';

export const LIGHT_INK = '#f4f4f1';
export const DARK_INK = '#15171c';
export const MIN_CONTRAST = 4.5;

// Juno's 13 pigments, in order (sprint-4/shelf-v3/SPINE-PIGMENTS.md, Nov 11 2026).
export const PIGMENTS = [
  ['Egyptian blue', '#22304f'],
  ['Porphyry', '#5a2630'],
  ['Terre verte', '#1f4a3d'],
  ['Tyrian violet', '#3b2f57'],
  ['Lamp black', '#2a2c33'],
  ['Raw umber', '#6b4b24'],
  ['Slate blue', '#24485a'],
  ['Cinnabar', '#7d1f26'],
  ['Olive earth', '#3d4a2a'],
  ['Indigo', '#1c2740'],
  ['Travertine', '#a2977f'],
  ['Burnt umber', '#44352c'],
  ['Verdigris', '#0f5a55'],
];

const HEX = /^#[0-9a-f]{6}$/;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

/** The pigment for a book with no stored colour: the sum of the id's character codes, modulo 13. Always the same. */
export function pigmentFor(id) {
  let sum = 0;
  for (const ch of String(id)) sum += ch.codePointAt(0);
  return PIGMENTS[sum % PIGMENTS.length][1];
}

/** WCAG relative luminance of a #rrggbb colour. */
export function luminance(c) {
  const [r, g, b] = rgb(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two #rrggbb colours. */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The ink for a spine colour: light or dark, whichever reaches 4.5 to 1 (the better of the two); null when neither does. */
export function inkOn(c) {
  const light = contrast(c, LIGHT_INK);
  const dark = contrast(c, DARK_INK);
  if (Math.max(light, dark) < MIN_CONTRAST) return null;
  return light >= dark ? LIGHT_INK : DARK_INK;
}

/** A colour that can carry spine text: itself when an ink passes, else darkened 4 percent at a time until light ink does. */
export function fit(c) {
  let [r, g, b] = rgb(c);
  for (let i = 0; i < 80 && !inkOn(hex(r, g, b)); i++) [r, g, b] = [r * 0.96, g * 0.96, b * 0.96];
  return hex(r, g, b);
}

export const PICK_W = 24;
export const PICK_H = 36;

/**
 * The prototype's pick (Juno, shelf.html load()), from the cover drawn to 24 by 36 as RGBA bytes: bucket pixels at
 * 3 bits a channel, keep buckets over 10 percent of the pixels, score each mean colour by share, saturation and
 * darkness (near-white loses 0.9), take the top one and darken it 10 percent.
 * Juno's rulings on the swatch sheet (Nov 11 2026): when no bucket passes 10 percent, try again at 5 percent before
 * giving up (null, so the book takes a pigment); and a near-black pick is lifted to charcoal, keeping its tint, so
 * the spine's shading shows: when the largest channel is under 36, the difference is added to all three.
 */
export const CHARCOAL = 36;
export function pick(rgba) {
  return pickInfo(rgba)?.c ?? null;
}

/**
 * Juno's ruling on the first 20 (Nov 11 2026): a pale neutral result (a white jacket averaged down) is the light
 * shelf wall's own grey, so the book would vanish. For such a result only, a saturated accent on the cover is
 * used instead and the entry is marked as an accent pick. Pale neutral: lightness over 0.8 with the three
 * channels within 12 of each other. Accent: a bucket holding at least 5 percent of the pixels with saturation of
 * 0.35 or more. Black or grey type is not an accent: grey fails the saturation, and a bucket whose largest
 * channel is under 64 is too dark to count. With no accent the original formula stands: the pale colour as read,
 * or charcoal when black holds over 10 percent of the jacket. There is no floor on lightness.
 * Juno's ruling on the second read of those 20 (same day): none of the white jackets had an accent, so a pale
 * neutral result is kept as read and marked "p": 1, and spineColour() draws a marked book in its fixed pigment.
 * The true colour stays on file, so a later shelf that can draw a white spine needs no second read. The spread
 * is 8, not 12: a pale jacket with a tint (#dddfd4) is a colour and stays as read.
 */
export const PALE_LIGHT = 0.8;
export const PALE_SPREAD = 8;
export const ACCENT_SHARE = 0.05;
export const ACCENT_SAT = 0.35;
export const ACCENT_MIN = 64;

/** Whether a colour is pale and neutral: light, with no tint to speak of. */
export function paleNeutral(c) {
  const [r, g, b] = rgb(c);
  return (r + g + b) / 765 > PALE_LIGHT && Math.max(r, g, b) - Math.min(r, g, b) <= PALE_SPREAD;
}

/**
 * The pick with how it was made: { c, accent, pale } (accent true when a pale neutral ground gave way to an accent;
 * pale true when the result is still pale neutral, so the book draws as its pigment), or null.
 * The accent is looked for when the original pick comes out pale neutral, and also when it comes out charcoal on a
 * jacket whose largest bucket is pale neutral (Juno: the black on a white jacket is type, and a run of charcoal
 * spines tells the reader nothing). When the original pick is a real colour it is kept, whatever accents the
 * jacket has: a white jacket with a dark navy block stays navy. With no accent the original formula stands, and
 * a cover that had no pick still has none.
 */
export function pickInfo(rgba) {
  const all = buckets(rgba);
  if (!all.length) return null;
  const top = best(all.filter((v) => v.share > 0.1)) || best(all.filter((v) => v.share > 0.05));
  const c = top ? finish(top) : null;
  const largest = all.reduce((a, v) => (v.share > a.share ? v : a));
  if (c && (paleNeutral(c) || (charcoal(c) && paleNeutral(finish(largest))))) {
    const accent = best(all.filter((v) => v.share >= ACCENT_SHARE && v.sat >= ACCENT_SAT && Math.max(v.r, v.g, v.b) >= ACCENT_MIN));
    if (accent) return { c: finish(accent), accent: true, pale: false };
  }
  return c ? { c, accent: false, pale: paleNeutral(c) } : null;
}

/** Whether a spine colour is charcoal: near-black, lifted or not (largest channel at most 40). The summary counts these. */
export const charcoal = (c) => Math.max(...rgb(c)) <= 40;

/** The cover's colour buckets (3 bits a channel) as mean colour, share of the opaque pixels, saturation and score. */
function buckets(rgba) {
  // Transparent pixels are not part of the cover; an image with none left has no colour.
  let total = 0;
  const bins = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    total += 1;
    const k = ((rgba[i] >> 5) << 6) | ((rgba[i + 1] >> 5) << 3) | (rgba[i + 2] >> 5);
    const v = bins.get(k) || [0, 0, 0, 0];
    v[0] += rgba[i];
    v[1] += rgba[i + 1];
    v[2] += rgba[i + 2];
    v[3] += 1;
    bins.set(k, v);
  }
  return [...bins.values()].map(([sr, sg, sb, n]) => {
    const [r, g, b] = [sr / n, sg / n, sb / n];
    const mx = Math.max(r, g, b);
    const sat = mx ? (mx - Math.min(r, g, b)) / mx : 0;
    const l = (r + g + b) / 765;
    const share = n / total;
    return { r, g, b, share, sat, score: share * 0.6 + sat * 0.8 + (1 - l) * 0.5 - (l > 0.86 ? 0.9 : 0) };
  });
}

/** The highest-scoring bucket; the first one wins a tie, as before. */
function best(list) {
  let top = null;
  for (const v of list) if (!top || v.score > top.score) top = v;
  return top;
}

/** A bucket's mean as a spine colour: darkened 10 percent, lifted to charcoal when near-black, then made to carry text. */
function finish(v) {
  const [r, g, b] = [v.r * 0.9, v.g * 0.9, v.b * 0.9];
  const lift = Math.max(0, CHARCOAL - Math.max(r, g, b));
  return fit(hex(r + lift, g + lift, b + lift));
}

/** The cover to read for a catalog work: { src, url, key } at the tile size its host allows, or null for no cover. */
export function coverToRead(cover) {
  if (!validCover(cover)) return null;
  if (cover.source === 'openlibrary') return { src: 'openlibrary', url: coverUrl(cover.id, 'M'), key: `openlibrary:${cover.id}` };
  return { src: 'googlebooks', url: gbCoverUrl(cover.id, 1), key: `googlebooks:${cover.id}` };
}

/** Every problem in a spine-colours object, as text lines; empty when it is sound. The tests and --check use it. */
export function problems(colours) {
  const out = [];
  for (const [id, e] of Object.entries(colours)) {
    const keys = Object.keys(e || {}).sort().join(',');
    if (keys !== 'c,k,src' && keys !== 'a,c,k,src' && keys !== 'c,k,p,src') out.push(`${id}: an entry holds c, src and k (and a for an accent pick, or p for a pale neutral colour) only, not ${keys || 'nothing'}`);
    else if ('a' in e && e.a !== 1) out.push(`${id}: a is 1 for an accent pick, or absent`);
    else if ('p' in e && e.p !== 1) out.push(`${id}: p is 1 for a pale neutral colour, or absent`);
    else if (!HEX.test(e.c)) out.push(`${id}: ${e.c} is not a #rrggbb colour`);
    else if (('p' in e) !== paleNeutral(e.c)) out.push(`${id}: ${e.c} is ${paleNeutral(e.c) ? '' : 'not '}pale neutral, so p is ${paleNeutral(e.c) ? 'needed' : 'wrong'}`);
    else if (!['openlibrary', 'googlebooks'].includes(e.src)) out.push(`${id}: src is openlibrary or googlebooks, not ${e.src}`);
    else if (typeof e.k !== 'string' || !e.k.startsWith(`${e.src}:`)) out.push(`${id}: k names the cover the colour was read from`);
    else if (!inkOn(e.c)) out.push(`${id}: ${e.c} cannot carry text at ${MIN_CONTRAST} to 1`);
  }
  return out;
}

const FILE = join(fileURLToPath(new URL('..', import.meta.url)), 'site', 'spine-colours.json');

/** site/spine-colours.json as an object; {} when the file is missing or the switch is off. */
export function readSpineColours(path = FILE, covers = SPINE_COVERS) {
  if (covers !== 'on' || !existsSync(path)) return {};
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * The spine colour of a book: its stored cover colour, else its pigment. An entry marked p (pale neutral: a white
 * jacket, the light shelf wall's own grey) also draws as the pigment; its colour is kept on file for a later shelf.
 */
export const spineColour = (id, colours = readSpineColours()) => {
  const e = colours[id];
  return e?.c && !e.p ? e.c : pigmentFor(id);
};

/** Whether robots.txt text lets a generic client fetch a path (the "*" group; longest matching rule wins, Allow on a tie). */
export function robotsAllow(text, path) {
  let inStar = false;
  let seenAgent = false;
  let best = { len: -1, allow: true };
  for (const raw of String(text).split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^(user-agent|allow|disallow)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const [field, value] = [m[1].toLowerCase(), m[2].trim()];
    if (field === 'user-agent') {
      if (!seenAgent) inStar = false;
      seenAgent = true;
      if (value === '*') inStar = true;
      continue;
    }
    seenAgent = false;
    if (!inStar || !value) continue;
    const re = new RegExp(`^${value.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')}`);
    if (!re.test(path)) continue;
    const allow = field === 'allow';
    if (value.length > best.len || (value.length === best.len && allow)) best = { len: value.length, allow };
  }
  return best.allow;
}

const CLIENT = 'stoareads-catalog-build';
// The cover hosts the catalog already uses; nothing else is ever asked.
export const COVER_HOSTS = ['covers.openlibrary.org', 'books.google.com'];
// The read stops after this many 403, 429 or 5xx answers in a row: the host is asking us to go away.
const STOP_AFTER = 3;
// A cover host may redirect to its own image store, and nowhere else (Forge, #417).
const IMAGE_STORES = { 'covers.openlibrary.org': ['.archive.org'], 'books.google.com': ['.googleusercontent.com'] };
const MAX_HOPS = 3;
const MAX_BYTES = 2 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const TIMEOUT_MS = 20000;

/** Whether a redirect from a cover host may be followed: https, and the same host or that host's own image store. */
export function redirectOk(coverHost, target) {
  let u;
  try {
    u = new URL(target);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  // A store is named with its leading dot: ".archive.org" allows archive.org itself and any host under it, and
  // never a look-alike such as notarchive.org.
  return u.hostname === coverHost || (IMAGE_STORES[coverHost] || []).some((end) => u.hostname === end.slice(1) || u.hostname.endsWith(end));
}

/** Whether a response is an image we decode: a raster type (never SVG) and no more than 2 MB. */
export function imageOk(type, bytes) {
  return IMAGE_TYPES.includes(String(type || '').split(';')[0].trim().toLowerCase()) && bytes > 0 && bytes <= MAX_BYTES;
}

/**
 * One cover, fetched with bounded redirects and a time limit. Never throws.
 * Returns { status, type, body } for a final answer, or { refused: <reason>, host? } when it was not fetched.
 * robotsOk(url) is asked before each redirect target is fetched.
 */
async function getCover(url, fetcher = fetch, robotsOk = async () => true) {
  const coverHost = new URL(url).hostname;
  let at = url;
  try {
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      const res = await fetcher(at, { headers: { 'user-agent': CLIENT }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get('location');
        const target = next ? new URL(next, at).href : '';
        if (!redirectOk(coverHost, target)) return { refused: 'redirect', host: target ? new URL(target).hostname : '(none)' };
        // The image store's own robots.txt is read and honored too (Atlas, #417).
        if (!(await robotsOk(target))) return { refused: 'robots', host: new URL(target).hostname };
        at = target;
        continue;
      }
      if (!res.ok) return { status: res.status };
      const type = res.headers.get('content-type');
      if (Number(res.headers.get('content-length') || 0) > MAX_BYTES) return { refused: 'size' };
      const body = Buffer.from(await res.arrayBuffer());
      if (!imageOk(type, body.length)) return { refused: 'type or size' };
      return { status: res.status, type: type.split(';')[0].trim().toLowerCase(), body };
    }
    return { refused: 'too many redirects' };
  } catch (e) {
    return { refused: e?.name === 'TimeoutError' ? 'timeout' : 'network error' };
  }
}
export { getCover as _getCover };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The hand-run read. Fetches covers, decodes each in a browser page, stores the colour and nothing else. */
async function read({ limit = Infinity, worksPath, out = FILE } = {}) {
  const works = readFileSync(worksPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const colours = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {};
  const todo = [];
  for (const w of works) {
    const c = coverToRead(w.cover);
    if (c && colours[w.id]?.k !== c.key) todo.push({ id: w.id, ...c });
  }
  // A book whose cover is gone loses its entry, so the file never describes a cover we no longer show.
  const have = new Map(works.map((w) => [w.id, coverToRead(w.cover)?.key]));
  for (const id of Object.keys(colours)) if (have.get(id) !== colours[id].k) delete colours[id];

  const allowed = new Map();
  // robots.txt is read once per host per run, for the cover hosts and for any image store they redirect to.
  const robotsOk = async (url) => {
    const u = new URL(url);
    if (!allowed.has(u.origin)) {
      // No robots.txt (404) allows; any other failure is treated as a refusal, so nothing is fetched on a guess.
      let text = null;
      try {
        const res = await fetch(`${u.origin}/robots.txt`, { headers: { 'user-agent': CLIENT }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
        text = res.status === 404 ? '' : res.status === 200 ? await res.text() : null;
      } catch {
        text = null;
      }
      allowed.set(u.origin, text);
      // A robots.txt read is a request like any other: it keeps the one request a second pace.
      await sleep(1000);
    }
    const text = allowed.get(u.origin);
    return text !== null && robotsAllow(text, u.pathname + u.search);
  };
  const mayFetch = async (url) => {
    const u = new URL(url);
    return u.protocol === 'https:' && COVER_HOSTS.includes(u.hostname) && (await robotsOk(url));
  };

  // Playwright comes from the machine: PLAYWRIGHT_FROM names a folder whose node_modules holds it.
  const { chromium } = createRequire(join(process.env.PLAYWRIGHT_FROM || process.cwd(), 'x.js'))('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  // The page never touches the network: a decoded image can cause no fetch.
  await page.route('**/*', (r) => r.abort());
  await page.setContent('<canvas id="c"></canvas>');
  const refusedHosts = new Set();
  const counts = { read: 0, pigment: 0, refused: 0, robots: 0, storeRobots: 0 };
  let busy = 0;
  let stopped = false;
  try {
    for (const t of todo.slice(0, limit)) {
      if (!(await mayFetch(t.url))) {
        counts.robots += 1;
        continue;
      }
      const res = await getCover(t.url, fetch, robotsOk);
      await sleep(1000);
      busy = res.status === 403 || res.status === 429 || res.status >= 500 ? busy + 1 : 0;
      if (busy >= STOP_AFTER) {
        stopped = true;
        break;
      }
      if (!res.body) {
        if (res.refused === 'robots') counts.storeRobots += 1;
        else counts.refused += 1;
        if (res.host) refusedHosts.add(`${res.host} (${res.refused})`);
        continue;
      }
      const data = `data:${res.type};base64,${res.body.toString('base64')}`;
      const rgba = await page.evaluate(
        async ([src, w, h]) => {
          const im = new Image();
          im.src = src;
          await im.decode();
          const c = document.getElementById('c');
          c.width = w;
          c.height = h;
          const x = c.getContext('2d');
          x.drawImage(im, 0, 0, w, h);
          return Array.from(x.getImageData(0, 0, w, h).data);
        },
        [data, PICK_W, PICK_H],
      ).catch(() => null); // bytes the browser cannot decode: the book takes a pigment
      const got = rgba ? pickInfo(Uint8Array.from(rgba)) : null;
      const c = got?.c;
      if (c) {
        colours[t.id] = { c, src: t.src, k: t.key, ...(got.accent ? { a: 1 } : {}), ...(got.pale ? { p: 1 } : {}) };
        counts.read += 1;
      } else counts.pigment += 1;
    }
  } finally {
    await browser.close();
  }
  const sorted = Object.fromEntries(Object.keys(colours).sort().map((id) => [id, colours[id]]));
  const bad = problems(sorted);
  if (bad.length) throw new Error(`spine-colours: ${bad.length} problem(s), first: ${bad[0]}`);
  writeFileSync(out, `${JSON.stringify(sorted, null, 0).replace(/\},/g, '},\n')}\n`);
  console.log(`spine-colours: ${counts.read} read, ${counts.pigment} left to a pigment (no ground colour), ${counts.refused} refused or not an image${refusedHosts.size ? ` (redirects not followed to: ${[...refusedHosts].sort().join(', ')})` : ''}, ${counts.robots} skipped for the cover host's robots.txt, ${counts.storeRobots} refused by the redirect host's robots.txt, ${Math.max(0, todo.length - limit)} not tried${stopped ? `, STOPPED after ${STOP_AFTER} refusals (403, 429 or 5xx) in a row` : ''}; ${Object.keys(sorted).length} entries in all, ${Object.values(sorted).filter((e) => e.a === 1).length} of them accent picks, ${Object.values(sorted).filter((e) => e.p === 1).length} pale neutral (drawn as their pigment) and ${Object.values(sorted).filter((e) => charcoal(e.c)).length} charcoal`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (name) => process.argv.includes(name);
  const val = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
  if (arg('--read')) {
    await read({ limit: val('--limit') ? Number(val('--limit')) : Infinity, worksPath: join(fileURLToPath(new URL('..', import.meta.url)), 'data', 'catalog', 'works.jsonl') });
  } else {
    const colours = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
    const bad = problems(colours);
    const ids = new Set(readFileSync(join(fileURLToPath(new URL('..', import.meta.url)), 'data', 'catalog', 'works.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).id));
    for (const id of Object.keys(colours)) if (!ids.has(id)) bad.push(`${id}: not a catalog book`);
    bad.push(...PIGMENTS.filter(([, c]) => !inkOn(c)).map(([n, c]) => `pigment ${n} ${c} cannot carry text`));
    for (const p of bad) console.error(p);
    if (bad.length) process.exit(1);
    console.log('spine-colours: every stored colour and pigment carries text at 4.5 to 1');
  }
}
