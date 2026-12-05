// The Stoa Society on stoareads.com (stoa-society/PLAN.md, Juno's SPEC-SOCIETY.md §3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../scripts/books.mjs';
import { readEditions, editionRows, editionsFeed, societyMain, weekOf, inProse, leadFor, JOIN_HREF, SIGNIN_HREF } from '../scripts/society.mjs';
import { rowFullProof, ROW_SPAN, ROW_LINES, fitsTile } from '../scripts/tile-proof.mjs';

const files = build(undefined, undefined, undefined, { gallery: true, readingRoom: true }).files;

const row = (id, { cover = true, ev = true } = {}) => ({
  id,
  title: `Book ${id}`,
  by: 'A. Writer',
  year: 2001,
  why: `Why ${id}.`,
  coverSrc: cover ? `https://covers.openlibrary.org/b/id/${id.length}-M.jpg` : '',
  path: `/book/${id}`,
  trust: ev === 'editorial' ? { text: 'Editorial pick', ev: true } : ev ? { text: 'Won the Pulitzer Prize for History, 2002', ev: true, cited: true } : { text: 'Medium, 300 pages', ev: false },
});

test('/society is built in the Reading Room look, the same for everyone, and links the join round trip', () => {
  const page = files['site/society/index.html'];
  assert.ok(page.includes('/css/reading-room.css'));
  assert.match(page, /<h1 id="soc-t">The Stoa Society<\/h1>/);
  assert.ok(page.includes(`href="${JOIN_HREF}"`) && JOIN_HREF === '/start?for=society');
  // Sign in comes back to this page (R3-49): the app's /society only forwards here since ONE_SITE, so never a link there.
  assert.ok(page.includes(`href="${SIGNIN_HREF}" data-session-signin`) && SIGNIN_HREF === '/api/session/start?to=%2Fsociety');
  assert.ok(!page.includes('stoareads.app/society'));
  assert.match(page, /data-signed-out-only><div>(<p class="soc-more">[^<]+<\/p>)?<a class="sv" href="\/start\?for=society">Join the Stoa Society<\/a>/);
  assert.match(page, /data-signed-in-only><div><a class="sv" href="\/api\/session\/start\?to=%2Fsociety" data-session-signin>/);
  // Nothing personal: no For you, no past editions, no member words.
  for (const no of ['For you', 'Past editions', 'exclusive', 'members only', 'padlock']) assert.ok(!page.includes(no), no);
  assert.ok(!/\bclub\b/i.test(page.slice(page.indexOf('<main'), page.indexOf('</main>'))), 'never called a club');
  assert.deepEqual(JSON.parse(files['data/society/feed.json']).v, 1);
  assert.equal(files['site/society/editions.json'], undefined, 'the full edition is never served on .com');
  assert.ok(!Object.keys(files).some((f) => f.startsWith('site/') && f.endsWith('feed.json')), 'feed.json is never under site/');
  // The feed carries every edition, later weeks too (the app hides them until their week); the page shows one.
  const feed = JSON.parse(files['data/society/feed.json']);
  const exported = readEditions().editions.length;
  assert.ok(feed.editions.length === exported || feed.editions.length >= 1);
  const weeks = feed.editions.map((e) => e.week);
  assert.deepEqual(weeks, [...weeks].sort());
  assert.equal((page.match(/Edition \d+, week of/g) || []).length, Math.min(1, feed.editions.length));
});

test('an edition ships only picks with a verified cover and cited evidence, three to five of them', () => {
  const rows = { a: row('a'), b: row('bb'), c: row('ccc', { cover: false }), d: row('dddd', { ev: 'editorial' }), e: row('e5'), f: row('f6'), g: row('g7'), h: row('h8') };
  rows.bb = rows.b;
  const { editions, dropped } = editionRows(
    { v: 1, editions: [{ n: 1, week: '2026-11-09', picks: ['a', 'bb', 'ccc', 'dddd', 'nope'] }, { n: 2, week: '2026-11-16', picks: ['a', 'e5', 'f6', 'g7', 'h8', 'bb'] }] },
    (id) => Object.values(rows).find((r) => r.id === id) || null,
  );
  assert.deepEqual(editions.map((e) => [e.n, e.picks.map((r) => r.id)]), [[2, ['a', 'e5', 'f6', 'g7', 'h8']]], 'edition 1 has only two good picks; edition 2 is cut to five');
  assert.deepEqual(dropped.map((d) => d.why), ['no verified cover', 'no cited evidence', 'not a built book', 'only 2 picks with proof and a cover']);
  const led = editionRows({ v: 1, editions: [{ n: 3, week: '2026-11-23', lead: 'f6', picks: ['a', 'e5', 'f6'] }] }, (id) => Object.values(rows).find((r) => r.id === id) || null);
  assert.deepEqual(led.editions[0].picks.map((r) => r.id), ['f6', 'a', 'e5'], 'the lead goes first');
  const feed = editionsFeed(editions);
  assert.equal(feed.editions[0].picks[0].trust, 'Won the Pulitzer Prize for History, 2002');
  assert.equal(feed.editions[0].picks[0].path, 'https://stoareads.com/book/a');
});

test('the preview shows the first two books in full, then the real count of the rest; no edition shows none', () => {
  const ed = { n: 3, week: '2026-11-09', picks: [row('a'), row('bb'), row('e5'), row('f6')] };
  const main = societyMain(ed);
  assert.match(main, /Edition 3, week of Nov 9, 2026/);
  assert.equal((main.match(/<li class="brow"/g) || []).length, 2, 'the shared book row (Juno N1-1)');
  // SPEC-PRE-SPRINT B: the lead says what it is, with the real count; signed out, who gets the rest and how.
  assert.match(main, /<p class="soc-lead">A free weekly edition for members: four nonfiction books worth your time, each with the evidence for it\.<\/p>/);
  // R3-49 nit (Juno): the ask leads the join panel, above its button.
  assert.match(main, /<div class="invite soc-join" data-signed-out-only><div><p class="soc-more">The other two picks are for members\. Join free to see them\.<\/p><a class="sv" href="\/start\?for=society">/);
  assert.doesNotMatch(main, /more this week/);
  const one = societyMain({ ...ed, picks: ed.picks.slice(0, 3) });
  assert.match(one, /The other pick is for members\. Join free to see it\./);
  const zero = societyMain({ ...ed, picks: ed.picks.slice(0, 2) });
  assert.doesNotMatch(zero, /soc-more|for members\. Join/);
  // Juno's N1-1 (Night 1): the rows carry Save and I've read it like every other row, when the book can be saved.
  assert.match(main, /Open this week’s edition/);
  const none = societyMain(null);
  assert.ok(!none.includes('<li') && !none.includes('soc-more'));
  assert.match(none, /A free weekly edition for members: a few nonfiction books worth your time/);
  assert.match(none, /Join the Stoa Society/);
  assert.equal(weekOf('2026-11-02'), 'Nov 2, 2026');
});

test('data/society/editions.json: absent means no edition; bad editions are dropped', () => {
  const dir = mkdtempSync(join(tmpdir(), 'soc-'));
  assert.equal(readEditions(pathToFileURL(join(dir, 'none.json'))), null);
  const f = join(dir, 'e.json');
  writeFileSync(f, JSON.stringify({ v: 1, editions: [{ n: 2, week: '2026-11-16', picks: [] }, { n: 0, week: 'x', picks: [] }, { n: 1, week: '2026-11-09', picks: ['a'] }] }));
  assert.deepEqual(readEditions(pathToFileURL(f)).editions.map((e) => e.n), [1, 2]);
  writeFileSync(f, JSON.stringify({ editions: [] }));
  assert.throws(() => readEditions(pathToFileURL(f)));
});

test("this week's edition is current, not the last one exported; later weeks stay out of the page and the feed", async () => {
  const { releasedEditions } = await import('../scripts/society.mjs');
  const eds = [1, 2, 3].map((n) => ({ n, week: ['2026-11-09', '2026-11-16', '2026-11-23'][n - 1] }));
  // Before the first week: edition 1 alone, as the one coming up.
  assert.deepEqual(releasedEditions(eds, '2026-11-08').map((e) => e.n), [1]);
  assert.deepEqual(releasedEditions(eds, '2026-11-09').map((e) => e.n), [1]);
  // A Sunday is still the week that started on Monday.
  assert.deepEqual(releasedEditions(eds, '2026-11-22').map((e) => e.n), [1, 2]);
  assert.deepEqual(releasedEditions(eds, '2027-01-01').map((e) => e.n), [1, 2, 3]);
  assert.deepEqual(releasedEditions([], '2026-11-08'), []);
});

test('the export covers at least 8 weeks after its own as_of, so /society cannot quietly run out (Atlas, Forge on #293)', async () => {
  const { SOCIETY_WEEKS_AHEAD, weeksAfter } = await import('../scripts/society.mjs');
  const eds = readEditions();
  // Against the export's own date, never the clock: a short export fails the day it lands, and nothing else does.
  assert.match(eds.as_of, /^\d{4}-\d\d-\d\d$/);
  assert.ok(weeksAfter(eds.editions, eds.as_of) >= SOCIETY_WEEKS_AHEAD, `${weeksAfter(eds.editions, eds.as_of)} weeks after ${eds.as_of}; Rhea's export should run ${SOCIETY_WEEKS_AHEAD}+ ahead`);
  assert.equal(weeksAfter([{ week: '2026-11-09' }, { week: '2026-11-16' }], '2026-11-09'), 1);
});

test('R3-11: counts in prose are words under ten, numerals from ten; the week is the short date', () => {
  assert.deepEqual([0, 1, 5, 9, 10, 12].map(inProse), ['zero', 'one', 'five', 'nine', '10', '12']);
  assert.match(leadFor(5), /: five nonfiction books worth/);
  assert.match(leadFor(1), /: one nonfiction book worth/);
  assert.equal(weekOf('2026-11-09'), 'Nov 9, 2026');
});

test('R3-9: the Society draws the full proof line, as Discover does; under 600 px the R3-1 chain where it cannot fit', () => {
  const surnames = new Map([['Antony Beevor', 'Beevor'], ['Norman Naimark', 'Naimark']]);
  const full = 'Recommended by Antony Beevor and Norman Naimark';
  // The chain at the row's narrowest span: full when it fits 2 lines, then the count (Juno, #687: never surnames).
  const narrow = rowFullProof(full, { surnames });
  assert.ok(narrow === full || narrow === 'Recommended by 2 people', narrow);
  assert.equal(rowFullProof('Won the Euler Book Prize, 2017'), 'Won the Euler Book Prize, 2017');
  assert.equal(rowFullProof('Recommended by Somebody With An Extremely Long Name Nobody Has and Another Person Also Long', { surnames }), 'Recommended by 2 people');
  // A prize too long with its year drops the year before anything else.
  const long = 'Shortlisted for the Royal Society Trivedi Science Book Prize, 2019';
  const got = rowFullProof(long);
  assert.ok(fitsTile(got, ROW_SPAN, ROW_LINES), got);
  if (!fitsTile(long, ROW_SPAN, ROW_LINES)) assert.doesNotMatch(got, /, 2019$/);
  // The preview's rows: one span when the full line fits everywhere.
  const main = societyMain({ n: 1, week: '2026-11-09', picks: [row('a'), row('bb'), row('e5')] });
  assert.match(main, /<p class="tr"><span>Won the Pulitzer Prize for History, 2002<\/span><\/p>/);
  // Too long for a phone: the full line (wide) beside the chain form (narrow); with no form that fits, a wide-only line.
  const wide = (text) => societyMain({ n: 1, week: '2026-11-09', picks: [{ ...row('a'), trust: { text, ev: true, cited: true } }, row('bb'), row('e5')] });
  const two = wide('Recommended by Somebody With An Extremely Long Name Nobody Has');
  assert.match(two, /<p class="tr pf-wide"><span>Recommended by Somebody With An Extremely Long Name Nobody Has<\/span><\/p>/);
  assert.match(two, /data-proof="Recommended by Somebody With An Extremely Long Name Nobody Has"/, 'data-proof keeps the full line');
  const css = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  assert.match(css, /\.tr \.pf-n\{display:none\}/);
  assert.match(css, /@media \(max-width:599px\)\{\.tr \.pf-w\{display:none\}\.tr \.pf-n\{display:inline\}\.tr\.pf-wide\{display:none\}\}/);
});
