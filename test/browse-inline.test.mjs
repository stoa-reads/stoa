// /browse's three head scripts are inline, allowed by their hashes on /browse alone (scripts/browse-inline.mjs, Forge's
// four conditions). These tests hash the built page's inline scripts again and check both places that carry the hashes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { INLINED, sha256, inlined, headersWith, withHashes } from '../scripts/browse-inline.mjs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const GALLERY_OFF = process.env.STOA_GALLERY === '0';
const skip = GALLERY_OFF && 'the gallery is off: no Reading Room /browse';
const hashesIn = (csp) => [...csp.matchAll(/'sha256-[A-Za-z0-9+/=]+'/g)].map((m) => m[0]);

/** The headers Cloudflare's static assets would send for a path: every matching rule in file order, `! ` detaching
 * what earlier rules set, values of the same name joined with ", ". */
function served(headers, path) {
  const out = new Map();
  for (const block of headers.split(/\n\s*\n/)) {
    const [rule, ...lines] = block.split('\n').filter((l) => l.trim() && !l.startsWith('#'));
    if (!rule || /^\s/.test(rule)) continue;
    const re = new RegExp(`^${rule.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/:\w+/g, '[^/]+')}$`);
    if (!re.test(path)) continue;
    for (const l of lines.map((x) => x.trim())) {
      if (l.startsWith('! ')) out.delete(l.slice(2).toLowerCase());
      else {
        const i = l.indexOf(':');
        const k = l.slice(0, i).toLowerCase();
        const v = l.slice(i + 1).trim();
        out.set(k, out.has(k) ? `${out.get(k)}, ${v}` : v);
      }
    }
  }
  return out;
}

test('the built /browse runs its three head scripts inline, each one its own file’s text, and loads none of them', { skip }, () => {
  const page = read('site/browse/index.html');
  for (const [tag, file] of INLINED) {
    assert.ok(!page.includes(tag), `${tag} is inlined`);
    assert.ok(page.includes(`<script>${read(file).trimEnd()}</script>`), `${file} is in the page as it is now`);
  }
  assert.ok(!/src="\/(session-state|search-early|browse-q)\.js"/.test(page), 'no file reference is left');
  const head = page.slice(0, page.indexOf('</head>'));
  assert.equal([...head.matchAll(/<script>/g)].length, 3);
  // In the same order as before: the session mark, then the early fetches, then the query's layout hold.
  const at = INLINED.map(([, f]) => head.indexOf(read(f).trimEnd()));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
});

test('the hashes are those of the exact bytes in the page, in both site/_headers and the Worker', { skip }, async () => {
  const page = read('site/browse/index.html');
  const inline = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => sha256(m[1]));
  assert.equal(inline.length, 3);
  const headers = read('site/_headers');
  const browse = served(headers, '/browse').get('content-security-policy');
  const { BROWSE_CSP } = await import('../worker/browse-csp.js');
  assert.deepEqual(hashesIn(browse).sort(), [...inline].sort(), "site/_headers' /browse policy allows exactly the page's inline scripts");
  assert.equal(BROWSE_CSP, browse, 'the Worker carries the same policy');
  const { BROWSE_HEADERS, SITE_HEADERS } = await import('../worker/site.js');
  assert.deepEqual({ ...BROWSE_HEADERS, 'content-security-policy': SITE_HEADERS['content-security-policy'] }, SITE_HEADERS);
  assert.equal(BROWSE_HEADERS['content-security-policy'], BROWSE_CSP);
});

test('/browse is served one policy: the site’s own with only script-src changed; every other page keeps the site’s', { skip }, () => {
  const headers = read('site/_headers');
  const site = served(headers, '/discover').get('content-security-policy');
  const browse = served(headers, '/browse').get('content-security-policy');
  assert.ok(!browse.includes(', default-src'), 'the site-wide policy is detached, not joined');
  assert.equal(browse.replace(/ 'sha256-[^']+'/g, ''), site);
  const dirs = (csp) => Object.fromEntries(csp.split('; ').map((d) => [d.split(' ')[0], d]));
  const [a, b] = [dirs(site), dirs(browse)];
  assert.deepEqual(Object.keys(a), Object.keys(b));
  assert.deepEqual(Object.keys(a).filter((k) => a[k] !== b[k]), ['script-src']);
  assert.ok(!/'unsafe-inline'|'unsafe-eval'|'strict-dynamic'/.test(browse));
  for (const p of ['/', '/discover', '/browse/x', '/book/x', '/sign-in', '/me/shelf']) assert.ok(!hashesIn(served(headers, p).get('content-security-policy') || '').length, p);
  // Only /* and /browse set a CSP in the file.
  const setters = headers.split(/\n\s*\n/).filter((b) => /^\s+Content-Security-Policy:/m.test(b)).map((b) => b.split('\n')[0]);
  assert.deepEqual(setters, ['/*', '/browse']);
});

test('the build step: inlines once, refuses what it can’t inline, and detaches only below the site rule', () => {
  const files = { 'site/session-state.js': 'a();\n', 'site/search-early.js': 'b();', 'site/browse-q.js': 'c();' };
  const html = `<head>${INLINED.map(([t]) => t).join('')}</head>`;
  const out = inlined(html, (f) => files[f]);
  assert.equal(out.html, '<head><script>a();</script><script>b();</script><script>c();</script></head>');
  assert.deepEqual(out.hashes, ['a();', 'b();', 'c();'].map(sha256));
  assert.deepEqual(inlined(out.html, (f) => files[f]).hashes, [], 'a page already inlined is left as it is');
  assert.throws(() => inlined(html, () => 'x("</script>")'), /holds <\/script/);
  assert.throws(() => inlined(html + html, (f) => files[f]), /2 times/);
  assert.equal(withHashes("default-src 'self'; script-src 'self' https://x", ["'sha256-A='"]), "default-src 'self'; script-src 'self' 'sha256-A=' https://x");
  assert.throws(() => withHashes("script-src https://x 'self'", []), /doesn't start/);
  const h = "/*\n  Content-Security-Policy: P\n\n/browse\n  Link: L";
  assert.equal(headersWith(h, 'Q'), "/*\n  Content-Security-Policy: P\n\n/browse\n  Link: L\n  ! Content-Security-Policy\n  Content-Security-Policy: Q");
  assert.equal(headersWith(headersWith(h, 'Q'), 'R'), headersWith(h, 'R'), 'rebuilt, not added to');
  assert.equal(served(headersWith(h, 'Q'), '/browse').get('content-security-policy'), 'Q');
  assert.equal(served(h + '\n  Content-Security-Policy: Q', '/browse').get('content-security-policy'), 'P, Q', 'without the detach the two would join');
  assert.throws(() => headersWith("/browse\n  Link: L\n\n/*\n  Content-Security-Policy: P", 'Q'), /after \/\*/);
});
