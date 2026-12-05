// List pages from Discover (SPEC-LIST-PAGES): who gets a page, what each row may say, and that every built page is
// exactly its rows.json drawn by the shared renderer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { personPages, likePages, readPeople, readLike, readHeld, PERSON_MIN } from '../scripts/list-pages.mjs';
import { check, personMain, likeMain, likedLinks, peopleCards, LIST_SHOW, sourceTitle, NOT_ON_SHELF } from '../shared/collections/collections.mjs';
import { COM_PARTS } from '../scripts/collection-rows.mjs';
import { curlHtml } from '../site/typo.js';

const at = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => readFileSync(at(p), 'utf8');
const row = (id, extra = {}) => ({ id, title: `T ${id}`, by: 'A B', year: 2020, path: `/book/${id}`, cover: null, subject: null, proof: null, saveable: true, ...extra });
const json = (r, extra) => ({ ...r, why: null, ...extra });
const pick = (person, url, date, position, title, book_id = '') => ({ person, name: person.toUpperCase(), source_url: url, source_date: date, source_title: `List ${date}`, tier: 'own', position, title, author_as_on_page: 'Someone', book_id, match: '' });

test('a person gets a page only with five sourced picks, five on Stoa and at least half on Stoa (§1.4)', () => {
  const on = (n, off, slug) => [
    ...Array.from({ length: n }, (_, i) => pick(slug, 'https://a.example/1', '2025-01-01', i + 1, `On ${i}`, `${slug}-b${i}`)),
    ...Array.from({ length: off }, (_, i) => pick(slug, 'https://a.example/1', '2025-01-01', n + i + 1, `Off ${i}`)),
  ];
  const rowOf = (id) => row(id);
  const { pages } = personPages([...on(5, 5, 'yes'), ...on(4, 0, 'few'), ...on(5, 6, 'half')], { rowOf, json });
  assert.deepEqual(pages.map((p) => p.slug), ['yes']);
  assert.equal(PERSON_MIN, 5);
});

test('a book on two lists sits in the newer group with "Also on the {year} list"; a pick with no page is plain text', () => {
  const picks = [
    ...Array.from({ length: 5 }, (_, i) => pick('p', 'https://a.example/new', '2025-05-01', i + 1, `B${i}`, `b${i}`)),
    pick('p', 'https://a.example/new', '2025-05-01', 6, 'Plain one'),
    pick('p', 'https://a.example/old', '2022-11-01', 1, 'B0', 'b0'),
    pick('p', 'https://a.example/old', '2022-11-01', 2, 'B9', 'b9'),
  ];
  const [p] = personPages(picks, { rowOf: (id) => row(id), json }).pages;
  assert.deepEqual(p.groups.map((g) => g.date), ['2025-05-01', '2022-11-01']);
  assert.equal(p.groups[0].rows[0].why, 'Also on the 2022 list');
  assert.deepEqual(p.groups[1].rows.map((r) => r.id), ['b9']);
  assert.deepEqual(p.groups[0].rows.at(-1), { plain: true, title: 'Plain one', by: 'Someone', why: null });
  assert.equal(p.n, 7);
  assert.equal(p.facts, '7 books from 2 lists on a.example, 2022 to 2025');
  // One list counts its own rows, "on the list", so it can't read against the person page's count (Juno, Nov 28).
  const [one] = personPages(picks.slice(0, 6), { rowOf: (id) => row(id), json }).pages;
  assert.equal(one.facts, '6 books on the list, a.example, 2025');
  const html = personMain(p, COM_PARTS);
  // A pick with no page: the same row with the typeset cover, its title searching for it, and no actions (Juno, #491).
  const plain = html.match(/<li class="brow" data-book-id=""[^]*?<\/li>/)[0];
  assert.match(plain, /href="\/browse\?q=Plain%20one"/);
  assert.match(plain, /class="cv-none"/);
  assert.match(plain, /<p class="by"[^>]*>Someone<\/p>/);
  assert.doesNotMatch(plain, /sv-s|class="ri"/);
  assert.match(html, /href="https:\/\/a\.example\/old" rel="noopener noreferrer">a\.example, Nov 2022<span aria-hidden="true">&nbsp;↗<\/span><span class="vh">, opens the source<\/span>/);
  // No pronoun is guessed (§5): the data doesn't say how a person refers to themselves.
  assert.doesNotMatch(html, /\b(his|her|their)\b/i);
});

test('a long list shows twenty rows, then one "Show all {n} books" that needs no script', () => {
  const picks = Array.from({ length: 30 }, (_, i) => pick('p', 'https://a.example/1', '2025-01-01', i + 1, `B${i}`, `b${i}`));
  const [p] = personPages(picks, { rowOf: (id) => row(id), json }).pages;
  const html = personMain(p, COM_PARTS);
  const [before, after] = html.split('<details class="lp-all">');
  assert.equal((before.match(/<li class="brow"/g) || []).length, LIST_SHOW);
  assert.match(after, /^<summary>Show all 30 books<\/summary>/);
  assert.equal((after.match(/<li class="brow"/g) || []).length, 10);
});

test('a like page shows its stored reasons in order, and a book with too few keeps the honest state (§2.3)', () => {
  const like = { show: 6, min: 3, books: { s: [['a', 3, 'Also in world history'], ['s', 3, 'self'], ['b', 2.9, 'Also about the Second World War'], ['gone', 2.8, 'x'], ['c', 2.5, 'Also in economics']], t: [['a', 3, 'Also in history']] } };
  const rowOf = (id) => (id === 'gone' ? null : row(id));
  const moreOf = (id, taken, want) => ({ label: 'More in History', href: '/subject/history', rows: ['m1', 'm2', 'a', 'm3'].filter((x) => !taken.has(x)).slice(0, want).map((x) => row(x)) });
  const [s, t] = likePages(like, ['s', 't'], { rowOf, json, moreOf });
  assert.ok(s.listed);
  assert.deepEqual(s.page.rows.map((r) => [r.id, r.why]), [['a', 'Also in world history'], ['b', 'Also about the Second World War'], ['c', 'Also in economics']]);
  assert.deepEqual(s.page.more.rows.map((r) => r.id), ['m1', 'm2', 'm3']);
  assert.equal(t.listed, false);
  assert.deepEqual(t.page.rows, []);
  const html = likeMain(t.page, COM_PARTS);
  assert.match(html, /<h1 id="lp-t">If you liked T t<\/h1>/);
  assert.match(html, /We don’t have enough to go on for this one yet\./);
  assert.match(html, /More in History/);
});

test('rows.json for list pages refuses what the pages must never show', () => {
  const like = { v: 1, kind: 'like', seed: row('s'), rows: [row('a', { why: 'Also in history' })], more: null };
  assert.equal(check(like), like);
  assert.throws(() => check({ ...like, rows: [row('a')] }), /a pick with no reason/);
  const person = { v: 1, kind: 'person', slug: 'p', name: 'P', kicker: 'Recommended by', facts: 'f', how: 'h', n: 1, groups: [{ title: null, url: 'https://a.example/', date: '2025-01-01', where: 'a.example', reported: false, rows: [{ plain: true, title: 'X', by: null }] }], others: [] };
  assert.equal(check(person), person);
  assert.throws(() => check({ ...person, groups: [{ ...person.groups[0], url: 'javascript:alert(1)' }] }), /bad source/);
  assert.throws(() => check({ ...person, kicker: 'Loved by' }), /bad person header/);
});

test('Discover links only like pages that have a list, and only people with a page', () => {
  const html = read('site/discover/index.html');
  const likes = [...html.matchAll(/href="\/like\/([^"]+)"/g)].map((m) => m[1]);
  assert.equal(likes.length, 3);
  for (const id of likes) {
    const page = check(JSON.parse(read(`site/like/${id}/rows.json`)));
    assert.ok(page.rows.length >= 3, id);
    assert.doesNotMatch(read(`site/like/${id}/index.html`), /noindex/);
  }
  for (const m of html.matchAll(/href="\/list\/([^"]+)"/g)) assert.ok(existsSync(at(`site/list/${m[1]}/index.html`)), m[1]);
  // One person is a Ways in tile (DZ-6, PL20); two or more get their own From people section.
  if ((html.match(/href="\/list\//g) || []).length > 1) assert.match(html, /<h2 class="sh" id="dz-p">From people<\/h2>/);
  else assert.match(html, /<ul class="dh-ways dz-ways">[\s\S]*?<a class="dh-way" href="\/list\/[^"]+"/);
  assert.match(html, /<h2 class="sh" id="dz-l">If you liked<\/h2>/);
});

test('every built list page is its rows.json drawn by the shared renderer, with no rank number or score', () => {
  // The cover credit names only the hosts the page shows (a pass after the renderer, as on every page).
  // A row's "More like this" link is the build's (more-like.json, checked when the page is built), not rows.json's.
  const main = (html) => html.slice(html.indexOf('    <main id="main">'), html.indexOf('</main>') + 8).replace(/<p class="cover-credit">.*?<\/p>/, '<p class="cover-credit"></p>').replace(/<a class="ml-a" href="[^"]*#more-like">More like this<\/a>/g, '').replace(/<div class="sv-ri"><\/div>/g, '');
  const like = readLike(new URL('../data/like.json', import.meta.url).pathname);
  let n = 0;
  for (const dir of ['list', 'like']) {
    if (!existsSync(at(`site/${dir}`))) continue;
    for (const id of readdirSync(at(`site/${dir}`))) {
      const page = check(JSON.parse(read(`site/${dir}/${id}/rows.json`)));
      const html = read(`site/${dir}/${id}/index.html`);
      const drawn = dir === 'list' ? personMain(page, COM_PARTS) : likeMain(page, COM_PARTS);
      // The build's one pass after the renderer curls quotes (site/typo.js), as on every page.
      assert.equal(main(html), main(curlHtml(drawn)), `${dir}/${id}`);
      assert.doesNotMatch(main(html), /class="n"/);
      if (dir === 'like') {
        // Every reason is the stored one for that pair (§2.2): nothing composed.
        const stored = new Map((like.books[id] || []).map(([nid, , reason]) => [nid, reason]));
        for (const r of page.rows) assert.equal(r.why, stored.get(r.id), `${id} → ${r.id}`);
        n++;
      }
    }
  }
  assert.ok(n > 600, `like pages built: ${n}`);
});

test('people.tsv rows are complete and every source is https', () => {
  const rows = readPeople(new URL('../data/lists/people.tsv', import.meta.url).pathname);
  assert.ok(rows.length > 50);
  for (const r of rows) assert.match(r.source_url, /^https:\/\//);
  assert.equal(typeof likedLinks([{ id: 'x', title: 'X: a subtitle' }]), 'string');
  assert.match(likedLinks([{ id: 'x', title: 'X: a subtitle' }]), /If you liked X</);
  assert.match(peopleCards([{ slug: 'p', name: 'P', n: 2, covers: [] }], COM_PARTS), /<span class="lp-n">2 books<\/span>/);
});

test('a held person gets no page, no card and no link until the sources are verified (§6)', () => {
  const picks = Array.from({ length: 6 }, (_, i) => pick('h', 'https://a.example/1', '2025-01-01', i + 1, `B${i}`, `b${i}`));
  assert.equal(personPages(picks, { rowOf: (id) => row(id), json, held: new Set(['h']) }).pages.length, 0);
  const held = readHeld(new URL('../data/lists/held.tsv', import.meta.url).pathname);
  for (const slug of held) {
    assert.ok(!existsSync(at(`site/list/${slug}/index.html`)), slug);
    assert.doesNotMatch(read('site/discover/index.html'), new RegExp(`/list/${slug}"`));
    assert.doesNotMatch(read('data/published-urls.txt'), new RegExp(`^/list/${slug}$`, 'm'));
  }
});

test('UX-15: a pick with no page on Stoa says so, and a source title shows without square brackets', () => {
  assert.equal(sourceTitle('Best Books for Product Managers [2026]'), 'Best Books for Product Managers 2026');
  assert.equal(sourceTitle('Reading list [ ]'), 'Reading list');
  assert.equal(sourceTitle('No brackets'), 'No brackets');
  const html = readFileSync(new URL('../site/list/ken-norton/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /<h2 id="lp-g\d+">[^<]*[[\]]/);
  // Every row without actions (no book on Stoa) carries the muted line; every row with actions does not.
  for (const li of html.match(/<li class="brow"[\s\S]*?<\/li>/g)) {
    const plain = !/class="sv-ri"/.test(li);
    assert.equal(li.includes(`<p class="tr nt"><span>${NOT_ON_SHELF}</span></p>`), plain, li.slice(0, 160));
  }
});

test('UX-07: list and like rows set the title in the same sans as every other book row', () => {
  const css = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  assert.match(css, /:where\(\.dh-rails\) \.rank\.lp-list h3\{font:600 17px\/24px var\(--dh-sans\)\}/);
  assert.doesNotMatch(css, /lp-list h3\{[^}]*Newsreader/);
});

test('R3-93: a small box is a typeset mini-cover, never a lone letter and never blank; the build and the client agree', async () => {
  const { coverInitial } = await import('../scripts/cover-tone.mjs');
  const client = await import('../shared/discover/cover-box.js');
  // The old one-letter tile's <em class="cv-ini"> stays in the markup until the next full rebuild, never shown.
  for (const [t, want] of [['Chatter: The Voice in Our Head', 'C'], ['The Guns of August', 'G'], ['1491', '1'], ['A Short History', 'S'], ['“Surely You’re Joking”', 'S'], ['', '']]) {
    assert.equal(coverInitial(t), want, t);
    assert.equal(client.coverInitial(t), want, t);
  }
  const html = readFileSync(new URL('../site/list/ken-norton/index.html', import.meta.url), 'utf8');
  assert.match(html, /<span class="cv-none" aria-hidden="true"><b class="[^"]*">Chatter<\/b><i>Kross<\/i><em class="cv-ini">C<\/em><\/span>/);
  // The 96 px case Juno flagged: search and Ask draw these at M, which used to hide under 104 px, a blank slab at 96.
  for (const t of ['The 7 Habits of Highly Effective People', 'Thinking, Fast and Slow']) assert.equal(client.coverStep(t), 'cv-m', t);
  for (const f of ['site/css/reading-room.css', 'shared/discover/cover-box.css', 'site/css/gallery.css']) {
    const css = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.match(css, /\.cv-box \.cv-none \.cv-ini\{display:none\}/, f);
    assert.doesNotMatch(css, /\.cv-ini\{display:block/, f);
    // 96 to 133 px: every step (cv-l is the bare b) at 12cqi, 5 lines, so a rail has one title size (Vera B on #641, Juno).
    assert.match(css, /@container \(min-width:96px\) and \(max-width:133\.34px\)\{\.cv-box:not\(:is\(\.dh-fc, \.dh-hc, \.strip\) \*\) \.cv-none b,\.cv-box:not\(:is\(\.dh-fc, \.dh-hc, \.strip\) \*\) \.cv-none b\.cv-m,\.cv-box:not\(:is\(\.dh-fc, \.dh-hc, \.strip\) \*\) \.cv-none b\.cv-s\{visibility:visible;font-size:12cqi;-webkit-line-clamp:5;-webkit-hyphens:auto;hyphens:auto;overflow-wrap:normal;word-break:normal\}/, f);
    // 48 to 95 px: the title at max(8px, 14cqi), 4 lines, over the hairline.
    assert.match(css, /@container \(max-width:95\.98px\)\{[^@]*b\.cv-s\{visibility:visible;font-size:max\(8px,14cqi\);line-height:1\.15;-webkit-line-clamp:4;[^@]*\.cv-box:not\(:is\(\.dh-fc, \.dh-hc, \.strip\) \*\) \.cv-none::after\{content:'';position:absolute;left:10cqw;right:10cqw;bottom:16cqw;border-top:1px solid rgb\(244 244 240\/\.3\)\}\}/, f);
    // Words break with a real hyphen, never mid-word without one (Vera A on app #631).
    for (const line of css.split('\n').filter((l) => /^@container \((?:min-width:96px\) and \(max-width:133\.34px|max-width:95\.98px)\)/.test(l)))
      assert.doesNotMatch(line, /overflow-wrap:anywhere|hyphens:none/, f);
    // Under 48 px: no type, the title-block mark.
    assert.match(css, /@container \(max-width:47\.98px\)\{[^@]*\{visibility:hidden\}\.cv-box:not\(:is\(\.dh-fc, \.dh-hc, \.strip\) \*\) \.cv-none::before\{content:'';/, f);
  }
  // The search sheet's 32 and 44 px rows and the list finder's 32 px rows: tone and the mark, the row carries the title.
  for (const f of ['site/css/menu.css', 'shared/discover/menu.css'])
    assert.match(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), /\.ss \.cr \.cv-none > \*\{display:none\}/, f);
  assert.match(readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8'), /\.lp-fr \.cv-none > \*\{display:none\}/);
  // Opener strips overlap like Home's fans, so their type stays hidden (Juno).
  assert.match(readFileSync(new URL('../site/css/shell.css', import.meta.url), 'utf8'), /\.gx \.strip \.cv-none :is\(b,i,\.cv-ini\)\{visibility:hidden\}/);
});

test('VB-54: an empty I’ve read it wrap takes no room, so signed-in rows and tiles don’t grow after first paint', () => {
  for (const f of ['shared/discover/rails.css', 'site/css/reading-room.css'])
    assert.match(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), /\.sv-ri > \.ri-wrap:empty\{display:none\}/, f);
  assert.match(readFileSync(new URL('../site/css/shell.css', import.meta.url), 'utf8'), /\.gx \.sv-ri > \.ri-wrap:empty\{display:none\}/);
  // read-it.js only fills the wrap for a read book; until then it is empty.
  assert.match(readFileSync(new URL('../site/read-it.js', import.meta.url), 'utf8'), /const wrap = el\('span', \{ class: 'ri-wrap' \}\);\n {4}link\.after\(wrap\);/);
});

test('R3-64: an idle Next up reads the same in every shelf the library draws (Vera A on app #624)', () => {
  for (const f of ['shared/library/library.js', 'site/library/library.js']) {
    const js = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.match(js, /Books you save land here\./, f);
    assert.doesNotMatch(js, /Nothing saved yet\./, f);
  }
});

test('VB-56: home sideways rows hold the arrows\' room from the first paint, as R3-80 does on Gallery rails', () => {
  for (const f of ['shared/discover/menu.css', 'site/css/menu.css']) {
    const css = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    const m = css.match(/@media \(min-width:900px\) and \(hover:hover\)\{([\s\S]*?)\n\}/);
    assert.ok(m, f);
    assert.match(m[1], /\.dh-home > section:has\(\.rail, \.dh-subj, \.path\) > \.sec-h\{min-height:44px;align-items:center\}/, f);
    assert.match(m[1], /\.dh-home > section:has\(\.rail, \.dh-subj, \.path\) > \.sec-h > :first-child\{margin-right:auto\}/, f);
    assert.match(m[1], /\.dh-home > section:has\(\.rail, \.dh-subj, \.path\) > \.sec-h:not\(:has\(> \.row-arrows:not\(\[hidden\]\)\)\)::after\{content:"";flex:none;width:96px\}/, f);
  }
});

test('R3-93 follow-up: a small cover steps a title down to fit its longest word, never splits it (Juno; Vera A, Vera B)', async () => {
  const build = await import('../scripts/cover-tone.mjs');
  const client = await import('../shared/discover/cover-box.js');
  for (const m of [build, client]) {
    assert.match(m.coverFit('Meditations'), /^ cv-w1[0-3]$/);
    assert.match(m.coverFit('American Exceptionalism'), /^ cv-w(?:8|9|10)$/);
    assert.equal(m.coverFit('Deep Work'), '');
  }
  for (const f of ['shared/discover/cover-box.css', 'site/css/reading-room.css', 'site/css/gallery.css']) {
    const css = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.match(css, /@container \(max-width:95\.98px\)\{\.cv-box:not\(:is\(\.dh-fc, \.dh-hc, \.strip\) \*\) \.cv-none b\.cv-w13\{font-size:max\(8px,13cqi\)\}/, f);
    assert.match(css, /@container \(min-width:96px\) and \(max-width:133\.34px\)\{\.cv-box:not\(:is\(\.dh-fc, \.dh-hc, \.strip\) \*\) \.cv-none b\.cv-w11\{font-size:max\(8px,11cqi\)\}/, f);
    // Under the floor the mark stands in: cv-w13 needs 61.5 px at 8 px, cv-w16 50 px (Juno).
    assert.match(css, /@container \(max-width:61\.53px\)\{\.cv-box:not\(:is\(\.dh-fc, \.dh-hc, \.strip\) \*\) \.cv-none b\.cv-w13\{visibility:hidden\}[^\n]*:has\(> b\.cv-w13\)::before\{content:'';/, f);
    assert.match(css, /@container \(max-width:49\.99px\)\{[^\n]*b\.cv-w16\{visibility:hidden\}/, f);
  }
});

test('R3-93 follow-up: under 64 px a cover in a row that names the book shows the mark, never text (Juno, Vera B on #644)', () => {
  for (const f of ['shared/discover/cover-box.css', 'site/css/reading-room.css', 'site/css/gallery.css']) {
    const css = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    const P = String.raw`\.cv-box:not\(:is\(\.dh-fc, \.dh-hc, \.strip, \.dh-sc\) \*\) \.cv-none`;
    assert.match(css, new RegExp(String.raw`@container \(max-width:63\.98px\)\{${P} b,${P} b\.cv-m,${P} b\.cv-s\{visibility:hidden\}${P}::before\{content:'';`), f);
  }
});
