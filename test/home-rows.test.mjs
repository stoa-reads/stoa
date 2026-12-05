// site/home-rows.json (audit P0-3): the app's home reads what .com's home draws, so the two homes can't drift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../scripts/books.mjs';
import { check } from '../shared/collections/collections.mjs';

const { files } = build();
const json = files['site/home-rows.json'];
const skip = !json && 'no Reading Room home in this mode';

const section = (html, cls) => {
  const at = Math.max(html.indexOf(`<section class="w sec ${cls}"`), html.indexOf(`<section class="dh-bmc ${cls}"`)); // Today's book may sit in the hero's card slot (R3-96)
  return at < 0 ? '' : html.slice(at, html.indexOf('</section>', at));
};
const inOrder = (html, paths) => paths.every((p, i) => i === 0 || html.indexOf(`href="${p}"`) > html.indexOf(`href="${paths[i - 1]}"`));

test('home-rows.json: one home per Today\'s book candidate, each the books its /_home page draws, in order', { skip }, () => {
  const page = check(JSON.parse(json));
  assert.equal(page.homes.length, Number(files['site/_home/n.txt']));
  assert.ok(JSON.stringify(page).length < 200_000, 'stays small');
  const path = (id) => page.rows[id].path;
  page.homes.forEach((h, i) => {
    const html = files[`site/_home/${String(i).padStart(2, '0')}.txt`];
    assert.ok(section(html, 'td-r').includes(`href="${path(h.lead)}"`), `home ${i}: Today's book is ${h.lead}`);
    // Home v2 (.com only, Juno #693): its first rail and order are its own, so the app's rows file (the old home's books)
    // matches .com's rails only with STOA_HOME_V2=off; the shared renderer is still checked below on the same rows.
    if (html.includes('aria-labelledby="fi"')) return;
    const best = section(html, 'dh-best');
    assert.ok(h.ranked.length && h.ranked.every((id) => best.includes(`href="${path(id)}"`)) && inOrder(best, h.ranked.map(path)), `home ${i}: Stoa's best`);
    for (const k of ['awards', 'recent', 'start']) assert.ok(inOrder(html, h[k].map(path)) && h[k].every((id) => html.includes(`href="${path(id)}"`)), `home ${i}: ${k}`);
    if (h.path) assert.ok(h.path.steps.every((s) => html.includes(`href="${path(s.id)}"`)), `home ${i}: the path`);
  });
});

test('home-rows.json: Ways in, Subjects and Genres covers match covers.json, and links are same-site', { skip }, () => {
  const page = JSON.parse(json);
  const covers = JSON.parse(files['site/discover/covers.json']);
  assert.deepEqual(page.fans, covers.fans);
  assert.deepEqual(page.tops, covers.tops);
  assert.deepEqual(page.genres, covers.genres); // the app needs one file (App builder, Nov 12)
  assert.ok(Object.keys(page.genres).length >= 8);
  assert.ok(Object.values(page.links).every((v) => v === '' || v.startsWith('/')));
});

test('home-rows check: a book twice on one home, or an unknown id, is refused', () => {
  const r = { id: 'a-b', title: 'A', by: null, year: null, path: '/book/a-b', cover: null, subject: null, proof: null, saveable: false };
  const ok = { v: 1, kind: 'home', as_of: null, rows: { 'a-b': r }, homes: [{ lead: 'a-b', ranked: [], path: null, start: [], recent: [], awards: [] }], fans: {}, tops: {}, prizes: [], links: {} };
  assert.ok(check(structuredClone(ok)));
  assert.throws(() => check({ ...structuredClone(ok), homes: [{ ...ok.homes[0], ranked: ['a-b'] }] }), /shows twice/);
  assert.throws(() => check({ ...structuredClone(ok), homes: [{ ...ok.homes[0], start: ['zz'] }] }), /unknown row/);
});

test('the shared rails drawn from home-rows.json alone are byte for byte what .com draws (Today\'s book to Start here)', { skip }, async () => {
  const DH = await import('../shared/discover/home.mjs');
  const { homeParts } = await import('../scripts/reading-room.mjs');
  const { coverSrc } = await import('../shared/discover/cover-box.js');
  const { appLink } = await import('../scripts/entry.mjs');
  const { curlHtml } = await import('../site/typo.js');
  const page = JSON.parse(json);
  // A JSON row as .com's parts take it: its cover URL and Save link from the row alone. Buy isn't in the file (the app
  // has its own), so it is left out of both sides.
  const row = (id) => {
    const r = page.rows[id];
    return { ...r, coverSrc: coverSrc(r.cover || ''), saveHref: r.saveable ? appLink('save', r.id, r.path) : null };
  };
  const parts = { ...homeParts(), buy: () => '' };
  const strip = (s) => s.replace(/<p class="buy-l">[\s\S]*?<\/p>(<p class="buy-n">[\s\S]*?<\/p>)?/g, '');
  page.homes.forEach((h, i) => {
    const html = files[`site/_home/${String(i).padStart(2, '0')}.txt`];
    if (html.includes('aria-labelledby="fi"')) return; // Home v2 has no award, path, recent or start rails (see above)
    // R3-96: Today's book is in the hero block (its line, or the card slot), so the rails start after Genres, no lead.
    const from = html.indexOf('</section>', html.indexOf('aria-labelledby="sj"')) + '</section>'.length;
    const to = html.indexOf('<section class="w sec" aria-label="Keep a reading list"');
    const ours = DH.homeRails(
      { lead: null, awards: h.awards.map(row), path: h.path && { href: h.path.href, steps: h.path.steps.map((s) => ({ stage: s.stage, row: row(s.id) })) }, recent: h.recent.map(row), start: h.start.map(row) },
      parts,
      { prizes: page.prizes, links: page.links },
    );
    const want = strip(html.slice(from, to)).trim();
    const got = strip(curlHtml(ours)).trim(); // .com curls its pages' quotes (typo.js); the app does the same
    const at = [...want].findIndex((c, k) => c !== got[k]);
    assert.equal(got, want, `home ${i} differs at ${at}: ${JSON.stringify(want.slice(at - 80, at + 80))} vs ${JSON.stringify(got.slice(at - 80, at + 80))}`);
  });
});
