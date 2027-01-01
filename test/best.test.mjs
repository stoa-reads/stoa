// Best of the year (DIRECTION §16): the year's ranked books with a counted proof, in argmax order, never padded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { bestTitle, withMore, longDate } from '../scripts/gallery-best.mjs';
import { bestMain } from '../shared/collections/collections.mjs';
import { COM_PARTS } from '../scripts/collection-rows.mjs';
import { bestGloss } from '../scripts/reading-room.mjs';
import { bestGloss as waysInGloss } from '../shared/discover/discover-parts.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('"so far" is for the current year only', () => {
  assert.equal(bestTitle(2026, 17, '2026-11-09'), 'Best of 2026 so far');
  assert.equal(bestTitle(2026, 30, '2026-12-31'), 'Best of 2026 so far');
  assert.equal(bestTitle(2026, 24, '2027-01-05'), 'Best of 2026');
  assert.equal(bestTitle(2018, 30, '2026-11-09'), 'Best of 2018');
  assert.equal(longDate('2026-11-09'), 'November 9, 2026');
});

test('"and N more" only on a counted proof line', () => {
  assert.equal(withMore({ text: 'Won the X Prize, 2026', ev: true }, ['prize']).text, 'Won the X Prize, 2026, and 1 more prize');
  assert.equal(withMore({ text: 'Won the X Prize, 2026', ev: true }, ['prize', 'prize']).text, 'Won the X Prize, 2026, and 2 more prizes');
  assert.equal(withMore({ text: 'Won the X Prize, 2026', ev: true }, ['prize', 'recommendation']).text, 'Won the X Prize, 2026, and 2 more');
  assert.equal(withMore({ text: 'Won the X Prize, 2026', ev: true }, []).text, 'Won the X Prize, 2026');
  assert.equal(withMore({ text: 'Recommended by Kirsty Lang', ev: true }, ['prize', 'prize']).text, 'Recommended by Kirsty Lang, and 2 prizes');
  assert.equal(withMore({ text: 'Recommended by Kirsty Lang', ev: true }, ['prize']).text, 'Recommended by Kirsty Lang, and 1 prize');
});

test('the page: real count, numerals, how we choose, other years only with 12 or more books', () => {
  const rows = [{ id: 'a', title: 'A', by: 'X', year: 2026, path: '/book/a', cover: null, subject: null, proof: 'Won the X Prize, 2026', saveable: false }];
  const html = bestMain({ v: 1, kind: 'best', year: 2026, title: bestTitle(2026, 1, '2026-11-09'), as_of: '2026-11-09', rows, others: [{ year: 2026, n: 1 }, { year: 2025, n: 12 }, { year: 2024, n: 11 }] }, COM_PARTS);
  assert.match(html, /<h1 id="best-t">Best of 2026 so far<\/h1>/);
  assert.match(html, /<p class="best-n">1 book so far\. Updated weekly\.<\/p>/);
  assert.match(html, /<span class="n" aria-hidden="true">1<\/span>/);
  assert.match(html, /Nothing is paid for or hand-picked\. <a href="\/about\/ranking">How we rank<\/a>/);
  assert.match(html, /<a href="\/best\/2025">Best of 2025<\/a>/);
  assert.doesNotMatch(html, /best\/2024/);
  assert.doesNotMatch(html, /new this week|up \d/i);
});

test('the built 2026 page lists only ranked 2026 books with a proof, and the Discover menu links it', () => {
  if (!existsSync(new URL('../site/best/2026/index.html', import.meta.url))) return;
  const html = read('site/best/2026/index.html');
  const rank = JSON.parse(read('data/rank/ranking.json')).works;
  const ids = [...html.matchAll(/data-book-id="([^"]+)" data-proof="([^"]*)"/g)].map((m) => [m[1], m[2]]);
  assert.ok(ids.length >= 1);
  for (const [id, proof] of ids) {
    assert.ok(rank[id]?.basis?.length, `${id} is ranked with a counted item`);
    assert.ok(proof, `${id} has a proof line`);
  }
  const orders = ids.map(([id]) => rank[id].order);
  assert.deepEqual(orders, [...orders].sort((a, b) => a - b), 'argmax order');
  assert.match(html, new RegExp(`<p class="best-n">${ids.length} books? so far\\.`));
  // Headings step h1, h2, h3 (Vera, axe heading-order): a hidden h2 names the list its rows' h3s sit under.
  assert.match(html, /<\/p>\s*<h2 class="vh sr-only">The ranking<\/h2>\s*<ol class="rank best-list">/);
  const home = read('site/index.html');
  if (ids.length >= 5 && home.includes('class="hd-dm"')) {
    // While data/home-feature.json features the year, Best of 2026 leads Ways in; otherwise it
    // follows Best of the 2020s. Label and gloss like its siblings (SPEC-DISCOVER-SYSTEM §2.1).
    // The gloss follows the clock ("so far" only while the year runs), so read it from the same helper.
    const gloss = waysInGloss({ year: 2026 }).replace(/[.]/g, '\\.');
    const item = `<li><a href="\\/best\\/2026"><span class="wi-l">Best of 2026<\\/span><span class="wi-d">${gloss}<\\/span><\\/a><\\/li>`;
    assert.match(
      home,
      home.includes('dh-feat')
        ? new RegExp(`<ul class="wi wi-1">${item}`)
        : new RegExp(`<span class="wi-l">Best of the 2020s<\\/span><span class="wi-d">[^<]+<\\/span><\\/a><\\/li>${item}`),
    );
    assert.doesNotMatch(home, /dm-best/);
  }
});

test('the Best-of gloss drops "so far" once the year is over', () => {
  assert.equal(bestGloss({ year: 2026 }, new Date('2026-11-09T12:00:00Z')), 'The year’s best, so far.');
  assert.equal(bestGloss({ year: 2025 }, new Date('2026-11-09T12:00:00Z')), 'The year’s best.');
});
