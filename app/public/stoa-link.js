// A club book's way to its own page on stoareads.com (owner 12:46Z Dec 1). No imports, so tests can load it.

/**
 * A club book's page on stoareads.com (/book/<id>/), or null: Stoa doesn't have the book (no stoaId), or this address
 * has no site to send to. In one-site mode the site is this origin, so the link stays relative (app.js onSite).
 */
export function stoaBookHref(book, config = {}, base = '') {
  if (!book?.stoaId) return null;
  const path = `/book/${encodeURIComponent(book.stoaId)}/`;
  if (base) return path;
  return config.site ? `${config.site}${path}` : null;
}
