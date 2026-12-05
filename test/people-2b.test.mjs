// People 2b (scope ruling 02:27Z Nov 24): role lists (what founders, investors, engineers and product people recommend)
// from verified picks, ROLE_MIN books each or not at all, at most ROLE_PER_PERSON solo picks per person, and one
// Featured lists block on /people linking them and the Best of lists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { bestLists, ROLE_LISTS, ROLE_MIN, ROLE_PER_PERSON } from '../scripts/best-lists.mjs';
import { featuredLists, namesByGroup, peopleIndexMain } from '../scripts/people.mjs';

const tr = (text) => ({ text, ev: true });
const row = (i, roles) => ({ id: `b-${i}`, order: i, year: 2001, tech: 0, recommenders: 1, shelf: true, trust: tr('x'), plainTrust: tr('Plain'), roles });
const peopleTrust = (names) => tr(`Recommended by ${names.join(' and ')}`);

test('namesByGroup keys each book’s recommenders by group, most picks first, leaving out people with no group', () => {
  const g = namesByGroup([
    { name: 'Ann', group: 'founder', books: [{ id: 'a' }, { id: 'b' }] },
    { name: 'Bo', group: 'founder', books: [{ id: 'a' }] },
    { name: 'Cy', group: 'investor', books: [{ id: 'a' }] },
    { name: 'Di', group: null, books: [{ id: 'a' }] },
  ]);
  assert.deepEqual(g.get('a'), { founder: ['Ann', 'Bo'], investor: ['Cy'] });
  assert.deepEqual(g.get('b'), { founder: ['Ann'] });
});

test('a role list ships only with ROLE_MIN books, names that role in its proof, and caps one person’s solo picks', () => {
  const people = ['A', 'B', 'C', 'D', 'E'];
  const rows = Array.from({ length: 20 }, (_, i) => row(i + 1, { founder: [people[i % 5]] }));
  rows.push(row(30, { founder: ['A', 'B'] }), row(31, { investor: ['Z'] }));
  const lists = bestLists(rows, { peopleTrust });
  const f = lists.find((l) => l.slug === 'founders-recommend');
  assert.equal(f.group, 'people');
  assert.equal(f.rows[0].id, 'b-30', 'two founders outrank one');
  assert.equal(f.rows[0].trust.text, 'Recommended by A and B');
  const solo = new Map();
  for (const r of f.rows.slice(1)) solo.set(r.roles.founder[0], (solo.get(r.roles.founder[0]) || 0) + 1);
  assert.ok([...solo.values()].every((n) => n <= ROLE_PER_PERSON));
  assert.equal(f.n, 1 + 5 * ROLE_PER_PERSON);
  assert.ok(!lists.some((l) => l.slug === 'investors-recommend'), `one investor book is under ${ROLE_MIN}`);
  // Without People (no peopleTrust), no role list is built.
  assert.ok(!bestLists(rows).some((l) => l.group === 'people'));
  assert.ok(ROLE_LISTS.every((l) => l.min === ROLE_MIN && l.groups.length));
});

test('/people opens with Featured lists, as /best’s index rows, on the first page only', () => {
  const p = (i) => ({ slug: `p${i}`, name: `P ${i}`, group: 'founder', books: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
  const featured = [{ href: '/best/founders-recommend', label: 'What founders recommend', gloss: 'Picks from people who built companies.', n: 9 }];
  const html = peopleIndexMain([p(1), p(2)], {}, { featured });
  assert.match(html, /<section class="pp-fl bi-g" aria-labelledby="pp-f"><h2 class="sh" id="pp-f">Featured lists<\/h2><ul class="best-idx"><li><a href="\/best\/founders-recommend"><span class="bi-l">What founders recommend<\/span><span class="bi-n">9 books<\/span><\/a><span class="bi-d">Picks from people who built companies\.<\/span><\/li><\/ul><p class="pp-all"><a href="\/best">All lists<\/a><\/p><\/section>/);
  assert.match(html, /<h2 class="sh pp-ph" id="pp-p">Everyone<\/h2>\s*<ul class="pp-grid" role="list" aria-labelledby="pp-p">/);
  assert.doesNotMatch(peopleIndexMain([p(1)], {}, {}), /pp-fl|Everyone/);
});

test('the built /people links every role list that shipped, then the Best of lists', { skip: !existsSync(new URL('../site/people/index.html', import.meta.url)) }, () => {
  const html = readFileSync(new URL('../site/people/index.html', import.meta.url), 'utf8');
  if (!html.includes('pp-fl')) return;
  const hrefs = [...html.match(/<section class="pp-fl[\s\S]*?<\/section>/)[0].matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  const roles = hrefs.filter((h) => /-recommend$/.test(h));
  assert.deepEqual(hrefs.slice(0, roles.length), roles, 'role lists first');
  for (const h of roles) assert.ok(existsSync(new URL(`../site${h}/index.html`, import.meta.url)), h);
  // Best of lists fill the six places the role lists leave (FEATURED_MAX), in their order, then All lists.
  const best = ['/best/tech-picks', '/best/business', '/best/technology', '/best/investing'].filter((h) => existsSync(new URL(`../site${h}/index.html`, import.meta.url)));
  assert.deepEqual(hrefs.slice(roles.length), [...best.slice(0, Math.max(0, 6 - roles.length)), '/best']);
  assert.ok(hrefs.length <= 7, 'six lists at most, then All lists');
});

test('Featured lists: role lists, then the four tech-reader Best of lists, nothing else', () => {
  const l = (slug, group = 'main') => ({ href: `/best/${slug}`, label: slug, n: 9, group });
  const got = featuredLists([l('top'), l('investing'), l('tech-picks'), l('focus', 'topic'), l('founders-recommend', 'people'), l('business'), l('2020s'), l('technology')]);
  assert.deepEqual(got.map((x) => x.href), ['/best/founders-recommend', '/best/tech-picks', '/best/business', '/best/technology', '/best/investing']);
  const three = featuredLists([l('founders-recommend', 'people'), l('builders-recommend', 'people'), l('investors-recommend', 'people'), l('tech-picks'), l('business'), l('technology'), l('investing')]);
  assert.deepEqual(three.map((x) => x.href), ['/best/founders-recommend', '/best/builders-recommend', '/best/investors-recommend', '/best/tech-picks', '/best/business', '/best/technology'], 'six at most');
});

test('namesByGroup: a lead:no guest still counts for a role (the flag names, never qualifies), but leads last', () => {
  const b = (ids) => ids.map((id) => ({ id }));
  const m = namesByGroup([{ name: 'Guest', group: 'founder', lead: 'no', books: b(['x', 'y', 'z']) }, { name: 'Ann', group: 'founder', books: b(['x']) }, { name: 'Solo', group: 'founder', lead: 'no', books: b(['w']) }]);
  assert.deepEqual(m.get('x').founder, ['Ann', 'Guest']);
  assert.deepEqual(m.get('w').founder, ['Solo']);
});
