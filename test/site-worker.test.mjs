import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker, { allowed, SESSION_HEADERS, speculative } from '../worker/site.js';
import { GALLERY_ONLY } from './mode.mjs';
import { galleryHead, galleryHeader, SIGNIN } from '../scripts/gallery.mjs';

// WS-25: stoareads.com's small Worker, to Forge's R1-R9 and his four /session conditions.

const SITE = 'https://stoareads.com';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function env({ app = true } = {}) {
  const calls = [];
  return {
    calls,
    ASSETS: {
      fetch: async (req) => {
        const u = new URL(req.url ?? req);
        calls.push(['assets', u.pathname]);
        return new Response(`<p>${u.pathname}</p>`, { status: 200, headers: { 'content-type': 'text/html', etag: '"x"' } });
      },
    },
    ...(app && {
      APP: {
        fetch: async (req) => {
          calls.push(['app', req.method, new URL(req.url).pathname, req.headers.get('cookie')]);
          return new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'stoa_session=t; Path=/; HttpOnly' } });
        },
      },
    }),
  };
}

test('R3: only the short list of account routes is forwarded, and it matches the app’s own list', async () => {
  const yes = [['GET', '/api/session/start'], ['POST', '/api/session/claim'], ['GET', '/api/me'], ['GET', '/api/me/books'], ['POST', '/api/me/books'], ['DELETE', '/api/me/books/abc123'], ['PATCH', '/api/me/books/abc123'], ['POST', '/api/logout'], ['PUT', '/api/me/books/order'], ['PUT', '/api/me/books/mode'], ['PUT', '/api/me/goal'], ['GET', '/api/me/for-you']];
  const no = [['PATCH', '/api/me'], ['DELETE', '/api/me'], ['POST', '/api/clubs'], ['POST', '/api/accounts'], ['POST', '/api/login'], ['GET', '/api/session/handoff'], ['PUT', '/api/me/books/reorder'], ['POST', '/api/me/books/import'], ['GET', '/api/health'], ['POST', '/api/session/start'], ['GET', '/api/session/claim'], ['DELETE', '/api/me/books/../clubs'], ['PATCH', '/api/me/books'], ['PATCH', '/api/me/books/../clubs'], ['DELETE', '/api/me/books/order'], ['PATCH', '/api/me/books/order'], ['GET', '/api/me/books/order'], ['POST', '/api/me/books/order'], ['GET', '/api/me/books/next'], ['POST', '/api/me/books/next'], ['DELETE', '/api/me/books/next'], ['PATCH', '/api/me/books/next'], ['PUT', '/api/me/books/next'], ['POST', '/api/me/for-you'], ['PUT', '/api/me/for-you'], ['DELETE', '/api/me/for-you'], ['PATCH', '/api/me/for-you'], ['GET', '/api/me/for-you/x'], ['GET', '/api/covers/pick/spqr'], ['GET', '/api/me/books/mode'], ['PATCH', '/api/me/books/mode'], ['DELETE', '/api/me/books/mode'], ['POST', '/api/me/books/mode'], ['GET', '/api/me/goal'], ['DELETE', '/api/me/goal'], ['POST', '/api/me/goal']];
  for (const [m, p] of yes) assert.ok(allowed(m, p), `${m} ${p}`);
  for (const [m, p] of no) assert.ok(!allowed(m, p), `${m} ${p}`);

  const e = env();
  const res = await worker.fetch(new Request(`${SITE}/api/me`, { headers: { cookie: 'stoa_session=abc' } }), e);
  assert.equal(res.status, 200);
  assert.deepEqual(e.calls, [['app', 'GET', '/api/me', 'stoa_session=abc']], 'the visitor’s own cookie goes along');
  assert.equal(res.headers.get('set-cookie'), 'stoa_session=t; Path=/; HttpOnly', 'the app’s cookies come back');
  for (const [m, p] of no) {
    const r = await worker.fetch(new Request(`${SITE}${p}`, { method: m }), e);
    assert.equal(r.status, 404, `${m} ${p}`);
  }
  assert.equal(e.calls.length, 1, 'nothing else reached the app');
});

test('R5: nothing under /api/ is ever cached or sent on as a Referer', async () => {
  const e = env();
  for (const req of [new Request(`${SITE}/api/me`), new Request(`${SITE}/api/clubs`)]) {
    const res = await worker.fetch(req, e);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  }
});

test('without the app binding (a preview), /api/ answers 404 and pages still load', async () => {
  const e = env({ app: false });
  assert.equal((await worker.fetch(new Request(`${SITE}/api/me`), e)).status, 404);
  assert.equal((await worker.fetch(new Request(`${SITE}/book/spqr`), e)).status, 200);
});

test('/session: no-store, no-referrer, no-transform (no injected beacon) and a CSP for our own script only', async () => {
  const e = env();
  const res = await worker.fetch(new Request(`${SITE}/session`), e);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store, no-transform');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('etag'), null);
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /connect-src 'self';/);
  assert.doesNotMatch(csp, /cloudflareinsights|unsafe-inline/);
  assert.equal(SESSION_HEADERS['x-robots-tag'], 'noindex');
  // wrangler.toml runs the Worker first for exactly these paths, and binds the app's SiteGateway.
  const toml = read('wrangler.toml');
  assert.match(toml, /^main = "worker\/site\.js"$/m);
  // One site (one-site.test.mjs): the app's pages, club pages, /_app/* and /_one follow, and answer as before while off.
  assert.match(toml, /^run_worker_first = \["\/", "\/_home\/\*", "\/society", "\/society\/", "\/_society\/\*", "\/api\/\*", "\/session", "\/session\/\*", "\/subject\/\*", "\/_one", "\/logout", "\/si\/held", "\/_app\/\*", "\/clubs", "\/clubs\/\*", /m);
  // Any spelling of the page gets the same headers (Forge, #242).
  for (const p of ['/session/', '/session/index.html']) {
    const r = await worker.fetch(new Request(`${SITE}${p}`), e);
    assert.equal(r.headers.get('cache-control'), 'private, no-store, no-transform', p);
  }
  assert.match(toml, /\[\[services\]\]\nbinding = "APP"\nservice = "stoa"\nentrypoint = "SiteGateway"/);
});

test('/session page: only its own external script, which removes the code from the address bar first', () => {
  const html = read('site/session/index.html');
  const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
  assert.deepEqual(scripts, ['<script src="/session.js">']);
  assert.doesNotMatch(html, /https?:\/\/(?!stoareads)/, 'no third-party URL');
  assert.match(html, /<meta name="robots" content="noindex" \/>/);
  const js = read('site/session.js');
  // The first statement that touches anything is replaceState, before the claim is sent.
  const body = js.slice(js.indexOf('(() => {'));
  assert.ok(body.indexOf('history.replaceState') < body.indexOf('fetch('));
  assert.ok(body.indexOf('location.hash') < body.indexOf('history.replaceState'));
  assert.match(js, /\/\^#code=\(\[A-Za-z0-9\]\{32\}\)\$\//);
  assert.match(js, /fetch\('\/api\/session\/claim', \{\s*method: 'POST',\s*credentials: 'same-origin'/);
  // Only a same-site path is followed.
  assert.match(js, /\/\^\\\/\(\?!\[\/\\\\\]\)\/\.test\(body\.to\)/);
});

test('the header says Sign in, or My books, Account and Sign out once signed in here, drawn before first paint', { skip: GALLERY_ONLY }, () => {
  const page = galleryHeader([], 'subjects', { signin: true });
  assert.match(page, /<a class="hd-app hd-keep" href="\/api\/session\/start\?to=%2F" data-session-signin data-signed-out-only>Sign in<\/a>/);
  assert.match(page, /<a class="hd-app hd-keep" href="\/me\/shelf" data-signed-in-only>My Shelf<\/a>/);
  assert.match(page, /<button class="hd-app" type="button" data-signout data-signed-in-only>Sign out<\/button>/, 'desktop (Juno)');
  assert.match(page, /data-signout>Sign out<\/button>/);
  assert.match(page, /<ul class="sheet-acct" data-signed-out-only><li><a href="\/start">Create free account<\/a><\/li><\/ul>/);
  assert.doesNotMatch(page, /data-app-link/);
  const state = read('site/session-state.js');
  assert.match(state, /stoa_state=in/);
  assert.doesNotMatch(state, /stoa_session|fetch\(/, 'reads only the hint cookie');
  const css = read('site/css/gallery.css');
  assert.match(css, /\[data-signed-in\] \[data-signed-out-only\],\n:root:not\(\[data-signed-in\]\) \[data-signed-in-only\] \{\n  display: none !important;/);
});

test('it is switched on: every Gallery page links the new sign-in and draws the state before first paint (WS-25)', { skip: GALLERY_ONLY }, () => {
  assert.equal(SIGNIN, true);
  for (const p of ['site/book/spqr/index.html', 'site/index.html', 'site/about/index.html', 'site/404.html']) {
    const html = read(p);
    const rr = p === 'site/index.html' || p === 'site/404.html'; // / is Discover, the 404 a Reading Room page (UX-03); every page has the Reading Room header now (WS-52a)
    assert.match(html, /<a class="hd-a" href="\/api\/session\/start\?to=%2F" data-session-signin data-signed-out-only>Sign in<\/a>/, p);
    assert.match(html, /data-signout data-signed-in-only>Sign out<\/button>/, p);
    assert.doesNotMatch(html, /data-app-link>Open the app/, p);
    // The hint is read before the styles, so the header never shows the wrong state.
    const css = rr ? '/css/reading-room.css' : '/css/gallery.css';
    assert.ok(html.indexOf('/session-state.js') > 0 && html.indexOf('/session-state.js') < html.indexOf(css), p);
  }
  // /start's own "Sign in" still goes to the light login, here on one site (R3-39); only the header's new links are rewritten (Vera, #242).
  const js = read('site/site.js');
  assert.match(js, /\$\$\('a\[data-session-signin\]'\)/);
  assert.doesNotMatch(js, /a\[data-signin\]/);
  assert.match(read('site/start/index.html'), /<a href="\/login" data-signin>Sign in<\/a>/);
});

test('rollback: with the switch off, the header is "Open the app" again and no page loads the state hint', () => {
  const was = process.env.STOA_SIGNIN;
  process.env.STOA_SIGNIN = '0';
  try {
    const head = galleryHead({ title: 't', description: 'd', path: '/', image: { src: '/img/og.png', alt: '' } });
    assert.equal(head.includes('session-state.js'), false);
    const page = galleryHeader([], 'subjects');
    assert.match(page, /<a class="hd-app" href="https:\/\/stoareads\.app" data-app-link>Open the app<\/a>/);
    assert.doesNotMatch(page, /\/api\/session|data-session-signin|data-signout|data-signed-/);
  } finally {
    if (was === undefined) delete process.env.STOA_SIGNIN;
    else process.env.STOA_SIGNIN = was;
  }
});

test('after a reload, a book on My Shelf shows its state (F3; was "Saved", R3-78): one GET of /api/me/books, matched as the app matches (Vera, WS-26)', () => {
  const js = read('site/site.js');
  // The same one read serves the status control and "I've read it" (WS-36).
  assert.match(js, /\(books \?\?= fetch\('\/api\/me\/books', \{ credentials: 'same-origin' \}\)/);
  assert.match(js, /initStatus\(\{ signedIn, myBooks, bookFor, signOutHere \}\);/);
  assert.equal((js.match(/fetch\('\/api\/me\/books'/g) || []).length, 1, 'one read; the writes are status.js’s');
  const st = read('site/status.js');
  assert.match(st, /const mine = \(\) => \(list \?\?= myBooks\(\)/, 'one read, kept for rows drawn later');
  assert.match(st, /document\.addEventListener\('stoa:rows', \(\) => mark\(\)\.catch\(\(\) => \{\}\)\);/, 'search rows drawn later are checked too');
  assert.match(st, /norm\(a\.title\) === norm\(b\.title\)/, 'title in any case, then the first author');
  assert.doesNotMatch(st, /'Saved'/, 'one state word per state, never "Saved"');
});

test('site.js confirms the session, signs out of both sites, and saves in place with the app’s own book data', () => {
  const js = read('site/site.js');
  assert.match(js, /fetch\('\/api\/me', \{ credentials: 'same-origin' \}\)/);
  assert.match(js, /fetch\('\/api\/logout', \{ method: 'POST', credentials: 'same-origin', keepalive: true \}\)/);
  assert.match(js, /fetch\('\/app-books\.json'\)/);
  const st = read('site/status.js');
  assert.match(st, /send\('POST', '\/api\/me\/books', b\)/);
  assert.match(st, /location\.href = fallback;/, 'anything unexpected goes to the app’s save page');
  assert.doesNotMatch(js, /stoa:used-app/);
  assert.match(st, /classList\.add\('save-done', 'is-saved', 'st-on'\)/, 'a book on My Shelf keeps the filled icon');
  // A filled band button keeps its ink when hovered, focused or visited (Juno: white on periwinkle read 1.66:1).
  // Hover only under (hover: hover) since UX-AUDIT-2 PL17.
  assert.match(read('site/css/gallery.css'), /\.band \.btn:not\(\.ghost\):focus-visible,\n\.band \.btn:not\(\.ghost\):visited \{\n  color: var\(--on-band-accent\);\n\}\n@media \(hover: hover\) \{\n  \.band \.btn:not\(\.ghost\):hover \{\n    color: var\(--on-band-accent\);/);
});

// WS-36: "I've read it" in place when signed in here; the prompt opens only after the reader's own tap.
test('"I’ve read it" marks a book read in place, never on load, and keeps the rating to the member', () => {
  const js = read('site/read-it.js');
  assert.match(js, /const FINISHED = 'a\[href\*="stoareads\.app\/finished\/"\], a\[href\^="\/finished\/"\]';/);
  // The prompt is reached only from markRead (the tap) and from click handlers.
  const calls = js.match(/\bprompt\(/g).length;
  const onTap = js.match(/onclick: \(\) => prompt\(\)/g).length;
  // R3-88: a failed Undo or × write reopens the prompt it folded on the tap (inside those click handlers), with the error.
  const recover = js.match(/entry = was;\n\s+prompt\(\);\n\s+fail\(\);/g)?.length || 0;
  assert.equal(recover, 2);
  assert.equal(calls - onTap - recover, 1, 'only markRead');
  assert.match(js, /const markRead = async[\s\S]*?prompt\(\{ undo \}\)/);
  // One CSSOM custom property is allowed (R3-86: the read row's measured room, --ri-w); CSSOM writes pass style-src 'self'.
  assert.ok(!/localStorage|setInterval|Notification|style=|\.style\.(?!setProperty\('--ri-(?:w|hold)'|removeProperty\('--ri-hold')/.test(js), 'no nagging, no inline styles (CSP)');
  // Writes are JSON POST, PATCH and DELETE to the member's own list, through the allow-listed routes only.
  for (const path of js.match(/send\('(?:GET|POST|PATCH|DELETE)', `?[^,]+/g)) assert.match(path, /'\/api\/me\/books|`\/api\/me\/books\//);
  assert.match(js, /'aria-label': 'Rate it'/);
  assert.match(js, /export const ratingName = \(halves\) => ratingWords\(halves \/ 2\);/);
  assert.match(read('site/site.js'), /initReadIt\(\{ signedIn, myBooks, bookFor, bookKey, signOutHere \}\);/);
});

test('/today goes to the UTC day\'s book, the same one / leads with, and is never kept past midnight (Juno)', { skip: GALLERY_ONLY }, async () => {
  const { todaysBook } = await import('../worker/site.js');
  const files = (p) => {
    try {
      return read(`site${p}`);
    } catch {
      return null;
    }
  };
  const built = { ASSETS: { fetch: async (req) => { const t = files(new URL(req.url).pathname); return t == null ? new Response('', { status: 404 }) : new Response(t); } } };
  const n = Number(read('site/_home/n.txt'));
  const lines = read('site/_home/today.txt').trim().split('\n');
  assert.equal(lines.length, n, 'one line a home');
  const day = Date.parse('2026-11-15T00:00:00Z');
  for (let k = 0; k < n; k++) {
    const t = day + k * 86400000;
    const i = Math.floor(t / 86400000) % n;
    const home = read(`site/_home/${String(i).padStart(2, '0')}.txt`);
    const lead = /td-r"[\s\S]*?<a class="t-a" href="([^"]+)"/.exec(home)[1];
    assert.equal(await todaysBook(built, new URL(`${SITE}/today`), t), lead, `day ${k}: /today and Home agree`);
  }
  const at = (iso) => worker.fetch(new Request(`${SITE}/today`), built);
  const r = await at();
  assert.equal(r.status, 302);
  assert.match(r.headers.get('location'), /\/book\/[a-z0-9-]+\/?$/);
  const age = Number(/max-age=(\d+)/.exec(r.headers.get('cache-control'))[1]);
  const left = Math.floor((86400000 - (Date.now() % 86400000)) / 1000);
  assert.ok(age <= 300 && age < left, `max-age ${age} ends before midnight (${left}s left)`);
  // Nothing to read: Home, which shows the day's book too.
  const none = await worker.fetch(new Request(`${SITE}/today`), { ASSETS: { fetch: async () => new Response('', { status: 404 }) } });
  assert.equal(none.status, 302);
  assert.match(none.headers.get('location'), /\/$/);
});

test('/discover fans the UTC day\'s Today\'s book, the same list and day as /today (Juno)', { skip: GALLERY_ONLY }, async () => {
  assert.match(read('wrangler.toml'), /"\/today", "\/today\/", "\/discover"\]/);
  const files = (p) => {
    try {
      return read(`site${p === '/discover' ? '/discover/index.html' : p}`);
    } catch {
      return null;
    }
  };
  const built = { ASSETS: { fetch: async (req) => { const t = files(new URL(req.url).pathname); return t == null ? new Response('', { status: 404 }) : new Response(t, { headers: { 'content-type': 'text/html; charset=utf-8' } }); } } };
  const fans = JSON.parse(read('site/_home/dfan.json'));
  const n = fans.length;
  const day = Date.parse('2026-11-15T12:00:00Z');
  const { todaysDiscover, todaysBook } = await import('../worker/site.js');
  const { coverSrc } = await import('../shared/discover/cover-box.js');
  const page = read('site/discover/index.html');
  const rows = JSON.parse(read('site/home-rows.json'));
  for (let k = 0; k < n; k++) {
    const t = day + k * 86400000;
    const html = await todaysDiscover(built, new URL(`${SITE}/discover`), page, t);
    const fan = /<!--tf-->([\s\S]*?)<!--\/tf-->/.exec(html)[1];
    assert.equal(fan, fans[Math.floor(t / 86400000) % n], `day ${k}`);
    const book = await todaysBook(built, new URL(`${SITE}/today`), t);
    const lead = rows.rows[book.split('/').pop()];
    assert.ok(lead && fan.slice(fan.lastIndexOf('class="dh-fc"')).includes(coverSrc(String(lead.cover)).replace(/&/g, '&amp;')), `day ${k}: the fan's front cover is /today's book`);
  }
  const r = await worker.fetch(new Request(`${SITE}/discover`), built);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  // A browser holding the static page's ETag still gets the day's page, never a 304 (Forge on #604).
  const etagged = { ASSETS: { fetch: async (req) => (req.headers.get('if-none-match') ? new Response(null, { status: 304 }) : built.ASSETS.fetch(req)) } };
  const cond = await worker.fetch(new Request(`${SITE}/discover`, { headers: { 'if-none-match': '"abc"' } }), etagged);
  assert.equal(cond.status, 200);
  assert.equal(/<!--tf-->([\s\S]*?)<!--\/tf-->/.exec(await cond.text())[1], fans[Math.floor(Date.now() / 86400000) % n]);
  // No fans to read: the static page, as built.
  const bare = { ASSETS: { fetch: async (req) => (new URL(req.url).pathname === '/discover' ? new Response(page, { headers: { 'content-type': 'text/html' } }) : new Response('', { status: 404 })) } };
  assert.equal(await (await worker.fetch(new Request(`${SITE}/discover`), bare)).text(), page);
});

test('/ serves the UTC day\'s home from site/_home, turning over at midnight with no deploy (Atlas, WS-45/52)', async () => {
  const { todaysHome } = await import('../worker/site.js');
  const n = Number(read('site/_home/n.txt'));
  const homes = (n) => ({
    ASSETS: {
      fetch: async (req) => {
        const p = new URL(req.url).pathname;
        if (p === '/_home/n.txt') return new Response(`${n}\n`);
        const m = /^\/_home\/(\d+)\.txt$/.exec(p);
        if (m) return new Response(`home ${m[1]}`, { headers: { 'content-type': 'text/plain', etag: '"e"', 'content-security-policy': "default-src 'self'" } });
        return new Response(`asset ${p}`, { status: p === '/404' ? 404 : 200, headers: { 'content-type': 'text/html' } });
      },
    },
  });
  const url = new URL(`${SITE}/`);
  const day = Date.parse('2026-11-09T00:00:00Z');
  const { spotlightIndex } = await import('../scripts/gallery-home.mjs');
  for (const [t, d] of [[day, '2026-11-09'], [day - 1, '2026-11-08'], [day + 86399999, '2026-11-09'], [day + 86400000, '2026-11-10']]) {
    const r = await todaysHome(homes(30), url, t);
    assert.equal(await r.text(), `home ${String(spotlightIndex(d, 30)).padStart(2, '0')}`, d);
    assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(r.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
    assert.equal(r.headers.get('etag'), null);
  }
  // The Worker sets the six security headers itself, the same values as site/_headers' /* block (Forge on #292):
  // an asset response that carries none of them still leaves with all six.
  const { SITE_HEADERS } = await import('../worker/site.js');
  const block = read('site/_headers').split(/\n\s*\n/).find((b) => b.startsWith('/*\n'));
  const want = Object.fromEntries(block.split('\n').slice(1).map((l) => l.trim().match(/^([^:]+):\s*(.+)$/)).map(([, k, v]) => [k.toLowerCase(), v]).filter(([k]) => k !== 'link'));
  assert.deepEqual(Object.keys(want).sort(), ['content-security-policy', 'permissions-policy', 'referrer-policy', 'strict-transport-security', 'x-content-type-options', 'x-frame-options']);
  assert.deepEqual(SITE_HEADERS, want);
  const bare = { ASSETS: { fetch: async (req) => new Response(new URL(req.url).pathname === '/_home/n.txt' ? '3\n' : 'home', { headers: { 'content-type': 'text/plain' } }) } };
  for (const method of ['GET', 'HEAD']) {
    const h = (await worker.fetch(new Request(`${SITE}/`, { method }), bare)).headers;
    for (const [k, v] of Object.entries(want)) assert.equal(h.get(k), v, `${method} ${k}`);
  }
  // An asset fetch that throws falls back to the static page, not a 500 (Forge's nit on #292).
  let calls = 0;
  const flaky = { ASSETS: { fetch: async (req) => { if (new URL(req.url).pathname.startsWith('/_home/') && ++calls) throw new Error('boom'); return new Response('asset /'); } } };
  const fb = await worker.fetch(new Request(`${SITE}/`), flaky);
  assert.equal(fb.status, 200);
  assert.equal(await fb.text(), 'asset /');
  assert.ok(calls > 0);
  for (const [k, v] of Object.entries(want)) assert.equal(fb.headers.get(k), v, `fallback ${k}`);
  // No homes (the Reading Room off): / is the static page.
  assert.equal(await todaysHome(homes(0), url, day), null);
  const r = await worker.fetch(new Request(`${SITE}/`), homes(0));
  assert.equal(await r.text(), 'asset /');
  // Through fetch, and the files themselves are never served on their own address.
  assert.match(await (await worker.fetch(new Request(`${SITE}/?q=x`), homes(30))).text(), /^home \d\d$/);
  assert.equal((await worker.fetch(new Request(`${SITE}/_home/03.txt`), homes(30))).status, 404);
  assert.equal((await worker.fetch(new Request(`${SITE}/`, { method: 'POST' }), homes(30))).status, 200);
  // The build: one home per candidate, 00 the same as site/index.html, each with its own Today's book.
  if (!GALLERY_ONLY && n > 0) {
    assert.equal(read('site/_home/00.txt'), read('site/index.html'));
    const leads = new Set();
    for (let i = 0; i < n; i++) leads.add(/class="(?:w sec|dh-bmc) td-r"[\s\S]*?<a class="t-a" href="([^"]+)"/.exec(read(`site/_home/${String(i).padStart(2, '0')}.txt`))[1]);
    assert.equal(leads.size, n, 'a different book each day of the cycle');
  }
});

test('/society serves this week\'s edition from site/_society, turning over each Monday with no deploy (Atlas)', async () => {
  const { thisWeeksSociety } = await import('../worker/site.js');
  const { releasedEditions } = await import('../scripts/society.mjs');
  const weeks = ['2026-11-09', '2026-11-16', '2026-11-23'];
  const env = (list) => ({
    ASSETS: {
      fetch: async (req) => {
        const p = new URL(req.url).pathname;
        if (p === '/_society/weeks.txt') return new Response(list.map((w) => `${w}\n`).join(''));
        const m = /^\/_society\/(\d{4}-\d\d-\d\d)\.txt$/.exec(p);
        if (m && list.includes(m[1])) return new Response(`week ${m[1]}`, { headers: { 'content-type': 'text/plain', etag: '"e"' } });
        return new Response(`asset ${p}`, { status: p === '/404' ? 404 : 200, headers: { 'content-type': 'text/html' } });
      },
    },
  });
  const url = new URL(`${SITE}/society`);
  const at = (iso) => Date.parse(iso);
  // The same week releasedEditions picks, at the Monday boundary, a Sunday, before the first week and after the last.
  for (const t of ['2026-11-08T23:59:59Z', '2026-11-09T00:00:00Z', '2026-11-15T23:59:59Z', '2026-11-16T00:00:00Z', '2026-11-22T12:00:00Z', '2027-03-01T00:00:00Z']) {
    const want = releasedEditions(weeks.map((week) => ({ week })), t.slice(0, 10)).at(-1).week;
    const r = await thisWeeksSociety(env(weeks), url, at(t));
    assert.equal(await r.text(), `week ${want}`, t);
    assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(r.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
    assert.equal(r.headers.get('etag'), null);
  }
  // No editions: /society is the static page. Through fetch, with or without the slash; later weeks never on their own.
  assert.equal(await thisWeeksSociety(env([]), url), null);
  assert.equal(await (await worker.fetch(new Request(`${SITE}/society`), env([]))).text(), 'asset /society');
  assert.match(await (await worker.fetch(new Request(`${SITE}/society/`), env(weeks))).text(), /^week \d{4}-\d\d-\d\d$/);
  assert.equal((await worker.fetch(new Request(`${SITE}/_society/2026-11-23.txt`), env(weeks))).status, 404);
  assert.equal((await worker.fetch(new Request(`${SITE}/_society/weeks.txt`), env(weeks))).status, 404);
  // The six security headers, as on / (Forge on #292): this week's page, the fallback, an error and the 404s
  // (Vera's Low on #292), with assets that carry none of them.
  const { SITE_HEADERS } = await import('../worker/site.js');
  const boom = { ASSETS: { fetch: async (req) => { if (new URL(req.url).pathname.startsWith('/_society/')) throw new Error('boom'); return new Response('asset /society'); } } };
  for (const [req, e, status] of [[`${SITE}/society`, env(weeks), 200], [`${SITE}/society`, env([]), 200], [`${SITE}/society`, boom, 200], [`${SITE}/_society/weeks.txt`, env(weeks), 404], [`${SITE}/_home/00.txt`, env(weeks), 404]])
    for (const method of ['GET', 'HEAD']) {
      const r = await worker.fetch(new Request(req, { method }), e);
      assert.equal(r.status, status, `${method} ${req}`);
      for (const [k, v] of Object.entries(SITE_HEADERS)) assert.equal(r.headers.get(k), v, `${method} ${req} ${k}`);
      if (method === 'HEAD') assert.equal(await r.text(), '');
    }
  // The build: one page per edition, the first the same as site/society/index.html, each its own edition.
  if (!GALLERY_ONLY) {
    const built = read('site/_society/weeks.txt').split('\n').filter(Boolean);
    assert.ok(built.length > 0);
    assert.equal(read(`site/_society/${built[0]}.txt`), read('site/society/index.html'));
    const eds = new Set(built.map((w) => /Edition (\d+), week of/.exec(read(`site/_society/${w}.txt`))[1]));
    assert.equal(eds.size, built.length, 'a different edition each week');
  }
});

test('a prefetch or prerender never starts a sign-in or reaches the app; real requests still do (Speed Brain, Forge)', async () => {
  const paths = ['/api/session/start?to=%2F', '/api/me', '/api/me/books', '/session', '/session/x'];
  const marks = [{ 'sec-purpose': 'prefetch' }, { 'sec-purpose': 'prefetch;prerender' }, { 'sec-purpose': 'prefetch;anonymous-client-ip' }, { purpose: 'prefetch' }, { 'Sec-Purpose': 'Prefetch' }];
  for (const p of paths)
    for (const h of marks) {
      const e = env();
      const r = await worker.fetch(new Request(`${SITE}${p}`, { headers: { ...h, cookie: 'stoa_session=abc' } }), e);
      assert.equal(r.status, 503, `${p} ${JSON.stringify(h)}`);
      assert.equal(r.headers.get('cache-control'), 'private, no-store', p);
      assert.equal(r.headers.get('set-cookie'), null, p);
      assert.equal(await r.text(), '', p);
      assert.deepEqual(e.calls, [], `${p}: nothing reached the app or the assets`);
    }
  // The tap itself goes through as before.
  const e = env();
  const r = await worker.fetch(new Request(`${SITE}/api/session/start?to=%2F`), e);
  assert.equal(r.status, 200);
  assert.deepEqual(e.calls, [['app', 'GET', '/api/session/start', null]]);
  // Pages stay prefetchable: the guard is only for /api/ and /session.
  const page = env();
  assert.equal((await worker.fetch(new Request(`${SITE}/about`, { headers: { 'sec-purpose': 'prefetch' } }), page)).status, 200);
  assert.equal(speculative(new Request(SITE, { headers: { 'sec-purpose': 'prerender-ish' } })), false);
});

test('a /subject address that stopped being a page goes to the nearest page above it (Vera on #438)', { skip: GALLERY_ONLY }, async () => {
  const pages = new Set(['/subject/history', '/subject/history/f/1900s', '/subject/business']);
  const seen = [];
  const e = { ASSETS: { fetch: async (req) => {
    const u = new URL(req.url ?? req);
    seen.push(u.pathname);
    return pages.has(u.pathname) ? new Response('<p>page</p>', { status: 200 }) : new Response('404 page', { status: 404 });
  } } };
  const go = async (p, method = 'GET') => worker.fetch(new Request(`${SITE}${p}`, { method }), e);
  for (const [from, to] of [['/subject/history/page/5', '/subject/history'], ['/subject/history/f/1900s/az/page/3', '/subject/history/f/1900s'], ['/subject/business/f/new', '/subject/business'], ['/subject/business/page/2/', '/subject/business']]) {
    const r = await go(from);
    assert.equal(r.status, 302, from);
    assert.equal(r.headers.get('location'), to, from);
  }
  assert.equal((await go('/subject/history')).status, 200);
  assert.equal((await go('/subject/history/page/5', 'HEAD')).status, 302);
  // Nothing above it: the 404 page, never a loop.
  assert.equal((await go('/subject/nowhere/page/2')).status, 404);
  seen.length = 0;
  await go('/subject/a/b/c/d/e/f/g/h');
  assert.ok(seen.length <= 6, 'at most five tries after the page itself');
  // Only GET and HEAD look for a page.
  assert.equal((await go('/subject/history/page/5', 'POST')).status, 404);
});

test('the Worker’s /subject rules and Link are this build’s site/_redirects and site/_headers (Forge on #438)', async () => {
  const { SUBJECT_HEADERS, subjectRule } = await import('../worker/site.js');
  const { default: rules } = await import('../worker/subject-rules.js');
  const { subjectRulesModule } = await import('../scripts/catalog-redirects.mjs');
  // The rules module is this build's site/_redirects /subject lines, never hand-copied.
  assert.equal(read('worker/subject-rules.js'), subjectRulesModule(read('site/_redirects')));
  assert.ok(rules.length > 0);
  // The Link is _headers' /* Link then its /subject/* Link, as Cloudflare joins them.
  const blocks = read('site/_headers').split(/\n\s*\n/);
  const linkOf = (head) => blocks.find((b) => b.startsWith(`${head}\n`)).split('\n').map((l) => l.trim()).find((l) => /^Link:/i.test(l)).replace(/^Link:\s*/i, '');
  assert.equal(SUBJECT_HEADERS.link, `${linkOf('/*')}, ${linkOf('/subject/*')}`);
  // Every /subject rule answers as Cloudflare would: exact rules, then /* rules with :splat.
  for (const [from, to, status] of rules) {
    if (from.endsWith('/*')) {
      const base = from.slice(0, -2);
      assert.ok(subjectRule(`${base}/x`), from);
    } else assert.deepEqual(subjectRule(from), [to, status], from);
  }
});

test('/subject pages through the Worker keep the site headers and the /subject Link; its rules answer first (Forge on #438)', { skip: GALLERY_ONLY }, async () => {
  const { SITE_HEADERS, SUBJECT_HEADERS } = await import('../worker/site.js');
  const pages = new Set(['/subject/history', '/subject/biography-and-memoir']);
  const e = { ASSETS: { fetch: async (req) => {
    const p = new URL(req.url ?? req).pathname;
    return pages.has(p) ? new Response('<p>page</p>', { status: 200, headers: { 'content-type': 'text/html' } }) : new Response('404 page', { status: 404 });
  } } };
  const go = (p, method = 'GET') => worker.fetch(new Request(`${SITE}${p}`, { method }), e);
  const site = (r, what) => { for (const [k, v] of Object.entries(SITE_HEADERS)) assert.equal(r.headers.get(k), v, `${what} ${k}`); };
  for (const method of ['GET', 'HEAD']) {
    const hit = await go('/subject/history', method);
    assert.equal(hit.status, 200);
    site(hit, `${method} hit`);
    assert.equal(hit.headers.get('link'), SUBJECT_HEADERS.link);
    const lives = await go('/subject/lives', method);
    assert.equal(lives.status, 301);
    assert.equal(lives.headers.get('location'), '/subject/biography-and-memoir');
    site(lives, 'rule');
    const picks = await go('/subject/history/f/picks', method);
    assert.equal(picks.status, 301);
    assert.equal(picks.headers.get('location'), '/subject/history');
    const far = await go('/subject/history/page/99', method);
    assert.equal(far.status, 302);
    assert.equal(far.headers.get('location'), '/subject/history');
    site(far, 'walk');
    const none = await go('/subject/nowhere', method);
    assert.equal(none.status, 404);
    site(none, '404');
  }
  assert.equal((await go('/subject/lives/f/az')).headers.get('location'), '/subject/biography-and-memoir/f/az');
});

test('R3-49: a signed-in member gets the whole edition at /society, checked with the app on the server; never cached for anyone else', async () => {
  const { thisWeeksSociety, societyMember } = await import('../worker/site.js');
  const weeks = ['2026-11-09', '2026-11-16'];
  const calls = [];
  const env = (app) => ({
    ASSETS: {
      fetch: async (req) => {
        const p = new URL(req.url).pathname;
        if (p === '/_society/weeks.txt') return new Response(weeks.map((w) => `${w}\n`).join(''));
        const m = /^\/_society\/(m-)?(\d{4}-\d\d-\d\d)\.txt$/.exec(p);
        if (m) return new Response(`${m[1] ? 'whole' : 'preview'} ${m[2]}`);
        return new Response('asset', { status: p === '/404' ? 404 : 200, headers: { 'content-type': 'text/html' } });
      },
    },
    APP: app && { fetch: async (req) => (calls.push([new URL(req.url).pathname, req.headers.get('cookie')]), app(req)) },
  });
  const member = () => new Response('{"edition":{}}', { status: 200 });
  const nobody = () => new Response('{"error":"Sign in"}', { status: 401 });
  const url = new URL(`${SITE}/society`);
  const t = Date.parse('2026-11-17T12:00:00Z');
  const req = (cookie) => new Request(url, { headers: cookie ? { cookie } : {} });

  // Signed out: the two-pick preview, public, varied on the cookie, and the app is never asked.
  let r = await thisWeeksSociety(env(member), url, t, req());
  assert.equal(await r.text(), 'preview 2026-11-16');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  assert.match(r.headers.get('vary') || '', /Cookie/);
  assert.equal(calls.length, 0);

  // A member: the whole edition, only after the app's members-only answer for that same session; private, no-store.
  for (const cookie of ['stoa_state=in; stoa_session=abc', 'stoa_session=abc']) {
    calls.length = 0;
    r = await thisWeeksSociety(env(member), url, t, req(cookie));
    assert.equal(await r.text(), 'whole 2026-11-16', cookie);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
    assert.equal(r.headers.get('vary'), 'Cookie');
    assert.deepEqual(calls, [['/api/society', cookie]]);
  }
  // Signed in but the app says no (401), errs, or is slow: the preview, still private.
  const slow = () => new Promise(() => {});
  for (const app of [nobody, () => new Response('', { status: 500 }), () => { throw new Error('down'); }, null]) {
    r = await thisWeeksSociety(env(app), url, t, req('stoa_state=in; stoa_session=old'));
    assert.equal(await r.text(), 'preview 2026-11-16');
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
  }
  assert.equal(await societyMember(env(slow), url, req('stoa_session=x'), 20), false);
  // Through the Worker: the members' page is never served at its own address.
  assert.equal((await worker.fetch(new Request(`${SITE}/_society/m-2026-11-16.txt`, { headers: { cookie: 'stoa_session=abc' } }), env(member))).status, 404);
  // HEAD never asks the app and never carries a body; it says the page varies on the cookie.
  calls.length = 0;
  r = await worker.fetch(new Request(url, { method: 'HEAD', headers: { cookie: 'stoa_session=abc' } }), env(member));
  assert.equal(await r.text(), '');
  assert.match(r.headers.get('vary') || '', /Cookie/);
  assert.equal(calls.length, 0);
});

test('R3-49: no public page holds a pick past the two-pick preview; each members page holds its whole edition', async () => {
  if (GALLERY_ONLY) return;
  const { readdirSync } = await import('node:fs');
  const rows = (html) => (html.match(/<li class="brow"/g) || []).length;
  const names = readdirSync(new URL('../site/_society/', import.meta.url));
  const weeks = read('site/_society/weeks.txt').split('\n').filter(Boolean);
  assert.ok(rows(read('site/society/index.html')) <= 2);
  for (const w of weeks) {
    const pub = read(`site/_society/${w}.txt`);
    const whole = read(`site/_society/m-${w}.txt`);
    assert.ok(rows(pub) <= 2, w);
    assert.ok(rows(whole) >= 3 && rows(whole) <= 5, w);
    assert.match(whole, /data-members/);
    assert.doesNotMatch(whole, /Join the Stoa Society|soc-more/);
    // Every pick past the second is in the members page only: its book link is on no public Society page.
    const extra = [...whole.matchAll(/<li class="brow"[\s\S]*?href="(\/book\/[^"]+)"/g)].slice(2).map((m) => m[1]);
    const list = /<ul class="rank soc-list"[\s\S]*?<\/ul>/.exec(pub)?.[0] || '';
    assert.ok(extra.length >= 1, w);
    for (const href of extra) assert.ok(!list.includes(`href="${href}"`), `${w}: ${href} is for members`);
  }
  assert.ok(names.filter((n) => n.startsWith('m-')).length === weeks.length);
});

test('/book pages run the Worker: the page first with the /book headers, a missing one its rule, else the 404 (Forge)', async () => {
  const { SITE_HEADERS, BOOK_HEADERS, BOOK_MOVED, bookRule } = await import('../worker/site.js');
  const { default: rules } = await import('../worker/book-rules.js');
  // The Link is _headers' /* Link then its /book/* Link, as Cloudflare joins them.
  const blocks = read('site/_headers').split(/\n\s*\n/);
  const linkOf = (head) => blocks.find((b) => b.startsWith(`${head}\n`)).split('\n').map((l) => l.trim()).find((l) => /^Link:/i.test(l)).replace(/^Link:\s*/i, '');
  assert.equal(BOOK_HEADERS.link, `${linkOf('/*')}, ${linkOf('/book/*')}`);
  const [gone, [to]] = Object.entries(rules)[0] || ['/book/none', ['/browse']];
  const pages = new Set(['/book/spqr']);
  const seen = [];
  const e = { ASSETS: { fetch: async (req) => {
    const p = new URL(req.url ?? req).pathname;
    seen.push(p);
    // The assets drop a trailing slash with a 307 before anything else, as Cloudflare's html_handling does.
    if (p.length > 6 && p.endsWith('/')) return new Response(null, { status: 307, headers: { location: p.slice(0, -1) } });
    return pages.has(p) ? new Response('<p>page</p>', { status: 200, headers: { 'content-type': 'text/html', etag: '"e"' } }) : new Response('404 page', { status: 404, headers: { 'content-type': 'text/html' } });
  } } };
  const go = (p, method = 'GET') => worker.fetch(new Request(`${SITE}${p}`, { method }), e);
  const site = (r, what) => { for (const [k, v] of Object.entries(SITE_HEADERS)) assert.equal(r.headers.get(k), v, `${what} ${k}`); };
  for (const method of ['GET', 'HEAD']) {
    const live = await go('/book/spqr', method);
    assert.equal(live.status, 200);
    assert.equal(live.headers.get('etag'), '"e"');
    assert.equal(live.headers.get('link'), BOOK_HEADERS.link);
    site(live, `${method} live`);
    assert.equal(await live.text(), method === 'GET' ? '<p>page</p>' : '');
    if (Object.keys(rules).length) {
      const hit = await go(gone, method);
      assert.equal(hit.status, 301, gone);
      assert.equal(hit.headers.get('location'), to);
      site(hit, `${method} hit`);
      assert.equal(hit.headers.get('cache-control'), BOOK_MOVED['cache-control'], 'public, so the one-site cookie never rides on it');
      const slash = await go(`${gone}/`, method);
      assert.equal(slash.status, 301);
      assert.equal(slash.headers.get('location'), to, 'the slashed address in one hop');
      assert.equal(slash.headers.get('cache-control'), BOOK_MOVED['cache-control']);
    }
    const miss = await go('/book/never-a-book', method);
    assert.equal(miss.status, 404);
    assert.equal(await miss.text(), method === 'GET' ? '404 page' : '');
    site(miss, `${method} miss`);
  }
  // A live page's slashed address keeps the assets' own redirect to the page, made public.
  const canon = await go('/book/spqr/');
  assert.equal(canon.status, 307);
  assert.equal(canon.headers.get('location'), '/book/spqr');
  assert.equal(canon.headers.get('cache-control'), BOOK_MOVED['cache-control']);
  // Only a missing page looks up its rule; a rule never shadows a page, with or without the slash.
  pages.add(gone);
  assert.equal((await go(gone)).status, 200);
  if (Object.keys(rules).length) assert.equal((await go(`${gone}/`)).headers.get('location'), gone);
  assert.equal(bookRule('/book/'), null);
  assert.equal(bookRule('/book/constructor'), null, 'only the module\'s own keys');
});
