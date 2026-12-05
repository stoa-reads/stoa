// PROPOSAL-CLUBS-CONNECTED P1 #2 (SPEC-MY-SHELF-AND-CLUBS §3a, §3b, §3e) on stoareads.com: the club in your own Stoa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { clubHref, stripRow, bookAction, suggestedLine, fetchClubsReading, STRIP_MAX, TOAST_MS } from '../site/my-clubs.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const club = (o = {}) => ({ memberId: 'm1', clubId: 'c1', club: 'Elm Street Readers', reading: null, choosing: true, voteId: null, next: null, round: null, ...o });

test('a strip row: reading, choosing (with Vote when a vote is open), and your own pick', () => {
  const r = stripRow(club({ reading: { title: 'Deep Work', authors: ['Cal Newport'], cover: '/api/covers/pick/deep-work?s=S' }, choosing: false, next: { id: 'g1', startsAt: '2026-11-18T19:00:00Z' } }));
  assert.equal(r.line, 'Elm Street Readers is reading ');
  assert.equal(r.title, 'Deep Work');
  assert.equal(r.meta, 'Next: Nov 18.');
  assert.deepEqual(r.action, { label: 'Open club', kind: 'open' });
  assert.equal(stripRow(club()).line, 'Elm Street Readers is choosing its next book');
  assert.equal(stripRow(club()).meta, 'Nothing planned yet.');
  assert.deepEqual(stripRow(club({ voteId: 'v1' })).action, { label: 'Vote', kind: 'vote' });
  const own = stripRow(club({ round: { id: 'r1', theme: 'A book about cities', picked: false } }));
  assert.equal(own.line, 'Elm Street Readers: your own pick', 'leads with the club (Juno)');
  assert.equal(own.meta, 'A book about cities. Nothing planned yet.');
  assert.equal(stripRow(club({ round: { id: 'r1', theme: '', picked: false }, next: { id: 'g', startsAt: '2026-11-21T19:00:00Z' } })).meta, 'Next: Nov 21.');
  assert.deepEqual(own.action, { label: 'Pick your book', kind: 'pick' });
  assert.notEqual(stripRow(club({ round: { id: 'r1', theme: '', picked: true } })).action.kind, 'pick', 'once picked, the row is the club again');
  assert.equal(STRIP_MAX, 2);
  const js = read('site/my-clubs.js');
  assert.match(js, /el\(doc, 'h2', 'sh', 'Your clubs'\)/, 'a visible heading in the section style');
  assert.match(js, /main\.querySelector\('#dz-all'\)/, 'under the h1 and search, above Ways in');
  assert.match(js, /el\(doc, 'a', 'ycr-a', row\.action\.label\), \{ href: clubHref\(c, row\.action\.kind\) \}/, 'Open club and Vote are links');
  assert.equal(clubHref(club(), 'open'), '/clubs/c1');
  assert.equal(clubHref(club({ voteId: 'v1' }), 'vote'), '/clubs/c1/votes/v1', 'the canonical vote address, no switch needed');
  assert.ok(!js.includes('/api/me/switch') && !js.includes('postSwitch'));
});

test('the book page action: Suggest to {Club} or to a club, or Make this my pick for {club} in an open own-pick round', () => {
  assert.equal(bookAction([]), null, 'nobody outside a club sees it (no dead ends, no upsell)');
  assert.equal(bookAction([club()]).label, `Suggest to ${club().club}`);
  assert.equal(bookAction([club(), club({ memberId: 'm2', club: 'Night Owls' })]).label, 'Suggest to a club');
  const two = bookAction([club(), club({ memberId: 'm2', club: 'Night Owls' })]);
  assert.equal(two.kind, 'suggest');
  assert.equal(two.clubs.length, 2, 'two or more open a short list');
  const pick = bookAction([club(), club({ memberId: 'm2', club: 'Night Owls', round: { id: 'r', theme: '', picked: false } })]);
  assert.equal(pick.label, 'Make this my pick for Night Owls');
  assert.equal(pick.clubs.length, 1);
});

test('one club that already has the book: the button says On {Club}’s shelf, disabled, before and after a 409 (Vera, #712 live)', () => {
  const js = read('site/my-clubs.js');
  assert.match(js, /if \(act\.clubs\.length === 1\) \{\s*\/\/[^\n]*\n\s*if \(act\.kind === 'suggest'\)\s*where\(\)\s*\.then\(\(ids\) => ids\.includes\(act\.clubs\[0\]\.memberId\) && held\(\)\)/);
  assert.match(js, /act\.clubs\.length === 1 \? `On \$\{possessive\(act\.clubs\[0\]\.club\)\} shelf` : 'On your clubs’ shelves'/);
  assert.match(js, /say\(suggestedLine\(r\.body, 409\)\);\s*if \(act\.clubs\.length === 1\) held\(\);/);
});

test('the toasts say Suggested, never Pitched, and name the club on a 409', () => {
  assert.equal(suggestedLine({ club: 'Elm Street Readers', verb: 'suggested' }, 201), 'Suggested to Elm Street Readers.');
  assert.equal(suggestedLine({ club: 'Elm Street Readers' }, 409), 'Already on Elm Street Readers’ shelf.');
  assert.equal(suggestedLine({ club: 'Night Owl Club' }, 409), 'Already on Night Owl Club’s shelf.');
  const js = read('site/my-clubs.js');
  assert.ok(!/Pitch|Nominat/.test(js.replace(/^\/\/.*$/gm, '')), 'item 5: Suggest is the members’ verb');
  assert.match(js, /Added to your Next up\./);
  assert.match(js, /Taken off your Next up\./);
  assert.match(js, /setAttribute\('role', 'status'\)/);
  assert.equal(TOAST_MS, 6000);
});

test('it reads only /api/me/clubs-reading, and a failure draws nothing', async () => {
  let asked;
  const ok = await fetchClubsReading(async (u) => ((asked = u), { ok: true, status: 200, json: async () => ({ clubs: [club()] }) }));
  assert.equal(asked, '/api/me/clubs-reading');
  assert.equal(ok.length, 1);
  await assert.rejects(fetchClubsReading(async () => ({ ok: false, status: 401, json: async () => ({}) })));
  const site = read('site/site.js');
  assert.match(site, /if \(signedIn\(\) && document\.querySelector\('main\[data-discover\], main\.dh-home, \.bk-acts'\)\)\n  import\('\.\/my-clubs\.js'\)/);
});

test('R3-42: a book page keeps the club line’s room for a member whose last answer had one, and a first visit never moves the page', async () => {
  const { initMyClubs } = await import('../site/my-clubs.js');
  // F7 (UX audit Nov 28): the page itself draws only "Make this my pick"; Suggest lives in the status sheet.
  const pickClub = club({ round: { picked: false } });
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const attrs = new Set(['data-club-due']);
  const doc = { documentElement: { removeAttribute: (a) => attrs.delete(a) }, querySelector: () => null };
  const answer = (clubs) => async () => ({ ok: true, status: 200, json: async () => ({ clubs }) });
  // No book page and no Discover: nothing read, nothing remembered.
  await initMyClubs(doc, { fetcher: answer([pickClub]) });
  assert.equal(store.size, 0);
  const page = { ...doc, querySelector: (s) => (s === '.bk-acts' ? {} : null) };
  await initMyClubs(page, { fetcher: answer([pickClub]) }).catch(() => {});
  assert.equal(store.get('stoa.club-act'), '1');
  await initMyClubs(page, { fetcher: answer([]) });
  assert.equal(store.get('stoa.club-act'), '0');
  assert.equal(attrs.has('data-club-due'), false);
  delete globalThis.localStorage;
  // A first visit (not held): on screen the line waits for the next visit; below the fold, or held, it is drawn now.
  const visit = (top, held) => {
    let drawn = 0;
    const d = {
      defaultView: { innerHeight: 800 },
      documentElement: { hasAttribute: (a) => held && a === 'data-club-due', removeAttribute() {} },
      querySelectorAll: () => [],
      querySelector: (q) => (q === '.bk-acts' ? (drawn++, { getBoundingClientRect: () => ({ top, bottom: top + 48 }) }) : null),
    };
    return initMyClubs(d, { fetcher: answer([pickClub]) }).then(() => drawn > 1);
  };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  assert.equal(await visit(400, false), false);
  assert.equal(await visit(900, false), true);
  assert.equal(await visit(-200, false), true);
  assert.equal(await visit(400, true), true);
  delete globalThis.localStorage;
  // VB-46: once drawn, the line's own height at this width is kept with the flag, never a club or a book.
  assert.match(read('site/my-clubs.js'), /localStorage\.setItem\('stoa\.club-act', `1\|\$\{h\}\|\$\{w\}`\)/);
  // Signed out, the flag goes with stoa.fy and stoa.ycr, so a shared browser's next reader starts with no held room.
  assert.match(read('site/site.js'), /localStorage\.removeItem\('stoa\.ycr'\);[^\n]*\n\s*localStorage\.removeItem\('stoa\.club-act'\);/);
  // Before paint, only signed in and only for a member whose last answer had a book action; the room is the line's own: its top margin, one tap row, then the note's 8px.
  const ss = read('site/session-state.js');
  const signed = ss.slice(ss.indexOf("if (has('stoa_state', 'in'))"), ss.indexOf("else if (has('stoa_seen'"));
  assert.match(signed, /const \[act, h, w\] = \(localStorage\.getItem\('stoa\.club-act'\) \|\| ''\)\.split\('\|'\);\n\s*if \(act === '1'\) \{\n\s*document\.documentElement\.setAttribute\('data-club-due', ''\);/);
  assert.match(signed, /if \(\+h > 0 && \+h < 400 && \+w === window\.innerWidth\) document\.documentElement\.style\.setProperty\('--mc-h', `\$\{\+h\}px`\);/);
  const css = read('site/css/gallery.css');
  assert.match(css, /\.bk \.bk-acts \+ \.note,\n\.bk \.mc \+ \.note \{\n  margin-top: 8px;/);
  assert.match(css, /:root\[data-signed-in\]\[data-club-due\] \.bk \.bk-acts \+ \.note \{\n  margin-top: calc\(var\(--s2\) \+ var\(--mc-h, var\(--tap\)\) \+ 8px\);/);
  assert.match(css, /\.mc \{\n  margin-top: var\(--s2\);/);
});
