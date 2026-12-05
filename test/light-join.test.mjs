// The light club invite page (SPEC-LIGHT-JOIN): /join/<code>, signed out in the one-site mode, filled by the Worker
// from the app's GET /api/invite/<code>; a link that doesn't work gets the honest page; everything else is as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/site.js';
import { ONE_SITE_HEADER } from '../worker/one-site.js';
import { fillJoin, joinClubBlock, joinCodeOf } from '../worker/join.js';
import { joinGoogleHref, joinModeOf, joinOther } from '../scripts/sign-in/client.mjs';

const SITE = 'https://stoareads.com';
// The built templates (the build fills the header's counts in every page).
const TEMPLATE = readFileSync(new URL('../site/_join/index.html', import.meta.url), 'utf8');
const GONE = readFileSync(new URL('../site/_join/gone/index.html', import.meta.url), 'utf8');

function env(flag, invite = { status: 200, body: { club: { name: 'Elm Street <Readers>', tagline: 'Big books, slowly.' }, members: 7 } }) {
  const calls = [];
  return {
    calls,
    ONE_SITE: flag,
    ASSETS: {
      fetch: async (req) => {
        const u = new URL(req.url ?? req);
        calls.push(['assets', u.pathname]);
        if (u.pathname === '/_join') return new Response(TEMPLATE, { status: 200, headers: { 'content-type': 'text/html' } });
        if (u.pathname === '/_join/gone') return new Response(GONE, { status: 200, headers: { 'content-type': 'text/html' } });
        return new Response('<p>404</p>', { status: 404, headers: { 'content-type': 'text/html' } });
      },
    },
    APP: {
      fetch: async (req) => {
        const p = new URL(req.url).pathname;
        calls.push(['app', p, req.headers.get(ONE_SITE_HEADER), req.method]);
        if (p.startsWith('/api/invite/')) {
          if (invite === 'throw') throw new Error('down');
          return new Response(JSON.stringify(invite.body || { error: 'gone' }), { status: invite.status, headers: { 'content-type': 'application/json' } });
        }
        return new Response('<p>shell</p>', { status: 200, headers: { 'content-type': 'text/html' } });
      },
    },
  };
}
const get = (p, headers = {}, method = 'GET') => new Request(`${SITE}${p}`, { headers, method });

test('the invite code is the app’s shape, nothing else', () => {
  assert.equal(joinCodeOf('/join/AbC123'), 'AbC123');
  for (const p of ['/join', '/join/', '/join/a/b', '/join/a-b', '/join/%3Cx%3E', `/join/${'a'.repeat(41)}`]) assert.equal(joinCodeOf(p), null, p);
});

test('signed out in the mode: the club block on the server, escaped, private and noindex; the app is asked only for the invite', async () => {
  for (const [flag, headers] of [['on', {}], ['canary', { cookie: 'stoa_one=1' }]]) {
    const e = env(flag);
    const res = await worker.fetch(get('/join/AbC123', headers), e);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /<title>Join Elm Street &lt;Readers&gt;, StoaReads<\/title>/);
    assert.match(html, /<span class="join-i" aria-hidden="true">E<\/span><p class="join-k">You’re invited to join<\/p><h1 id="join-title">Elm Street &lt;Readers&gt;<\/h1><p class="join-n">7 members<\/p><p class="join-tag">Big books, slowly.<\/p>/);
    assert.match(html, /<body data-join="AbC123">/);
    assert.doesNotMatch(html, /\{\{/);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.headers.get('x-robots-tag'), 'noindex');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.deepEqual(e.calls.filter((c) => c[0] === 'app'), [['app', '/api/invite/AbC123', '1', 'GET']]);
  }
});

test('the organiser alone, no tagline: "Just getting started", never a name, and no empty line (Juno P3)', () => {
  const block = joinClubBlock({ club: { name: 'Two', tagline: '' }, members: 1 });
  assert.match(block, /<p class="join-n">Just getting started<\/p><hr/);
  assert.doesNotMatch(block, /1 member/);
  assert.match(joinClubBlock({ club: { name: 'Two' }, members: 2 }), /<p class="join-n">2 members<\/p>/);
  assert.doesNotMatch(joinClubBlock({ club: { name: 'Two' } }), /join-n/, 'an unknown count says nothing');
  assert.doesNotMatch(block, /join-tag/);
  assert.match(fillJoin(TEMPLATE, 'x1', { club: { name: 'Two' }, members: 1 }), /<title>Join Two, StoaReads<\/title>/);
});

test('a link that doesn’t work: the honest page, 404, no form', async () => {
  const res = await worker.fetch(get('/join/gone1'), env('on', { status: 404, body: { error: 'This invite link doesn’t work' } }));
  assert.equal(res.status, 404);
  const html = await res.text();
  assert.match(html, /<h1 id="join-title">This invite link doesn’t work<\/h1>\s*<p>Ask the person who sent it for a new link.<\/p>\s*<p class="auth-explore"><a href="\/explore">Explore clubs<\/a><\/p>/);
  assert.match(html, /<title>Invite link, StoaReads<\/title>/);
  assert.doesNotMatch(html.slice(html.indexOf('<main')), /<form/);
});

test('the app’s own page answers otherwise: signed in, out of the mode, the app down or erring, and a HEAD has no body', async () => {
  const signedIn = env('on');
  assert.equal(await (await worker.fetch(get('/join/AbC123', { cookie: 'stoa_session=s' }), signedIn)).text(), '<p>shell</p>');
  assert.ok(!signedIn.calls.some((c) => c[1]?.startsWith('/api/invite/')));
  for (const e of [env('on', 'throw'), env('on', { status: 500 }), env('on', { status: 200, body: {} })])
    assert.equal(await (await worker.fetch(get('/join/AbC123'), e)).text(), '<p>shell</p>');
  const off = env('off');
  await worker.fetch(get('/join/AbC123'), off);
  assert.ok(!off.calls.some((c) => c[0] === 'app'), 'off: never the app');
  const head = await worker.fetch(get('/join/AbC123', {}, 'HEAD'), env('on'));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('the templates are never served on their own address', async () => {
  for (const p of ['/_join', '/_join/', '/_join/gone']) assert.equal((await worker.fetch(get(p), env('on'))).status, 404, p);
  assert.match(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'), /"\/_join", "\/_join\/\*"[,\]]/);
});

test('the form opens on sign-up with Join the club (P1 #3); Sign in switches in place to Sign in and join', () => {
  const create = TEMPLATE.slice(TEMPLATE.indexOf('data-mode="create"'), TEMPLATE.indexOf('data-mode="signin"'));
  const signin = TEMPLATE.slice(TEMPLATE.indexOf('data-mode="signin"'), TEMPLATE.indexOf('data-step="code"'));
  assert.doesNotMatch(create.slice(0, 40), /hidden/);
  assert.match(create, /Continue with Google[\s\S]*or use your email[\s\S]*<button type="submit" disabled>Join the club<\/button>/);
  assert.match(TEMPLATE, /<p class="auth-switch inline" data-switch="create">Already have an account\? <a href="\?in=1" data-swap>Sign in<\/a><\/p>/);
  assert.match(TEMPLATE, /<p class="auth-switch inline" data-switch="signin" hidden>New to Stoa\? <a href="\?" data-swap>Join the club<\/a><\/p>/);
  assert.match(TEMPLATE, /data-mode="signin" hidden>/);
  assert.match(signin, /<button type="submit" disabled>Sign in and join<\/button>/);
  assert.match(TEMPLATE, /<meta name="robots" content="noindex" \/>/);
  assert.equal(joinModeOf(''), 'create');
  assert.equal(joinModeOf('?in=1'), 'signin');
  assert.equal(joinOther('/join/x1', 'create'), '/join/x1?in=1');
  assert.equal(joinOther('/join/x1', 'signin'), '/join/x1');
  assert.equal(joinGoogleHref('x1'), '/api/auth/google/start?intent=join&invite=x1'); // Google, then the account: 2 taps
});

test('one card: the club, one hairline, then the form, in the same surface; the header offers neither Sign in nor Create free account (Juno)', () => {
  const card = TEMPLATE.slice(TEMPLATE.indexOf('<section class="auth join-card"'), TEMPLATE.indexOf('data-step="code"'));
  assert.match(card, /^<section class="auth join-card" aria-labelledby="join-title">\n\s*<div class="auth-panel">\n\s*\{\{CLUB\}\}\n\s*<div data-mode="create">/);
  assert.equal((card.match(/class="auth-panel"/g) || []).length, 1);
  const filled = fillJoin(TEMPLATE, 'abc', { club: { name: 'Elm' }, members: 2 });
  assert.match(filled, /<div class="auth-panel">\n\s*<header class="join-head">[^]*<hr class="join-rule" \/><\/header>\n\s*<div data-mode="create">/);
  assert.equal((filled.match(/join-rule/g) || []).length, 1);
  const header = TEMPLATE.slice(TEMPLATE.indexOf('<header class="hd'), TEMPLATE.indexOf('<main'));
  assert.doesNotMatch(header, />Sign in<|>Create free account</);
});

test('a club name with $ patterns is printed as typed, never splicing the template (Forge)', () => {
  for (const name of ["Rock$'n Reads", 'A $& B', 'C $` D', "$$ club $'"]) {
    const out = fillJoin(TEMPLATE, 'abc', { club: { name }, members: 3 });
    const shown = name.replace(/&/g, '&amp;').replace(/'/g, '&#39;');
    assert.ok(out.includes(`<title>Join ${shown}, StoaReads</title>`), name);
    assert.ok(out.includes(`<h1 id="join-title">${shown}</h1>`), name);
    assert.equal(out.length - TEMPLATE.length, fillJoin(TEMPLATE, 'abc', { club: { name: 'x'.repeat(shown.length) }, members: 3 }).length - TEMPLATE.length, name);
  }
});

test('with no script, both Google links already join this club (Vera)', () => {
  const out = fillJoin(TEMPLATE, 'AbC123', { club: { name: 'Elm' }, members: 2 });
  assert.equal((out.match(/href="\/api\/auth\/google\/start\?intent=join&amp;invite=AbC123"/g) || []).length, 2);
  assert.doesNotMatch(out, /\{\{CODE\}\}|intent=signup|intent=signin/);
  assert.match(out, /<body data-join="AbC123">/);
});

test('C2 (Juno audit): the club image, who runs it, the book and the next gathering; nothing unsafe or extra', () => {
  const block = joinClubBlock({
    club: { name: 'Elm', tagline: '', image: '/api/brand/club/abc.png?v=1x' },
    members: 4,
    organizer: 'Dana <O>',
    reading: { title: 'Meditations', authors: ['Marcus Aurelius'], cover: 'https://covers.openlibrary.org/b/id/1-M.jpg' },
    next: { startsAt: Date.UTC(2026, 11, 9, 0, 0), timezone: 'America/New_York' },
  });
  assert.match(block, /<img class="join-i join-img" src="\/api\/brand\/club\/abc\.png\?v=1x" alt="" width="64" height="64" \/>/);
  assert.doesNotMatch(block, /<span class="join-i"/, 'the image replaces the letter');
  assert.match(block, /<p class="join-n">4 members, run by Dana &lt;O&gt;<\/p>/);
  assert.match(block, /Reading<\/span> <span class="join-fv">Meditations<\/span><span class="join-fa"> by Marcus Aurelius<\/span>/);
  assert.match(block, /src="https:\/\/covers\.openlibrary\.org\/b\/id\/1-M\.jpg"/);
  assert.match(block, /Next gathering<\/span> <span class="join-fv">Tue, Dec 8, 7:00 PM<\/span>/, 'in the club’s own time zone');

  // Only images this page's CSP allows: never another host, never a protocol-relative or javascript: address.
  for (const bad of ['https://evil.example/x.png', '//evil.example/x.png', '/\\evil.example/x.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA']) {
    const out = joinClubBlock({ club: { name: 'Elm', image: bad }, reading: { title: 'B', cover: bad } });
    assert.doesNotMatch(out, /<img/, bad);
    assert.match(out, /<span class="join-i" aria-hidden="true">E<\/span>/);
  }
  // No book, no date: no facts block at all.
  assert.doesNotMatch(joinClubBlock({ club: { name: 'Elm' }, members: 2 }), /join-facts/);
});
