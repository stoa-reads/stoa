// Secrets never stay in a page's address (Vera's live matrix, Nov 13). A form that submits by GET before its script
// runs puts what was typed into the URL, where history, logs and Referer keep it. A page GET or HEAD that carries a
// password, code or token parameter is answered with a 303 to the same path without it; every other parameter is
// kept, and so is the fragment (a Location with none keeps the browser's). /api/ is never touched: OAuth callbacks
// carry their own code there.

const SECRET = /password|passcode|token|secret|^(code|otp|pin)$/i;

/** The 303 that drops secret parameters from a page address, or null when there are none. */
export function stripSecrets(request, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  if (url.pathname.startsWith('/api/')) return null;
  const keep = new URLSearchParams();
  let cut = false;
  for (const [k, v] of url.searchParams) {
    if (SECRET.test(k)) cut = true;
    else keep.append(k, v);
  }
  if (!cut) return null;
  const q = keep.toString();
  return new Response(null, {
    status: 303,
    headers: {
      location: `${url.pathname}${q ? `?${q}` : ''}`,
      'cache-control': 'private, no-store',
      'referrer-policy': 'no-referrer',
    },
  });
}
