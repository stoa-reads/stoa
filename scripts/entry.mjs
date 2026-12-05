// The site's ways into the app for one book (N-015): "Save to your list" and "Read with a club".
//
// Both go to the app with the book's pick id in the path (/save/<id>, /read/<id>), which the app
// routes on. `from` says where on stoareads.com the visitor was: a page path such as
// /books/history/spqr, or "/search" for any search row (on /search, /books or the 404 page), or
// "ask" for an Ask answer. The app ignores it today; it's there for the app to keep where a book
// was saved from (PHASE2-HANDOFF P2-06). Never a search query or anything about the visitor.

export const APP = 'https://stoareads.app';

/** Shown once per page that offers Save or Read with a club, so no button pretends otherwise. */
export const ACCOUNT_NOTE = 'You need a free account to save a book or read it with a club.';

// 'finished' is "I've read it" (WS-36); 'read' already means reading the book with a club.
const KINDS = new Set(['save', 'read', 'finished']);
const FROM = /^(ask|\/[a-z0-9/-]*)$/;

/**
 * The address for saving a book, or reading it with a club, from a page on the site. One site (ONE_SITE, live since
 * Nov 13): the app's pages live here, so the link is this site's own path (F7, Vera B), with no hop through
 * stoareads.app's forward. `app` is there for a caller that needs the full address.
 */
export function appLink(kind, id, from, app = '') {
  if (!KINDS.has(kind)) throw new Error(`appLink: unknown kind ${kind}`);
  if (!FROM.test(from)) throw new Error(`appLink: from must be a site path or "ask", got ${from}`);
  return `${app}/${kind}/${encodeURIComponent(id)}?from=${encodeURIComponent(from).replace(/%2F/g, '/')}`;
}
