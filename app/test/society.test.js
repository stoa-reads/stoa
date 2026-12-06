// The Stoa Society (SPEC-SOCIETY.md §2): members only, the same edition for everyone, title and authors from the
// catalog, and the sign-up from stoareads.com/society lands on /society.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';
import { parseSociety, build } from '../scripts/society.js';
import { handleSociety, societyAnswer, societyPick } from '../src/society.js';
import { DISCOVER_PICKS } from '../src/picks.js';
import { cardTitles, leadAndRows } from '../public/society-lead.js';
import { CATALOG_ROWS } from '../src/catalog-data.js';

const hand = DISCOVER_PICKS[0];
const work = CATALOG_ROWS.find(([id]) => !DISCOVER_PICKS.some((b) => b.id === id));
const pick = (id, extra = {}) => ({
  id,
  title: `Feed title ${id}`,
  by: 'Feed Author',
  year: 1999,
  why: `Why ${id}.`,
  cover: 'https://covers.openlibrary.org/b/id/123-M.jpg?default=false',
  path: `https://stoareads.com/book/${id}`,
  trust: 'Won the Pulitzer Prize for History, 2002',
  ...extra,
});
const edition = (n, week, ids) => ({ n, week, picks: ids.map((id) => pick(id)) });
const EDITIONS = [
  edition(1, '2026-11-09', [hand.id, work[0], 'not-in-the-catalog']),
  edition(2, '2026-11-16', [work[0], hand.id, 'x-one', 'x-two']),
];

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

test('src/society-data.js is up to date with data/SOCIETY.json', () => {
  execFileSync(process.execPath, ['scripts/society.js', '--check'], { cwd: new URL('..', import.meta.url) });
});

test('the vendored feed is checked: covers from the allowed hosts, cited trust, 3 to 5 picks, oldest first', () => {
  const ok = { v: 1, editions: EDITIONS };
  assert.equal(parseSociety(JSON.stringify(ok)).editions.length, 2);
  const bad = (change) => {
    const data = structuredClone(ok);
    change(data);
    return () => parseSociety(JSON.stringify(data));
  };
  assert.throws(
    bad((d) => (d.editions[0].picks[0].cover = 'https://example.com/c.jpg')),
    /verified cover/,
  );
  assert.throws(
    bad((d) => (d.editions[0].picks[0].trust = '')),
    /cited trust/,
  );
  assert.throws(
    bad((d) => d.editions[0].picks.pop()),
    /3 to 5/,
  );
  assert.throws(
    bad((d) => d.editions.reverse()),
    /oldest first/,
  );
  assert.throws(
    bad((d) => (d.editions[0].picks[0].path = 'https://evil.test/x')),
    /stoareads.com/,
  );
  assert.throws(
    bad((d) => (d.editions[1].week = '2026-11-09')),
    /week must come after/,
  );
  assert.throws(
    bad((d) => (d.editions[0].week = 'soon')),
    /date/,
  );
  assert.match(build(ok), /export const SOCIETY_EDITIONS = \[/);
});

test('a pick takes its title, authors and year from the catalog; one it does not know is shown without Save', () => {
  const p = societyPick(pick(hand.id));
  assert.equal(p.title, hand.title);
  assert.deepEqual(p.authors, hand.authors);
  assert.equal(p.shelf, hand.shelf);
  assert.equal(p.canSave, true);
  assert.equal(p.catalog, undefined);
  const w = societyPick(pick(work[0]));
  assert.equal(w.title, work[1]);
  assert.equal(w.catalog, true);
  const unknown = societyPick(pick('not-in-the-catalog'));
  assert.equal(unknown.canSave, false);
  assert.deepEqual(unknown.authors, []);
  assert.equal(unknown.trust, 'Won the Pulitzer Prize for History, 2002');
  assert.equal(unknown.coverUrl, 'https://covers.openlibrary.org/b/id/123-M.jpg?default=false');
});

test("the current edition is this week's, past editions newest first; one edition by number", () => {
  const day = '2026-11-20';
  const now = societyAnswer(null, EDITIONS, day);
  assert.equal(now.edition.n, 2);
  assert.deepEqual(now.past, [{ n: 1, week: '2026-11-09' }]);
  const one = societyAnswer(1, EDITIONS, day);
  assert.equal(one.edition.n, 1);
  assert.deepEqual(one.past, [{ n: 2, week: '2026-11-16' }]);
  assert.equal(societyAnswer(9, EDITIONS, day), null);
  assert.deepEqual(societyAnswer(null, [], day), { edition: null, past: [] });
});

test('editions run weeks ahead: later weeks are not current, not listed as past, and 404 by number', () => {
  // Before the first week: edition 1 alone, as the one coming up.
  assert.equal(societyAnswer(null, EDITIONS, '2026-11-08').edition.n, 1);
  assert.deepEqual(societyAnswer(null, EDITIONS, '2026-11-08').past, []);
  // A Sunday is still the week that started on Monday; next week's edition isn't out yet.
  const sunday = societyAnswer(null, EDITIONS, '2026-11-15');
  assert.equal(sunday.edition.n, 1);
  assert.deepEqual(sunday.past, []);
  assert.equal(societyAnswer(2, EDITIONS, '2026-11-15'), null);
  assert.equal(societyAnswer(null, EDITIONS, '2026-11-16').edition.n, 2);
});

test('members only, private and never cached; 404 for an edition that does not exist', async () => {
  const { db, person } = setup();
  const { org } = await newClub(person);
  const call = (path, { cookie = org.cookie(), method = 'GET' } = {}) =>
    handleSociety(new Request(`https://stoa.test${path}`, { method, headers: cookie ? { cookie } : {} }), db, {
      json,
      now: () => 1_800_000_000_000,
      editions: EDITIONS,
    });
  await assert.rejects(call('/api/society', { cookie: '' }), (e) => e.status === 401);
  const res = await call('/api/society');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.equal(res.headers.get('vary'), 'Cookie');
  assert.equal((await res.json()).edition.n, 2);
  assert.equal((await (await call('/api/society/edition/1')).json()).edition.n, 1);
  await assert.rejects(call('/api/society/edition/7'), (e) => e.status === 404);
  // Edition 2 starts 16 November: on the 10th it is neither current nor served.
  const early = (path) =>
    handleSociety(new Request(`https://stoa.test${path}`, { headers: { cookie: org.cookie() } }), db, {
      json,
      now: () => Date.parse('2026-11-10T12:00:00Z'),
      editions: EDITIONS,
    });
  assert.equal((await (await early('/api/society')).json()).edition.n, 1);
  await assert.rejects(early('/api/society/edition/2'), (e) => e.status === 404);
  await assert.rejects(call('/api/society', { method: 'POST' }), (e) => e.status === 405);
  assert.equal(await call('/api/society-not'), null);
  // Through the Worker's API too, with the vendored data.
  assert.equal((await person()('GET', '/api/society')).status, 401);
  const live = (await org('GET', '/api/society')).body;
  assert.ok(live.edition);
  assert.ok(live.edition.picks.every((p) => p.trust && p.coverUrl));
});

test('Join the Stoa Society on stoareads.com: the sign-up and Google both land on /society', async () => {
  const { person } = setup({ env: { APP_URL: 'https://stoareads.app', SITE_URL: 'https://stoareads.com' } });
  const res = await person()('POST', '/api/accounts', { name: 'Ada', email: 'ada@example.com', society: true });
  assert.equal(res.status, 201);
  assert.match(res.body.signInUrl, /^https:\/\/stoareads\.app\/login\?to=%2Fsociety#/);
  const oauth = readFileSync(new URL('../src/oauth.js', import.meta.url), 'utf8');
  assert.match(oauth, /url\.searchParams\.get\('next'\) === 'society'\) state\.next = 'society'/);
  assert.equal((oauth.match(/state\.next === 'society'\s*\?\s*'\/society'/g) || []).length, 2);
});

test('the Society is parked: no nav, Home card or Discover link, but its routes still draw', () => {
  const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  const app = read('app.js');
  assert.doesNotMatch(app, /link\('\/society'/);
  assert.match(app, /if \(hosted\(\) && path === '\/society'\) return \(await societyMod\(\)\)\.societyPage\(me, pages\);/);
  assert.doesNotMatch(read('lobby.js'), /societyCard/);
  // Linked from nowhere: Discover's doors leave out its line (the line itself stays for when it comes back).
  assert.doesNotMatch(read('discover.js'), /society: true/);
  assert.match(
    read('discover-shell.js'),
    /<a href="\/society">The Stoa Society<\/a>: a short edition every week, with the evidence\./,
  );
  assert.match(app, /const societyMod = withPanel\(\(\) => import\('\.\/society\.js'\)\);/); // loaded when first opened
  assert.match(read('sw.js'), /'\/society\.js',/);
  const page = read('society.js').replace(/^\s*\/\/.*$/gm, ''); // the words on screen, not the comments
  assert.match(page, /Save a few books and picks for you appear here\./);
  for (const no of ['exclusive', 'streak', 'badge', 'members only', 'club'])
    assert.ok(!new RegExp(`'[^']*\\b${no}\\b[^']*'`, 'i').test(page), no);
  // The repos are private (Juno): nothing says open source.
  assert.ok(!/open source/i.test(read('index.html')));
  assert.ok(!/open source/i.test(read('help.js')));
});

test('the lead is the first pick with a why line; with none, every pick is a row', () => {
  const a = { id: 'a', why: '' };
  const b = { id: 'b', why: 'Why b.' };
  const c = { id: 'c', why: 'Why c.' };
  assert.deepEqual(leadAndRows([a, b, c]), { lead: b, rows: [a, c] });
  assert.deepEqual(leadAndRows([a, { id: 'd', why: '' }]), { lead: null, rows: [a, { id: 'd', why: '' }] });
  assert.match(readFileSync(new URL('../public/society.js', import.meta.url), 'utf8'), /'Until then, a few picks for you\.'/);
});

test('the Home card names the lead first, then the next pick and the count', () => {
  const p = (title, why = '') => ({ title, why });
  assert.equal(
    cardTitles([p('Bloodlands'), p('A Guide to the Good Life', 'Why.'), p('C'), p('D'), p('E')]),
    'A Guide to the Good Life, Bloodlands and 3 more',
  );
  assert.equal(cardTitles([p('A'), p('B')]), 'A and B');
});

test('the vendored editions run ahead: each goes live on its own Monday, and later weeks 404 until then', async () => {
  const { SOCIETY_EDITIONS } = await import('../src/society-data.js');
  if (SOCIETY_EDITIONS.length < 2) return;
  const [first, second] = SOCIETY_EDITIONS;
  const dayBefore = new Date(Date.parse(`${second.week}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
  assert.equal(societyAnswer(null, SOCIETY_EDITIONS, dayBefore).edition.n, first.n);
  assert.equal(societyAnswer(second.n, SOCIETY_EDITIONS, dayBefore), null);
  assert.deepEqual(societyAnswer(null, SOCIETY_EDITIONS, dayBefore).past, []);
  assert.equal(societyAnswer(null, SOCIETY_EDITIONS, second.week).edition.n, second.n);
  // Only Worker code carries them: never a file the browser can fetch.
  assert.ok(!readFileSync(new URL('../public/society.js', import.meta.url), 'utf8').includes('society-data'));
});
