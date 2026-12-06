import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clubNavHold } from '../src/share.js';
import { clubInitial } from '../public/brand.js';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

// UX-12: the club's masthead shows the club's initial in a 48px square (or its own uploaded logo), never Stoa's icon.
test('the club mark is the club’s initial, first paint and app alike', () => {
  assert.equal(clubInitial('harbour Readers'), 'H');
  assert.equal(clubInitial('  émigré club'), 'É');
  assert.equal(clubInitial('📚 Readers'), '📚', 'a whole character, never half of one');
  assert.equal(clubInitial(''), '?');
  const nav = clubNavHold('harbour <Readers>');
  assert.match(nav, /<span class="club-mast-initial" aria-hidden="true">H<\/span>/);
  assert.doesNotMatch(nav, /logo\.svg|<img/, 'no Stoa icon in the held row');
});

test('the app draws the club’s own logo only where one was uploaded, else the initial', () => {
  // C1: one tile function draws either, and follows a change made on the page (club-image.js).
  assert.match(
    app,
    /clubTile\(clubName \|\| label\.home, clubLogo\(\) \? '\/api\/brand\/logo\.png\?scope=club' : null, \{\s*cls: \{ img: 'club-mast-logo', letter: 'club-mast-initial' \},/,
  );
  assert.doesNotMatch(app, /club-mast-logo', src: '\/api\/brand\/logo\.svg/);
});

test('the mark is a 48px square on the top of the name, and the facts line starts under the name', () => {
  assert.match(css, /\.club-mast-logo,\s*\.club-mast-initial \{\s*flex: none;\s*width: 48px;\s*height: 48px;/);
  assert.match(
    css,
    /button\.club-nav-name\.club-mast:has\(\.club-mast-initial, \.club-mast-logo\) \{\s*align-items: flex-start;/,
  );
  assert.match(css, /\.club-mast-facts \{[^}]*margin: 0 0 0 calc\(var\(--s7\) \+ var\(--s3\)\);/);
});

test('the held initial is escaped', () => {
  assert.match(clubNavHold('<x>'), /<span class="club-mast-initial" aria-hidden="true">&lt;<\/span>/);
});

// Juno on #408: the first paint draws the club's uploaded logo itself, so a club with one never shows its initial first.
test('the held row draws the uploaded logo from the first paint when the club has one', async () => {
  const { clubHoldAt, withShare } = await import('../src/share.js');
  const { SESSION_COOKIE } = await import('../src/auth.js');
  const now = 1_800_000_000_000;
  const row = { created_at: now - 1000, last_seen_at: now - 1000, club_id: 'c1', name: 'Night Owls' };
  let asked = '';
  const db = (found) => ({ first: async (sql) => ((asked = sql), found) });
  const req = new Request('https://stoa.test/club', { headers: { cookie: `${SESSION_COOKIE}=abc` } });
  assert.deepEqual(await clubHoldAt(db({ ...row, logo: 1 }), req, '/club', now), {
    name: 'Night Owls',
    logo: true,
    club: 'c1',
    labels: {},
  });
  assert.deepEqual(await clubHoldAt(db({ ...row, logo: 0 }), req, '/club', now), {
    name: 'Night Owls',
    logo: false,
    club: 'c1',
    labels: {},
  });
  assert.deepEqual(await clubHoldAt(db({ ...row, logo: null }), req, '/club', now), {
    name: 'Night Owls',
    logo: false,
    club: 'c1',
    labels: {},
  });
  assert.deepEqual(await clubHoldAt(db({ ...row, logo: 1 }), req, '/club', now, 'c2'), {
    name: '',
    logo: false,
    club: 'c1',
    labels: {},
  });
  assert.equal(await clubHoldAt(db(row), req, '/me/books', now), null);
  // Only the uploaded image kinds hasLogoImage accepts: png, jpeg, webp data URIs.
  for (const kind of ['png', 'jpeg', 'webp']) assert.ok(asked.includes(`GLOB 'data:image/${kind};base64,*'`), kind);
  assert.doesNotMatch(asked, /svg/);
  assert.match(
    clubNavHold('Night Owls', { logo: true }),
    /<img class="club-mast-logo" src="\/api\/brand\/logo\.png\?scope=club" alt="" width="48" height="48" \/>/,
  );
  assert.doesNotMatch(clubNavHold('Night Owls', { logo: true }), /club-mast-initial/);
  const shell = '<header></header><main id="main"></main>';
  const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
  const html = withShare(
    shell,
    card,
    { SITE_URL: 'https://stoareads.com' },
    { signedIn: true, clubMember: true, clubName: 'Night Owls', clubLogo: true },
  );
  assert.match(html, /club-nav-hold[\s\S]*class="club-mast-logo"/);
});
