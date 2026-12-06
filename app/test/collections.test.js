import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FILES, drift, rowsPage, rowsName } from '../scripts/collections-sync.js';
import { HAVE } from '../public/collections-have.js';
import { PARTS, collectionAddress, pageHtml, rowsUrl, saveHref, creditFor } from '../public/collections-page.js';

const manifest = JSON.parse(readFileSync(new URL('../public/collections/MANIFEST.json', import.meta.url), 'utf8'));
const rows = (kind, slug) =>
  JSON.parse(readFileSync(new URL(`../public/collections/${rowsName(kind, slug)}`, import.meta.url), 'utf8'));
const every = Object.entries(HAVE).flatMap(([kind, slugs]) => slugs.map((slug) => [kind, slug]));

test('the copies are exactly stoareads.com’s, at one production commit', () => {
  assert.deepEqual(drift(), []);
  assert.match(manifest.commit, /^[0-9a-f]{40}$/);
  for (const name of Object.keys(FILES)) assert.ok(manifest.files[name], name);
  // have.js lists exactly the pages the manifest copied rows for.
  const copied = Object.values(manifest.files)
    .map((f) => rowsPage(f.from))
    .filter(Boolean)
    .map((p) => p.join('/'))
    .sort();
  assert.deepEqual(copied, every.map((p) => p.join('/')).sort());
  assert.ok(HAVE.collection.length && HAVE.prize.length && HAVE.best.length);
});

test('only .com’s rows.json paths are copied', () => {
  assert.deepEqual(rowsPage('site/prize/cundill-history-prize/rows.json'), ['prize', 'cundill-history-prize']);
  assert.equal(rowsPage('site/collection/picks/page/2/rows.json'), null);
  assert.equal(rowsPage('site/book/spqr/rows.json'), null);
  assert.equal(rowsPage('site/collection/../x/rows.json'), null);
});

test('the app draws only the pages it has rows for; anything else stays on stoareads.com', () => {
  assert.deepEqual(collectionAddress('/collection/the-stoics'), { kind: 'collection', slug: 'the-stoics', page: 1 });
  assert.deepEqual(collectionAddress('/collection/picks/page/3'), { kind: 'collection', slug: 'picks', page: 3 });
  assert.deepEqual(collectionAddress('/best/2026'), { kind: 'best', slug: '2026', page: 1 });
  assert.equal(collectionAddress('/collection/long-reads'), null);
  assert.equal(collectionAddress('/prize/cundill-history-prize/page/2'), null);
  assert.deepEqual(collectionAddress('/best/tech-picks'), { kind: 'best', slug: 'tech-picks', page: 1 });
  assert.equal(collectionAddress('/best/1950'), null);
  assert.equal(collectionAddress('/collection/the-stoics/x'), null);
  assert.equal(rowsUrl({ kind: 'prize', slug: 'cundill-history-prize' }), '/collections/rows/prize/cundill-history-prize.json');
});

test('every page draws, with Save and “I’ve read it” on this site and a credit for the covers it shows', () => {
  for (const [kind, slug] of every) {
    const data = rows(kind, slug);
    const drawn = pageHtml(data);
    assert.ok(drawn, `${kind}/${slug}`);
    assert.equal(drawn.cls, kind === 'best' ? 'coll-best' : 'coll');
    assert.doesNotMatch(drawn.html, /<main\b|https:\/\/stoareads\.app/);
    assert.doesNotMatch(drawn.html, /<p class="cover-credit"><\/p>/);
    if (/<img [^>]*src="https:\/\/covers\.openlibrary\.org/.test(drawn.html))
      assert.match(drawn.html, /Covers from <a href="https:\/\/openlibrary\.org">/);
    for (const [, href] of drawn.html.matchAll(/class="sv-s" href="([^"]+)"/g))
      assert.match(href, /^\/save\/[a-z0-9-]+\?from=\/[a-z0-9/-]+$/);
  }
  assert.equal(pageHtml(rows('collection', 'picks'), 99), null);
  assert.equal(pageHtml(rows('best', '2026'), 2), null);
});

test('the parts draw .com’s markup', () => {
  const row = {
    id: 'spqr',
    title: 'SPQR: A History',
    by: 'Mary Beard',
    year: 2015,
    path: '/book/spqr',
    cover: '8231432',
    subject: 'history',
    proof: 'Won a prize',
    saveable: true,
  };
  assert.equal(saveHref(row), '/save/spqr?from=/book/spqr');
  const cover = PARTS.cover({ src: PARTS.coverSrc(row.cover), title: row.title, by: row.by, subject: 'history', width: 56 });
  assert.match(
    cover,
    /^<span class="cov cv-box cvt-history"><span class="cv-none" aria-hidden="true"><b class="cv-[lms]( cv-hy)?( cv-w\d+)?">SPQR<\/b><i>Beard<\/i><em class="cv-ini">S<\/em><\/span><img class="cv" src="https:\/\/covers\.openlibrary\.org\/b\/id\/8231432-M\.jpg\?default=false" alt="Cover of SPQR: A History" width="56" height="84" loading="lazy" decoding="async" \/><\/span>$/,
  );
  assert.match(
    PARTS.cover({ src: '', title: 'X', by: '', subject: null }),
    /^<span class="cov cv-box cvt-none" role="img" aria-label="X">/,
  );
  assert.equal(PARTS.acts({ ...row, saveable: false }), '<div class="sv-ri"></div>');
  assert.match(PARTS.acts(row), /href="\/finished\/spqr\?from=\/book\/spqr" aria-label="I’ve read it: SPQR"/);
  const best = PARTS.bookRow(row, { n: 1, fullProof: true });
  assert.match(
    best,
    /^<li class="brow" data-book-id="spqr" data-proof="Won a prize"><span class="n" aria-hidden="true">1<\/span>/,
  );
  // One line, stepped down its ladder by fit.js (Juno on #367): the fullest form drawn, every form in data-forms.
  assert.match(
    best,
    /<p class="by" title="Mary Beard, 2015" data-forms="\[&quot;Mary Beard, 2015&quot;,&quot;Beard, 2015&quot;\]">Mary Beard, 2015<\/p><p class="tr"><span>Won a prize<\/span><\/p>/,
  );
  assert.doesNotMatch(PARTS.bookRow({ ...row, saveable: false }), /sv-ri/);
});

test('the credit names only the hosts a page shows', () => {
  assert.equal(
    creditFor('<img src="https://covers.openlibrary.org/b/id/1-M.jpg">'),
    '<p class="cover-credit">Covers from <a href="https://openlibrary.org">Open Library</a>.</p>',
  );
  assert.match(
    creditFor('<img src="https://books.google.com/books/content?id=x">'),
    /Covers from <a href="https:\/\/books\.google\.com">Google Books<\/a>\./,
  );
  assert.match(
    creditFor('<img src="https://covers.openlibrary.org/a"><img src="https://books.google.com/b">'),
    /Open Library<\/a> and <a href="https:\/\/books\.google\.com">/,
  );
  assert.equal(creditFor('<span></span>'), '');
});

test('the stylesheet loads before the cover box’s, and every --coll-* token has a value here', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(
    html.indexOf('/collections/collections.css') > 0 &&
      html.indexOf('/collections/collections.css') < html.indexOf('/discover/cover-box.css'),
  );
  const css = readFileSync(new URL('../public/collections/collections.css', import.meta.url), 'utf8');
  const ours = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  const defined = new Set(
    [...css.matchAll(/(--coll-[a-z0-9-]+)\s*:/g), ...ours.matchAll(/(--coll-[a-z0-9-]+)\s*:/g)].map((m) => m[1]),
  );
  const used = new Set([...css.matchAll(/var\((--coll-[a-z0-9-]+)/g)].map((m) => m[1]));
  for (const t of used) assert.ok(defined.has(t), t);
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  for (const f of [
    '/collections-page.js',
    '/collections-view.js',
    '/collections-have.js',
    '/collections/collections.mjs',
    '/collections/collections.css',
  ])
    assert.ok(sw.includes(`'${f}'`), f);
});

test('a row’s actions follow where the book is on your list (Juno on #257)', async () => {
  const { slotHtml } = await import('../public/collections-page.js');
  const fresh = PARTS.acts({ id: 'spqr', title: 'SPQR: A History', path: '/book/spqr', saveable: true }).replace(
    /^<div class="sv-ri">|<\/div>$/g,
    '',
  );
  assert.equal(slotHtml(fresh, undefined, 'SPQR'), fresh);
  const want = slotHtml(fresh, { id: 'abc', shelf: 'want' }, 'SPQR: A History');
  assert.match(
    want,
    /^<a class="sv-s st-mut" href="\/me\/shelf\/abc" aria-label="SPQR: Saved">.*<span>Saved<\/span><\/a><a class="ri" href="\/finished\/spqr/,
  );
  assert.match(slotHtml(fresh, { id: 'abc', shelf: 'reading' }, 'SPQR'), /<span>Reading<\/span>.*I’ve read it/);
  const read = slotHtml(fresh, { id: 'abc', shelf: 'read', rating: null }, 'SPQR');
  assert.match(read, /<span>Read<\/span><\/a><a class="ri-rate" href="\/me\/shelf\/abc" aria-label="Rate SPQR">Rate<\/a>$/);
  assert.doesNotMatch(read, /On your list|I’ve read it|\/save\//);
  assert.match(
    slotHtml(fresh, { id: 'abc', shelf: 'read', rating: 3.5 }, 'SPQR'),
    // A stored 3.5 draws three laurels and a half (site #661, R3-99), never a rounded-up four.
    /aria-label="Your rating: 3 and a half laurels">(<span class="ob-glyph on" aria-hidden="true"><svg [^]*?<\/svg><\/span>){3}<span class="ob-glyph on ob-half" aria-hidden="true"><svg [^]*?<\/svg><svg viewBox="0 0 12 24"[^]*?<\/svg><\/span><span class="ob-glyph" aria-hidden="true"><svg [^]*?<\/svg><\/span><\/span><\/a>$/,
  );
  assert.match(slotHtml(fresh, { id: 'a"b', shelf: 'want' }, '<x>'), /href="\/me\/shelf\/a%22b" aria-label="&lt;x&gt;: Saved"/);
});

test('"I’ve read it" in a row marks Read in place, then Rate and Undo, with no stars in the row (Vera on #257)', () => {
  const view = readFileSync(new URL('../public/collections-view.js', import.meta.url), 'utf8');
  assert.doesNotMatch(view, /read-it\.js|readIt\(/);
  assert.match(view, /shelf: 'read', finishedOn: today\(\)/);
  assert.match(view, /className = 'ri-undo'/);
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.coll\.coll \.sv-ri \.ri-undo,[\s\S]{0,120}min-height: var\(--tap\);\s*min-width: var\(--tap\);/);
  assert.match(css, /\.coll\.coll \.sv-ri \.ri-rate,[\s\S]{0,80}min-width: var\(--tap\);/);
});

test('a Best of row draws .com’s measured proof line from rows.json’s tr, the phone’s form under the wide one', () => {
  const row = {
    id: 'spqr',
    title: 'SPQR',
    by: 'Mary Beard',
    year: 2015,
    path: '/book/spqr',
    cover: null,
    subject: null,
    saveable: false,
  };
  const two = PARTS.bookRow(
    { ...row, proof: 'Recommended by A, B and 8 more', tr: { n: 'Recommended by 10 people', w: 'Recommended by A and 9 more' } },
    { n: 1, best: true },
  );
  assert.match(
    two,
    /<p class="tr"><span class="tr-n">Recommended by 10 people<\/span><span class="tr-w">Recommended by A and 9 more<\/span><\/p>/,
  );
  const wideOnly = PARTS.bookRow(
    { ...row, proof: 'Won the X Prize, 2015', tr: { n: '', w: 'Won the X Prize, 2015' } },
    { n: 1, best: true },
  );
  assert.match(wideOnly, /<p class="tr tr-wide"><span class="tr-w">Won the X Prize, 2015<\/span><\/p>/);
  assert.match(
    PARTS.bookRow({ ...row, proof: 'Recommended by 3 people' }, { n: 1, best: true }),
    /<p class="tr"><span>Recommended by 3 people<\/span><\/p>/,
  );
  assert.doesNotMatch(PARTS.bookRow({ ...row, proof: 'Recommended by 3 people' }, {}), /class="tr/);
});
