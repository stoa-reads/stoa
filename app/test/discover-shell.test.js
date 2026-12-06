// Discover on the app (SPEC-DISCOVER-SYSTEM §10): the shared copies stay exact, the links land where Juno ruled, and
// Ways in and Subjects are the same lists as stoareads.com's.
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
  FILES,
  ONBOARDING_FILES,
  LIBRARY_FILES,
  drift,
  driftAll,
  bestNow,
  bestModule,
  featureAt,
} from '../scripts/discover-sync.js';
import { appHref, waysInHtml, subjectsHtml, forgetRecent, RECENT_KEY, byTopic } from '../public/discover-shell.js';
import { SUBJECT_LINKS, MORE_COLLECTIONS } from '../public/discover/discover-parts.mjs';
import { GENRES, ALL_GENRES_HREF } from '../public/discover/genres.mjs';
import { viewName } from '../public/discover-search.js';
import { collectionAddress } from '../public/collections-page.js';
import { LISTS, FEATURE } from '../public/discover-best.js';

const SITE = 'https://stoareads.com';

test('the shared copies match their manifest, byte for byte (never edit them here)', () => {
  assert.deepEqual(drift(), []);
  assert.deepEqual(driftAll(), []);
  const o = JSON.parse(readFileSync(new URL('../public/onboarding/MANIFEST.json', import.meta.url), 'utf8'));
  assert.equal(o.commit, JSON.parse(readFileSync(new URL('../public/discover/MANIFEST.json', import.meta.url), 'utf8')).commit);
  assert.deepEqual(Object.keys(o.files).sort(), Object.keys(ONBOARDING_FILES).sort());
  const m = JSON.parse(readFileSync(new URL('../public/discover/MANIFEST.json', import.meta.url), 'utf8'));
  assert.match(m.commit, /^[0-9a-f]{40}$/);
  assert.deepEqual(Object.keys(m.files).sort(), Object.keys(FILES).sort());
  // My books, from .com's shared/library/ at the same commit (M0 onward: the app never edits it here).
  const l = JSON.parse(readFileSync(new URL('../public/library/MANIFEST.json', import.meta.url), 'utf8'));
  assert.equal(l.commit, m.commit);
  assert.deepEqual(Object.keys(l.files).sort(), Object.keys(LIBRARY_FILES).sort());
});

test('Best of the year is the one the index gives, written by the sync', async () => {
  const src = readFileSync(new URL('../public/discover-best.js', import.meta.url), 'utf8');
  const best = await bestNow(new Date(Date.UTC(2026, 10, 9)));
  assert.equal(src, bestModule(best, LISTS, FEATURE));
  assert.equal(best.label, 'Best of 2026');
});

test('Stoa’s best, New, searches and the lists the app draws stay in the app; genres and the rest open stoareads.com', () => {
  // Genres v2 (Juno, 07:40 UTC Nov 12): every /subject/ address is a genre page on stoareads.com, the old subjects' too.
  for (const s of SUBJECT_LINKS) assert.equal(appHref(s.href, SITE), `${SITE}${s.href}`);
  for (const g of GENRES) assert.equal(appHref(g.href, SITE), `${SITE}${g.href}`);
  assert.equal(appHref('/subject/psychology', SITE), 'https://stoareads.com/subject/psychology');
  // "All genres" opens the app's Discover at its Genres block.
  assert.equal(appHref(ALL_GENRES_HREF, SITE), '/discover#genres');
  assert.equal(appHref('/discover?ranked=1', SITE), '/discover?ranked=1');
  assert.equal(appHref('/discover?published=5y', SITE), '/discover?published=5y');
  assert.equal(appHref('/browse?q=roman%20history', SITE), '/discover?q=roman%20history');
  assert.equal(appHref('/collection/prizes', SITE), 'https://stoareads.com/collection/prizes');
  // Item 6: the collection, prize and Best of pages the app has rows for are drawn here, pages and all.
  assert.equal(appHref('/best/2026', SITE), '/best/2026');
  assert.equal(appHref('/collection/picks/page/2#list', SITE), '/collection/picks/page/2#list');
  assert.equal(appHref('/prize/cundill-history-prize', SITE), '/prize/cundill-history-prize');
  assert.equal(appHref('/best/tech-picks', SITE), '/best/tech-picks');
  assert.equal(appHref('/best/1950', SITE), 'https://stoareads.com/best/1950');
  assert.equal(appHref('/prize/cundill-history-prize/page/2', SITE), 'https://stoareads.com/prize/cundill-history-prize/page/2');
  assert.equal(appHref('/collection/long-reads', SITE), 'https://stoareads.com/collection/long-reads');
  assert.equal(appHref('/save/spqr?from=/best/2026', SITE), '/save/spqr?from=/best/2026');
  assert.equal(appHref('/finished/spqr?from=/best/2026', SITE), '/finished/spqr?from=/best/2026');
  assert.equal(appHref('/book/spqr', SITE), 'https://stoareads.com/book/spqr');
  for (const c of MORE_COLLECTIONS) assert.ok(appHref(c.href, SITE).startsWith(collectionAddress(c.href) ? '/' : SITE));
});

test('Ways in and Subjects are stoareads.com’s lists, in its order', () => {
  const ways = [...waysInHtml().matchAll(/<span class="wi-l">([^<]+)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(ways, [
    'Recommended in tech',
    'Best of business',
    'Technology and AI',
    'Investing and markets',
    'Stoa’s top 40',
    'Best of the 2020s',
    'Best of 2026',
    'A modern Stoic path',
  ]);
  const subjects = [...subjectsHtml().matchAll(/<a href="[^"]+">([^<]+)<\/a>/g)].map((m) => m[1]);
  assert.deepEqual(
    subjects,
    SUBJECT_LINKS.map((s) => s.label),
  );
  assert.equal(subjects.length, 13);
  assert.match(subjectsHtml({ collapse: true }), /<summary>All 13 subjects<\/summary>/);
});

test('a filtered list is named by its label, never its id', () => {
  const core = { subjects: { mind: { label: 'Psychology' }, philosophy: { label: 'Philosophy and religion' } } };
  const s = (o) => ({ q: '', subjects: [], published: '', ...o });
  assert.equal(viewName(s({ subjects: ['mind'] }), core), 'Psychology');
  assert.equal(viewName(s({ subjects: ['philosophy'] }), core), 'Philosophy and religion');
  assert.equal(viewName(s({ ranked: true }), core), 'Stoa’s best');
  assert.equal(viewName(s({ published: '5y' }), core), 'New and worth reading');
  assert.equal(viewName(s({ q: 'rome', subjects: ['mind'] }), core), '');
});

test('only stoareads.app gets the doors; a club’s own address keeps its plain Discover link', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /hosted\(\) && shell\s*\? doors\(\)\.dropdown\(/);
  assert.match(app, /if \(hosted\(\) && shell && !document\.querySelector\('\.site-header > \.hd-s'\)\)/);
  const lobby = readFileSync(new URL('../public/lobby.js', import.meta.url), 'utf8');
  // Home's doors are SPEC-HOME's cover cards and tiles now, on stoareads.app only (home-top.js).
  assert.match(
    lobby,
    /const hostedHome = \(config, navigate, me\) => \(config\.site && !config\.home \? homeTop\(\{ navigate, me \}\) : null\);/,
  );
  assert.equal((lobby.match(/= hostedHome\(config, navigate, me\) \|\|/g) || []).length, 2, 'both homes');
  assert.doesNotMatch(lobby, /doorsSection/);
});

test('the Society and For you stay in the app; signing out forgets recent searches and "Haven’t read it" skips (Forge, #239, .com #359)', () => {
  assert.equal(appHref('/society', SITE), '/society');
  assert.equal(appHref('/for-you', SITE), '/for-you');
  const sheet = readFileSync(new URL('../public/discover/search-sheet.js', import.meta.url), 'utf8');
  assert.match(sheet, new RegExp(`const KEY = '${RECENT_KEY}';`));
  const onboarding = readFileSync(new URL('../public/onboarding/onboarding.js', import.meta.url), 'utf8');
  assert.match(onboarding, /const SKIP_KEY = 'stoa\.rate-nudge\.skipped';/, 'the key sign-out clears is the strip’s own');
  const store = new Map([
    [RECENT_KEY, '["rome"]'],
    ['stoa.rate-nudge.skipped', '["spqr"]'],
    ['other', 'x'],
  ]);
  forgetRecent({ removeItem: (k) => store.delete(k) });
  assert.deepEqual([...store.keys()], ['other']);
  // Every sign-out goes through api('POST', '/api/logout'): Me, Settings and the club pages (Vera, #239).
  const ui = readFileSync(new URL('../public/ui.js', import.meta.url), 'utf8');
  assert.match(
    ui,
    /export async function api\(method, path, body, \{ timeoutMs = method === 'GET' \? READ_DEADLINE : 0 \} = \{\}\) \{\n\s*if \(path === '\/api\/logout'\) forgetRecent\(\);/,
  );
});

test('no catalog total on a filtered view, and the search placeholder matches stoareads.com (Juno on app #239)', () => {
  const src = readFileSync(new URL('../public/discover-search.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /Ranked so far/);
  // The one shared field (SPEC-SEARCH-BAR §2): its placeholders are discover-parts.mjs's, the same as stoareads.com's.
  assert.match(src, /searchField\(\{ id: 'find-q'/);
  assert.doesNotMatch(src, /Title, author or goal/);
});

test('every sign-out in public/ goes through api(), which forgets recent searches first (Forge, Vera, #239)', () => {
  const files = readdirSync(new URL('../public/', import.meta.url), { recursive: true }).filter((f) => /\.m?js$/.test(f));
  let calls = 0;
  for (const f of files) {
    if (f === 'ui.js') continue;
    const src = readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
    for (const m of src.matchAll(/[^\n]*\/api\/logout[^\n]*/g)) {
      calls += 1;
      assert.match(m[0], /\bapi\('POST', '\/api\/logout'\)/, `${f}: ${m[0].trim()}`);
    }
  }
  assert.ok(calls >= 2);
  // On stoareads.com, signOut() posts to the site's /logout instead, and forgets recent searches itself first.
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(BASE\) \{\s*forgetRecent\(\);\s*dropDraft\(\);/);
});

test('search step 4: Go to’s topics come from the app’s own synced copy of .com’s file, same origin', async () => {
  const { FILES } = await import('../scripts/discover-sync.js');
  assert.equal(FILES['related-topics.json'], 'site/related-topics.json');
  const j = JSON.parse(readFileSync(new URL('../public/discover/related-topics.json', import.meta.url), 'utf8'));
  const pages = Object.values(j.pages);
  assert.ok(pages.length > 20 && pages.every((t) => t.href.startsWith('/subject/') && t.label));
  const shell = readFileSync(new URL('../public/discover-shell.js', import.meta.url), 'utf8');
  assert.match(shell, /export const TOPICS_URL = '\/discover\/related-topics\.json';/);
  assert.match(shell, /fillListCounts\(d, counts\);\s*return m\.wireSheet\(d, \{ \.\.\.o, topicsUrl: TOPICS_URL \}\);/);
});

test('search step 4: Go to names the lists the app serves, counted as .com counts them (WS-57: "stoic" finds The Stoics)', async () => {
  const { listCount, SHEET_LIST_ROWS } = await import('../public/discover-shell.js');
  const count = (id) =>
    listCount(JSON.parse(readFileSync(new URL(`../public/collections/rows/collection/${id}.json`, import.meta.url), 'utf8')));
  // .com's build counts: The Stoics 7, A modern Stoic path 18 (every stage), Start here 11.
  assert.deepEqual(Object.fromEntries(SHEET_LIST_ROWS.map((id) => [id, count(id)])), {
    'the-stoics': 7,
    'modern-stoic-path': 18,
    'start-here': 11,
  });
  assert.equal(listCount(null), 0);
  // Every list the app counts is one the shared sheet can name (SHEET_LISTS).
  const parts = readFileSync(new URL('../public/discover/discover-parts.mjs', import.meta.url), 'utf8');
  for (const id of SHEET_LIST_ROWS) assert.match(parts, new RegExp(`id: '${id}'`));
});

test('SPEC-CLUBS-MENU §5: the app header’s "Clubs" is the link plus the shared Your clubs chevron, as on .com', async () => {
  const { FILES } = await import('../scripts/discover-sync.js');
  assert.equal(FILES['clubs-menu.js'], 'shared/discover/clubs-menu.js');
  const shell = readFileSync(new URL('../public/discover-shell.js', import.meta.url), 'utf8');
  assert.match(shell, /import \{ wireClubsMenu \} from '\.\/discover\/clubs-menu\.js';/);
  // The .com markup: the link, a 44 px chevron that controls #cm, and the panel.
  assert.match(shell, /class="hd-dm-b" type="button" aria-expanded="false" aria-controls="cm" aria-label="Your clubs"/);
  assert.match(shell, /<div class="dm cm" id="cm" hidden><\/div>/);
  // Under 900 px the chevron opens the app's sheet before the shared list sees the click.
  assert.match(shell, /if \(wide\(\)\) return;\s*e\.stopImmediatePropagation\(\);\s*onPhone\(\);/);
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const nav = app.slice(app.indexOf('function setHeader('), app.indexOf('// stoareads.app: Discover with its dropdown'));
  assert.match(
    nav,
    /: hosted\(\) && shell\s*\? \/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*shell\.clubsDropdown\(\{/,
    'with or without a club, on stoareads.app and the one site',
  );
  assert.match(nav, /load: \(\) => clubsOrFail\(me\),/);
  assert.match(nav, /switchTo: \(c\) => api\('POST', '\/api\/me\/switch', \{ memberId: c\.memberId \}\)/);
  assert.match(nav, /here: BASE \? '\/clubs' : '\/club'/);
  assert.match(nav, /onPhone: \(\) => openClubSheet\(me, \{ hosted: true, away \}\)/);
  // A club's own address keeps its own item, untouched.
  assert.match(nav, /hasClub && config\.home\s*\? link\(to\.club, 'Club'/);
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.match(sw, /'\/discover\/clubs-menu\.js',/);
});

test('Juno on #357: the app’s club sheet draws one hairline under the clubs; a club’s own site keeps its sheet', () => {
  const mobile = readFileSync(new URL('../public/mobile.js', import.meta.url), 'utf8');
  assert.match(mobile, /class: hosted \? 'sheet-list club-sheet-more club-sheet-ways' : 'sheet-list club-sheet-more'/);
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.club-switch\.in-sheet:not\(\[hidden\]\) ~ \.club-sheet-ways \{\s*border-top: 0;\s*\}/);
});

test('Vera on #357: one /api/me/clubs per page, shared by the header’s list and yourClubs; only the list sees a failure', () => {
  const clubs = readFileSync(new URL('../public/clubs.js', import.meta.url), 'utf8');
  assert.equal((clubs.match(/api\('GET', '\/api\/me\/clubs'[,)]/g) || []).length, 1);
  assert.match(clubs, /cached = asked\.catch\(\(\) => \[\]\);/);
  assert.match(clubs, /export function yourClubs\(me\) \{\s*clubsOrFail\(me\);\s*return cached;/);
});

// Topic lists: Discover's "By topic" lists .com's topic lists, in Ways in's style,
// drawn in the app (their rows ship), then "All lists" on stoareads.com.
test('By topic lists the synced topic lists, then All lists; the main lists stay in Ways in', () => {
  const topics = LISTS.filter((l) => l.group === 'topic');
  assert.ok(topics.length >= 1, 'site #698 ships topic lists');
  const html = byTopic('dd');
  assert.match(html, /^<h2 class="sh" id="dd-t">By topic<\/h2><ul class="wi">/);
  for (const t of topics) {
    assert.ok(html.includes(`href="/best/${t.slug}"`), t.slug);
    assert.equal(appHref(`/best/${t.slug}`, SITE), `/best/${t.slug}`, `${t.slug} draws in the app`);
  }
  assert.match(html, /<a href="\/best"><span class="wi-l">All lists<\/span>/);
  assert.equal(appHref('/best', SITE), 'https://stoareads.com/best');
  for (const t of topics) assert.ok(!waysInHtml().includes(`/best/${t.slug}"`), `${t.slug} is not a Ways in item`);
});

test('the featured Best of comes from .com’s data/home-feature.json and its /best/<year> page, or is null', () => {
  const row = (i) => ({
    id: `b-${i}`,
    title: `B ${i}`,
    by: 'A',
    year: 2026,
    path: `/book/b-${i}`,
    cover: '1',
    subject: 'mind',
    proof: 'Recommended by X',
    saveable: true,
    why: null,
  });
  const files = (cfg, n) => ({
    'data/home-feature.json': JSON.stringify(cfg),
    'site/best/2026/rows.json': JSON.stringify({
      v: 1,
      kind: 'best',
      year: 2026,
      rows: Array.from({ length: n }, (_, i) => row(i)),
    }),
  });
  const gitOf = (f) => (_show, ref) => {
    const path = ref.slice(ref.indexOf(':') + 1);
    if (!(path in f)) throw new Error('no such file');
    return Buffer.from(f[path]);
  };
  const best = { href: '/best/2026', label: 'Best of 2026', year: 2026, n: 17 };
  const on = { on: true, year: 2026, dek: 'The line.' };
  const f = featureAt(gitOf(files(on, 20)), 'c', best);
  assert.deepEqual(Object.keys(f), ['href', 'label', 'dek', 'year', 'rows']);
  assert.equal(f.rows.length, 8);
  // Only what the band draws and Want to read takes: no proof text rides along to every page.
  assert.deepEqual(f.rows[0], {
    id: 'b-0',
    title: 'B 0',
    by: 'A',
    year: 2026,
    path: '/book/b-0',
    cover: '1',
    subject: 'mind',
    saveable: true,
  });
  assert.equal(featureAt(gitOf(files({ ...on, on: false }, 20)), 'c', best), null);
  assert.equal(featureAt(gitOf(files({ ...on, year: 2025 }, 20)), 'c', best), null);
  assert.equal(featureAt(gitOf(files(on, 4)), 'c', best), null);
  assert.equal(featureAt(gitOf({}), 'c', best), null);
  assert.equal(featureAt(gitOf(files(on, 20)), 'c', null), null);
});

test('Discover’s Ways in leaves out Best of the year while its band shows, as Home does (Juno on #706)', async () => {
  const { discoverWays } = await import('../public/discover-shell.js');
  const { getFeature } = await import('../public/discover/discover-parts.mjs');
  const f = getFeature();
  const all = discoverWays();
  const items = (h) => (h.match(/<li>/g) || []).length;
  if (!f) return assert.equal(discoverWays({ band: true }), all);
  assert.match(all, new RegExp(`<li><a href="${f.href}">`));
  const less = discoverWays({ band: true });
  assert.doesNotMatch(less, new RegExp(`href="${f.href}"`));
  assert.equal(items(less), items(all) - 1);
  assert.equal(less, all.replace(new RegExp(`<li><a href="${f.href}">[\\s\\S]*?</li>`), ''));
});

test('role lists (site #714) sync as group "people" and stay out of the menus, the sheet and Home’s tiles', async () => {
  const { LISTS: synced } = await import('../public/discover-best.js');
  const { waysItems, topicItems, getLists } = await import('../public/discover/discover-parts.mjs');
  const people = synced.filter((l) => l.group === 'people');
  for (const l of people) {
    assert.match(l.slug, /-recommend$/);
    assert.ok(l.n >= 8);
    assert.ok(getLists().some((x) => x.href === `/best/${l.slug}` && x.group === 'people'));
  }
  const shown = new Set([...waysItems(undefined, true), ...topicItems()].map((w) => w.href));
  for (const l of people) assert.ok(!shown.has(`/best/${l.slug}`), l.slug);
});
