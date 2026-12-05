// Reading paths (Nov 29): what a path shows, and that nothing unsourced reaches the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathsFrom, pathMain, pathsIndexMain, hostOf, PATHS_MIN } from '../scripts/paths.mjs';

const row = (id) => ({ id, title: `Book ${id}`, by: 'An Author', year: 2020, path: `/book/${id}`, saveHref: `/save/${id}?from=/book/${id}`, coverSrc: null });
const rowOf = (id) => (id.startsWith('gone') ? null : row(id));
const person = (slug) => (slug === 'nobody' ? null : { name: slug === 'lenny' ? 'Lenny Rachitsky' : 'Ken Norton', href: slug === 'lenny' ? '/people/lenny' : '' });
const step = (id, proof = [{ person: 'lenny', source: 'https://www.lennysnewsletter.com/p/x' }], why = `Why ${id}.`) => ({ id, why, proof });
const file = (steps, slug = 'pm') => ({ v: 1, paths: [{ slug, title: 'Product management in five books', dek: 'A dek.', by: 'Stoa editors', updated: '2026-11-29', steps }] });

test('steps keep their order; a book not on Stoa or a proof with no named person drops out', () => {
  const [p] = pathsFrom(file([step('a'), step('gone-1'), step('b', [{ person: 'nobody', source: 'https://x.com' }]), step('c'), step('d', [{ person: 'ken', source: 'https://k.com/p' }])]), { rowOf, person });
  assert.deepEqual(p.steps.map((s) => s.row.id), ['a', 'c', 'd']);
});

test(`a path left with fewer than ${PATHS_MIN} steps isn't built, nor one with a bad slug`, () => {
  assert.equal(pathsFrom(file([step('a'), step('gone-1'), step('c')]), { rowOf, person }).length, 0);
  assert.equal(pathsFrom(file([step('a'), step('b'), step('c')], 'Bad Slug'), { rowOf, person }).length, 0);
  assert.equal(pathsFrom(null, { rowOf, person }).length, 0);
});

test('a proof needs an http(s) source, and a person shows once per step', () => {
  const [p] = pathsFrom(file([step('a', [{ person: 'lenny', source: 'javascript:alert(1)' }, { person: 'lenny', source: 'https://a.com' }, { person: 'lenny', source: 'https://b.com' }]), step('b'), step('c')]), { rowOf, person });
  assert.deepEqual(p.steps[0].proof.map((q) => q.source), ['https://a.com']);
});

test('the page: numbered steps, linked people and sources, the editors named, nothing unescaped', () => {
  const [p] = pathsFrom(file([step('a', undefined, 'Start <here>.'), step('b', [{ person: 'ken', source: 'https://k.com/p' }]), step('c')]), { rowOf, person });
  const html = pathMain(p, { others: [{ slug: 'x', title: 'Another' }] });
  assert.equal((html.match(/class="pt-step"/g) || []).length, 3);
  assert.match(html, /Start &lt;here&gt;\./);
  assert.match(html, /<a href="\/people\/lenny">Lenny Rachitsky<\/a>/);
  assert.match(html, /Recommended by Ken Norton/); // no page: a name, not a link
  assert.match(html, /href="https:\/\/k\.com\/p" rel="noopener"/);
  assert.match(html, /Chosen and ordered by Stoa editors, November 29, 2026/);
  assert.match(html, /href="\/paths\/x"/);
  assert.doesNotMatch(html, /style=/);
  const index = pathsIndexMain([p]);
  assert.match(index, /href="\/paths\/pm"/);
  assert.match(index, /3 books, in order/);
});

test('hostOf', () => {
  assert.equal(hostOf('https://www.lennysnewsletter.com/p/x'), 'lennysnewsletter.com');
  assert.equal(hostOf('nope'), '');
});

test('noteOf replaces the file’s own step notes, and a step with no note shows none', async () => {
  const { pathsFrom, pathMain } = await import('../scripts/paths.mjs');
  const file = { v: 1, paths: [{ slug: 'p', title: 'P', steps: ['a', 'b', 'c'].map((id) => ({ id, why: `Editor note ${id}`, proof: [{ person: 'x', source: 'https://e.com/1' }] })) }] };
  const [p] = pathsFrom(file, { rowOf: (id) => ({ id, title: id, path: `/book/${id}` }), person: () => ({ name: 'X', href: '' }), noteOf: (id) => (id === 'a' ? 'Book line a' : '') });
  assert.deepEqual(p.steps.map((s) => s.why), ['Book line a', '', '']);
  const html = pathMain(p);
  assert.doesNotMatch(html, /Editor note/);
  assert.match(html, /<details class="pt-srcd"><summary>Source<\/summary>/);
});

test('deks: false leaves the path description out', async () => {
  const { pathsFrom } = await import('../scripts/paths.mjs');
  const file = { v: 1, paths: [{ slug: 'p', title: 'P', dek: 'A dek', steps: ['a', 'b', 'c'].map((id) => ({ id, proof: [{ person: 'x', source: 'https://e.com/1' }] })) }] };
  const opts = { rowOf: (id) => ({ id, title: id, path: `/book/${id}` }), person: () => ({ name: 'X', href: '' }) };
  assert.equal(pathsFrom(file, opts)[0].dek, 'A dek');
  assert.equal(pathsFrom(file, { ...opts, deks: false })[0].dek, '');
});

test('a genre page links its reading path under the header, once', async () => {
  const { withPathLink } = await import('../scripts/paths.mjs');
  const page = '<main><header><h1 id="title">Leadership</h1><p class="lede">How people lead.</p></header></main>';
  const out = withPathLink(page, { slug: 'el', title: 'Engineering leadership in five books' });
  assert.match(out, /<p class="g-path"><a href="\/paths\/el">Reading path: Engineering leadership in five books<\/a><\/p>/);
  assert.equal(withPathLink(out, { slug: 'el', title: 'x' }).match(/g-path/g).length, 1);
});

test('the built site: Discover’s Ways in links Reading paths beside All lists, /best lists the paths, book pages link Compare', async () => {
  const { existsSync, readFileSync } = await import('node:fs');
  if (!existsSync('site/paths/index.html')) return;
  const disc = readFileSync('site/discover/index.html', 'utf8');
  assert.match(disc, /id="dz-w">Ways in<\/h2><span class="sec-hl"><a href="\/paths">Reading paths<\/a><a href="\/best">All lists<\/a><\/span>/);
  const best = readFileSync('site/best/index.html', 'utf8');
  assert.match(best, /<h2 class="sh" id="bi-\d">Reading paths<\/h2>/);
  assert.match(best, /href="\/paths\/product-management"/);
  // The Compare link sits in the gallery's More like this block, so a gallery-off build (CI's STOA_GALLERY=0 pass) has none.
  if (process.env.STOA_GALLERY !== '0') assert.match(readFileSync('site/book/accelerate-forsgren/index.html', 'utf8'), /<p class="sim-cmp"><a href="\/compare\?a=[^"]+">Compare with another book<\/a><\/p>/);
});
