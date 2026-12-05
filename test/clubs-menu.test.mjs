// "Your clubs" from the header (SPEC-CLUBS-MENU): the rows read like the app's club switcher, the ways on follow the
// clubs, the clubs are asked for only on intent, and switching is a POST.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextLabel, clubOrder, WAYS_ON, fetchClubs, postSwitch } from '../shared/discover/clubs-menu.js';

test('the next date in the club’s own time zone, or nothing planned, as the app says it', () => {
  // 23:00 UTC on Nov 18 is still Nov 18 in New York and already Nov 19 in Tokyo.
  assert.equal(nextLabel({ next: '2026-11-18T23:00:00.000Z', timezone: 'America/New_York' }), 'Next: Nov 18');
  assert.equal(nextLabel({ next: '2026-11-18T23:00:00.000Z', timezone: 'Asia/Tokyo' }), 'Next: Nov 19');
  assert.equal(nextLabel({ next: null }), 'Nothing planned yet');
  assert.equal(nextLabel({}), '');
  assert.equal(nextLabel({ next: '2026-11-18T23:00:00.000Z', timezone: 'Not/AZone' }).startsWith('Next: Nov'), true);
});

test('the club you’re in first, then the others by name; rows without a name or member are left out', () => {
  const rows = clubOrder([
    { memberId: 'b', club: 'zeno’s porch' },
    { memberId: 'a', club: 'Books & Bourbon', current: true },
    { memberId: 'c', club: 'Athens readers' },
    { club: 'no member' },
    null,
  ]);
  assert.deepEqual(rows.map((r) => r.club), ['Books & Bourbon', 'Athens readers', 'zeno’s porch']);
  assert.deepEqual(clubOrder(undefined), []);
});

test('the ways on, in the app sheet’s order', () => {
  assert.deepEqual(WAYS_ON.map((w) => [w.label, w.href]), [
    ['Start a club', '/clubs/new'],
    ['Explore clubs', '/explore'],
    ['Join with an invite link', '/clubs/join'],
  ]);
});

test('clubs are a same-origin GET; switching is a POST with the member id, and a refusal keeps the server’s words', async () => {
  const calls = [];
  const ok = (body) => async (url, init = {}) => (calls.push([url, init]), { ok: true, json: async () => body });
  assert.deepEqual(await fetchClubs(ok({ clubs: [{ memberId: 'm1', club: 'A' }] })), [{ memberId: 'm1', club: 'A' }]);
  assert.equal(calls[0][0], '/api/me/clubs');
  assert.equal(calls[0][1].credentials, 'same-origin');
  assert.equal(calls[0][1].headers, undefined, 'no club header on the account’s clubs');
  assert.deepEqual(await fetchClubs(ok({})), []);
  await assert.rejects(fetchClubs(async () => ({ ok: false })));
  await postSwitch({ memberId: 'm2' }, ok({ ok: true }));
  const [url, init] = calls.at(-1);
  assert.equal(url, '/api/me/switch');
  assert.equal(init.method, 'POST');
  assert.equal(init.body, '{"memberId":"m2"}');
  await assert.rejects(postSwitch({ memberId: 'x' }, async () => ({ ok: false, json: async () => ({ error: 'That club isn’t one of yours' }) })), /That club isn’t one of yours/);
  await assert.rejects(postSwitch({ memberId: 'x' }, async () => ({ ok: false, json: async () => { throw new Error(); } })), /We couldn’t open that club/);
});

test('the header draws Clubs as a link plus a chevron, signed in and in the mode, and site.js asks only on intent', () => {
  const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  const header = html.match(/<header[\s\S]*?<\/header>/)?.[0] || '';
  if (header.includes('class="hd-dm hd-cm"')) {
    assert.match(header, /<span class="hd-dm hd-cm" data-signed-in-only><a href="\/clubs">Clubs<\/a><button class="hd-dm-b" type="button" aria-expanded="false" aria-controls="cm" aria-label="Your clubs" data-one-only>/);
    assert.match(header, /<div class="pm-cl" data-signed-in-only><a class="pm-a" href="\/clubs">Clubs<\/a><button class="pm-cb" type="button" aria-expanded="false" aria-controls="pmc" aria-label="Your clubs" data-one-only><\/button><\/div><div class="pm-cm cm" id="pmc" hidden><\/div>/);
  }
  // The header's behaviour is shared (shared/discover/site-header.js, SPEC-ONE-HEADER §1); site.js passes its calls.
  const js = readFileSync(new URL('../shared/discover/site-header.js', import.meta.url), 'utf8');
  // Discover's own button, not the first chevron in the header (Clubs' comes first).
  assert.match(js, /\[\$\('\.hd-dm-b\[aria-controls="dm"\]'\), \$\('#dm'\)\]/);
  assert.match(js, /const mine = \(clubs \|\|= Promise\.resolve\(\)\.then\(loadClubs\)\);/);
  assert.match(js, /clubsWarm\(\);/);
  assert.match(readFileSync(new URL('../site/site.js', import.meta.url), 'utf8'), /loadClubs: \(\) => loadMyClubs\(\)/);
  const mod = readFileSync(new URL('../shared/discover/clubs-menu.js', import.meta.url), 'utf8');
  assert.match(mod, /for \(const t of \['pointerenter', 'focus'\]\) button\.addEventListener\(t, warm, \{ once: true \}\);/);
  assert.doesNotMatch(mod, /innerHTML/);
  const css = readFileSync(new URL('../shared/discover/menu.css', import.meta.url), 'utf8');
  assert.match(css, /\.dm\.cm\{width:320px;max-width:calc\(100vw - 32px\)/);
});

test('your clubs never wait for good: the GET gives up past its deadline, and tries once more on a network error', async () => {
  // A fetch that never answers until it is aborted (a "Loading your clubs" that never ended).
  const hang = async (url, init) =>
    new Promise((_, no) => init.signal.addEventListener('abort', () => no(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  const t0 = Date.now();
  await assert.rejects(fetchClubs(hang, { deadline: 50 }), /aborted/);
  assert.ok(Date.now() - t0 < 1000);
  // Slow but inside the deadline still lands.
  const slow = async () => new Promise((ok) => setTimeout(() => ok({ ok: true, json: async () => ({ clubs: [] }) }), 30));
  assert.deepEqual(await fetchClubs(slow, { deadline: 500 }), []);
  // A dropped connection is asked again once; a refusal is not.
  let n = 0;
  const flaky = async () => (++n === 1 ? Promise.reject(new TypeError('Failed to fetch')) : { ok: true, json: async () => ({ clubs: [{ memberId: 'm', club: 'A' }] }) });
  assert.deepEqual(await fetchClubs(flaky), [{ memberId: 'm', club: 'A' }]);
  assert.equal(n, 2);
  let m = 0;
  await assert.rejects(fetchClubs(async () => (++m, { ok: false })));
  assert.equal(m, 1);
  let k = 0;
  await assert.rejects(fetchClubs(async () => (++k, Promise.reject(new TypeError('down')))), /down/);
  assert.equal(k, 2);
});

test('the list stops waiting past its deadline, offers Try again and your clubs, and asks afresh', () => {
  const mod = readFileSync(new URL('../shared/discover/clubs-menu.js', import.meta.url), 'utf8');
  assert.match(mod, /export const CLUBS_DEADLINE = 3000;/);
  assert.match(mod, /if \(state\.failed\) onRetry\(\);\n    else warm\(\);/);
  assert.match(mod, /Promise\.race\(\[Promise\.resolve\(fresh\)\.then\(load\), late\]\)/);
  assert.match(mod, /if \(asked === mine\) asked = null;/);
  assert.match(mod, /'Try again'/);
  assert.match(mod, /'Open your clubs'\), \{ href: here \}/);
  const js = readFileSync(new URL('../shared/discover/site-header.js', import.meta.url), 'utf8');
  assert.match(js, /if \(clubs === mine\) clubs = null;/);
});

test('a 401 from your clubs is a sign-in that ended: no retry, the list says signed out with Sign in, and the page signs out (P0, Nov 15)', async () => {
  let n = 0;
  const gone = async () => (++n, { ok: false, status: 401, json: async () => ({ error: 'Please sign in' }) });
  await assert.rejects(fetchClubs(gone), (e) => e.signedOut === true);
  assert.equal(n, 1, 'asked once');
  await assert.rejects(fetchClubs(async () => ({ ok: false, status: 500 })), (e) => !e.signedOut);
  const mod = readFileSync(new URL('../shared/discover/clubs-menu.js', import.meta.url), 'utf8');
  assert.match(mod, /state = e\?\.signedOut \? \{ signedOut: true \} : \{ failed: true \};/);
  assert.match(mod, /'You’re signed out\.'/);
  assert.match(mod, /el\('a', 'cm-way', 'Sign in'\), \{ href: signIn \}/);
  // Open, the list keeps its signed-out line until it closes; closed, the page signs out at once (Juno on #600).
  assert.match(mod, /if \(open\(\)\) signOutOnClose = true;\n\s+else signOut\(\);/);
  assert.match(mod, /if \(signOutOnClose\) signOut\(\);/);
  const site = readFileSync(new URL('../site/site.js', import.meta.url), 'utf8');
  assert.match(site, /onSignedOut: \(\) => signOutHere\(\)/);
  assert.match(site, /signIn: \(\) => signInHref\(here\(\)\)/);
  assert.match(site, /\.catch\(\(e\) => e\?\.signedOut && signOutHere\(\)\)/);
});

test('C2 (Juno audit): a row shows the club’s photo or logo from this site only, else its initial', () => {
  const mod = readFileSync(new URL('../shared/discover/clubs-menu.js', import.meta.url), 'utf8');
  assert.match(mod, /c\.image\.startsWith\('\/'\) && !\/\^\\\/\[\\\/\\\\\]\/\.test\(c\.image\)/);
  assert.match(mod, /className: 'cm-i cm-img'/);
});
