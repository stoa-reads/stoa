// Stoa’s book of the month on the built site (SPEC-BOOK-OF-MONTH §3, Vera's acceptance 1 to 4). Skips while no month
// has an entry; a fixture build checks it locally (STOA_BOTM_FILE, STOA_NOW).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { readBotm, currentBotm, pastBotm, monthLabel, botmBuyReady } from '../scripts/botm.mjs';
import { GALLERY_ONLY } from './mode.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const entries = readBotm();
const now = currentBotm(entries);
const skip = GALLERY_ONLY || !now || !existsSync(new URL('../site/index.html', import.meta.url));
const section = (html, cls) => {
  const i = html.indexOf(`${cls} bm-r"`);
  return i < 0 ? '' : html.slice(i, html.indexOf('</section>', i));
};
const bookHref = (sec) => /<a class="t-a" href="([^"]+)"/.exec(sec)?.[1];

test('Home: the book of the month is the hero’s card, Today’s book one line under it, no book twice (R3-96, Juno)', { skip }, () => {
  const homes = readdirSync(new URL('../site/_home/', import.meta.url)).filter((f) => /^\d+\.txt$/.test(f)).map((f) => read(`site/_home/${f}`));
  for (const html of homes) {
    const bm = section(html, 'dh-bmc');
    assert.ok(bm, 'the card is there');
    const hero = html.slice(html.indexOf('class="w dh-hero"'), html.indexOf('</section>', html.indexOf('class="dh-bmc bm-r"')));
    assert.ok(hero.includes('class="dh-bmc bm-r"'), 'in the hero');
    assert.doesNotMatch(html, /class="dh-hfan"/, 'no cover fan');
    assert.match(bm, /<h2 class="dh-bml" id="bm">Stoa’s book of the month for [A-Z][a-z]+<\/h2>/);
    assert.doesNotMatch(bm, /·|class="sg|stoa-grade/, 'no middle dot, no grade (R3-84)');
    assert.match(bm, new RegExp(`data-botm-month="${now.month}"`));
    assert.match(bm, /<a href="\/book-of-the-month">Past months<\/a>/);
    const href = bookHref(bm);
    assert.ok(href?.includes(now.book), href);
    if (!botmBuyReady(now.book)) assert.doesNotMatch(bm, /data-buy=|As an Amazon Associate/, 'no Buy until verified');
    const line = html.slice(html.indexOf('data-td-line'), html.indexOf('</section>', html.indexOf('data-td-line')));
    assert.match(line, /<span class="td-k" id="td">Today’s book:<\/span> <a class="t-a" href="[^"]+"><span class="td-t">/);
    assert.doesNotMatch(line, /<img|class="sv-|class="buy|class="sg/, 'one quiet line: no cover, tools, Buy or grade');
    assert.notEqual(bookHref(line), href, 'Today’s book is another book');
    assert.ok(html.indexOf('</section>', html.indexOf('class="w dh-hero"')) < html.indexOf('data-td-line') && html.indexOf('data-td-line') < html.indexOf('dh-best'), 'under the hero, above Stoa’s best');
    assert.ok((html.match(/As an Amazon Associate/g) || []).length <= 1, 'the disclosure once');
  }
  assert.ok(homes.length >= 10, `homes ${homes.length}`);
});

test('Discover: the row under the search field, above Ways in, and Ways in unchanged (no tile, Juno 14:28)', { skip: skip || !existsSync(new URL('../site/discover/index.html', import.meta.url)) }, () => {
  const html = read('site/discover/index.html');
  const bm = section(html, 'dz-s dh-sec');
  assert.ok(bm && bookHref(bm).includes(now.book));
  assert.ok(html.indexOf('class="big-q') < html.indexOf('dz-bm') && html.indexOf('dz-bm') < html.indexOf('id="dz-w"'));
  const ways = html.match(/<ul class="dh-ways dz-ways">([\s\S]*?)<\/ul>/)[1];
  assert.doesNotMatch(ways, /book-of-the-month/);
});

test('the pick’s book page carries the badge, linked to the archive', { skip }, () => {
  const home = read('site/index.html');
  const href = bookHref(section(home, 'dh-bmc'));
  const page = read(`site${href.replace(/\/?$/, '/')}index.html`);
  assert.match(page, new RegExp(`<p class="subj-l bm-b"><a href="/book-of-the-month">Stoa’s book of the month, ${monthLabel(now.month)}</a></p>`));
  assert.ok(page.indexOf('class="subj-l"') < page.indexOf('bm-b'), 'under the genre link');
});

test('the archive: every month so far, newest first, in the sitemap and not in the header', { skip }, () => {
  const html = read('site/book-of-the-month/index.html');
  const past = pastBotm(entries);
  assert.deepEqual([...html.matchAll(/<p class="tr n">([^<]+)</g)].map((m) => m[1]), past.map((e) => monthLabel(e.month)));
  assert.match(html, /<h1 id="bm-t">Stoa’s book of the month<\/h1>/);
  assert.ok(read('site/sitemap.xml').includes('/book-of-the-month'));
  assert.doesNotMatch(html.slice(html.indexOf('<header'), html.indexOf('</header>')), /book-of-the-month/, 'no header nav item');
  assert.doesNotMatch(html, /S[e]ph\b/); // no person's name on the page
});

test('every page with a Buy carries Amazon’s disclosure exactly once, with the first Buy (Juno)', { skip }, () => {
  const pages = [
    ...readdirSync(new URL('../site/_home/', import.meta.url)).filter((f) => /^\d+\.txt$/.test(f)).map((f) => `site/_home/${f}`),
    'site/discover/index.html',
    'site/book-of-the-month/index.html',
  ].filter((p) => existsSync(new URL(`../${p}`, import.meta.url)));
  for (const p of pages) {
    const html = read(p).replace(/<template[\s\S]*?<\/template>|<p class="find-amazon-note">[\s\S]*?<\/p>/g, '');
    const buy = html.indexOf('data-buy="');
    const notes = [...html.matchAll(/As an Amazon Associate I earn from qualifying purchases\./g)].map((m) => m.index);
    if (buy < 0) continue;
    assert.equal(notes.length, 1, `${p}: one disclosure`);
    const next = html.indexOf('data-buy="', buy + 1);
    assert.ok(notes[0] > buy && (next < 0 || notes[0] < next), `${p}: it follows the first Buy`);
  }
});

test('the pick shows the same cover as its book page on Home, Discover and the archive, never a typeset box when it has one (Vera B, #607)', { skip }, () => {
  const homes = readdirSync(new URL('../site/_home/', import.meta.url)).filter((f) => /^\d+\.txt$/.test(f)).map((f) => read(`site/_home/${f}`));
  const href = bookHref(section(homes[0], 'dh-bmc'));
  assert.ok(href, 'the pick links its book page');
  const page = read(`site${href.replace(/\/?$/, "/")}index.html`);
  const id = /covers\.openlibrary\.org\/b\/id\/(\d+)-|books\.google\.com\/books\/content\?id=([A-Za-z0-9_-]+)/.exec(page.slice(page.indexOf('class="bk-c"')));
  if (!id) return; // no cover for this book anywhere yet: the typeset box stands in everywhere alike
  const key = id[1] ? `/b/id/${id[1]}-` : `id=${id[2]}&`;
  const surfaces = [...homes.map((h) => section(h, 'dh-bmc')), section(read('site/discover/index.html'), 'dz-s dh-sec')];
  if (existsSync(new URL('../site/book-of-the-month/index.html', import.meta.url))) surfaces.push(read('site/book-of-the-month/index.html'));
  for (const s of surfaces) {
    assert.ok(s.includes(key), `the pick's cover ${key} is drawn`);
    assert.match(s, /<img [^>]*width="\d+" height="\d+"/, 'with its size set');
  }
});

test('a stale month never moves the page: the head names the month and the hero holds Today’s card, hidden, lazy (Vera B, #633 P2)', { skip }, () => {
  for (const p of ['site/index.html', 'site/discover/index.html']) {
    const html = read(p);
    const head = html.slice(0, html.indexOf('</head>'));
    assert.match(head, new RegExp(`<meta name="stoa-botm" content="${now.month}" />`), p);
    assert.ok(head.indexOf('name="stoa-botm"') < head.indexOf('src="/session-state.js"'), `${p}: the meta comes before session-state.js`);
  }
  const home = read('site/index.html');
  const hero = home.slice(home.indexOf('class="w dh-hero"'), home.indexOf('data-td-line'));
  const alt = /<section class="dh-bmc td-r dh-td-alt" aria-labelledby="td-c">[\s\S]*?<\/section>/.exec(hero)?.[0];
  assert.ok(alt, 'Today’s card in the hero');
  assert.match(alt, /loading="lazy"/);
  assert.doesNotMatch(alt, /fetchpriority|data-buy=/);
  const css = read('site/css/reading-room.css');
  assert.match(css, /\.dh-td-alt\{display:none\}/);
  assert.match(css, /html\[data-botm-stale\] \.dh-td-alt\{display:block\}/);
  assert.match(css, /html\[data-botm-stale\] \[data-botm-month\],html\[data-botm-stale\] \[data-td-line\],html\[data-botm-stale\] \.dh-home > \.dh-disc\{display:none\}/);
});
