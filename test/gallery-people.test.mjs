// Gallery Author and Recommender pages (WS-19, DESIGN-C §4.3 and §4.4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../scripts/books.mjs';
import { authorsOf, recommendersOf, slugOf, citation, authorOrder } from '../scripts/gallery-people.mjs';
import { RECOMMENDED } from '../scripts/evidence.mjs';

const on = build(undefined, undefined, undefined, { gallery: true });
const off = build(undefined, undefined, undefined, { gallery: false });
const main = (p) => p.slice(p.indexOf('<main'), p.indexOf('</main>'));
const paths = Object.keys(on.files);

test('author and recommender pages are built only with the flag on', () => {
  assert.ok(!Object.keys(off.files).some((p) => /^site\/(author|by)\//.test(p)));
  assert.ok(paths.some((p) => p.startsWith('site/author/')) && paths.some((p) => p.startsWith('site/by/')));
});

test('authors: one person per Wikidata or Open Library id, never merged on the name alone', () => {
  const { people, slugFor } = authorsOf([
    { id: 'a', title: 'A', authors: [{ name: 'Robert A. Caro', ol: 'OL1A', wd: 'Q1' }] },
    { id: 'b', title: 'B', authors: [{ name: 'Robert Caro', wd: 'Q1' }] },
    { id: 'c', title: 'C', authors: [{ name: 'John Smith', wd: 'Q2' }] },
    { id: 'd', title: 'D', authors: [{ name: 'John Smith', wd: 'Q3' }] },
    { id: 'e', title: 'E', authors: [{ name: 'Robert A. Caro' }] }, // a byline with no ids joins the one person with that name
  ]);
  const caro = people.find((p) => p.name === 'Robert A. Caro');
  assert.deepEqual(caro.rows.map((r) => r.id).sort(), ['a', 'b', 'e']);
  const smiths = people.filter((p) => p.name === 'John Smith').map((p) => p.slug).sort();
  assert.equal(smiths.length, 2);
  assert.equal(new Set(smiths).size, 2);
  assert.equal(slugFor({ name: 'Robert Caro', wd: 'Q1' }), 'robert-a-caro');
});

test('an author page lists picks first, then newest; co-authors are each linked', () => {
  const rows = [{ title: 'Old', year: 1990 }, { title: 'New', year: 2020 }, { title: 'Pick', year: 1950, pick: true }].sort(authorOrder);
  assert.deepEqual(rows.map((r) => r.title), ['Pick', 'New', 'Old']);
  const co = paths.find((p) => p.startsWith('site/by/') && /\/author\/[^"]+">[^<]+<\/a> and <a href="\/author\//.test(on.files[p]));
  assert.ok(co, 'some row names two authors, each linked');
  assert.match(main(on.files['site/author/robert-a-caro/index.html']), /<h1 id="title">Robert A\. Caro<\/h1><p class="count-l">\d+ books? on Stoa<\/p>/);
});

test('recommender pages cite every book; reads never count; nor do own books', () => {
  for (const p of paths.filter((x) => /^site\/by\/[^/]+\/index\.html$/.test(x))) {
    const m = main(on.files[p]);
    const rows = (m.match(/<li class="row">/g) || []).length;
    assert.ok(rows >= 1, p);
    assert.ok((m.match(/<p class="cite"><a href="https:\/\//g) || []).length >= rows, p);
    assert.match(m, /<p class="count-l">Recommends \d+ books? on Stoa<\/p>/);
  }
  const books = [{ id: 'x', title: 'X', authors: [{ name: 'Ann Lee', wd: 'Q9' }] }, { id: 'y', title: 'Y', authors: [{ name: 'Bo Ray' }] }];
  const ev = {
    byWork: new Map([
      ['x', [{ type: 'explicit_recommendation', who: 'Ann Lee', whoSlug: 'ann-lee', whoWd: 'Q9', url: 'https://a.org', published: '2020-01-01' }]],
      ['y', [
        { type: 'read_it', who: 'Cy Doe', whoSlug: 'cy-doe', url: 'https://c.org', published: '2020-01-01' },
        { type: 'editorial_pick', who: 'Ann Lee', whoSlug: 'ann-lee', url: 'https://b.org', published: '2021-02-03' },
        { type: 'explicit_recommendation', who: 'No Source', whoSlug: 'no-source', url: '', published: '2021-02-03' },
      ]],
    ]),
  };
  const recs = recommendersOf(books, ev, RECOMMENDED);
  assert.deepEqual(recs.map((p) => p.slug), ['ann-lee']);
  assert.deepEqual(recs[0].rows.map((r) => r.id), ['y']);
  assert.match(citation(recs[0].rows[0].cites[0]), /Recommended on b\.org, February 3, 2021/);
  assert.equal(slugOf('J. Anthony Lukas'), 'j-anthony-lukas');
});

test('a Book page proof line names the recommender and links to /by/ once that page exists', () => {
  const by = new Set(paths.filter((x) => /^site\/by\/[^/]+\/index\.html$/.test(x)).map((x) => x.split('/')[2]));
  const linked = paths.filter((p) => p.startsWith('site/book/') && /<a href="\/by\/[a-z0-9-]+">Recommended by /.test(on.files[p]));
  for (const p of linked) assert.ok(by.has(on.files[p].match(/<a href="\/by\/([a-z0-9-]+)">Recommended by /)[1]), p);
  // Book page bylines link to the author pages.
  assert.match(main(on.files['site/book/13-bankers-johnson/index.html']), /<a href="\/author\/simon-johnson">Simon Johnson<\/a>/);
});

test('every recommender page is linked, and a book’s Why it’s here links the recommender it names (Vera, #193)', () => {
  const linked = new Set();
  for (const html of Object.values(on.files)) for (const x of html.matchAll(/href="\/by\/([a-z0-9-]+)"/g)) linked.add(x[1]);
  for (const p of paths.filter((x) => /^site\/by\/[^/]+\/index\.html$/.test(x))) assert.ok(linked.has(p.split('/')[2]), p);
  // The proof line is plain text, as on home (Juno #278); Why it's ranked, under it, links the Recommender page.
  const books = Object.entries(on.files).filter(([p]) => p.startsWith('site/book'));
  const proofs = books.map(([, h]) => (h.match(/<p class="proof">[\s\S]*?<\/p>/) || [''])[0]).filter((s) => /recommended by/i.test(s));
  assert.ok(proofs.length > 0);
  for (const s of proofs) assert.doesNotMatch(s, /<a /);
  const whys = books.map(([, h]) => (h.match(/<dl class="an-dl">[\s\S]*?<\/dl>/) || [''])[0]).filter((s) => /Recommended by/.test(s));
  assert.ok(whys.some((s) => /<dd><a class="ev-who" href="\/by\/[a-z0-9-]+">/.test(s)));
});
