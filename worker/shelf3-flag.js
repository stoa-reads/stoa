// Shelf v3 on My Shelf (SPEC-MY-SHELF-AND-CLUBS §2). Its own module: workerd takes only functions and objects from the
// Worker's main module (Vera on #355).

/**
 * Shelf v3 for everyone on My Shelf: on (sprint 6, after Vera B's gate on #420 and #534). A constant in code, not a Worker var: a new var needs the owner's OK (Forge on #534). The
 * flip is this one line, and so is its revert.
 */
export const SHELF3 = true;

/** My Shelf's slot as site/me/shelf/index.html has it; the Worker marks it data-shelf3 while SHELF3 is true. */
export const LIBRARY_SLOT = '<div class="lib-slot" data-library data-signed-in-only></div>';

/** My Shelf's page with its slot marked data-shelf3. Anything that isn't the HTML page is passed on as it came. */
export async function markShelf3(page, method = 'GET') {
  if (!page.ok || !(page.headers.get('content-type') || '').includes('text/html')) return page;
  const headers = new Headers(page.headers);
  headers.delete('etag');
  headers.delete('content-length');
  const html = (await page.text()).replace(LIBRARY_SLOT, LIBRARY_SLOT.replace('></div>', ' data-shelf3></div>'));
  return new Response(method === 'HEAD' ? null : html, { status: page.status, headers });
}
