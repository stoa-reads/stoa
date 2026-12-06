// Where Stoa may send someone after they sign in: a path on this site, and nothing else (W3-8).
// Shared by the server (src/club.js, the emailed sign-in link's ?to=) and the app (public/app.js,
// ?to= and the page kept from before sign-in), so both sides apply the same rule.
//
// The shape check alone let `/%2F%2Fevil.com` through: harmless today, since the app only ever
// pushes it as a path, but one decode away from `//evil.com`. So the path is also checked after
// decoding (repeatedly, up to a few layers), and anything that turns into `//`, a backslash, a
// control character or a scheme is refused.

const SHAPE = /^\/(?![/\\])[A-Za-z0-9\-._~/@%]*(?:\?[A-Za-z0-9\-._~=&%]*)?$/;

/** The path if it's safe to send someone to after sign-in, or null. */
export function safePath(path, max = 200) {
  if (typeof path !== 'string' || path.length > max || !SHAPE.test(path) || path.includes('//')) return null;
  let decoded = path;
  for (let i = 0; i < 4; i++) {
    let next;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      return null; // a broken escape like "%E0%A4%A" is junk, not a page
    }
    if (next === decoded) break;
    decoded = next;
  }
  if (decodeURIComponent(decoded) !== decoded) return null; // still encoded after four layers: refuse
  if (!decoded.startsWith('/') || decoded.includes('//') || decoded.includes('\\')) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(decoded)) return null;
  // A scheme ("javascript:", "https:") in the first segment, even though it starts with "/".
  if (/^\/[^/?]*:/.test(decoded)) return null;
  return path;
}
