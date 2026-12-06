import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';

// Public and private clubs, and Explore (src/explore.js).

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const now = () => 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

async function signUp(person, name, email, password = 'a long password') {
  const res = await person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', {
    name,
    email,
    password,
  });
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

async function clubs(env = HOSTED) {
  const t = setup({ env, now });
  const ana = await signUp(t.person, 'Ana', 'ana@x.org');
  const open = await ana('POST', '/api/me/clubs', {
    clubName: 'Stoics Anonymous',
    tagline: 'Old philosophy, read slowly',
    timezone: 'America/Chicago',
    visibility: 'public',
  });
  assert.equal(open.status, 201, open.text);
  assert.equal(open.body.club.visibility, 'public');
  const ben = await signUp(t.person, 'Ben', 'ben@x.org');
  const closed = await ben('POST', '/api/me/clubs', { clubName: 'Ben’s Kitchen Table', timezone: 'UTC' });
  assert.equal(closed.body.club.visibility, 'private');
  return { ...t, ana, ben, openId: open.body.club.id, closedId: closed.body.club.id };
}

test('clubs are private unless their organizer makes them public, including every club made before', async () => {
  const { db, ben, closedId } = await clubs();
  assert.equal((await db.first('SELECT visibility FROM clubs WHERE id = ?', [closedId])).visibility, null);
  assert.equal((await ben('GET', '/api/club')).body.club.visibility, 'private');
  // A club from before visibility existed has NULL, which is private.
  await db.run('UPDATE clubs SET visibility = NULL WHERE id = ?', [closedId]);
  assert.equal((await ben('GET', '/api/club')).body.club.visibility, 'private');
  assert.equal((await ben('POST', '/api/me/clubs', { clubName: 'X', timezone: 'UTC', visibility: 'secret' })).status, 400);
});

test('Explore lists public clubs to anyone, and never private ones', async () => {
  const { person, openId, closedId } = await clubs();
  const res = await person()('GET', '/api/explore');
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(
    res.body.clubs.map((c) => c.name),
    ['Stoics Anonymous'],
  );
  const club = res.body.clubs[0];
  assert.equal(club.tagline, 'Old philosophy, read slowly');
  assert.equal(club.members, 1);
  assert.equal(club.you, undefined);
  assert.equal((await person()('GET', `/api/explore/${openId}`)).status, 200);
  // A private club's page is the same 404 as a club that doesn't exist.
  const hidden = await person()('GET', `/api/explore/${closedId}`);
  assert.equal(hidden.status, 404);
  assert.equal(hidden.body.error, (await person()('GET', '/api/explore/nosuchclub')).body.error);
  assert.equal((await person()('POST', `/api/explore/${closedId}/join`)).status, 404);
});

test('an organizer can switch a club between private and public; members cannot', async () => {
  const { person, ana, ben, openId, closedId } = await clubs();
  assert.equal((await ben('PATCH', '/api/club', { visibility: 'public' })).body.club.visibility, 'public');
  assert.equal((await person()('GET', `/api/explore/${closedId}`)).status, 200);
  assert.equal((await ben('PATCH', '/api/club', { visibility: 'private' })).body.club.visibility, 'private');
  assert.equal((await person()('GET', `/api/explore/${closedId}`)).status, 404);
  assert.equal((await ben('PATCH', '/api/club', { visibility: 'hidden' })).status, 400);
  // Other settings leave it alone.
  await ana('PATCH', '/api/club', { tagline: 'Still public' });
  assert.equal((await person()('GET', `/api/explore/${openId}`)).body.club.tagline, 'Still public');

  const cy = await signUp(person, 'Cy', 'cy@x.org');
  assert.equal((await cy('POST', `/api/explore/${openId}/join`)).status, 201);
  assert.equal((await cy('PATCH', '/api/club', { visibility: 'private' })).status, 403);
});

test('a public club shows what it reads and when it meets, never members, places or its welcome note', async () => {
  const { db, person, ana, openId } = await clubs();
  await ana('PATCH', '/api/club', { welcome: 'We meet at 12 Elm St, ring twice' });
  await db.run(
    "INSERT INTO books (id, club_id, title, authors, status, created_at) VALUES ('b1', ?, 'Meditations', '[\"Marcus Aurelius\"]', 'up_next', 1)",
    [openId],
  );
  await db.run(
    "INSERT INTO books (id, club_id, title, authors, status, created_at) VALUES ('b2', ?, 'Letters from a Stoic', '[\"Seneca\"]', 'read', 1)",
    [openId],
  );
  await db.run(
    "INSERT INTO gatherings (id, club_id, title, place, starts_at, status, created_at) VALUES ('g1', ?, 'Book 1', '12 Elm St', ?, 'set', 1)",
    [openId, now() + 3 * DAY],
  );
  await db.run(
    "INSERT INTO gatherings (id, club_id, title, starts_at, status, created_at) VALUES ('g0', ?, 'Before', ?, 'held', 1)",
    [openId, now() - 30 * DAY],
  );
  const { club } = (await person()('GET', `/api/explore/${openId}`)).body;
  assert.equal(club.reading.title, 'Meditations');
  assert.match(club.reading.cover, /^\/api\/covers\/book\/b1/);
  assert.deepEqual(
    club.recent.map((b) => b.title),
    ['Letters from a Stoic'],
  );
  assert.equal(club.read, 1);
  assert.equal(club.met, 1);
  assert.deepEqual(club.next, { startsAt: now() + 3 * DAY, online: false });
  const raw = JSON.stringify(club);
  // Ana as a whole word: a random id or cover token can contain the letters "Ana" (Rhea's flake).
  assert.doesNotMatch(raw, /Elm St|ring twice|ana@x\.org|\bAna\b/);
});

test('Explore search matches the name or tagline, and puts clubs with a gathering coming up first', async () => {
  const { db, person, ben, closedId, openId } = await clubs();
  await ben('PATCH', '/api/club', { visibility: 'public' });
  const names = async (q = '') =>
    (await person()('GET', `/api/explore${q ? `?q=${encodeURIComponent(q)}` : ''}`)).body.clubs.map((c) => c.name);
  assert.deepEqual(await names('slowly'), ['Stoics Anonymous']);
  assert.deepEqual(await names('KITCHEN'), ['Ben’s Kitchen Table']);
  assert.deepEqual(await names('100%'), []);
  // More members first, until one has a gathering on the calendar.
  const cy = await signUp(person, 'Cy', 'cy@x.org');
  await cy('POST', `/api/explore/${openId}/join`);
  assert.deepEqual(await names(), ['Stoics Anonymous', 'Ben’s Kitchen Table']);
  await db.run(
    "INSERT INTO gatherings (id, club_id, title, video_url, starts_at, status, created_at) VALUES ('g9', ?, 'Soon', 'https://meet.example/x', ?, 'set', 1)",
    [closedId, now() + DAY],
  );
  const list = (await person()('GET', '/api/explore')).body.clubs;
  assert.deepEqual(
    list.map((c) => c.name),
    ['Ben’s Kitchen Table', 'Stoics Anonymous'],
  );
  assert.equal(list[0].next.online, true);
  assert.equal(list.length, 2);
});

test('joining a public club: as yourself when signed in, staying in your other clubs', async () => {
  const { person, ben, openId } = await clubs();
  assert.equal((await person()('POST', `/api/explore/${openId}/join`)).status, 401);
  const join = await ben('POST', `/api/explore/${openId}/join`);
  assert.equal(join.status, 201, join.text);
  assert.equal(join.body.club.name, 'Stoics Anonymous');
  assert.equal(join.body.member.role, 'member');
  assert.deepEqual(
    (await ben('GET', '/api/me/clubs')).body.clubs.map((c) => [c.club, c.current]),
    [
      ['Ben’s Kitchen Table', false],
      ['Stoics Anonymous', true],
    ],
  );
  // Explore says it's yours, and joining again doesn't make a second membership.
  const listed = (await ben('GET', '/api/explore')).body.clubs.find((c) => c.id === openId);
  assert.ok(listed.you);
  const again = await ben('POST', `/api/explore/${openId}/join`);
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'member');
});

test('an account with no club joins a public club whole', async () => {
  const { person, db, openId } = await clubs();
  const dee = await signUp(person, 'Dee', 'dee@x.org');
  assert.equal((await dee('POST', `/api/explore/${openId}/join`)).status, 201);
  assert.equal((await dee('GET', '/api/me')).body.club.name, 'Stoics Anonymous');
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM members WHERE email = ?', ['dee@x.org'])).n, 1);
});

test('someone an organizer removed and blocked cannot come back through Explore', async () => {
  const { person, ana, openId } = await clubs();
  const eve = await signUp(person, 'Eve', 'eve@x.org');
  await eve('POST', `/api/explore/${openId}/join`);
  const { members } = (await ana('GET', '/api/club')).body;
  const target = members.find((m) => m.name === 'Eve');
  assert.equal((await ana('DELETE', `/api/members/${target.id}`, { block: true })).status, 200);
  const back = await signUp(person, 'Eve', 'eve2@x.org');
  // A different email gets in; the blocked one doesn't.
  assert.equal((await back('POST', `/api/explore/${openId}/join`)).status, 201);
  const phone = person();
  assert.equal((await phone('POST', '/api/login/password', { email: 'eve@x.org', password: 'a long password' })).status, 200);
  assert.equal((await phone('POST', `/api/explore/${openId}/join`)).status, 403);
});

test('Explore is only on a hosted Stoa’s own address, and a club’s own address can’t go public', async () => {
  const self = setup({ env: {}, now });
  assert.equal((await self.person()('GET', '/api/explore')).status, 404);

  const env = {
    ...HOSTED,
    CLUB_SITES: JSON.stringify({ 'club.example': { club: 'placeholder' } }),
  };
  const t = setup({ env, now });
  const ana = await signUp(t.person, 'Ana', 'ana@x.org');
  const { club } = (await ana('POST', '/api/me/clubs', { clubName: 'Own Address', timezone: 'UTC' })).body;
  env.CLUB_SITES = JSON.stringify({ 'club.example': { club: club.id } });
  const there = t.person({}, 'https://club.example');
  assert.equal((await there('GET', '/api/explore')).status, 404);
  // On the club's own address the organizer is sent to the main app to change it; there it works.
  assert.equal((await there('POST', '/api/login/password', { email: 'ana@x.org', password: 'a long password' })).status, 200);
  const blocked = await there('PATCH', '/api/club', { visibility: 'public' });
  assert.equal(blocked.status, 409, blocked.text);
  assert.match(blocked.body.error, /stoareads\.app/);
  assert.equal((await there('PATCH', '/api/club', { tagline: 'Fine here' })).status, 200);
  assert.equal((await ana('PATCH', '/api/club', { visibility: 'public' })).status, 200);
});

test('the app has an Explore page and a public/private choice', () => {
  assert.match(app, /'\/explore'/);
  assert.match(app, /explorePage/);
});

test('Explore shows a gathering in the club’s own time zone, the one its page names', () => {
  const page = readFileSync(new URL('../public/explore.js', import.meta.url), 'utf8');
  assert.match(page, /timeZone: timeZone/);
  assert.match(page, /day\(club\.next\.startsAt, club\.timezone, true\)/);
  assert.match(page, /day\(club\.next\.startsAt, club\.timezone\)/);
  // 6pm in New York is 6pm on the page, wherever the reader is.
  const ms = Date.UTC(2026, 10, 14, 23, 0);
  const shown = new Date(ms).toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
  assert.equal(shown, '6:00 PM');
});

test('Explore with no public club says how people join and gives two next steps (S-S08)', () => {
  const page = readFileSync(new URL('../public/explore.js', import.meta.url), 'utf8');
  // Invite links are how people join, so the empty page says so (Juno's words, first-five F3).
  assert.match(page, /No club is open to join yet\./);
  // Start a club: straight to the form when signed in, to the site's sign-up when signed out.
  assert.match(page, /href: '\/clubs\/new', 'data-link': true }, 'Start a club'/);
  // Signed out it opens the start-a-club sign-up, as Discover's does (P1 #1); a club's own address keeps /start until the owner says yes.
  assert.match(page, /href: `\$\{config\.site\}\/start\$\{doorHeld\(\) \? '' : '\?to=%2Fclubs%2Fnew'\}` }, 'Start a club'/);
  // Start a club stands alone (R3-17): Discover is one tap away in the header, so no "Find a book to read" beside it.
  assert.doesNotMatch(page, /'Find a book to read'/);
  // Nothing to search and no repeated invite line while no club is public; a no-match search still says so.
  assert.match(page, /searchField\.hidden = none;\s+foot\.hidden = none;/);
  assert.match(page, /No public club matches/);
});

test('the Explore list costs a handful of queries however many clubs it shows, and says the same as each club’s own summary', async () => {
  const { forTests } = await import('../src/explore.js');
  const t = setup({ env: HOSTED, now });
  const people = [];
  for (let i = 0; i < 6; i++) {
    const made0 = await t.person({ origin: SITE, 'cf-connecting-ip': `203.0.113.${50 + i}` })('POST', '/api/accounts', {
      name: `Org ${i}`,
      email: `org${i}@x.org`,
      password: 'a long password',
    });
    const p = t.person();
    await p('POST', '/api/login', { token: new URL(made0.body.signInUrl).hash.slice(1) });
    const made = await p('POST', '/api/me/clubs', { clubName: `Club ${i}`, timezone: 'UTC', visibility: 'public' });
    assert.equal(made.status, 201, made.text);
    people.push(p);
  }
  // Different shapes: reading through a gathering, a pick with no gathering, books read, gatherings
  // held, cancelled, online, in person, and nothing at all.
  for (const [i, p] of people.entries()) {
    if (i === 5) break;
    const books = [];
    for (let j = 0; j < i + 2; j++) books.push((await p('POST', '/api/books', { title: `B${i}.${j}` })).body.book);
    await p('POST', `/api/books/${books[0].id}/pick`, {});
    if (i % 2 === 0) await p('POST', `/api/books/${books[1].id}/pick`, {});
    const at = now() + (i + 1) * DAY;
    if (i !== 1)
      await p('POST', '/api/gatherings', {
        title: 'G',
        startsAt: at,
        bookId: books[i % 2 === 0 ? 1 : 0].id,
        ...(i === 2 ? { videoUrl: 'https://meet.example/x' } : { place: 'Somewhere' }),
      });
    if (i === 3) {
      const g = (await p('POST', '/api/gatherings', { title: 'Old', startsAt: now() + 9 * DAY })).body.gathering;
      await t.db.run("UPDATE gatherings SET status = 'held' WHERE id = ?", [g.id]);
      const c = (await p('POST', '/api/gatherings', { title: 'Off', startsAt: now() + 2 * DAY })).body.gathering;
      await t.db.run('UPDATE gatherings SET cancelled_at = ? WHERE id = ?', [now(), c.id]);
    }
    await t.db.run(
      `UPDATE books SET status = 'read' WHERE club_id = (SELECT club_id FROM books WHERE id = ?) AND status = 'nominated'`,
      [books[0].id],
    );
  }
  const asked = [];
  for (const k of ['run', 'all', 'first']) {
    const f = t.db[k];
    t.db[k] = (sql, ...args) => (asked.push(sql), f(sql, ...args));
  }
  const res = await people[0]('GET', '/api/explore');
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.clubs.length, 6);
  const listQueries = asked.length;
  assert.ok(listQueries <= 12, `the list took ${listQueries} queries`);

  const mine = new Map([[res.body.clubs.find((c) => c.you)?.id, res.body.clubs.find((c) => c.you)?.you]]);
  for (const shown of res.body.clubs) {
    const club = await t.db.first('SELECT * FROM clubs WHERE id = ?', [shown.id]);
    assert.deepEqual(shown, await forTests.summary(t.db, club, { now: now(), mine }), club.name);
  }
  assert.ok(res.body.clubs.some((c) => c.reading && c.next?.online) && res.body.clubs.some((c) => c.read > 0));
});

test('first-five F3 and R3-17: Explore with no open club reads as Clubs, then Start a club and an invite field (Juno)', async () => {
  const { readFileSync } = await import('node:fs');
  const js = readFileSync(new URL('../public/explore.js', import.meta.url), 'utf8');
  const { NO_OPEN } = await import('../public/explore.js');
  assert.deepEqual(
    { ...NO_OPEN },
    {
      title: 'Clubs',
      line: 'Read with friends. A club picks a book, or everyone brings their own, then you meet. No club is open to join yet.',
      badInvite: 'That invite link didn’t work. Ask the person who sent it for a new one.',
    },
  );
  assert.match(js, /title\.textContent = none \? NO_OPEN\.title : 'Clubs open to anyone';/);
  assert.match(js, /lede\.textContent = none \? NO_OPEN\.line : LEDE;/);
  // No eyebrow over it then; with open clubs the page keeps Explore over "Clubs open to anyone" (R3-17).
  assert.match(js, /eyebrow\.hidden = none;/);
  assert.match(js, /field\(\s*'Invite link',/);
  assert.match(js, /'Open invite'\)/);
  // A link that isn't one, or a code the server doesn't know, says so in place; a good one opens its join page.
  assert.match(js, /if \(!code\) throw badInvite\(\);/);
  assert.match(js, /e\.status === 404\) throw badInvite\(e\);/);
  // The error marks the field, and editing it clears the mark (Juno).
  assert.match(js, /\{ field: 'link' \}/);
  assert.match(js, /removeAttribute\?\.\('aria-describedby'\)/);
  assert.match(js, /const to = `\/join\/\$\{code\}`;/);
  assert.doesNotMatch(js, /No club is open to everyone yet/);
});
