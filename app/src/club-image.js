// A club's photo or logo (Juno's audit C1, 23:53 UTC Nov 23 2026). It is the uploaded logo an
// organizer already could set on a club's own address (brand_settings overrides.logo.image, src/brand.js), now also
// settable on stoareads.com, where colours and fonts stay out (they are edited only on a club's own address).
//
//   PUT /api/brand/image                      organizer: { image } a PNG, JPEG or WebP data: URL up to 200 KB, or null
//   GET /api/brand/club/<clubId>.png?v=<hash>  the image itself, for the join page, the invite emails and Your clubs
//
// The GET is public, as a join page and an email are seen before anyone signs in. It answers only when ?v= is the hash
// of the very bytes stored, so the address can't be guessed from a club id alone, and it may be kept forever.

const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+=*)$/;

/** The stored image of a club's overrides as { type, data }, or null. */
export function imageOf(overrides) {
  const m = typeof overrides?.logo?.image === 'string' && overrides.logo.image.match(DATA_URL);
  return m ? { type: m[1], data: m[2] } : null;
}

/** The same FNV-1a hash src/brand.js logoImagePath uses, over the base64 data. */
export function imageHash(data) {
  let hash = 2166136261;
  for (let i = 0; i < data.length; i++) hash = Math.imul(hash ^ data.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

/** The public address of a club's image, or null when it has none. Relative: emails add the site in front. */
export function clubImagePath(clubId, overrides) {
  const img = imageOf(overrides);
  return img ? `/api/brand/club/${encodeURIComponent(clubId)}.png?v=${imageHash(img.data)}` : null;
}

const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
};

/** Each club's image address, for a list of clubs: Map clubId -> path (clubs with none are left out). */
export async function clubImages(db, clubIds) {
  const ids = [...new Set(clubIds.filter(Boolean))];
  const out = new Map();
  if (!ids.length) return out;
  const rows = await db.all(
    `SELECT club_id, overrides FROM brand_settings WHERE club_id IN (${ids.map(() => '?').join(', ')})`,
    ids,
  );
  for (const r of rows) {
    const path = clubImagePath(r.club_id, parse(r.overrides));
    if (path) out.set(r.club_id, path);
  }
  return out;
}

/** One club's image address, or null. */
export async function clubImage(db, clubId) {
  return (await clubImages(db, [clubId])).get(clubId) ?? null;
}

/** The stored overrides of one club ({} when it has none). */
export async function clubOverrides(db, clubId) {
  const row = await db.first('SELECT overrides FROM brand_settings WHERE club_id = ?', [clubId]);
  return row ? parse(row.overrides) : {};
}
