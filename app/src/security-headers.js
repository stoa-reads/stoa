// Security headers for every response. public/_headers repeats them for Cloudflare's static
// asset serving; a test keeps the two in sync.

export const SECURITY_HEADERS = {
  'content-security-policy':
    // Book covers are served by Stoa (covers.js); search results show Open Library's and Google Books' directly, and gatherings' polls are framed from Venn (a different
    // VENN_URL needs its origin here and in public/_headers; the Node server adds it itself).
    // Everything else is served by Stoa itself.
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://covers.openlibrary.org https://archive.org https://*.us.archive.org https://books.google.com; " +
    "connect-src 'self'; font-src 'self'; frame-src https://venn.day; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  // HTTPS only for a year. .app addresses are on browsers' HTTPS list already; club addresses such
  // as cltbb.com aren't, so this keeps a first visit from being downgraded. Ignored over plain HTTP.
  'strict-transport-security': 'max-age=31536000',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

/** The headers with this Stoa's own Venn allowed in frames, when VENN_URL isn't venn.day. */
export function securityHeaders(env = {}) {
  let origin;
  try {
    origin = new URL(env.VENN_URL || 'https://venn.day').origin;
  } catch {
    return SECURITY_HEADERS;
  }
  if (origin === 'https://venn.day') return SECURITY_HEADERS;
  return {
    ...SECURITY_HEADERS,
    'content-security-policy': SECURITY_HEADERS['content-security-policy'].replace(
      'frame-src https://venn.day',
      `frame-src https://venn.day ${origin}`,
    ),
  };
}
