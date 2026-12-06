import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';
import { INVITE_GONE } from '../src/club.js';
import { appSource } from './app-source.js';

// I-05: the older /join#<code> invite links open the invite, and a link that doesn't work says so
// the same way whether it never existed, was replaced or its person was removed.

const app = appSource();

test('AC5.1: /join#<code> becomes /join/<code> before routing, so it opens the same page', () => {
  const route = app.slice(app.indexOf('async function route()'), app.indexOf('let routedAs'));
  assert.match(route, /'\/join' && location\.hash\.match\(\/\^#\(\[A-Za-z0-9\]\+\)\$\/\)/);
  assert.match(route, /history\.replaceState\(null, '', `\/join\/\$\{legacy\[1\]\}`\)/);
  assert.ok(
    route.indexOf('replaceState') < route.indexOf('const address = location.pathname'),
    'rewritten before the path is read',
  );
});

test('AC5.2: unknown, replaced and removed-member invites get one neutral message', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  assert.equal(
    INVITE_GONE,
    'This invite link doesn’t work. It may have expired or been replaced. Ask your organizer for a new one.',
  );
  const unknown = await person()('GET', '/api/invite/NOTAREALCODE1');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error, INVITE_GONE);

  // Replaced: the organizer makes a new link; the old one reads exactly the same.
  const old = club.inviteCode;
  assert.equal((await org('POST', '/api/club/invite')).status, 200);
  const replaced = await person()('GET', `/api/invite/${old}`);
  assert.equal(replaced.status, 404);
  assert.equal(replaced.body.error, unknown.body.error);

  // Removed and kept out: joining with their email reads the same too.
  const code = (await org('GET', '/api/club')).body.club.inviteCode;
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code, name: 'Ana', email: 'ana@example.com' })).body.member.id;
  await org('DELETE', `/api/members/${anaId}`, { block: true });
  const again = await person()('POST', '/api/join', { code, name: 'Ana', email: 'ana@example.com' });
  assert.equal(again.body.error, unknown.body.error);
});

test('the join page for a link that doesn’t work offers a way on, signed in or out', () => {
  const page = app.slice(app.indexOf('async function joinPage('), app.indexOf('const others = invite.members === 1'));
  assert.match(page, /This invite link doesn’t work/);
  assert.match(page, /It may be incomplete, expired or replaced\. Ask your organizer to send it again\./);
  assert.doesNotMatch(page, /has expired/);
  assert.match(page, /'Sign in'/);
  assert.match(page, /'Explore clubs open to anyone'/);
  assert.match(page, /'Back home'/);
});
