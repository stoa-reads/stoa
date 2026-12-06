import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { withShare, HOSTED_FALLBACK, ROUTE_HEAD, routeHead } from '../src/share.js';

const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const shell = pub('index.html');

test('index.html modulepreloads exactly the modules app.js imports (PR 8)', () => {
  const seen = new Set();
  const walk = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    for (const m of pub(f).matchAll(/^import[^'"]*?from\s+['"](\.{1,2}\/[^'"]+)['"]/gms))
      walk(posix.normalize(posix.join(posix.dirname(f), m[1])));
  };
  walk('app.js');
  seen.delete('app.js');
  const preloaded = [...shell.matchAll(/<link rel="modulepreload" href="\/([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(preloaded.sort(), [...seen].sort());
});

test('the hosted app paints what Stoa is first; club addresses and self-hosted keep the shell', () => {
  const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
  const hosted = withShare(shell, card, { SITE_URL: 'https://stoareads.com' });
  assert.ok(hosted.includes(HOSTED_FALLBACK));
  assert.doesNotMatch(hosted, /A porch for your book club\.<\/h1>/);
  const club = withShare(shell, card, { SITE_URL: 'https://stoareads.com', HOME_CLUB: 'x' });
  assert.ok(!club.includes(HOSTED_FALLBACK));
  assert.ok(!withShare(shell, card, {}).includes(HOSTED_FALLBACK));
  // The same line hostedWelcome() renders, so nothing changes when the page fills in.
  const line = 'h1 id="welcome">Sign in to StoaReads<';
  assert.ok(HOSTED_FALLBACK.includes(line));
  assert.ok(pub('signed-out.js').includes("h('h1', { id: 'welcome' }, 'Sign in to StoaReads')"));
  // UX-04: no app icon and no clubs pitch on the way in, in the shell or the page.
  assert.doesNotMatch(HOSTED_FALLBACK, /auth-mark|auth-lede|Private book clubs/);
});

test('a member with a session cookie gets an empty first paint, never the signed-out line', () => {
  const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
  const member = withShare(shell, card, { SITE_URL: 'https://stoareads.com' }, { signedIn: true });
  assert.ok(!member.includes(HOSTED_FALLBACK));
  assert.doesNotMatch(member, /Sign in to StoaReads/);
  assert.doesNotMatch(member, /A porch for your book club\.<\/h1>/);
  // Without JavaScript the signed-out first paint says why nothing happens.
  assert.match(HOSTED_FALLBACK, /<noscript>.*Stoa needs JavaScript to sign in\..*<\/noscript>/);
});

test('the server reads the session cookie for the first paint', async () => {
  const { createApp } = await import('../server.js');
  const { server: app } = createApp({ env: { SITE_URL: 'https://stoareads.com' } });
  await new Promise((r) => app.listen(0, r));
  const { port } = app.address();
  try {
    const out = await (await fetch(`http://localhost:${port}/`)).text();
    assert.ok(out.includes('Sign in to StoaReads'));
    const inn = await (await fetch(`http://localhost:${port}/`, { headers: { cookie: 'stoa_session=x' } })).text();
    assert.ok(!inn.includes('Sign in to StoaReads'));
  } finally {
    app.close();
  }
});

test('signed out, only the sign-in itself paints "Sign in to StoaReads" first; other app pages paint an empty room (R3-107)', () => {
  const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
  const env = { SITE_URL: 'https://stoareads.com' };
  for (const path of ['/login', '/login/link', '/'])
    assert.ok(withShare(shell, card, env, { path }).includes(HOSTED_FALLBACK), path);
  for (const path of ['/explore', '/help', '/join/AbC123', '/@reader', '/for-you', '/settings', '/clubs/AbC123']) {
    const out = withShare(shell, card, env, { path });
    assert.ok(!out.includes(HOSTED_FALLBACK), path);
    assert.doesNotMatch(out, /Sign in to StoaReads|A porch for your book club/, path);
    assert.match(out, /<div class="hosted-first"><\/div>/, path);
  }
});

test('on .com the first paint says where you are: each known page’s head, in its module’s own words (R3-107 follow-up)', () => {
  const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
  const env = { SITE_URL: 'https://stoareads.com' };
  const first = (path, o = {}) => {
    const out = withShare(shell, card, env, { heads: true, path, ...o });
    return out.slice(out.indexOf('<!-- fallback -->'), out.indexOf('<!-- /fallback -->'));
  };
  const you = { signedIn: true };
  assert.match(first('/clubs', { ...you, inClub: true }), /<h1>Your clubs<\/h1>/);
  assert.match(first('/clubs', you), /class="porch-head lobby-head"><h1>Clubs<\/h1><p class="lede">You’re not in a club yet/);
  assert.match(first('/settings', you), /<p class="eyebrow">Your account<\/p><h1>Settings<\/h1>/);
  assert.match(first('/for-you', you), /class="for-you-tune">Tune<\/a><\/div><h1>Picked from Stoa’s lists for you<\/h1>/);
  // Explore, signed in or out, says "Clubs" with no eyebrow when nothing is open, as explore.js settles.
  for (const o of [you, {}]) {
    assert.match(first('/explore', { ...o, openClubs: false }), /data-open="0"><h1>Clubs<\/h1><p class="lede">Read with friends/);
    assert.match(first('/explore', o), /data-open="1"><p class="eyebrow">Explore<\/p><h1>Clubs open to anyone<\/h1>/);
  }
  // Signed out a member's page has no head (it becomes a sign-in); Home and other pages keep the empty room.
  for (const path of ['/settings', '/for-you', '/clubs']) assert.match(first(path), /<div class="hosted-first"><\/div>/, path);
  for (const path of ['/', '/@reader', '/help']) assert.match(first(path, you), /<div class="hosted-first"><\/div>/, path);
  // stoareads.app (no heads asked for) is as it was.
  assert.match(withShare(shell, card, env, { signedIn: true, path: '/settings' }), /<div class="hosted-first"><\/div>/);
  // The words are the pages' own.
  const src = (f) => pub(f);
  assert.ok(src('lobby.js').includes(`h('h1', {}, '${ROUTE_HEAD.yourClubs}')`));
  assert.ok(
    src('lobby.js').includes(
      `h('h1', {}, '${ROUTE_HEAD.noClub.title}'),\n      h('p', { class: 'lede' }, '${ROUTE_HEAD.noClub.lede}')`,
    ),
  );
  assert.ok(
    src('explore.js').includes(`'${ROUTE_HEAD.explore.title}'`) && src('explore.js').includes(`'${ROUTE_HEAD.explore.lede}'`),
  );
  assert.ok(
    src('explore.js').includes(`title: '${ROUTE_HEAD.exploreNone.title}'`) &&
      src('explore.js').includes(`line: '${ROUTE_HEAD.exploreNone.lede}'`),
  );
  assert.ok(
    src('app.js').includes(
      `h('p', { class: 'eyebrow' }, '${ROUTE_HEAD.settings.eyebrow}'),\n      h('h1', {}, '${ROUTE_HEAD.settings.title}')`,
    ),
  );
  assert.ok(src('foryou.js').includes(`h('h1', {}, '${ROUTE_HEAD.forYou.title}')`));
  assert.equal(routeHead('/settings/', you), routeHead('/settings', you));
});

test('an in-app move that adds or drops the club row clears the old page with it, never leaves it under the new row', () => {
  const app = pub('app.js');
  const set = app.slice(app.indexOf('function setHeader('), app.indexOf('function clubNav('));
  assert.match(set, /const row = \(\) => !document\.querySelector\('\.club-nav'\);\n {2}const hadRow = row\(\);\n {2}clubNav\(/);
  assert.match(set, /firstSettled && renders === rendersAtRoute && hadRow !== row\(\)\) main\.replaceChildren/);
  assert.match(set, /main\.replaceChildren\(h\('div', \{ class: 'hosted-first' \}\)\)/);
  assert.match(app, /async function route\(\) \{[\s\S]{0,700}?\n {2}rendersAtRoute = renders;/);
});
