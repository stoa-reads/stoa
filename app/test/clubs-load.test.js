// The Clubs menu never waits for ever (P0, Nov 13): the clubs read has a deadline, a failure isn't kept, a refused read
// still settles, and account reads carry no club id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACCOUNT_FAMILIES, CLUB_ROUTES } from '../src/club-guard.js';
import { oneSiteFamily } from '../src/one-site.js';

const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

// A tiny browser: fetch, location and timers are the test's.
async function load({ fetch, club = 'aaaaaaaaaa' } = {}) {
  const reloads = [];
  globalThis.location = { reload: () => reloads.push(1), pathname: '/clubs/' + club, hostname: 'stoareads.com' };
  globalThis.fetch = fetch;
  const ui = await import(`../public/ui.js?${Math.random()}`);
  return { ui, reloads };
}

test('a read past its deadline rejects with a timeout, and the request is aborted', async () => {
  let signal;
  const { ui } = await load({
    fetch: (path, opts) =>
      new Promise((_, reject) => {
        signal = opts.signal;
        opts.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      }),
  });
  const t0 = Date.now();
  await assert.rejects(ui.api('GET', '/api/me/clubs', undefined, { timeoutMs: 30 }), (e) => {
    assert.equal(e.code, 'timeout');
    assert.equal(e.status, 0);
    assert.equal(e.message, ui.TOO_SLOW);
    return true;
  });
  assert.ok(signal.aborted);
  assert.ok(Date.now() - t0 < 1000);
});

test('every GET has a 15 s deadline by default; a change has none; an answer in time is returned', async () => {
  const seen = [];
  const { ui } = await load({
    fetch: async (path, opts) => {
      seen.push([opts.method, Boolean(opts.signal)]);
      return new Response(JSON.stringify({ clubs: [{ clubId: 'x' }] }), { status: 200 });
    },
  });
  assert.equal(ui.READ_DEADLINE, 15000);
  assert.deepEqual(await ui.api('GET', '/api/books/search?q=x'), { clubs: [{ clubId: 'x' }] });
  await ui.api('POST', '/api/notes', {});
  assert.deepEqual(seen, [
    ['GET', true],
    ['POST', false],
  ]);
  const { ui: ui2 } = await load({ fetch: async () => new Response('{"ok":1}', { status: 200 }) });
  assert.deepEqual(await ui2.api('GET', '/api/me/clubs', undefined, { timeoutMs: 1000 }), { ok: 1 });
});

test('a refused read (409 club_mismatch) reloads and still rejects, never a promise that never settles', async () => {
  const { ui, reloads } = await load({
    fetch: async () => new Response(JSON.stringify({ error: 'x', code: 'club_mismatch' }), { status: 409 }),
  });
  await assert.rejects(ui.api('GET', '/api/club'), (e) => e.status === 409 && e.code === 'club_mismatch');
  assert.equal(reloads.length, 1);
  await assert.rejects(ui.api('POST', '/api/notes', {}), (e) => e.status === 409);
  assert.equal(reloads.length, 1, 'a change never reloads');
});

test('account reads carry no club id; their families are account families on the server', () => {
  const ui = pub('ui.js');
  const reads = [...ui.match(/ACCOUNT_READS = new Set\(\[([^\]]*)\]\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(reads, ['/api/me/clubs', '/api/me/reader']);
  for (const p of reads) {
    assert.ok(ACCOUNT_FAMILIES.has(oneSiteFamily(p)), p);
    assert.ok(!CLUB_ROUTES.has(p), p);
  }
  assert.match(ui, /!\(method === 'GET' && ACCOUNT_READS\.has\(path\)\)\)\s*headers\[CLUB_HEADER\]/);
});

test('the clubs read has a 3 s deadline and a failure is not kept for the page', () => {
  const clubs = pub('clubs.js');
  assert.match(clubs, /export const CLUBS_DEADLINE = 3000;/);
  assert.match(clubs, /api\('GET', '\/api\/me\/clubs', undefined, \{ timeoutMs: CLUBS_DEADLINE \}\)/);
  assert.match(clubs, /if \(cachedFor === id\) cachedFor = undefined;\s*throw e;/);
});

test('clubsOrFail asks again after a failure, and keeps an answer', async () => {
  let calls = 0;
  let fail = true;
  globalThis.location = { reload() {}, pathname: '/', hostname: 'stoareads.app' };
  globalThis.fetch = async () => {
    calls++;
    return fail
      ? new Response('{}', { status: 503 })
      : new Response(JSON.stringify({ clubs: [{ clubId: 'c' }] }), { status: 200 });
  };
  const { clubsOrFail } = await import(`../public/clubs.js?${Math.random()}`);
  const me = { id: 'm1' };
  await assert.rejects(clubsOrFail(me));
  fail = false;
  assert.deepEqual(await clubsOrFail(me), [{ clubId: 'c' }]);
  assert.deepEqual(await clubsOrFail(me), [{ clubId: 'c' }]);
  assert.equal(calls, 2);
});

test('a 401 from your clubs rejects as signed out, so the shared list says so with Sign in (P0, Nov 15)', async () => {
  globalThis.location = { reload() {}, pathname: '/', hostname: 'stoareads.app' };
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Please sign in' }), { status: 401 });
  const { clubsOrFail } = await import(`../public/clubs.js?${Math.random()}`);
  await assert.rejects(clubsOrFail({ id: 'm401' }), (e) => e.signedOut === true);
  globalThis.fetch = async () => new Response('{}', { status: 503 });
  const again = await import(`../public/clubs.js?${Math.random()}`);
  await assert.rejects(again.clubsOrFail({ id: 'm503' }), (e) => !e.signedOut);
});

test('the club sheet says when the clubs could not load, with Try again; the tab keeps its switch (Vera, P0)', () => {
  const clubs = pub('clubs.js');
  assert.match(clubs, /return clubsOrFail\(me\)\.then\(done\(fill\), done\(failed\)\);/);
  assert.match(clubs, /'Loading your clubs'/);
  assert.match(clubs, /setTimeout\(pending, 200\)/);
  assert.match(clubs, /if \(!inSheet\) return;/);
  assert.match(clubs, /'We couldn’t load your clubs\.'/);
  assert.match(clubs, /'Try again'/);
  assert.match(clubs, /h\('a', \{ href: BASE \? '\/clubs' : '\/club', 'data-link': true \}, 'Open your clubs'\)/);
  assert.match(clubs, /dispatchEvent\(new CustomEvent\(CLUBS_READ, \{ detail: clubs \}\)\)/);
  const mobile = pub('mobile.js');
  assert.match(mobile, /clubsOrFail\(me\)\.then\(/);
  assert.doesNotMatch(mobile, /yourClubs/);
});
