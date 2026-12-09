// PROPOSAL-CLUBS-CONNECTED P1 #1 (SPEC-MY-SHELF-AND-CLUBS §3d): Discover has a door into clubs, and "Start a club"
// signed out is a sign-up that says so and returns the reader to /clubs/new.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readWithOthers, READ_WITH_OTHERS } from '../scripts/gallery-browse.mjs';
import { clubBound, START_CLUB, targetOf } from '../scripts/sign-in/client.mjs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('Discover ends with Read with others: the line, Find a club and Start a club', () => {
  const s = readWithOthers();
  assert.equal(READ_WITH_OTHERS.title, 'Read with others');
  assert.equal(READ_WITH_OTHERS.line, 'A club picks a book, or everyone brings their own, then you meet.');
  // DZ-1 (D10, PL19): the band that closes the page, like Home's invitation; Find a club a secondary button.
  assert.match(s, /<section class="w sec dz-club" aria-labelledby="dz-r" data-with-others><div class="invite"><div><h2 class="sh" id="dz-r">Read with others<\/h2><p class="dz-club-l">A club picks a book, or everyone brings their own, then you meet\.<\/p><\/div>/);
  assert.match(s, /<a class="dz-btn2 dz-club-find" href="\/explore">Find a club<\/a>/);
  // Signed out, the sign-up on the way to /clubs/new; signed in, /clubs/new itself; in a club, Start another club.
  assert.match(s, /<a class="dz-club-new" href="\/start\?to=%2Fclubs%2Fnew" data-signed-out-only>Start a club<\/a>/);
  assert.match(s, /<a class="dz-club-new" href="\/clubs\/new" data-signed-in-only>Start a club<\/a>/);
  assert.match(s, /<a class="dz-club-more" href="\/clubs\/new" data-signed-in-only>Start another club<\/a>/);
  const css = read('site/css/reading-room.css');
  assert.ok(css.includes('.dz-club[data-in-a-club] :is(.dz-club-l,.dz-club-find,.dz-club-new),.dz-club:not([data-in-a-club]) .dz-club-more{display:none}'));
  const site = read('site/site.js');
  assert.match(site, /clubsDoor\.toggleAttribute\('data-in-a-club', clubs\.length > 0\)/);
  assert.match(site, /if \(clubsDoor && signedIn\(\)\)/);
  if (fs.existsSync(new URL('../site/discover/index.html', import.meta.url))) {
    const page = read('site/discover/index.html');
    assert.ok(page.includes('data-with-others'), 'on the built Discover');
    assert.ok(page.indexOf('class="find-list') < page.indexOf('id="dz-r"') && page.indexOf('id="dz-r"') < page.indexOf('</main>'), 'after the list, at the end');
  }
});

test('/start?to=/clubs/new reads Start a club, keeps the one button, and returns to /clubs/new', () => {
  assert.deepEqual({ ...START_CLUB }, { title: 'Start a club', lede: 'First, a free account. Then name your club and invite people.' });
  assert.equal(targetOf('?to=%2Fclubs%2Fnew'), '/clubs/new');
  assert.ok(clubBound(targetOf('?to=%2Fclubs%2Fnew')));
  for (const t of ['/', '/clubs', '/clubs/newx', '/discover']) assert.ok(!clubBound(t), t);
  const js = read('scripts/sign-in/client.mjs');
  assert.match(js, /const club = !paired && !keep && clubBound\(to\);/);
  assert.match(js, /\$\('\[data-create-title\]'\)\.textContent = START_CLUB\.title;/);
  // Invite-only reads "Stoa is invite-only" first (R3-111); otherwise the club title, else the account title.
  assert.match(js, /const created = !paired && inviteOnlyOf\(doc\) \? 'Stoa is invite-only' : club \? START_CLUB\.title : 'Create free account';/);
  assert.match(js, /doc\.title = m === 'create' \? `\$\{created\}, StoaReads`/);
  // The button string stays the single one.
  assert.ok(read('scripts/sign-in.mjs').includes('<button type="submit" disabled>Create free account</button>'));
});

test('P1 #3: the .com join door says Join the club, and lands in the club marked just joined', async () => {
  const { joinedHref } = await import('../scripts/sign-in/client.mjs');
  assert.equal(joinedHref('abcdefghij'), '/clubs/abcdefghij?joined=1');
  assert.equal(joinedHref('a/b'), '/clubs/a%2Fb?joined=1');
  const js = read('scripts/sign-in/client.mjs');
  assert.equal((js.match(/joinedHref\((?:r\.body|j\.body)\.club\.id\)/g) || []).length, 2, 'both ways in: sign in and join, and a new account');
  const page = read('scripts/sign-in.mjs');
  assert.ok(page.includes('<button type="submit" disabled>Join the club</button>'));
  assert.ok(!page.includes('Create account and join'));
});


test('the join door\'s switch: the question muted, the action the link (Juno), next to a "Join the club" button', () => {
  assert.ok(read('scripts/sign-in.mjs').includes('hidden>New to Stoa? <a href="?" data-swap>Join the club</a></p>'));
});

test('signed out, Clubs is Find a club (/explore) in the header and the phone menu; signed in, the Clubs menu', async () => {
  const { siteHeader } = await import('../shared/discover/site-header.mjs');
  const h = siteHeader({ current: '', app: '' });
  // The header runs in the bottom bar's order: Discover, Browse, Clubs (Juno, Dec 9 audit).
  assert.match(h, /<nav class="hd-nav" aria-label="Main"><span class="hd-dm"><a href="\/discover">Discover<\/a>[\s\S]*?<\/span><a href="\/browse">Browse<\/a><a href="\/explore" data-signed-out-only>Clubs<\/a><span class="hd-dm hd-cm" data-signed-in-only><a href="\/clubs">Clubs<\/a>/);
  assert.match(h, /<a class="pm-a" href="\/explore" data-signed-out-only>Clubs<\/a>\s*<a class="pm-a" href="\/discover">Discover<\/a>/);
  // Flex gaps, so the hidden twin takes none.
  const css = read('shared/discover/menu.css');
  assert.ok(css.includes('@media (min-width:900px){.hd-nav{display:flex;align-items:center;flex:none;column-gap:28px;white-space:nowrap}}'));
  assert.doesNotMatch(css, /\.hd-cm ?\+ ?\.hd-dm/);
});
