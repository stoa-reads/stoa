// shared/collections (queue #6): the rows.json shape, escaping, and that every built page is its rows.json rendered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, handMain, pathMain, prizeMain, bestMain, PER_PAGE } from '../shared/collections/collections.mjs';
import { COM_PARTS, tokenOf } from '../scripts/collection-rows.mjs';
import { curlHtml } from '../site/typo.js';
import { GALLERY_ONLY } from './mode.mjs';

const row = (o = {}) => ({ id: 'meditations', title: 'Meditations', by: 'Marcus Aurelius', year: 'c. 180', path: '/book/meditations/', cover: '12345', subject: 'philosophy', proof: 'Won something', saveable: true, ...o });
const hand = (o = {}) => ({ v: 1, kind: 'hand', id: 'stoics', label: 'Stoics', reason: 'Why.', rows: [row()], ...o });
const prize = (o = {}) => ({ v: 1, kind: 'prize', name: 'Baillie Gifford Prize', slug: 'baillie-gifford-prize', n: 1, years: [{ year: 2024, url: 'https://example.org/list', rows: [row({ status: 'winner' })] }], others: [], ...o });
const best = (o = {}) => ({ v: 1, kind: 'best', year: 2024, title: 'Best of 2024', as_of: '2026-11-09', rows: [row()], others: [], ...o });
const path = (o = {}) => ({ v: 1, kind: 'path', id: 'start', label: 'Start', reason: 'Why.', stages: [{ name: 'One', line: 'First.', rows: [row()] }], ...o });

test('check accepts the four page kinds', () => {
  for (const p of [hand(), prize(), best(), path()]) assert.equal(check(p), p);
  assert.ok(check(hand({ rows: [row({ year: 1999, by: null, cover: 'g1:abcdefgh', subject: null, proof: null })] })));
});

test('check rejects hrefs that leave the site, bad tokens and unknown fields', () => {
  const bad = [
    ['javascript:alert(1)', 'path'], ['//evil.example/x', 'path'], ['https://evil.example/', 'path'], ['/book/"onmouseover="x', 'path'],
    ['/a//b', 'path'],
  ];
  for (const [p] of bad) assert.throws(() => check(hand({ rows: [row({ path: p })] })), /same-site/, p);
  for (const c of ['https://covers.openlibrary.org/b/id/1-M.jpg', '0', 'g3:abcdefgh', '1" onerror="x']) assert.throws(() => check(hand({ rows: [row({ cover: c })] })), /cover/, c);
  assert.throws(() => check(hand({ rows: [row({ subject: 'evil' })] })), /subject/);
  assert.throws(() => check(hand({ rows: [row({ saveable: 'yes' })] })), /saveable/);
  assert.throws(() => check(hand({ rows: [row({ status: 'bought' })] })), /status/);
  assert.throws(() => check(hand({ rows: [row({ year: { x: 1 } })] })), /year/);
  for (const url of ['http://example.org/', 'javascript:alert(1)', 'https://x.org/"><script>', 'https://user:pw@example.org/', 'https://user@example.org/', 'https://example.org:8443/', 'https:/example.org', 'HTTPS://', 'https://exa mple.org/', 'https://example.org\\@evil.example/']) assert.throws(() => check(prize({ years: [{ year: 2024, url, rows: [] }] })), /official list/, url);
  assert.throws(() => check(prize({ others: [{ name: 'Other prize', slug: 'other' }] })), /others/);
  assert.throws(() => check({ ...hand(), v: 2 }), /v 1/);
  assert.throws(() => check({ v: 1, kind: 'rule' }), /unknown kind/);
});

test('a prize year with no official list has no link', () => {
  const html = prizeMain(check(prize({ years: [{ year: 2024, url: null, rows: [row({ status: 'winner' })] }] })), COM_PARTS);
  assert.doesNotMatch(html, /Official list/);
  assert.match(prizeMain(check(prize()), COM_PARTS), /href="https:\/\/example\.org\/list" rel="noopener noreferrer">Official list/);
});

test('every renderer escapes every field', () => {
  const evil = '<img src=x onerror=alert(1)>"\'&';
  const r = row({ title: evil, by: evil, year: evil.slice(0, 40), proof: evil, why: evil, kicker: evil });
  const pages = [
    handMain(check(hand({ label: evil, reason: evil, rows: [r, r, r].map((x, i) => ({ ...x, id: `b${i}` })) })), COM_PARTS),
    pathMain(check(path({ label: evil, reason: evil, stages: [{ name: evil, line: evil, rows: [r] }] })), COM_PARTS),
    prizeMain(check(prize({ name: `Evil, ${evil}`, years: [{ year: 2024, url: 'https://example.org/list', rows: [{ ...r, status: 'winner' }] }], others: [{ name: `Evil, ${evil}x`, slug: 'evil-x' }] })), COM_PARTS),
    bestMain(check(best({ title: evil, rows: [r] })), COM_PARTS),
  ];
  for (const html of pages) {
    assert.doesNotMatch(html, /<img src=x/);
    assert.doesNotMatch(html, /onerror=alert\(1\)>"/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
    for (const [, href] of html.matchAll(/href="([^"]*)"/g)) assert.match(href, /^(\/[^/]|#|https:\/\/example\.org\/list$|https:\/\/www\.amazon\.com\/dp\/|https:\/\/stoareads\.app\/|https:\/\/openlibrary\.org$|https:\/\/books\.google\.com\/?$)/, href);
  }
});

test('cover tokens round-trip both cover hosts', () => {
  assert.equal(tokenOf('https://covers.openlibrary.org/b/id/123-M.jpg?default=false'), '123');
  assert.equal(tokenOf('https://books.google.com/books/content?id=abcDEF_12&printsec=frontcover&img=1&zoom=1'), 'g1:abcDEF_12');
  assert.equal(tokenOf(''), null);
  assert.throws(() => tokenOf('https://evil.example/x.jpg'));
});

// Every built rows.json is sound, and its page is exactly that JSON rendered (then curled, as the build does every page).
// The build then names the cover hosts a page actually shows in its credit line
// (and adds it before </main> where a renderer has none), so the line and the close of <main> are compared loosely.
// A row's "More like this" link is the build's (more-like.json, checked when the page is built), not rows.json's.
const credit = (h) => h.replace(/<a class="ml-a" href="[^"]*#more-like">More like this<\/a>/g, '').replace(/<p class="cover-credit">[\s\S]*?<\/p>/g, '<p class="cover-credit"></p>').replace(/\n {4}<\/main>\n$/, '');
const built = [];
for (const dir of ['collection', 'prize', 'best']) {
  const base = join('site', dir);
  if (!existsSync(base)) continue;
  for (const id of readdirSync(base)) if (existsSync(join(base, id, 'rows.json'))) built.push(join(base, id));
}

test('the build writes rows.json beside collection, prize and best pages', { skip: GALLERY_ONLY }, () => {
  assert.ok(built.some((d) => d.startsWith('site/collection/')));
  assert.ok(built.some((d) => d.startsWith('site/prize/')));
  assert.ok(built.some((d) => d.startsWith('site/best/')));
});

test('every built page is its rows.json rendered', { skip: GALLERY_ONLY }, () => {
  for (const d of built) {
    const json = check(JSON.parse(readFileSync(join(d, 'rows.json'), 'utf8')));
    const html = (p) => credit(readFileSync(join(d, p, 'index.html'), 'utf8'));
    if (json.kind === 'hand') {
      const pages = Math.max(1, Math.ceil(json.rows.length / PER_PAGE));
      for (let n = 1; n <= pages; n++) assert.ok(html(n === 1 ? '' : `page/${n}`).includes(credit(curlHtml(handMain(json, COM_PARTS, n)))), `${d} page ${n}`);
    } else {
      const main = { path: pathMain, prize: prizeMain, best: bestMain }[json.kind](json, COM_PARTS);
      // R3-3: a prize with 3 books or fewer adds a "More in {genre}" rail from the site's own picks, not from rows.json.
      const page = html('').replace(/\n\s*<section class="sec more-in"[\s\S]*?<\/section>/, '');
      assert.ok(page.includes(credit(curlHtml(main))), d);
    }
  }
});

test('prize-hosts.json lists exactly the official-list hosts of the built prize pages', { skip: GALLERY_ONLY }, () => {
  const urls = built.filter((d) => d.startsWith('site/prize/')).flatMap((d) => JSON.parse(readFileSync(join(d, 'rows.json'), 'utf8')).years.map((y) => y.url)).filter(Boolean);
  const { v, hosts } = JSON.parse(readFileSync('shared/collections/prize-hosts.json', 'utf8'));
  assert.equal(v, 1);
  assert.deepEqual(hosts, [...new Set(urls.map((u) => new URL(u).hostname))].sort());
  for (const h of hosts) assert.match(h, /^[a-z0-9.-]+\.[a-z]{2,}$/);
});

test('collections.css stays inside .coll and .coll-best, with sizes and fixed colours only in :root', () => {
  const css = readFileSync('shared/collections/collections.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const [, root, rest] = css.match(/^\s*:root \{([^}]*)\}([\s\S]*)$/);
  assert.match(root, /^(\s*(--coll-px-[\d_]+: [\d.]+px|--coll-(cover-ink|cover-rule|strip-shadow): rgba?\([\d., ]+\));)+\s*$/);
  for (const line of rest.split('\n').filter((l) => l.trim())) {
    const rule = line.replace(/^(@(media|container)[^{]*\{ )+/, ''); // nested: (hover: hover) inside another (PL17)
    const sel = rule.slice(0, rule.indexOf(' {'));
    // A theme switch may sit in front: :root[data-theme="dark"], or :root:not([data-theme="light"]) inside the media query.
    for (const part of sel.split(/,(?![^(]*\))/))
      assert.match(part.trim().replace(/^:root(\[data-theme="dark"\]|:not\(\[data-theme="light"\]\)) /, ''), /^(\.coll|\.coll-best|\.coll\.coll|:where\(\.coll(-best)?\))(\s|$)/, line);
    const body = rule.slice(rule.indexOf(' {'));
    assert.doesNotMatch(body, /\d(px|rem)\b/, line);
    assert.doesNotMatch(body, /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|#[0-9a-f]{3,8}\b/i, line);
    for (const [, v] of body.matchAll(/var\((--[\w-]+)/g)) assert.match(v, /^--coll-/, line);
  }
  // One role, one name, in both wrappers (Juno on #367).
  for (const old of ['ink', 'soft', 'faint', 'line', 'line-strong', 'page', 'sunk']) assert.doesNotMatch(css, new RegExp(`--coll-${old}\\b`), old);
});
