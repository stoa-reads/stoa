// Open Library covers, by cover id only (catalog/SOURCES.md, PLAN row 10).
//
// Open Library's covers API (https://openlibrary.org/dev/docs/api/covers, read 2026-11-03):
// - "please use a src URL that points to covers.openlibrary.org" for public pages, so we hotlink and
//   never copy images;
// - lookups by anything other than CoverID or OLID are limited to 100 per IP per 5 minutes, so an
//   ISBN cover URL would break for readers on a busy shelf. We only ever build /b/id/ URLs;
// - "?default=false" returns a 404 instead of a blank image, so the page's onerror keeps the cloth cover;
// - "A courtesy link back to Open Library is appreciated": every page that shows one carries COVER_CREDIT.
// The site CSP allows exactly this host for images (site/_headers, test/index.test.mjs).

export const COVER_HOST = 'https://covers.openlibrary.org';
const SIZES = new Set(['S', 'M', 'L']);

/** A cover image URL from an Open Library cover id, or '' when the id isn't a positive integer. */
export function coverUrl(id, size = 'M') {
  if (!SIZES.has(size)) throw new Error(`cover size must be S, M or L, not ${size}`);
  const n = Number(id);
  return Number.isInteger(n) && n > 0 ? `${COVER_HOST}/b/id/${n}-${size}.jpg?default=false` : '';
}

/** The courtesy line, for the foot of any page that shows an Open Library cover. */
export const COVER_CREDIT = '<p class="cover-credit">Covers from <a href="https://openlibrary.org">Open Library</a>.</p>';

// Google Books jackets, for books Open Library has no cover for (Theo's batches, exact ISBN-13 only, each
// jacket checked by Vera). Stored as cover { source: "google", id: "<volume id>", zoom: 1|2|3 } and nothing
// else: zoom is the largest size Vera saw a real jacket at (Google answers a bigger zoom it lacks with a
// 200 "image not available" picture, so a size nobody checked is never built; no zoom means 1). The image
// URL is always rebuilt here from the volume id, so no URL from anywhere is ever passed through. We
// hotlink books.google.com, never copy, the CSP allows exactly that host, and any page showing one says
// where it is from. Tiles and rows ask for zoom 2 and the hero for 3, each capped at the checked zoom.
export const GB_HOST = 'https://books.google.com';
export const GB_ID = /^[A-Za-z0-9_-]{6,20}$/;
const GB_ZOOM = { S: 1, M: 2, L: 3 };

/** A Google Books jacket URL from a volume id at a zoom of 1 to 3, or '' when the id isn't a plain volume id. */
export function gbCoverUrl(id, zoom = 1) {
  if (![1, 2, 3].includes(zoom)) throw new Error(`Google Books zoom must be 1, 2 or 3, not ${zoom}`);
  return typeof id === 'string' && GB_ID.test(id) ? `${GB_HOST}/books/content?id=${id}&printsec=frontcover&img=1&zoom=${zoom}` : '';
}

/** True for a cover the catalog accepts: an Open Library id, or a Google Books volume id with its checked zoom. */
export function validCover(c) {
  if (c?.source === 'openlibrary') return Number.isInteger(c.id) && c.id > 0;
  if (c?.source === 'google')
    return (
      typeof c.id === 'string' &&
      GB_ID.test(c.id) &&
      (c.zoom === undefined || [1, 2, 3].includes(c.zoom)) &&
      Object.keys(c).every((k) => k === 'source' || k === 'id' || k === 'zoom')
    );
  return false;
}

/** The zoom to build for a Google cover at a size: the size's zoom, never above the checked one. */
export const gbZoom = (cover, size = 'M') => Math.min(GB_ZOOM[size === 'hero' ? 'L' : size] || 2, cover.zoom || 1);

/**
 * Any stored cover as an image URL, '' for none or for anything not valid. Size S, M or L, or 'hero' for
 * a Gallery Book page's large cover: Open Library's M there as before, Google's zoom 3 when checked.
 */
export function coverOf(cover, size = 'M') {
  if (!validCover(cover)) return '';
  if (cover.source === 'google') return gbCoverUrl(cover.id, gbZoom(cover, size));
  return coverUrl(cover.id, size === 'hero' ? 'M' : size);
}

/** The courtesy line naming the sources of the covers a page shows (image URLs); '' when it shows none. */
export function creditFor(srcs) {
  const all = [].concat(srcs).filter(Boolean).map(String);
  const ol = all.some((s) => s.startsWith(`${COVER_HOST}/`));
  const gb = all.some((s) => s.startsWith(`${GB_HOST}/`));
  if (ol && gb) return '<p class="cover-credit">Covers from <a href="https://openlibrary.org">Open Library</a> and <a href="https://books.google.com">Google Books</a>.</p>';
  if (gb) return '<p class="cover-credit">Covers from <a href="https://books.google.com">Google Books</a>.</p>';
  return ol ? COVER_CREDIT : '';
}
