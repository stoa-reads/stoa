// The app home's cover-led top (SPEC-HOME, UX audit P0 3): .com's home rows, drawn by the shared home.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check } from '../public/collections/collections.mjs';
import { todaysHome, bestRows, homeHtml, featureHtml, VALUE_LINE } from '../public/home-top.js';
import { FEATURE } from '../public/discover-best.js';
import { getFeature, setFeature } from '../public/discover/discover-parts.mjs';
import { FEATURE_MAX, FEATURE_MIN } from '../public/discover/home.mjs';

// As loadHome() hands it over: the rows, plus each genre's tile book from the rows' own "genres" (site #446).
const rows = JSON.parse(readFileSync(new URL('../public/collections/home-rows.json', import.meta.url), 'utf8'));
const data = { ...check(rows), genres: rows.genres };
const DAY = 86400000;

test('the day’s home is .com’s: UTC day number mod the number of homes', () => {
  const n = data.homes.length;
  assert.ok(n > 0);
  assert.equal(todaysHome(data, 0), data.homes[0]);
  assert.equal(todaysHome(data, 5 * DAY + 3600e3), data.homes[5 % n]);
  assert.equal(todaysHome(data, n * DAY), data.homes[0]);
  assert.equal(todaysHome({ homes: [] }), null);
});

test('Stoa’s best never repeats Today’s book and shows at most 12', () => {
  for (const home of data.homes) {
    const rows = bestRows(data, home);
    assert.ok(rows.length <= 12);
    assert.ok(!rows.some((r) => r.id === home.lead));
    assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
  }
});

test('the markup: hero, Stoa’s best, eight Ways in cards (stoareads.com’s lists) and the lead eight Genre tiles, every cover never blank', () => {
  const { hero, rest } = homeHtml(data, 0);
  assert.match(hero, new RegExp(`<h1 id="v-title">${VALUE_LINE}</h1>`));
  assert.match(hero, /<form class="big-q sf" role="search" action="\/discover"/);
  assert.doesNotMatch(hero, /<button type="submit">Search<\/button>/);
  assert.match(hero, /class="dh-try"/);
  assert.match(rest, /class="w sec dh-best"/);
  // Ways in leaves out the tile the Best of the year band already shows (site #713).
  assert.equal((rest.match(/class="dh-way"/g) || []).length, getFeature() ? 7 : 8);
  // SPEC-GENRES-SWITCH §2: the lead eight as tiles, then one row to all 19 on Discover.
  assert.equal((rest.match(/class="dh-sj"/g) || []).length, 8);
  assert.match(rest, /<p class="dh-all"><a href="\/discover#genres">All genres<\/a><\/p>/);
  assert.match(rest, /id="sj">Genres</);
  // Every lead genre has its tile book, so no tile is drawn without a cover box.
  assert.equal((rest.match(/<span class="dh-sc" aria-hidden="true"><\/span>/g) || []).length, 0);
  assert.doesNotMatch(rest + hero, /…/);
  // Each cover box carries its typeset fallback under the image.
  assert.equal((rest.match(/class="cov cv-box/g) || []).length, (rest.match(/class="cv-none"/g) || []).length);
});

test('home shows it on stoareads.app only, and Next up leads under the hero', () => {
  const lobby = readFileSync(new URL('../public/lobby.js', import.meta.url), 'utf8');
  const home = lobby.slice(lobby.indexOf('export function noClubHome('), lobby.indexOf('/**\n * Home for a member'));
  assert.ok(home.indexOf('    top,') < home.indexOf('    books,'));
  assert.ok(home.indexOf('    books,') < home.indexOf('homeNudge(m'));
  // What sits under your books shows once they've drawn, so nothing moves (CLS).
  assert.match(home, /underBooks\(\s*books,/);
  assert.match(lobby, /books\.ready\.finally\(\(\) => after\.classList\.remove\('home-wait'\)\)/);
  assert.ok(home.indexOf('homeNudge(m') < home.indexOf('    rest,'));
  // The shared rails replaced the hand-picked shelves (WS-57); every topic and "Pick one for me" stay under them.
  assert.doesNotMatch(lobby, /shelfRow\(/);
  assert.match(lobby, /homeMore\(navigate\)/);
  assert.match(lobby, /'Pick one for me'/);
  assert.doesNotMatch(lobby, /not an algorithm/);
  assert.doesNotMatch(lobby, /'Find something good'/);
});

test('one search on Home: your books add through My books’ own sheet, never a second field (Juno, #266)', () => {
  const lobby = readFileSync(new URL('../public/lobby.js', import.meta.url), 'utf8');
  const books = lobby.slice(lobby.indexOf('function homeBooks('), lobby.indexOf('function underBooks('));
  assert.doesNotMatch(books, /bookSearch\(/);
  assert.match(books, /navigate\(`\$\{shelfPath\(\)\}\?add=reading`\)/);
  assert.match(books, /'What are you reading\?'/);
  // WS-57 (Vera): by hand and import keep their paths from Home.
  assert.match(books, /'Add it by hand'/);
  assert.match(books, /byHandForm\(/);
  assert.match(books, /href: '\/me\/import'/);
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /for \(const d of document\.querySelectorAll\('dialog\[open\]'\)\) d\.close\(\);/);
  assert.match(lobby, /h\('a', \{ class: 'home-all', href: '\/discover'/);
  const reading = readFileSync(new URL('../public/reading.js', import.meta.url), 'utf8');
  assert.match(reading, /get\('add'\) === 'reading'\) openAddOnce\(lib\)/);
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  for (const sel of ['.see-all {', '.link-button.home-add {', 'a.home-import {', '.home-shelves-foot .link-button {'])
    assert.match(css.slice(css.indexOf(sel), css.indexOf('}', css.indexOf(sel))), /min-height: var\(--tap\)/, sel);
});

test('My books opens the Add sheet once the shelf draws, and drops ?add from the address', async () => {
  const calls = [];
  const saved = { history: globalThis.history, location: globalThis.location, MutationObserver: globalThis.MutationObserver };
  globalThis.location = { pathname: '/me/shelf', hash: '' };
  globalThis.history = { state: null, replaceState: (_s, _t, url) => calls.push(url) };
  let fire;
  globalThis.MutationObserver = class {
    constructor(cb) {
      fire = cb;
    }
    observe() {}
    disconnect() {
      calls.push('disconnect');
    }
  };
  let btn = null;
  const lib = { querySelector: (s) => (s === '.lib-add' ? btn : null) };
  const { openAddOnce } = await import('../public/open-add.js');
  try {
    openAddOnce(lib, 0);
    btn = { click: () => calls.push('click') };
    fire();
    assert.deepEqual(calls.slice(0, 3), ['/me/shelf', 'click', 'disconnect']);
  } finally {
    Object.assign(globalThis, saved);
  }
});

test('Home draws the shared rails under the subjects: Today’s book, Award winners, the path, Recently published, Start here', () => {
  for (let d = 0; d < data.homes.length; d += 1) {
    const now = d * DAY;
    // The Best of the year band shows its own list's books, as on .com; the dedupe is the sections under it.
    const rest = homeHtml(data, now).rest.replace(/<section class="w sec dh-best dh-feat"[\s\S]*?<\/section>/, '');
    const home = todaysHome(data, now);
    const at = (s) => rest.indexOf(s);
    assert.ok(at('aria-labelledby="sj"') < at('class="w sec td-r"'), `home ${d}: Today’s book after Subjects`);
    if (home.lead) assert.match(rest, new RegExp(`<li class="brow" data-book-id="${home.lead}"`));
    for (const id of ['aw', 'rp', 'sh']) assert.ok(at(`aria-labelledby="${id}"`) > 0, `home ${d}: rail ${id}`);
    // Each book once on the whole of Home, and no rail book repeats one in Stoa's best (.com's dedupe).
    const ids = [...rest.matchAll(/data-book-id="([^"]+)"/g)].map((m) => m[1]);
    const best = [...rest.slice(0, at('class="w sec td-r"')).matchAll(/href="\/book\/([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, `home ${d}: a book twice on the rails`);
    for (const id of ids) assert.ok(!best.includes(id), `home ${d}: ${id} in Stoa’s best and on a rail`);
  }
});

test('the rails’ actions are Want to read and I’ve read it on the app’s own pages, and only for books the app can save', () => {
  const { rest } = homeHtml(data, 0);
  const home = todaysHome(data, 0);
  for (const id of [...home.awards, ...home.recent, ...home.start]) {
    const r = data.rows[id];
    const li = rest.slice(rest.indexOf(`data-book-id="${id}"`)).split('</li>')[0];
    if (r.saveable) {
      assert.match(li, new RegExp(`<a class="sv-s" href="/save/${id}\\?from=/book/${id}"`));
      assert.match(li, new RegExp(`<a class="ri" href="/finished/${id}\\?from=/book/${id}"`));
    } else assert.match(li, /<div class="sv-ri"><\/div>/);
  }
  // No Buy in the app until its rows carry a direct Amazon link (never a search).
  assert.doesNotMatch(rest, /buy-l|amazon\./);
});

test('Best of the year up front (site #713): the band first on Home, from .com’s own /best/<year> page, while .com features it', () => {
  const f = getFeature();
  const { rest } = homeHtml(data, 0);
  if (!FEATURE) {
    assert.equal(f, null);
    assert.doesNotMatch(rest, /dh-feat/);
    return;
  }
  assert.deepEqual(f, { href: FEATURE.href, label: FEATURE.label });
  assert.ok(FEATURE.rows.length >= FEATURE_MIN && FEATURE.rows.length <= FEATURE_MAX);
  // First under the reader's own blocks, ahead of Stoa's best, with its line and See all to the year's page.
  assert.ok(rest.startsWith('<section class="w sec dh-best dh-feat" aria-labelledby="bf">'));
  const band = rest.slice(0, rest.indexOf('</section>'));
  assert.match(band, new RegExp(`<h2 class="sh" id="bf">${FEATURE.label}</h2><a href="${FEATURE.href}">See all</a>`));
  assert.match(band, /<p class="dh-dek">The year’s best nonfiction, ranked on evidence we can cite\.<\/p>/);
  assert.deepEqual(
    [...band.matchAll(/href="(\/book\/[^"]+)"/g)].map((m) => m[1]),
    FEATURE.rows.map((r) => r.path),
  );
  // Ways in has no tile for it; the rest of the year's lists keep theirs.
  assert.doesNotMatch(rest.slice(rest.indexOf('aria-labelledby="wy"')), new RegExp(`class="dh-way" href="${FEATURE.href}"`));
  // Off on .com, and nothing shows: no band, and Ways in has its eight.
  setFeature(null);
  try {
    assert.equal(featureHtml(), '');
    const off = homeHtml(data, 0).rest;
    assert.doesNotMatch(off, /dh-feat/);
    assert.equal((off.match(/class="dh-way"/g) || []).length, 8);
  } finally {
    setFeature(FEATURE);
  }
});
