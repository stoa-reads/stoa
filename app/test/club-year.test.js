// A club's year in review (the owner, 15:33Z Dec 20 2026): what it counts, and that a sealed book gives no rating away.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';
import { reviewYear, summarize, yearIn } from '../src/club-year.js';
import { knownPath, toClubAddress, fromClubAddress } from '../public/routes.js';

const DAY = 864e5;
const T0 = Date.UTC(2026, 8, 1, 15); // Sep 1 2026

async function club() {
  let t = T0;
  const { person } = setup({ now: () => t });
  const { org, club: c } = await newClub(person);
  const join = async (name) => {
    const p = person();
    const res = await p('POST', '/api/join', { code: c.inviteCode, name });
    assert.equal(res.status, 201);
    return { p, id: res.body.member.id };
  };
  const [ana, ben, cleo] = [await join('Ana'), await join('Ben'), await join('Cleo')];
  // A book the club picks and meets about: suggested by `by`, rated by everyone, revealed unless `seal`.
  const read = async (by, title, stars, { seal = false, came = [], headcount } = {}) => {
    const b = (await by('POST', '/api/books', { title })).body.book;
    await org('PATCH', `/api/books/${b.id}`, { status: 'up_next' });
    const g = (await org('POST', '/api/gatherings', { bookId: b.id, startsAt: t + DAY })).body.gathering;
    t += 3 * DAY;
    await org('GET', '/api/gatherings');
    await org('PATCH', `/api/books/${b.id}`, { status: 'read' });
    if (came.length || headcount) {
      const res = await org('PUT', `/api/gatherings/${g.id}/attendance`, { memberIds: came, headcount });
      assert.equal(res.status, 200, res.text);
    }
    for (const [p, s] of [ana.p, ben.p, cleo.p].map((p, i) => [p, stars[i]])) {
      if (s) assert.equal((await p('PUT', `/api/books/${b.id}/review`, { rating: s })).status, 200);
    }
    if (!seal) assert.equal((await org('POST', `/api/books/${b.id}/reveal`)).status, 200);
    t += 20 * DAY;
    return b;
  };
  return { org, ana, ben, cleo, read, person, c, at: (ms) => (t = ms) };
}

test('the year in review counts the year’s reads, its favourite, the split, meetings and who suggested them', async () => {
  const { org, ana, ben, cleo, read, at } = await club();
  // A past read added straight to the shelf belongs to no year.
  const past = (await org('POST', '/api/books', { title: 'Sapiens' })).body.book;
  await org('PATCH', `/api/books/${past.id}`, { status: 'read' });
  const a = await read(ana.p, 'The Beginning of Infinity', [5, 5, 4.5], { came: [ana.id, ben.id], headcount: 5 });
  const b = await read(ana.p, 'Thinking, Fast and Slow', [5, 1.5, 3], { came: [ana.id, ben.id, cleo.id] });
  const c = await read(ben.p, 'SPQR', [4, 4, 4]);
  const sealed = await read(cleo.p, 'The Power Broker', [5, 5, 5], { seal: true });
  at(Date.UTC(2026, 11, 10, 15));
  const res = await ana.p('GET', '/api/club/year');
  assert.equal(res.status, 200, res.text);
  const r = res.body;
  assert.equal(r.year, 2026);
  assert.equal(r.count, 4);
  assert.deepEqual(
    r.books.map((x) => x.title),
    ['The Beginning of Infinity', 'Thinking, Fast and Slow', 'SPQR', 'The Power Broker'],
  );
  assert.equal(r.favourite.bookId, a.id);
  assert.equal(r.favourite.average, 4.8);
  assert.deepEqual([r.split.bookId, r.split.low, r.split.high], [b.id, 1.5, 5]);
  assert.equal(r.meetings, 4);
  assert.deepEqual(r.turnout, { meetings: 2, average: 4 });
  assert.equal(r.joined, 4);
  assert.deepEqual(
    r.suggesters.map((s) => [s.name, s.bookIds.length]),
    [
      ['Ana', 2],
      ['Ben', 1],
      ['Cleo', 1],
    ],
  );
  assert.equal(r.sealed, 1);
  assert.equal(r.books.find((x) => x.id === c.id).average, 4);
  // The sealed book: no average anywhere in the answer, and it can't be the favourite even with three 5s.
  const s = r.books.find((x) => x.id === sealed.id);
  assert.equal(s.average, null);
  assert.equal(s.ratingsSealed, true);
  assert.notEqual(r.favourite.bookId, sealed.id);
  assert.deepEqual(r.years, [2026]);
});

test('a year with nothing read is empty, a bad year is refused, and only members get it', async () => {
  const { ana, person } = await club();
  const r = (await ana.p('GET', '/api/club/year?year=2024')).body;
  assert.equal(r.count, 0);
  assert.equal(r.favourite, null);
  assert.equal((await ana.p('GET', '/api/club/year?year=2027')).status, 400);
  assert.equal((await ana.p('GET', '/api/club/year?year=abc')).status, 400);
  assert.equal((await person()('GET', '/api/club/year')).status, 401);
});

test('the window and the club’s time zone', () => {
  assert.equal(reviewYear(Date.UTC(2026, 11, 1, 12), 'America/New_York'), 2026);
  assert.equal(reviewYear(Date.UTC(2027, 0, 15, 12), 'America/New_York'), 2026);
  assert.equal(reviewYear(Date.UTC(2027, 0, 16, 12), 'America/New_York'), null);
  // 1am UTC on Jan 1 is still Dec 31 in New York.
  assert.equal(yearIn(Date.UTC(2027, 0, 1, 1), 'America/New_York'), 2026);
  assert.equal(yearIn(Date.UTC(2027, 0, 1, 1), 'Not/AZone'), 2027);
});

test('one rating can’t make a favourite, and a split needs three ratings a laurel apart', () => {
  const book = (id, halves, extra = {}) => ({ id, title: id, when: 1, year: 2026, halves, sealed: false, ...extra });
  const r = summarize({
    year: 2026,
    books: [
      book('solo', [10]),
      book('close', [8, 7, 8]),
      book('two', [2, 10]),
      book('wide', [10, 4, 6]),
      book('shut', [10, 10, 1], { sealed: true }),
    ],
    meetings: [],
  });
  assert.equal(r.favourite.bookId, 'close');
  assert.equal(r.split.bookId, 'wide');
  assert.equal(r.sealed, 1);
  assert.equal(r.turnout, null);
  assert.equal(r.pages, null);
});

test('the page has an address inside a club and on stoareads.com', () => {
  assert.ok(knownPath('/club/year'));
  assert.equal(toClubAddress('/club/year', 'AbCdEfGhIj'), '/clubs/AbCdEfGhIj/year');
  assert.deepEqual(fromClubAddress('/clubs/AbCdEfGhIj/year'), { clubId: 'AbCdEfGhIj', path: '/club/year' });
});

test('the page and its image name no member’s rating, and send nothing anywhere but the club’s own API', () => {
  const src = readFileSync(new URL('../public/club-year.js', import.meta.url), 'utf8');
  assert.match(src, /api\('GET', `\/api\/club\/year/);
  assert.equal((src.match(/fetch\(/g) || []).length, 0);
  // The share image starts without the favourite; members choose to add it.
  assert.match(src, /let withFavourite = false;/);
  const draw = src.slice(src.indexOf('export async function drawClubYear'), src.indexOf('// ---- The page'));
  assert.doesNotMatch(draw, /suggesters|average|member/);
});
