// Lever 1 (sprint-6/speed-app/LCP-BREAKDOWN.md): a member's first club page on stoareads.com starts the club's reads
// with the shell, each with the club header api() sends, instead of after app.js has loaded and routed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clubReadsAhead, withShare } from '../src/share.js';

const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const shell = pub('index.html');
const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
const env = { SITE_URL: 'https://stoareads.com' };
const tag = (html) => {
  const t = html.match(/<script src="[^"]*\/early\.js" async[^>]*>/)[0];
  const at = (k) => t.match(new RegExp(` ${k}="([^"]*)"`))?.[1].replaceAll('&amp;', '&') ?? null;
  return { ask: at('data-ask')?.split(' '), club: at('data-club'), clubAsk: at('data-ask-club')?.split(' ') ?? null };
};

test('club home and a gathering list the reads their pages make; other pages none', () => {
  assert.deepEqual(clubReadsAhead('/clubs/Abc123'), [
    '/api/club',
    '/api/books',
    '/api/gatherings',
    '/api/votes',
    '/api/posts?on=club',
    '/api/club/round',
  ]);
  assert.deepEqual(clubReadsAhead('/clubs/Abc123/gatherings/G1'), [
    '/api/club',
    '/api/gatherings/G1',
    '/api/posts?on=gathering%3AG1',
    '/api/notes?on=gathering%3AG1',
    '/api/books',
    '/api/club/round?gathering=G1',
  ]);
  for (const p of ['/clubs', '/clubs/Abc123/shelf', '/clubs/Abc123/gatherings', '/club', '/settings', null, '/clubs/a/b/c'])
    assert.deepEqual(clubReadsAhead(p), [], String(p));
  // The pages ask for the same paths (app.js porch, gatherings.js gatheringPage, talk.js, wall.js, rounds.js).
  const app = pub('app.js');
  for (const r of ["api('GET', '/api/books')", "api('GET', '/api/gatherings')", "api('GET', '/api/votes')"])
    assert.ok(app.includes(r), r);
  const g = pub('gatherings.js');
  assert.match(g, /const on = encodeURIComponent\(`gathering:\$\{id\}`\);/);
  assert.match(g, /readSoon\(`\/api\/posts\?on=\$\{on\}`\);/);
  assert.match(g, /readSoon\(`\/api\/notes\?on=\$\{on\}`\);/);
  assert.match(g, /readSoon\(`\/api\/club\/round\?gathering=\$\{encodeURIComponent\(id\)\}`\)/);
  assert.match(g, /api\('GET', `\/api\/gatherings\/\$\{encodeURIComponent\(id\)\}`\)/);
});

test('the shell asks for them only for a member whose open club is the one the address names', () => {
  const at = (opts) => tag(withShare(shell, card, env, { signedIn: true, clubMember: true, ...opts }));
  const home = at({ path: '/clubs/Abc123', openClub: 'Abc123' });
  assert.equal(home.club, 'Abc123');
  assert.deepEqual(home.clubAsk, clubReadsAhead('/clubs/Abc123'));
  // /api/me/clubs is an account read (ui.js ACCOUNT_READS): no club header, so it goes in the plain list.
  assert.deepEqual(home.ask, ['/api/config', '/api/brand?lite=1', '/api/brand?scope=club&lite=1', '/api/me', '/api/me/clubs']);
  const g = at({ path: '/clubs/Abc123/gatherings/G1', openClub: 'Abc123' });
  assert.deepEqual(g.clubAsk, clubReadsAhead('/clubs/Abc123/gatherings/G1'));
  const none = {
    club: null,
    clubAsk: null,
    ask: ['/api/config', '/api/brand?lite=1', '/api/brand?scope=club&lite=1', '/api/me'],
  };
  // Another club in the address (the app switches first), a prefix of it, no open club, a page with no list.
  assert.deepEqual(at({ path: '/clubs/Other9', openClub: 'Abc123' }), none);
  assert.deepEqual(at({ path: '/clubs/Abc1234', openClub: 'Abc123' }), none);
  assert.deepEqual(at({ path: '/clubs/Abc123', openClub: null }), none);
  assert.deepEqual(at({ path: '/clubs/Abc123/shelf', openClub: 'Abc123' }), none);
  // An id that isn't one never reaches the page.
  assert.deepEqual(at({ path: '/clubs/Abc123', openClub: 'Abc123"><script>' }), none);
  // Signed out: nothing club-side at all.
  const out = tag(withShare(shell, card, env, { signedIn: false, path: '/clubs/Abc123', openClub: 'Abc123' }));
  assert.equal(out.club, null);
  assert.equal(out.clubAsk, null);
});

test('early.js sends each club read with the club header and keeps it under it; api() takes it only with that header', async () => {
  const src = pub('early.js');
  const asked = [];
  const w = {};
  new Function('document', 'window', 'fetch', src)(
    {
      currentScript: {
        dataset: {
          ask: '/api/me /api/me/clubs',
          club: 'Abc123',
          askClub: '/api/club /api/posts?on=gathering%3AG1 https://evil.example/x',
        },
      },
    },
    w,
    (u, init) => (asked.push([u, init.headers?.['x-stoa-club'] ?? null]), Promise.resolve({ ok: true, u })),
  );
  assert.deepEqual(asked, [
    ['/api/me', null],
    ['/api/me/clubs', null],
    ['/api/club', 'Abc123'],
    ['/api/posts?on=gathering%3AG1', 'Abc123'],
  ]);
  const { early } = await import('../public/ui.js');
  assert.equal(early('/api/club', w), null, 'no header, no club answer');
  assert.equal(early('Other9 /api/club', w), null, 'another club, no answer');
  assert.equal((await early('Abc123 /api/club', w)).u, '/api/club');
  assert.equal(early('Abc123 /api/club', w), null, 'taken once');
  // A club id that isn't one asks for nothing club-side.
  const bad = [];
  new Function('document', 'window', 'fetch', src)(
    { currentScript: { dataset: { ask: '', club: 'a b', askClub: '/api/club' } } },
    {},
    (u) => (bad.push(u), Promise.resolve({})),
  );
  assert.deepEqual(bad, []);
  // The header name is the one api() sends.
  assert.match(pub('ui.js'), /export const CLUB_HEADER = 'x-stoa-club';/);
});

test('only stoareads.com one site passes the open club: the session open club, from sessionClubHold', () => {
  const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.equal(worker.split('openClub:').length, 2, 'one call site');
  assert.match(worker, /openClub: hold\?\.club \?\? null,/);
  const auth = readFileSync(new URL('../src/auth.js', import.meta.url), 'utf8');
  assert.match(
    auth,
    /return \{\s*name: String\(s\.name \|\| ''\),\s*logo: s\.logo === 1 \|\| s\.logo === true,\s*club: s\.club_id,\s*labels: roomLabels\(s\.labels\),?(?:\s*\.\.\.body,?)?\s*\};/,
  );
});

test('VA5: the new-gathering form reads nothing ahead about a gathering called "new"', () => {
  assert.deepEqual(clubReadsAhead('/clubs/72LyeSvDPs/gatherings/new'), []);
  assert.ok(clubReadsAhead('/clubs/72LyeSvDPs/gatherings/hSjbXMYvUJ').includes('/api/gatherings/hSjbXMYvUJ'));
});
