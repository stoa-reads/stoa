import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withShare, ITALIC_PRELOAD } from '../src/share.js';
import { sessionClubHold, SESSION_COOKIE } from '../src/auth.js';

const shell = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
const own = { SITE_URL: 'https://stoareads.com', HOME_CLUB: 'MKsyVXwPBu' };
const member = { signedIn: true, clubMember: true, clubName: 'Birch Readers', clubBody: 'Literata' };

test('a club home whose body face is Literata asks for its italic with the shell (Vera A, round 4)', () => {
  for (const path of ['/', '/club']) assert.ok(withShare(shell, card, own, { ...member, path }).includes(ITALIC_PRELOAD), path);
  // It is the very file the page's @font-face uses, so the preload is the one fetch, never a second.
  assert.match(ITALIC_PRELOAD, /href="\/fonts\/literata-italic\.woff2" as="font" type="font\/woff2" crossorigin/);
  assert.match(styles, /src: url\('fonts\/literata-italic\.woff2'\)/);
});

test('no other club, page, visitor or address gets it', () => {
  const none = (envs, opts) => assert.ok(!withShare(shell, card, envs, opts).includes(ITALIC_PRELOAD), JSON.stringify(opts));
  none(own, { ...member, clubBody: 'Inter', path: '/' });
  // The deployment's own body face (brand/brand.json) is Inter.
  none(own, { ...member, clubBody: null, path: '/' });
  none(own, { ...member, path: '/gatherings' });
  none(own, { ...member, signedIn: false, path: '/' });
  none(own, { ...member, clubMember: false, path: '/' });
  none({ SITE_URL: 'https://stoareads.com' }, { ...member, path: '/' });
});

test('the held club reads its own body face from its Brand settings', async () => {
  const now = 1_800_000_000_000;
  const row = (body) => ({
    created_at: now - 1000,
    last_seen_at: now - 1000,
    club_id: 'c1',
    name: 'Birch Readers',
    logo: 0,
    labels: null,
    body,
  });
  const req = new Request('https://cltbb.test/', { headers: { cookie: `${SESSION_COOKIE}=abc` } });
  let sql = '';
  const db = (found) => ({ first: async (q) => ((sql = q), found) });
  assert.equal((await sessionClubHold(db(row('Literata')), req, now)).body, 'Literata');
  assert.match(sql, /json_extract\(b\.overrides, '\$\.type\.body'\) AS body/);
  assert.equal('body' in (await sessionClubHold(db(row(null)), req, now)), false);
});
