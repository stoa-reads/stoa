// Invite-only Stoa: a member's invite link at /invite/<code>, the signed-out landing page
// at /, and the sign-up that says it needs an invite. With INVITE_ONLY off (the default), / and /start are as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker, { inviteOnlySite, signedOut } from '../worker/site.js';
import { ONE_SITE_HEADER } from '../worker/one-site.js';
import { fillInvite, inviteBlock, inviteCodeOf } from '../worker/invite.js';
import { inviteGoogleHref } from '../scripts/sign-in/client.mjs';
import { landingMain, landingFiles, coverUrl } from '../scripts/landing.mjs';

const SITE = 'https://stoareads.com';
const read = (p) => readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8');
const TEMPLATE = read('_invite/index.html');
const GONE = read('_invite/gone/index.html');
const SIGN_IN = read('sign-in/index.html');
const CODE = 'AbCdEf123456';

function env({ flag = 'on', invite = { status: 200, body: { inviter: { name: 'Ada <L>' } } }, inviteOnly = 'on' } = {}) {
  const calls = [];
  return {
    calls,
    ONE_SITE: flag,
    INVITE_ONLY: inviteOnly,
    ASSETS: {
      fetch: async (req) => {
        const u = new URL(req.url ?? req);
        calls.push(['assets', u.pathname]);
        const html = { '/_invite': TEMPLATE, '/_invite/gone': GONE, '/sign-in': SIGN_IN, '/_welcome/00.txt': '<p>landing</p>', '/_home/00.txt': '<p>home</p>' }[u.pathname];
        if (html) return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
        if (u.pathname === '/_welcome/n.txt' || u.pathname === '/_home/n.txt') return new Response('1\n', { status: 200 });
        return new Response('<p>404</p>', { status: 404, headers: { 'content-type': 'text/html' } });
      },
    },
    APP: {
      fetch: async (req) => {
        const p = new URL(req.url).pathname;
        calls.push(['app', p, req.headers.get(ONE_SITE_HEADER), req.method, req.headers.get('cookie')]);
        if (p.startsWith('/api/stoa-invite/')) {
          if (invite === 'throw') throw new Error('down');
          return new Response(JSON.stringify(invite.body || { error: 'gone' }), { status: invite.status, headers: { 'content-type': 'application/json' } });
        }
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
      },
    },
  };
}
const get = (p, headers = {}, method = 'GET') => new Request(`${SITE}${p}`, { headers, method });

test('an invite code is the app’s 12-letter shape, nothing else', () => {
  assert.equal(inviteCodeOf(`/invite/${CODE}`), CODE);
  for (const p of ['/invite', '/invite/', '/invite/short', `/invite/${CODE}x`, `/invite/${CODE}/x`, '/invite/AbCdEf12345-']) assert.equal(inviteCodeOf(p), null, p);
});

test('signed out: who sent it, escaped, private and noindex, the form posting the code; the app asked only for the invite, with no cookie', async () => {
  const e = env();
  const res = await worker.fetch(get(`/invite/${CODE}`, { cookie: 'stoa_seen=1' }), e);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<title>Ada &lt;L&gt; invited you, StoaReads<\/title>/);
  assert.match(html, /<h1 id="join-title">Ada &lt;L&gt; invited you to Stoa<\/h1>/);
  assert.match(html, new RegExp(`<body data-invite="${CODE}">`));
  assert.match(html, new RegExp(`intent=signup&amp;invite=${CODE}`), 'Google without script still carries the invite');
  assert.match(html, />Join Stoa<\/button>/);
  assert.doesNotMatch(html, /\{\{/);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.deepEqual(e.calls.filter((c) => c[0] === 'app'), [['app', `/api/stoa-invite/${CODE}`, '1', 'GET', null]]);
});

test('a used or cancelled invite: the honest page, 404, no form', async () => {
  const res = await worker.fetch(get(`/invite/${CODE}`), env({ invite: { status: 404 } }));
  assert.equal(res.status, 404);
  const html = await res.text();
  assert.match(html, /This invite link doesn’t work/);
  assert.doesNotMatch(html, /signin-password|data-invite=/);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
});

test('the app down or odd: the site’s 404, never a broken page; signed in: Home', async () => {
  for (const invite of ['throw', { status: 500 }, { status: 200, body: { inviter: {} } }]) {
    const res = await worker.fetch(get(`/invite/${CODE}`), env({ invite }));
    assert.equal(res.status, 404, JSON.stringify(invite));
  }
  const res = await worker.fetch(get(`/invite/${CODE}`, { cookie: 'stoa_session=x' }), env());
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/');
});

test('invite-only off: /invite/<code> is the site’s 404 and the app is never asked', async () => {
  const e = env({ inviteOnly: 'off' });
  for (const cookie of [undefined, 'stoa_session=x']) {
    const res = await worker.fetch(get(`/invite/${CODE}`, cookie ? { cookie } : {}), e);
    assert.equal(res.status, 404, String(cookie));
  }
  assert.deepEqual(e.calls.filter((c) => c[0] === 'app'), []);
});

test('the templates are never served on their own address', async () => {
  for (const p of ['/_invite', '/_invite/gone', '/_welcome/00.txt', '/_welcome/n.txt']) {
    const res = await worker.fetch(get(p), env());
    assert.equal(res.status, 404, p);
  }
});

test('fillInvite: function replacers, a long or empty name kept safe', () => {
  assert.match(fillInvite('{{TITLE}}|{{INVITE}}|{{CODE}}', CODE, { inviter: { name: '$& $\'' } }), /^\$&amp; \$&#39; invited you, StoaReads\|/);
  assert.match(inviteBlock({}), /You’re invited to Stoa/);
  assert.equal(/invited you to Stoa/.exec(inviteBlock({ inviter: { name: 'x'.repeat(200) } }))?.index > 0, true);
  assert.doesNotMatch(inviteBlock({ inviter: { name: 'x'.repeat(200) } }), /x{61}/);
});

test('Google signs up with the invite and lands on Home', () => {
  const u = new URL(inviteGoogleHref(CODE), SITE);
  assert.equal(u.pathname, '/api/auth/google/start');
  assert.equal(u.searchParams.get('intent'), 'signup');
  assert.equal(u.searchParams.get('invite'), CODE);
  assert.equal(u.searchParams.get('to'), '/');
});

test('the flag: only "on" is on; a session or the signed-in hint is signed in', () => {
  assert.equal(inviteOnlySite({ INVITE_ONLY: ' On ' }), true);
  for (const v of [undefined, '', 'off', 'yes', 1]) assert.equal(inviteOnlySite({ INVITE_ONLY: v }), false, String(v));
  const r = (cookie) => new Request(SITE, { headers: cookie ? { cookie } : {} });
  assert.equal(signedOut(r()), true);
  assert.equal(signedOut(r('stoa_seen=1; stoa_state=out')), true);
  assert.equal(signedOut(r('stoa_session=abc')), false);
  assert.equal(signedOut(r('a=1; stoa_state=in')), false);
});

test('invite-only on: a signed-out / is the landing page, varying on Cookie; signed in, Home', async () => {
  const out = await worker.fetch(get('/'), env());
  assert.equal(out.status, 200);
  assert.match(await out.text(), /landing/);
  assert.match(out.headers.get('vary') || '', /Cookie/i);
  const member = await worker.fetch(get('/', { cookie: 'stoa_session=x' }), env());
  assert.doesNotMatch(await member.text(), /landing/);
});

test('invite-only off: / is Home and the sign-up page has no invite-only mark', async () => {
  const res = await worker.fetch(get('/'), env({ inviteOnly: 'off' }));
  assert.doesNotMatch(await res.text(), /landing/);
  const start = await worker.fetch(get('/start'), env({ inviteOnly: 'off' }));
  assert.doesNotMatch(await start.text(), /data-invite-only="1"/);
});

test('invite-only on: the light sign-up is marked, so it says an invite is needed', async () => {
  const res = await worker.fetch(get('/start'), env());
  const html = await res.text();
  assert.match(html, /<body data-invite-only="1">/);
  assert.match(html, /<div class="invite-only" data-invite-only hidden>/);
});

test('the landing page: what Stoa is, Sign up and Sign in, the two teasers, nothing personal', () => {
  const today = { id: 'a', title: 'The <Book>', by: 'A. Writer', path: '/book/a', cover: '123', proof: 'Picked by many' };
  const html = landingMain({ today, botm: { row: { ...today, title: 'Month' }, month: '2026-12' }, count: 9086 });
  assert.match(html, /<h1 id="wl-h1" class="wl-h1">/);
  assert.match(html, /href="\/login">Sign in</);
  // Sign up beside Sign in, at the top and at the end (owner, Dec 9): Sign up is the invite flow at /start.
  assert.equal((html.match(/<a class="wl-btn" href="\/start">Sign up<\/a>\s*<a class="wl-btn wl-btn-2" href="\/login">Sign in<\/a>/g) || []).length, 2);
  assert.doesNotMatch(html, /Log in|Login/);
  assert.match(html, /<a href="\/discover">look around first<\/a>/);
  assert.match(html, />Today’s book<\/h2>/);
  assert.match(html, /Stoa’s book of the month for December/);
  assert.match(html, /The &lt;Book&gt;/);
  assert.match(html, /9,086 books/);
  assert.doesNotMatch(landingMain({ today: null, botm: null, count: 0 }), /wl-teaser/);
  assert.equal(coverUrl('javascript:x'), null);
  const files = landingFiles({ homeRows: { rows: { a: today }, homes: [{ lead: 'a' }, { lead: 'a' }] }, image: { src: '/og.png', width: 1200, height: 630, alt: 'Stoa' } });
  assert.deepEqual(Object.keys(files).sort(), ['site/_welcome/00.txt', 'site/_welcome/01.txt', 'site/_welcome/n.txt']);
  assert.equal(files['site/_welcome/n.txt'], '2\n');
  assert.match(files['site/_welcome/00.txt'], /\/css\/landing\.css/);
});

test('invite-only build: no Create free account in the header or phone menu, Sign in kept; one switch with the Worker', async () => {
  const { inviteOnlyBuild } = await import('../scripts/invite-flag.mjs');
  const { setInviteOnly } = await import('../shared/discover/discover-parts.mjs');
  const { siteHeader } = await import('../shared/discover/site-header.mjs');
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.equal(inviteOnlyBuild(toml), inviteOnlySite({ INVITE_ONLY: /^INVITE_ONLY\s*=\s*"([^"]*)"/m.exec(toml)[1] }));
  assert.equal(inviteOnlyBuild('INVITE_ONLY = "on"'), true);
  assert.equal(inviteOnlyBuild('INVITE_ONLY = "off"'), false);
  assert.equal(inviteOnlyBuild(''), false);
  try {
    setInviteOnly(true);
    const html = siteHeader({ current: '' });
    assert.doesNotMatch(html, /Create free account/);
    assert.match(html, />Sign in</);
    // A member's invites are one tap away: the Account menu and the phone menu, signed in only (owner, Dec 9).
    assert.match(html, /<div class="dm am" id="am" hidden><a class="am-taste" href="\/taste">Your taste<\/a><a href="\/settings#invites">Invite friends<\/a><a href="\/settings#keys-h">Developer keys<\/a><a href="\/settings">Settings<\/a>/);
    assert.match(html, /<div class="pm-ft">[\s\S]*<a href="\/settings#invites" data-signed-in-only>Invite friends<\/a><a href="\/settings#keys-h" data-signed-in-only>Developer keys<\/a><a href="\/settings" data-signed-in-only>Settings<\/a>/);
  } finally {
    setInviteOnly(false);
  }
  assert.match(siteHeader({ current: '' }), /Create free account/);
  assert.doesNotMatch(siteHeader({ current: '' }), /Invite friends/);
  // Developer keys sits under Account whatever the invite switch, on the card's heading (no field focus on arrival).
  assert.match(siteHeader({ current: '' }), /<div class="dm am" id="am" hidden><a class="am-taste" href="\/taste">Your taste<\/a><a href="\/settings#keys-h">Developer keys<\/a><a href="\/settings">Settings<\/a>/);
  assert.ok(readFileSync(new URL('../app/public/dev-keys.js', import.meta.url), 'utf8').includes("h('h2', { id: 'keys-h' }, 'Developer keys')"));
});

test('invite-only build: the sign-up prompts become Sign in with one shared invite line (Juno, Dec 2)', async () => {
  const { INVITE_LINE, INVITE_NEW_HERE } = await import('../shared/discover/discover-parts.mjs');
  const { inviteOnlyBuild } = await import('../scripts/invite-flag.mjs');
  assert.equal(INVITE_LINE, 'Have an invite? Open the link you were sent to join.');
  assert.match(SIGN_IN, new RegExp(`<p class="auth-switch inline" data-invite-only hidden>${INVITE_NEW_HERE.replace(/[?.]/g, '\\$&')}</p>`));
  // The landing's note says invite-only; its Sign up is where the invite goes (Juno on #10).
  assert.ok(landingMain({ today: null, botm: null, count: 1 }).includes('<p class="wl-note">Stoa is invite-only for now. Or <a href="/discover">look around first</a>.</p>'));
  const shelf = read('me/shelf/index.html');
  if (inviteOnlyBuild()) {
    assert.ok(shelf.includes(`<p class="lib-line lib-have lib-invite">${INVITE_LINE}</p>`));
    assert.match(shelf, /<a class="lib-join" href="\/api\/session\/start\?to=%2Fme%2Fshelf" data-session-signin>Sign in<\/a>/);
    assert.doesNotMatch(shelf, /Create free account/);
  } else assert.match(shelf, /class="lib-join" href="\/start[^"]*">Create free account/);
});

test('invite-only /start: the tab title follows the card heading, never "Create free account" (R3-111)', () => {
  const client = readFileSync(new URL('../scripts/sign-in/client.mjs', import.meta.url), 'utf8');
  assert.match(client, /const created = !paired && inviteOnlyOf\(doc\) \? 'Stoa is invite-only' :/);
  assert.match(client, /doc\.title = m === 'create' \? `\$\{created\}, StoaReads`/);
});

test('Sign up on invite-only /start: a pasted invite link or code opens its invite page (owner, Dec 9)', async () => {
  const { inviteHref, INVITE_BAD } = await import('../scripts/sign-in/client.mjs');
  assert.equal(inviteHref('https://stoareads.com/invite/AbCdEf123456'), '/invite/AbCdEf123456');
  assert.equal(inviteHref('  stoareads.com/invite/AbCdEf123456/?x=1 '), '/invite/AbCdEf123456');
  assert.equal(inviteHref('AbCdEf123456'), '/invite/AbCdEf123456');
  assert.equal(inviteHref('https://stoareads.com/join/Club42'), '/join/Club42');
  for (const bad of ['', 'hello', 'AbCdEf12345', 'https://evil.example/invite/short', 'javascript:alert(1)', '/invite/AbCdEf123456/../x'])
    assert.equal(inviteHref(bad), null, bad);
  assert.match(INVITE_BAD, /12-character code/);
  // The field is in the invite-only panel, hidden until the page knows it is invite-only; Sign in stays under it.
  assert.match(SIGN_IN, /<div class="invite-only" data-invite-only hidden>[\s\S]*<form class="invite-go" method="post" action="\/si\/held\?new=1" novalidate hidden>[\s\S]*<label for="iv-code">Invite link or code<\/label>[\s\S]*Already a member\? <a href="\/sign-in" data-swap>Sign in<\/a>/);
  // The create form is still the one the sign-up wiring takes, never the invite field's form.
  assert.match(readFileSync(new URL('../scripts/sign-in/client.mjs', import.meta.url), 'utf8'), /const create = panes\.create\.querySelector\('form\.signin-password'\);/);
});
