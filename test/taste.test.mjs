// Your taste (SPEC-MYBOOKS-M §M3): the shared page's pure parts, this site's gateway for it, its shell, and the links in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import worker, { allowed, tasteOnly, TASTE_FIELDS } from '../worker/site.js';
import { SERVED } from '../scripts/shared.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('genres (G4): Less, Usual or More for each of the 20, in Discover order, the same ids and names as genres.mjs', async () => {
  const { genreStates, genreLists, GENRE_ROWS } = await import('../shared/taste/taste.js');
  const { GENRES } = await import('../shared/discover/genres.mjs');
  assert.deepEqual(GENRE_ROWS, GENRES.map((g) => [g.id, g.short]), 'one taxonomy: genres.mjs, by the short names menus use');
  const s = genreStates(['startups', 'history', 'nonsense'], ['religion']);
  assert.equal(s.startups, 'more');
  assert.equal(s.history, 'more');
  assert.equal(s.religion, 'less');
  assert.equal(s.philosophy, 'usual');
  assert.ok(!('nonsense' in s));
  // Less wins a tie, as the app stores it.
  assert.equal(genreStates(['history'], ['history']).history, 'less');
  // Back in Discover order, and never the subject lists, which the app refuses beside genres (app #342).
  assert.deepEqual(genreLists(genreStates(['history', 'startups'], ['religion'])), { moreGenres: ['startups', 'history'], lessGenres: ['religion'] });
  assert.deepEqual(genreLists(genreStates()), { moreGenres: [], lessGenres: [] });
  assert.deepEqual(genreStates('x', null).startups, 'usual');
});

test('dials: only the three, whole numbers from -2 to 2; anything else is Stoa’s balance', async () => {
  const { dialsOf, DIALS } = await import('../shared/taste/taste.js');
  assert.deepEqual(DIALS.map(([k]) => k), ['era', 'depth', 'length']);
  for (const [, , stops] of DIALS) assert.equal(stops.length, 5);
  assert.deepEqual(dialsOf({ era: 2, depth: -1, length: 0 }), { era: 2, depth: -1, length: 0 });
  assert.deepEqual(dialsOf({ era: 3, depth: 0.5, length: '1', other: 2 }), { era: 0, depth: 0, length: 0 });
  assert.deepEqual(dialsOf(undefined), { era: 0, depth: 0, length: 0 });
});

test('the gateway: GET and PATCH /api/me/taste only; the app’s reset, club sharing and signals stay on the app', () => {
  assert.ok(allowed('GET', '/api/me/taste'));
  assert.ok(allowed('PATCH', '/api/me/taste'));
  for (const [m, p] of [['PUT', '/api/me/taste'], ['POST', '/api/me/taste'], ['DELETE', '/api/me/taste'], ['POST', '/api/me/taste/reset'], ['PATCH', '/api/me/club-taste'], ['GET', '/api/me/signals'], ['DELETE', '/api/me/opinions/x']])
    assert.ok(!allowed(m, p), `${m} ${p}`);
});

test('the gateway passes on only the subjects, genres (G4), dials and explore switch of the app’s answer, never opinions, dismissals or events', async () => {
  assert.deepEqual(TASTE_FIELDS, ['more', 'less', 'moreGenres', 'lessGenres', 'tune', 'explore']);
  const full = { more: ['history'], less: [], tune: { era: 1 }, explore: true, opinions: [{ book: 'x' }], dismissals: [{ book: 'y' }], events: { shown: 9 }, shareWithClub: true };
  assert.deepEqual(tasteOnly(full), { more: ['history'], less: [], tune: { era: 1 }, explore: true });
  const run = async (body, type = 'application/json', method = 'GET') => {
    const env = {
      ASSETS: { fetch: async () => new Response('') },
      APP: { fetch: async () => new Response(body, { status: 200, headers: { 'content-type': type, 'content-length': String(body.length), etag: '"t"' } }) },
    };
    return worker.fetch(new Request('https://stoareads.com/api/me/taste', { method, headers: { cookie: 'stoa_session=t' }, ...(method === 'PATCH' ? { body: '{}' } : {}) }), env);
  };
  const res = await run(JSON.stringify(full));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.equal(res.headers.get('etag'), null);
  assert.deepEqual(await res.json(), { more: ['history'], less: [], tune: { era: 1 }, explore: true });
  assert.deepEqual(await (await run(JSON.stringify(full), 'application/json', 'PATCH')).json(), { more: ['history'], less: [], tune: { era: 1 }, explore: true });
  // A PATCH reaches the app with subjects, dials and explore only; anything else is dropped, and a body that isn't an object is refused.
  let got = null;
  const patchEnv = {
    ASSETS: { fetch: async () => new Response('') },
    APP: { fetch: async (req) => ((got = await req.json()), new Response('{"more":[]}', { headers: { 'content-type': 'application/json' } })) },
  };
  const patch = (body) => worker.fetch(new Request('https://stoareads.com/api/me/taste', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body }), patchEnv);
  assert.equal((await patch(JSON.stringify({ more: ['history'], tune: { era: 1 }, explore: true, personalize: false }))).status, 200);
  assert.deepEqual(got, { more: ['history'], tune: { era: 1 }, explore: true });
  assert.equal((await patch(JSON.stringify({ moreGenres: ['startups'], lessGenres: ['religion'], tune: { era: 1 }, opinions: [] }))).status, 200);
  assert.deepEqual(got, { moreGenres: ['startups'], lessGenres: ['religion'], tune: { era: 1 } });
  const withGenres = { ...full, moreGenres: ['history'], lessGenres: [] };
  assert.deepEqual(await (await run(JSON.stringify(withGenres))).json(), { more: ['history'], less: [], moreGenres: ['history'], lessGenres: [], tune: { era: 1 }, explore: true });
  got = null;
  for (const bad of ['nope', '[1]', 'null']) assert.equal((await patch(bad)).status, 400, bad);
  assert.equal(got, null, 'a refused body never reaches the app');
  // Anything but a JSON object is refused rather than passed on whole.
  assert.equal((await run('<p>hi</p>', 'text/html')).status, 502);
  assert.equal((await run('not json')).status, 502);
  assert.equal((await run('[1,2]')).status, 502);
});

test('the shared page: served from shared/taste, importing only the shared onboarding pieces, no member data kept here', () => {
  const served = new Set(SERVED.map(([from]) => from));
  for (const f of ['shared/taste/taste.js', 'shared/taste/taste.css']) assert.ok(served.has(f), f);
  const js = read('shared/taste/taste.js');
  assert.deepEqual([...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['../onboarding/dom.js', '../onboarding/onboarding.js']);
  assert.doesNotMatch(js, /fetch\(|localStorage|sessionStorage|indexedDB|console\./);
  // The sections, in the spec's order (Beyond your usual after Tune, as the app has it), and no Save button.
  const order = ['rateStrip(', "'Genres'", "'Tune the ranking'", "'Beyond your usual'", "'Your top 5'"].map((s) => js.indexOf(s));
  assert.match(js, /h\('div', \{ class: 'tst-main' \}, strip, genres, tuneSec, exploreSec\)/);
  assert.match(js, /EXPLORE_LABEL = 'Mix in genres outside my usual'/);
  assert.match(js, /site\.save\(\{ explore: want \}\)/);
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.ok(order.every((i) => i > 0));
  assert.doesNotMatch(js, />\s*Save\s*</);
  assert.match(js, /h\('h1', \{ class: 'tst-h1' \}, 'Your taste'\)/);
});

test('taste.css: colours and fonts from --lib-* (which .com maps), no pills, no ellipsis, 44 px targets', () => {
  const css = read('shared/taste/taste.css');
  assert.doesNotMatch(css, /#[0-9a-f]{3,6}\b|rgba?\(/i);
  assert.doesNotMatch(css, /ellipsis|line-clamp/);
  assert.doesNotMatch(css, /border-radius:\s*(?:999|9999|50px|100px|50%)/);
  const host = read('site/css/reading-room.css');
  for (const [, name] of css.matchAll(/var\((--lib-[a-z-]+)/g)) assert.ok(host.includes(`${name}:`), `.com maps ${name}`);
  assert.match(css, /\.tst-opt \{[^}]*min-width: 2\.75rem;[^}]*min-height: 2\.75rem;/);
  assert.match(css, /\.tst-range \{[^}]*height: 2\.75rem;/);
  assert.match(css, /\.tst-check \{[^}]*min-height: 2\.75rem;/);
  assert.match(css, /\.tst-bar \{[^}]*min-height: 4rem;/);
  // Juno on PR 395: the bar's page-colour bleed runs sideways only, so it never paints over the footer; a long status
  // wraps under its heading.
  assert.match(css, /\.tst-top \{[^}]*clip-path: inset\(0 -100vmax\);/);
  assert.match(css, /\.tst-head \{[^}]*flex-wrap: wrap;/);
  // Desktop: a 300 px column on the right, sticky.
  assert.match(css, /@media \(min-width: 900px\) \{[\s\S]*grid-template-columns: minmax\(0, 40rem\) 18\.75rem;/);
});

test('the §E strip on Your taste: five at a time, kept at five ratings, "{n} rated" past the target', () => {
  const js = read('shared/onboarding/onboarding.js');
  assert.match(js, /const per = mode === 'onboarding' \|\| taste \? PAGE : NUDGE_PAGE;/);
  assert.match(js, /taste && count\(\) >= GOAL \? `\$\{count\(\)\} rated`/);
  assert.match(js, /'Rate what you’ve read'/);
  assert.match(js, /mode !== 'onboarding' && !taste && before >= GOAL/);
  assert.match(js, /count\(\) >= GOAL && mode !== 'onboarding' && !taste\) thanks\(\)/);
  // Home's strip is a rail (R3-41): a plain h2.sh "Rate what you've read", and Start to Your taste in the See all slot.
  assert.match(js, /const home = mode === 'home' && !taste && Boolean\(site\.tasteHref\);/);
  assert.match(js, /h\(`h\$\{level\}`, \{ id: 'ob-strip-h', class: 'ob-h2 sh' \}, 'Rate what you’ve read'\),\s*h\('a', \{ class: 'ob-start', href: site\.tasteHref \}, 'Start'\),/);
  assert.match(js, /\{ class: 'ob-strip-head sec-h' \}/);
  assert.match(read('site/rate-nudge.js'), /tasteHref: '\/taste',/);
});

test('WS-57: the strip leaves My books in the same change that puts Your taste in the header and phone menu', async () => {
  const src = read('site/my-books.js');
  assert.doesNotMatch(src, /nudge:/);
  assert.doesNotMatch(src, /rateStrip/);
  // And one tap from My books on a phone too: Read's third line, left of Spines or Covers, once a book is read (Atlas, Juno, #390).
  assert.match(src, /tasteHref: '\/taste',/);
  assert.match(read('shared/library/library.js'), /all\.length\s*\? h\(\s*'div',\s*\{ class: 'lib-line3' \},\s*site\.tasteHref \? h\('a', \{ class: 'lib-rate', href: site\.tasteHref, 'data-link': true \}, 'Rate books you’ve read'\) : null,\s*views,/);
  assert.match(read('shared/library/library.css'), /\.lib-rate \{\n  display: inline-flex;\n  align-items: center;\n  min-height: 2\.75rem;/);
  const { readingRoomHeader } = await import('../scripts/reading-room.mjs');
  const h = readingRoomHeader({ signin: true });
  assert.match(h, /<a class="hd-a hd-taste" href="\/taste" data-signed-in-only>Your taste<\/a>/);
  assert.match(h, /<a class="pm-a" href="\/taste" data-signed-in-only>Your taste<\/a>/);
  assert.match(readingRoomHeader({ signin: true, current: 'taste' }), /href="\/taste" data-signed-in-only aria-current="page">Your taste/);
  // On a phone the header keeps My books; Your taste is one row down in the menu.
  assert.match(read('shared/discover/menu.css'), /\.hd-in > \.hd-taste,\.hd-in > \.hd-am\{display:none !important\}/);
});

test('/taste is an empty, unindexed shell; the taste arrives from /api/me/taste for a member signed in here', () => {
  const p = 'site/taste/index.html';
  if (!existsSync(new URL(`../${p}`, import.meta.url))) return; // gallery off
  const html = read(p);
  assert.match(html, /<meta name="robots" content="noindex" \/>/);
  assert.match(html, /<link rel="stylesheet" href="\/taste\/taste\.css" \/>/);
  assert.match(html, /<div class="tst-slot" data-taste data-signed-in-only><\/div>/);
  assert.match(html, /href="\/api\/session\/start\?to=%2Ftaste" data-session-signin/);
  assert.doesNotMatch(read('site/sitemap.xml'), /\/taste</);
  const site = read('site/site.js');
  assert.match(site, /const tasteSlot = document\.querySelector\('\[data-taste\]'\);\nif \(tasteSlot && signedIn\(\)\)/);
});

test('Vera on #390: the slot holds its height from the first paint, and home’s heading link is a 44 px target', () => {
  assert.match(read('site/css/reading-room.css'), /\n\.tst-slot\{min-height:100svh\}\n/);
  assert.match(read('shared/onboarding/onboarding.css'), /\.ob-h2 a \{\n  display: inline-block;\n  padding: 0\.5rem 0;\n  margin: -0\.5rem 0;/);
});

test('R3-41 (Vera B, Juno on #620): on .com the strip head spans the page like the rails; the rows keep the column', () => {
  const css = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  assert.match(css, /\.rn \.ob-strip-home\{max-width:none;padding-top:32px\}/);
  assert.match(css, /\.rn \.ob-strip-home>:not\(\.ob-strip-head\):not\(\.ob-sub\)\{max-width:var\(--ob-col\)\}/);
});
