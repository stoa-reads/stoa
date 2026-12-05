// stoareads.com's side of shared/collections (queue #6): the build's rows as rows.json (the shape the shared renderers
// and the app read, `check()` in shared/collections/collections.mjs), and the parts the renderers take on this site.
// The build renders its own pages from the same JSON it writes, so the file is always enough to draw the page.
import { check, officialList } from '../shared/collections/collections.mjs';
import { coverSrc } from '../shared/discover/cover-box.js';
import { coverHtml, bookActs } from './gallery.mjs';
import { bookRow, bestLine, discoverRows, homeFields, gradeFor } from './reading-room.mjs';
import { toneOf } from './cover-tone.mjs';
import { COVER_CREDIT } from './covers.mjs';
import { appLink } from './entry.mjs';

/** A cover URL as the index's token (scripts/index.mjs coverToken): an Open Library id, or g<zoom>:<volume>. */
export function tokenOf(src) {
  const s = String(src || '');
  const ol = s.match(/^https:\/\/covers\.openlibrary\.org\/b\/id\/([1-9]\d{0,9})-M\.jpg\?default=false$/);
  if (ol) return ol[1];
  const g = s.match(/^https:\/\/books\.google\.com\/books\/content\?id=([A-Za-z0-9_-]{6,20})&printsec=frontcover&img=1&zoom=([12])$/);
  if (g) return `g${g[2]}:${g[1]}`;
  if (s) throw new Error(`collection-rows: a cover the token can't carry: ${s}`);
  return null;
}

const unesc = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]);

/** The proof line's words: from a row's rendered proof slot (galleryProofRow), or a best row's counted trust line. */
function proofOf(r) {
  if (r.trust) return r.trust.ev ? r.trust.text : null;
  if (!r.rank) return null;
  const m = String(r.rank).match(/^<p class="tr"><span>(.*)<\/span><\/p>$/);
  if (!m) throw new Error(`collection-rows: ${r.id}: an unexpected proof slot`);
  return unesc(m[1]);
}

/** One build row as a rows.json row. Save is only ever the app's save link for this row's own id and path. */
export function jsonRow(r, extra = {}) {
  if (r.saveHref && r.saveHref !== appLink('save', r.id, r.path)) throw new Error(`collection-rows: ${r.id}: a Save link rows.json can't carry`);
  // The tone these pages have always drawn: by title, as their covers were never given the row's subject.
  const tone = toneOf({ title: r.title }).slice(4);
  return {
    id: r.id,
    title: r.title,
    by: r.by || null,
    // A number, or the pick's own words for an old book ("c. 180", "c. 399 BC (written later)").
    year: Number.isInteger(r.year) ? r.year : /^-?\d{1,4}$/.test(String(r.year ?? '')) ? Number(r.year) : r.year ? String(r.year) : null,
    path: r.path,
    cover: tokenOf(r.coverSrc),
    subject: tone === 'none' ? null : tone,
    proof: proofOf(r),
    saveable: Boolean(r.saveHref),
    // The Stoa grade (SPEC-STOA-GRADE): only when the build has one, so rows.json is unchanged while the switch is off.
    ...(gradeFor(r) ? { grade: gradeFor(r) } : {}),
    ...extra,
  };
}

/**
 * A Best of row (kind "best"): with `tr`, its measured proof line (reading-room.mjs bestLine), when the phone's line
 * differs from the wide one, so the app draws the row as .com does without .com's glyph tables. No `tr`: one line, the proof.
 */
export function bestJsonRow(r) {
  // ye: the year-end picks that are the row's proof (books.mjs evidencedRows), so each site links the person's list.
  const row = jsonRow(r, { why: r.why || null, ...(r.yearEnd?.length ? { ye: r.yearEnd.map((x) => ({ name: x.name, url: x.url })) } : {}) });
  if (!row.proof) return row;
  const { n, w } = bestLine(row.proof);
  return n === w && w === row.proof ? row : { ...row, tr: { n, w } };
}

const escH = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/**
 * A year-end proof line with each person linked to their own list (Theo's bar: credit the person, link the list):
 * "<a>Ana Ruiz</a> named it a best book of 2026". The same words as the row's proof, so the line reads the same.
 */
export function yearEndCite(r) {
  const ye = Array.isArray(r.ye) ? r.ye : [];
  if (!ye.length || !Number.isInteger(r.year)) return '';
  const a = (x) => `<a class="pp-cite" href="${escH(x.url)}" rel="noopener noreferrer">${escH(x.name)}</a>`;
  const who = ye.length <= 2 ? ye.map(a).join(' and ') : `${ye.slice(0, 2).map(a).join(', ')} and ${ye.length - 2} more`;
  return `${who} named it a best book of ${r.year}`;
}

/** The renderers' parts on stoareads.com. */
export const COM_PARTS = {
  cover: (o) => coverHtml(o),
  coverSrc,
  acts: (r) => bookActs({ id: r.id, path: r.path, title: r.title, saveHref: r.saveable ? appLink('save', r.id, r.path) : null }),
  bookRow: (r, opts) =>
    bookRow(
      {
        id: r.id, title: r.title, by: r.by || '', year: r.year, why: r.why || '', coverSrc: coverSrc(r.cover || ''), path: r.path, subject: r.subject,
        saveHref: r.saveable ? appLink('save', r.id, r.path) : null, trust: r.proof ? { text: r.proof, ev: true } : null, note: r.note || '', grade: r.grade ?? null, cite: r.cite || yearEndCite(r),
      },
      opts,
    ),
  credit: COVER_CREDIT,
};

/**
 * site/discover/covers.json: the covers on Discover's Ways in cards and Subjects tiles (SPEC-HOME §4, §5), so the app
 * draws the same books as .com. `fans` maps a way's href to its first three rows, `tops` a subject id to its row.
 */
export function coversJson({ fans, tops, genreTops = new Map() }) {
  const row = (r) => jsonRow(r, { proof: null });
  const page = {
    v: 1,
    kind: 'covers',
    fans: Object.fromEntries([...fans].map(([href, rows]) => [href, rows.slice(0, 3).map(row)])),
    tops: Object.fromEntries([...tops].map(([id, r]) => [id, row(r)])),
    genres: Object.fromEntries([...genreTops].map(([id, r]) => [id, row(r)])),
  };
  return `${JSON.stringify(check(page))}\n`;
}

/**
 * site/home-rows.json: what the home draws (audit P0-3), so the app's home shows the same books as .com's. One entry in
 * `homes` per Today's book candidate, in /_home/NN.txt order: the app picks homes[days since 1970-01-01 UTC % length],
 * as worker/site.js todaysHome does. Each home lists row ids after dedupe (each book once, lead first); `rows` holds
 * every row once. fans, tops and genres are the Ways in, Subjects and Genres covers (as covers.json), the same on every home.
 */
export function homeRowsJson(inputs, { asOf = null } = {}) {
  const rows = {};
  // Rows the shared rails draw carry what the build measured (homeFields): a tile's, or Today's book's.
  // Its subject is the tone the home's cover is drawn in (toneOf the row as built), so the app's covers match.
  const homeRow = (r) => {
    const tone = toneOf(r).slice(4);
    return { ...jsonRow(r), subject: tone === 'none' ? null : tone };
  };
  const ids = (list, kind = null) => list.map((r) => ((rows[r.id] = { ...(rows[r.id] ?? homeRow(r)), ...(kind ? homeFields(r, kind) : {}) }), r.id));
  const homes = inputs.map((input) => {
    const d = discoverRows(input);
    const steps = input.path?.steps || [];
    return {
      lead: d.leadRows[0] ? ids(d.leadRows, 'today')[0] : null,
      ranked: ids(d.rankRows),
      path: input.path && steps.length && d.pathRows.every(Boolean) ? { href: input.path.href, line: input.path.line || '', steps: steps.map((st, i) => ({ stage: st.stage, id: ids([d.pathRows[i]])[0] })) } : null,
      start: ids(d.startRows, 'tile'),
      recent: ids(d.recentRows, 'tile'),
      awards: ids(d.awardRows, 'tile'),
    };
  });
  const first = inputs[0] || {};
  const cover = (r) => jsonRow(r, { proof: null });
  const page = {
    v: 1,
    kind: 'home',
    as_of: asOf,
    rows,
    homes,
    fans: Object.fromEntries([...(first.fans || new Map())].map(([href, list]) => [href, list.slice(0, 3).map(cover)])),
    tops: Object.fromEntries([...(first.tops || new Map())].map(([id, r]) => [id, cover(r)])),
    // The genre tiles the home draws (as covers.json "genres"), so the app needs this one file (App builder, Nov 12).
    genres: Object.fromEntries([...(first.genreTops || new Map())].map(([id, r]) => [id, cover(r)])),
    prizes: (first.prizes || []).map((x) => ({ name: x.name, ...(x.full && x.full !== x.name ? { full: x.full } : {}), href: x.href, ...(x.n ? { n: x.n } : {}) })), // PL10: the tile's count, and the full name its label reads
    links: first.links || {},
  };
  return `${JSON.stringify(check(page))}\n`;
}

/** A page's rows.json text, checked. */
export const rowsJson = (page) => `${JSON.stringify(check(page))}\n`;

/** shared/collections/prize-hosts.json: the hosts of every prize year's official list, sorted. */
export function prizeHostsJson(all) {
  const urls = all.filter(Boolean);
  for (const u of urls) if (!officialList(u)) throw new Error(`collection-rows: an official list rows.json can't carry: ${u}`);
  return `${JSON.stringify({ v: 1, hosts: [...new Set(urls.map((u) => new URL(u).hostname))].sort() }, null, 2)}\n`;
}
