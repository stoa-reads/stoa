// site/_redirects as Cloudflare reads it, for the tests: the rules in file order, and where a path goes.
import { readFileSync } from 'node:fs';

/** worker/book-rules.js's /book/<id> rules as [from, to, status]: the Worker answers these before site/_redirects could. */
export function bookRules(text = readFileSync(new URL('../worker/book-rules.js', import.meta.url), 'utf8')) {
  return [...text.matchAll(/^\s*("[^"]+"): \[("[^"]*"), (\d+)\],$/gm)].map((m) => [JSON.parse(m[1]), JSON.parse(m[2]), m[3]]);
}

/** The rules a request meets, as [from, to, status]: the Worker's /book rules, then site/_redirects in file order. */
export function rules(text = readFileSync(new URL('../site/_redirects', import.meta.url), 'utf8'), book = bookRules()) {
  return [...book, ...file(text)];
}

const file = (text) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split(/\s+/));

/** A rule's source as a matcher: exact, a trailing /* splat, or :placeholders (one path segment each). */
export function matcher(from) {
  if (!/[*:]/.test(from)) return (path) => (path === from ? {} : null);
  const names = [];
  const re = new RegExp(
    `^${from
      .split('/')
      .map((seg) => (seg === '*' ? '(.*)' : seg.startsWith(':') ? (names.push(seg.slice(1)), '([^/]+)') : seg.replace(/[.?+^$()[\]{}|\\]/g, '\\$&')))
      .join('/')}$`,
  );
  return (path) => {
    const m = re.exec(path);
    if (!m) return null;
    const out = {};
    let i = 1;
    for (const seg of from.split('/')) if (seg === '*') out.splat = m[i++];
      else if (seg.startsWith(':')) out[seg.slice(1)] = m[i++];
    return out;
  };
}

/** A destination with its placeholders filled in. */
export const fill = (to, params) => to.replace(/:([a-z]\w*)/gi, (m, k) => (k in params ? params[k] : m));

/** Where a path goes: [to, status] from the first rule that matches, or null. */
export function redirect(path, all = rules()) {
  for (const [from, to, status] of all) {
    const p = matcher(from)(path);
    if (p) return [fill(to, p), status];
  }
  return null;
}
