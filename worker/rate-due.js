// The home's rating strip (SPEC-PRE-SPRINT §E), decided before the page is sent (Juno on #355). Its own module, because
// worker/site.js is the Worker's main module, where workerd accepts only function or object exports (Vera on #355).

export const RATE_SLOT = '<div class="w rn" data-rate-nudge data-signed-in-only></div>';
const RATE_GOAL = 5;
// ms; slower than this, the home goes out without the strip rather than late. 150, not 400 (Forge C1 on #355): it is on
// the critical path of every signed-in home, and a miss only skips the strip on that one visit.
const RATE_WAIT = 150;

/**
 * Signed in here, does the member have under five ratings (SPEC-PRE-SPRINT §E)? Asked of the app's own
 * /api/me/books, the same allow-listed route the page itself reads, with the visitor's own request headers, so the
 * home is drawn with the strip's room already in it and nothing moves after paint (Juno on #355). Only the count is
 * used; nothing about the member goes into the page but one attribute. False on any failure or delay.
 */
export async function ratingsDue(env, url, request, wait = RATE_WAIT) {
  if (!env.APP) return false;
  let timer;
  // On a miss the subrequest is aborted, so a slow app doesn't hold it open (Forge F2 on #355).
  const stop = new AbortController();
  try {
    const res = await Promise.race([
      env.APP.fetch(new Request(new URL('/api/me/books', url), { method: 'GET', headers: request.headers, signal: stop.signal })),
      new Promise((resolve) => (timer = setTimeout(() => resolve(null), wait))),
    ]);
    if (!res?.ok) return false;
    const { books } = await res.json();
    return Array.isArray(books) && books.filter((b) => b && b.rating).length < RATE_GOAL;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}
