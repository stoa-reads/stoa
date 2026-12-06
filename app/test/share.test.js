// Link previews: the tags a chat app reads when someone shares a Stoa link (src/share.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newClub, setup } from './helpers.js';
import { shareFor, shareTags, withShare } from '../src/share.js';

const shell = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const ogTitle = (html) => html.match(/property="og:title" content="([^"]*)"/)[1];

test('a hosted Stoa shows its own card, with images on this origin', async () => {
  const { db } = setup();
  const card = await shareFor(db, 'https://stoareads.app/', { SITE_URL: 'https://stoareads.com' });
  assert.equal(card.title, 'Stoa: pick books, plan gatherings and keep what your club has read');
  assert.equal(card.url, 'https://stoareads.app/');
  assert.match(card.image, /^https:\/\/stoareads\.app\/img\/og\.png\?v=\d+$/);
  const html = withShare(shell, card);
  assert.equal((html.match(/<title>/g) || []).length, 1);
  assert.equal(ogTitle(html), 'Stoa: pick books, plan gatherings and keep what your club has read');
});

test('a self-hosted Stoa introduces its one club', async () => {
  const { db, person } = setup();
  await newClub(person);
  const card = await shareFor(db, 'https://club.example/', {});
  assert.equal(card.title, 'Porch Readers on Stoa');
  assert.equal(card.image, `https://club.example/img/og.png?v=2`);
});

test('an invite link names the club, and an old one says it expired', async () => {
  const { db, person } = setup();
  const { org } = await newClub(person);
  const code = (await org('GET', '/api/me')).body.club.inviteCode;
  const card = await shareFor(db, `https://stoa.test/join/${code}`, { SITE_URL: 'https://stoareads.com' });
  // V4: the hosted site's tab ends in the brand; a self-hosted Stoa keeps "on Stoa".
  assert.equal(card.title, 'Join Porch Readers, StoaReads');
  assert.equal((await shareFor(db, `https://club.example/join/${code}`, {})).title, 'Join Porch Readers on Stoa');
  assert.match(card.description, /You're invited to Porch Readers/);
  assert.match(card.image, /og-invite\.png/);
  const gone = await shareFor(db, 'https://stoa.test/join/nope123', { SITE_URL: 'https://stoareads.com' });
  assert.equal(gone.title, 'An invite to Stoa');
});

test('names in a preview are escaped', async () => {
  const { db, person } = setup();
  const { org } = await newClub(person);
  await db.run(`UPDATE clubs SET name = ?`, ['"><script>x</script>']);
  const code = (await org('GET', '/api/me')).body.club.inviteCode;
  const html = withShare(shell, await shareFor(db, `https://stoa.test/join/${code}`, {}));
  assert.ok(!html.includes('<script>x'));
  assert.match(html, /Join &quot;&gt;&lt;script&gt;/);
});

test('a reader page is named only when it is public', async () => {
  const { db, person } = setup();
  const { org } = await newClub(person);
  const page = await org('PATCH', '/api/me/reader', { public: true, handle: 'rowan-reads' });
  assert.equal(page.status, 200);
  const card = await shareFor(db, 'https://stoa.test/@rowan-reads', { SITE_URL: 'https://stoareads.com' });
  assert.equal(card.title, 'Rowan reads, on Stoa');
  await org('PATCH', '/api/me/reader', { public: false });
  const hidden = await shareFor(db, 'https://stoa.test/@rowan-reads', { SITE_URL: 'https://stoareads.com' });
  assert.equal(hidden.title, 'Stoa: pick books, plan gatherings and keep what your club has read');
});

test('the signed-out page title in the browser uses the same line, and the old porch tagline reads as unset', async () => {
  const { readFileSync } = await import('node:fs');
  const brand = readFileSync(new URL('../public/brand.js', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const { SHARE_LINE } = await import('../src/share.js');
  assert.ok(brand.includes(`export const SHARE_LINE = '${SHARE_LINE}';`));
  assert.match(brand, /brand\.tagline === OLD_TAGLINE \? ''/);
  assert.match(app, /: `\$\{appName\(\)\}: \$\{SHARE_LINE\}`;/);
});

test("a club's own address previews with the club's logo, and Stoa's address never does", async () => {
  const { db, person } = setup();
  const { org } = await newClub(person);
  const me = (await org('GET', '/api/me')).body;
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal((await org('PUT', '/api/brand', { overrides: { logo: { image: png } } })).status, 200);
  const env = { SITE_URL: 'https://stoareads.com', HOME_CLUB: me.club.id };
  const card = await shareFor(db, 'https://club.test/', env);
  assert.match(card.image, /^https:\/\/club\.test\/api\/brand\/logo\.png\?v=[a-z0-9]+$/);
  const html = withShare(shell, card, env);
  assert.match(html, /property="og:image:width" content="256"/);
  assert.match(html, /name="twitter:card" content="summary"/);
  assert.match(html, /<link rel="apple-touch-icon" href="\/api\/brand\/logo\.png\?v=[a-z0-9]+" \/>/);
  const invite = await shareFor(db, `https://club.test/join/${me.club.inviteCode}`, env);
  assert.equal(invite.image, card.image);
  // The same club seen from Stoa's own address, and a club site with no upload, keep Stoa's cards.
  const stoa = await shareFor(db, 'https://stoareads.app/', { SITE_URL: 'https://stoareads.com' });
  assert.match(stoa.image, /\/img\/og\.png/);
  assert.match(withShare(shell, stoa), /href="\/icons\/apple-touch-icon\.png"/);
  await org('PUT', '/api/brand', { overrides: { logo: { image: null } } });
  assert.match((await shareFor(db, 'https://club.test/', env)).image, /\/img\/og\.png/);
});

test('a reader page asks search engines not to index it; other pages don’t (public shelves, #699)', async () => {
  const { db } = setup();
  const card = await shareFor(db, 'https://stoareads.com/@nobody', { SITE_URL: 'https://stoareads.com' });
  assert.equal(card.robots, 'noindex, nofollow');
  assert.match(shareTags(card), /<meta name="robots" content="noindex, nofollow" \/>/);
  const home = await shareFor(db, 'https://stoareads.com/', { SITE_URL: 'https://stoareads.com' });
  assert.doesNotMatch(shareTags(home), /name="robots"/);
});
