// The light sign-in page (sprint-5/SPEC-LIGHT-SIGN-IN.md; Forge's budget in sprint-4/ONE-SITE-LAG.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { safePath, targetOf, modeOf, otherMode, codeOf, linkForward, tokenOf, googleHref, keptBooks, OFFLINE } from '../scripts/sign-in/client.mjs';
import { signInFiles, SIGN_IN_FONTS } from '../scripts/sign-in.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const html = read('site/sign-in/index.html');

test('safePath is the app’s rule: a path on this site, nothing else', () => {
  for (const ok of ['/', '/browse', '/book/meditations-marcus-aurelius', '/sign-in?keep=1&to=%2Fkept', '/@rowan']) assert.equal(safePath(ok), ok, ok);
  for (const bad of ['', 'https://evil.example', '//evil.example', '/%2F%2Fevil.example', '/\\evil', '/javascript:alert(1)', '/%252F%252Fevil', '/a\nb', 'x'.repeat(201), null])
    assert.equal(safePath(bad), null, String(bad));
});

test('?to= (or ?next=) when safe, otherwise home; never written into the HTML', () => {
  assert.equal(targetOf('?to=%2Fbrowse'), '/browse');
  assert.equal(targetOf('?next=%2Fsociety'), '/society');
  assert.equal(targetOf('?to=%2F%2Fevil.example'), '/');
  assert.equal(targetOf('?to=https%3A%2F%2Fevil.example'), '/');
  assert.equal(targetOf(''), '/');
  assert.doesNotMatch(html, /\?to=|location\.search/);
});

test('the two modes, from the address, and the link between them keeps ?to=', () => {
  assert.equal(modeOf('/sign-in', ''), 'signin');
  assert.equal(modeOf('/login', '?to=%2Fx'), 'signin');
  assert.equal(modeOf('/start', ''), 'create');
  assert.equal(modeOf('/sign-in', '?new=1'), 'create');
  assert.equal(modeOf('/sign-in', '?keep=1'), 'create');
  assert.equal(otherMode('/sign-in', '?to=%2Fbrowse', 'signin'), '/sign-in?to=%2Fbrowse&new=1');
  assert.equal(otherMode('/sign-in', '?to=%2Fbrowse&new=1', 'create'), '/sign-in?to=%2Fbrowse');
  assert.equal(otherMode('/login', '?to=%2Fx', 'signin'), '/start?to=%2Fx');
  assert.equal(otherMode('/start', '', 'create'), '/login');
});

test('the emailed code: XXXX-XXXX from any case, spaces or no dash; anything else is not a code', () => {
  assert.equal(codeOf('abcd-efgh'), 'ABCD-EFGH');
  assert.equal(codeOf(' AB CD EF GH '), 'ABCD-EFGH');
  assert.equal(codeOf('abcdefgh'), 'ABCD-EFGH');
  assert.equal(codeOf('abc'), null);
  assert.equal(codeOf('abcd-efgh-i'), null);
});

test('an old emailed link goes on to /login/link with its query and hash (Forge); a choice or nothing stays', () => {
  const t = 'abcdefghijklmnopqrstuvwxyz012345';
  assert.equal(linkForward('/login', '?to=%2Fx', `#${t}`), `/login/link?to=%2Fx#${t}`);
  assert.equal(linkForward('/sign-in', '', `#${t}`), `/login/link#${t}`);
  assert.equal(linkForward('/login', '', ''), null);
  assert.equal(linkForward('/login', '', '#choose=abc'), null);
  assert.equal(linkForward('/login', '', '#main'), null);
});

test('a new account signs in here with the token from the app’s signInUrl', () => {
  assert.equal(tokenOf('https://stoareads.com/login#abcdefghijklmnop_-12'), 'abcdefghijklmnop_-12');
  assert.equal(tokenOf('https://stoareads.com/login?save=x#abcdefghijklmnopqrst'), 'abcdefghijklmnopqrst');
  assert.equal(tokenOf(null), null);
  assert.equal(tokenOf('https://stoareads.com/login'), null);
});

test('Google is a plain link to the server’s start with the safe ?to=; Keep mode comes back through to (app #341)', () => {
  assert.equal(googleHref('signin', '/browse'), '/api/auth/google/start?intent=signin&to=%2Fbrowse');
  assert.equal(googleHref('create', '/'), '/api/auth/google/start?intent=signup&to=%2F');
  const keep = new URL(googleHref('create', '/kept', '/sign-in'), 'https://x').searchParams.get('to');
  assert.equal(keep, '/sign-in?keep=1&to=%2Fkept');
  assert.equal(safePath(keep), keep);
  assert.equal(new URL(googleHref('create', '/', '/sign-in'), 'https://x').searchParams.get('to'), '/sign-in?keep=1');
});

test('the device shelf is read from stoa:kept as it is; anything malformed is dropped', () => {
  assert.deepEqual(keptBooks(JSON.stringify({ v: 1, books: [{ id: 'meditations', title: 'Meditations' }, { id: 'Bad Id' }, null, { id: 'x', title: 7 }] })), [
    { id: 'meditations', title: 'Meditations' },
    { id: 'x', title: '' },
  ]);
  assert.deepEqual(keptBooks('not json'), []);
  assert.deepEqual(keptBooks(null), []);
});

test('the built page: one stylesheet and one module at content-hash addresses, and nothing inline (CSP style-src self)', () => {
  // The built copy is current: books.test.mjs checks every built file, this one included (the build's later passes
  // fill the header's search sheet and Ways in, as on every .com page, so signInFiles() alone is not the final page).
  assert.ok(signInFiles()['site/sign-in/index.html'].includes('<main id="main">'));
  const css = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  const js = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(css.length, 1);
  assert.equal(js.length, 1);
  for (const p of [...css, ...js]) {
    const body = read(`site${p}`);
    assert.equal(p.match(/\/si\/([0-9a-f]{12})\./)[1], createHash('sha256').update(body).digest('hex').slice(0, 12), p);
  }
  assert.doesNotMatch(html, /<style|style="|<script>|<script(?![^>]*\bsrc=)[^>]*>/);
  assert.doesNotMatch(html, /\son[a-z]+="/);
  // No app shell, no brand.css, no service worker, no third party.
  assert.doesNotMatch(html, /\/_app\/|brand\.css|serviceWorker|https?:\/\//);
  assert.deepEqual([...html.matchAll(/(?:href|src)="(\/api\/[^"]*)"/g)].map((m) => m[1]), ['/api/auth/google/start?intent=signin', '/api/auth/google/start?intent=signup']);
  // The module imports nothing before the form works (imports at most 2 deep, one here); once every form is wired it
  // loads .com's header behaviour, and only that (Forge, Nov 13).
  assert.doesNotMatch(read(`site${js[0]}`), /^\s*import\s/m);
  assert.deepEqual(read(`site${js[0]}`).match(/\bimport\([^)]*\)/g), ["import('/site-header.js')"]);
});

test('Forge’s budget: at most 150 KB compressed and 8 requests before the form, 40 KB of script, 2 fonts, preloaded', () => {
  const fonts = [...html.matchAll(/<link rel="preload" href="([^"]+)" as="font" type="font\/woff2" crossorigin \/>/g)].map((m) => m[1]);
  assert.deepEqual(fonts, SIGN_IN_FONTS);
  const css = html.match(/<link rel="stylesheet" href="([^"]+)"/)[1];
  const js = html.match(/<script[^>]*src="([^"]+)"/)[1];
  const gz = (p) => gzipSync(readFileSync(new URL(`../site${p}`, import.meta.url))).length;
  // Every font file the stylesheet can load counts, preloaded or not: the two preloads plus .com's 600 weights, which
  // load with swap (the form never waits for them). Still fewer bytes than the old Inter and Literata (92 KB).
  const all = [...new Set([...read(css.replace(/^\//, 'site/')).matchAll(/url\('(\/fonts\/[^']+)'\)/g)].map((m) => m[1]))];
  assert.ok(fonts.every((f) => all.includes(f)));
  assert.ok(all.length <= 4, all.join(' '));
  const total = gzipSync(html).length + gz(css) + gz(js) + all.reduce((n, f) => n + statSync(new URL(`../site${f}`, import.meta.url)).size, 0);
  assert.ok(total <= 150 * 1024, `${total} bytes`);
  assert.ok(1 + 1 + 1 + all.length <= 8);
  assert.ok(gz(js) <= 40 * 1024);
  for (const f of fonts) assert.ok(existsSync(new URL(`../site${f}`, import.meta.url)), f);
  for (const f of fonts) assert.match(read(css.replace(/^\//, 'site/')), new RegExp(`url\\('${f.replace(/\//g, '\\/')}'\\)`));
  // Cached for good: the hashed files and the fonts. The page's own early hints preload the same two fonts.
  const headers = read('site/_headers');
  assert.match(headers, /\n\/si\/\*\n  Cache-Control: public, max-age=31536000, immutable\n/);
  assert.match(headers, /\n\/fonts\/\*\n  Cache-Control: public, max-age=31536000, immutable\n/);
  const hint = headers.match(/\n\/sign-in\n  Link: ([^\n]+)/)[1];
  assert.deepEqual([...hint.matchAll(/<([^>]+)>/g)].map((m) => m[1]), fonts);
});

test('every field is labelled with the right autocomplete; the code field takes the 8-character code', () => {
  for (const [id, ac] of [['si-email', 'username'], ['si-password', 'current-password'], ['ca-name', 'name'], ['ca-email', 'email'], ['ca-password', 'new-password'], ['si-other', 'one-time-code'], ['cs-code', 'one-time-code'], ['iv-code', 'off']]) {
    assert.match(html, new RegExp(`<label for="${id}">`), id);
    assert.match(html, new RegExp(`<input id="${id}"[^>]*autocomplete="${ac}"`), id);
  }
  assert.match(html, /<input id="cs-code"[^>]*inputmode="text" autocapitalize="characters"/);
  const main = html.slice(html.indexOf('<main id="main">'), html.indexOf('</main>'));
  assert.equal(main.match(/role="status" aria-live="polite"/g).length, 5, 'one status line per form (the invite field on invite-only /start is the fifth)');
  // Juno: the sign-in error sits under the password, before Sign in.
  assert.match(html, /forgot-link">Forgot password\?<\/button><\/div>\s*<p class="form-status"[^>]*><\/p>\s*<button type="submit" disabled>Sign in<\/button>/);
  // Nothing auto-focuses in the HTML (phones keep the keyboard down; the module focuses on desktop only).
  assert.doesNotMatch(html, /autofocus/);
});

test('the copy: today’s forms, and the new lines exactly as §8 has them; no middle dots', () => {
  // One name for the account button, the header's (Juno, #494).
  assert.doesNotMatch(html + read('scripts/sign-in/client.mjs'), /Create a free account/);
  for (const line of [
    'Continue with Google',
    'Forgot password?',
    'Email me a sign-in link instead',
    'Joining a club? Open the invite link your organizer sent you.',
    'Explore clubs',
    'Sign in with a code',
    'Keep a reading list</h1>',
    'or use your email',
    'Create free account',
    'Already have an account?',
    'Check your email',
    'Enter the code from the email',
    'Continue',
    'Send a new code',
    'Use a different email',
    'Or open the link on this phone, in this browser.',
  ])
    assert.ok(html.includes(line), line);
  const js = read('scripts/sign-in/client.mjs');
  for (const line of ['Signing in', 'Creating account', 'Keep your shelf.', "'book' : 'books'} on this phone"]) assert.ok(js.includes(line), line);
  assert.equal(OFFLINE, 'We couldn’t reach Stoa. Check your connection and try again.');
  assert.doesNotMatch(html, /·/);
  // The carousel stays on the clubs page (WS-57): "Explore clubs" goes there.
  assert.doesNotMatch(html, /Inside a club|tour/);
  assert.match(html, /<a href="\/explore">Explore clubs<\/a>/);
});

test('sign-in sends nothing before the reader acts, except /api/me behind the stoa_state hint', () => {
  const js = read('scripts/sign-in/client.mjs');
  const fetches = [...js.matchAll(/fetch\(([^,)]+)/g)].map((m) => m[1].trim());
  assert.deepEqual(fetches, ['path', "'/api/me'"]);
  assert.match(js, /if \(\/\(\?:\^\|; \)stoa_state=in\(\?:;\|\$\)\/\.test\(doc\.cookie\)\)\n\s+fetch\('\/api\/me'/);
  // Every API call is same-origin with the session cookie.
  assert.match(js, /method: 'POST',\n\s+credentials: 'same-origin'/);
});

test('the header is stoareads.com’s own, static, without Sign in, on .com’s two fonts (Vera, Atlas, Forge, Nov 13)', () => {
  assert.match(html, /<header class="hd">[^]*<a class="logo" href="\/" aria-label="StoaReads"><svg class="wm"[^]*<\/header>/);
  // Nothing personal and no Sign in on the sign-in page; Create free account stays (it swaps to the form).
  const hd = html.slice(html.indexOf('<header class="hd">'), html.indexOf('</header>', html.indexOf('<header class="hd">')));
  assert.doesNotMatch(hd, />Sign in</);
  assert.doesNotMatch(hd, /\/api\//);
  // The header's search is its own GET form to /browse, outside every sign-in form.
  assert.match(hd, /<form class="hd-q sf sf-hd" role="search" action="\/browse" method="get">/);
  assert.ok(html.indexOf('<main id="main">') > html.indexOf('</header>'));
  // Its rules ride in the page's one stylesheet; nothing points at the old fonts.
  const css = read(`site${html.match(/<link rel="stylesheet" href="([^"]+)"/)[1]}`);
  assert.match(css, /\.hd-in\{/);
  assert.match(css, /\.pm-bar\b/);
  assert.doesNotMatch(html + css + read('site/_headers'), /inter-latin-sub|literata-latin-sub/);
});

test('Sign in reads as StoaReads, with no club pitch and no app icon; clubs keep their note (UX-04, Juno)', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../site/sign-in/index.html', import.meta.url), 'utf8');
  assert.match(html, /<title>Sign in to StoaReads<\/title>/);
  assert.match(html, /<h1 id="signin-title">Sign in to StoaReads<\/h1>/);
  assert.match(html, /<meta name="description" content="Sign in to StoaReads, or create a free account\." \/>/);
  assert.doesNotMatch(html, /auth-mark|Private book clubs/);
  assert.match(html, /<p class="auth-note">Joining a club\? Open the invite link your organizer sent you\.<\/p>/);
});

test('Keep mode sets the one-tab flag the app reads after sign-up, never anything in the address (app #400)', async () => {
  const { KEEP_FLAG } = await import('../scripts/sign-in/client.mjs');
  assert.equal(KEEP_FLAG, 'stoa:keep-shelf');
  const src = readFileSync(new URL('../scripts/sign-in/client.mjs', import.meta.url), 'utf8');
  assert.match(src, /if \(keep\) \{[\s\S]{0,400}?win\.sessionStorage\.setItem\(KEEP_FLAG, '1'\)/);
  assert.doesNotMatch(src, /localStorage\.setItem\(/);
});

test('first-five F1: on the way to saving a book or marking it read, the sign-up says so; other ?to= keep the reading-list words', async () => {
  const { bookBound, BOOK_BOUND } = await import('../scripts/sign-in/client.mjs');
  assert.equal(bookBound('/save/letters-from-a-stoic?from=/book/letters-from-a-stoic'), 'save');
  assert.equal(bookBound('/save/walden'), 'save');
  assert.equal(bookBound('/finished/walden?from=/book/walden'), 'finished');
  for (const to of ['/', '/clubs/new', '/save', '/save/', '/save/Bad_Id', '/saved/walden', '/x/save/walden', '/save/walden/more'])
    assert.equal(bookBound(to), null, to);
  assert.equal(BOOK_BOUND.save.title, 'Save it to My Shelf');
  assert.equal(BOOK_BOUND.finished.title, 'Mark it as read');
  const js = read('scripts/sign-in/client.mjs');
  assert.match(js, /const book = !paired && !keep && !club \? bookBound\(to\) : null;/);
  assert.match(js, /\$\('\[data-create-title\]'\)\.textContent = BOOK_BOUND\[book\]\.title;/);
});
