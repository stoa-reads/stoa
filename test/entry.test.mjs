// N-015: every way from the site into the app carries the book's pick id and where it came from,
// never a search query, and every page that offers Save says it needs an account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { appLink, ACCOUNT_NOTE } from '../scripts/entry.mjs';
import { OLD_ONLY } from './mode.mjs';

const site = new URL('../site/', import.meta.url).pathname;
const pages = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? pages(p) : f.endsWith('.html') ? [p] : [];
  });

test('appLink: pick id in the path, from in the query', () => {
  assert.equal(appLink('save', 'spqr', '/books/history/spqr'), '/save/spqr?from=/books/history/spqr', 'this site\'s own path: one site (F7)');
  assert.equal(appLink('save', 'spqr', '/books/history/spqr', 'https://stoareads.app'), 'https://stoareads.app/save/spqr?from=/books/history/spqr');
  assert.equal(appLink('read', 'spqr', 'ask'), '/read/spqr?from=ask');
  assert.throws(() => appLink('buy', 'spqr', '/books'));
  assert.throws(() => appLink('save', 'spqr', '/search?q=rome'), 'a query never goes in from');
  assert.throws(() => appLink('save', 'spqr', 'https://elsewhere.example/'));
});

test('every Save and Read with a club link on the site carries from', () => {
  let n = 0;
  for (const p of pages(site)) {
    const html = readFileSync(p, 'utf8');
    for (const [, kind, id, rest] of html.matchAll(/href="\/(save|read)\/([a-z0-9-]+)([^"]*)"/g)) {
      n++;
      assert.match(rest, /^\?from=(ask|\/[a-z0-9/-]*)$/, `${p}: ${kind}/${id}${rest}`);
    }
  }
  assert.ok(n > 100, `found ${n} links`);
});

test('a book page links Save and Read with the book page as from, and says once what an account is for', { skip: OLD_ONLY }, () => {
  const html = readFileSync(join(site, 'books/history/spqr/index.html'), 'utf8');
  assert.match(html, /href="\/save\/spqr\?from=\/books\/history\/spqr"/);
  assert.match(html, /href="\/read\/spqr\?from=\/books\/history\/spqr"/);
  assert.equal(html.split('Buying needs no account. Saving keeps a list across your devices.').length - 1, 1);
});

test('shelf pages say once that saving needs an account; /search leaves it to the point of saving (Juno, #156)', { skip: OLD_ONLY }, () => {
  const shelf = readFileSync(join(site, 'books/history/index.html'), 'utf8');
  assert.equal(shelf.split(ACCOUNT_NOTE).length - 1, 1);
  assert.ok(!readFileSync(join(site, 'search/index.html'), 'utf8').includes(ACCOUNT_NOTE));
});

test('Ask answers link into the app with from=ask', () => {
  const js = readFileSync(join(site, 'site.js'), 'utf8');
  assert.match(js, /\/save\/\$\{encodeURIComponent\(b\.id\)\}\?from=ask/);
  assert.match(js, /\/read\/\$\{encodeURIComponent\(b\.id\)\}\?from=ask/);
});
