// Home v2 (HOME-DISCOVER-V2 §v2.2, Juno; audience is the tech industry), on by default (STOA_HOME_V2=off restores the old home):
// the H1 stays the tagline with one line under it, Try leads with tech asks, and "What tech builders
// recommend" (the Recommended in tech list's books) is the first rail, before Ways in, with Stoa's best below.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discoverMain, homeV2, HOME_V2_LEDE, FOUNDERS_TITLE } from '../scripts/reading-room.mjs';

const row = (id, text) => ({ id, title: `Book ${id}`, by: 'A. Writer', path: `/book/${id}`, coverSrc: '', saveHref: null, year: 2020, trust: { text, ev: true } });
const ranked = ['a', 'b', 'c', 'd'].map((id) => row(id, 'Won the Pulitzer Prize'));
const founders = [row('b', 'Recommended by Patrick Collison'), row('e', 'Recommended by 6 people')];

test('v2 is on by default; STOA_HOME_V2=off restores the old home (Juno, #693)', () => {
  assert.equal(homeV2({}), true);
  assert.equal(homeV2({ STOA_HOME_V2: 'off' }), false);
  assert.equal(FOUNDERS_TITLE, 'What tech builders recommend');
});

test('v2: tagline H1 with the builders line, tech Try asks, founders rail first, no book twice', () => {
  const h = discoverMain({ ranked, founders, v2: true, links: { founders: '/best/tech-picks/' } });
  assert.match(h, /<h1 id="v-title">Where great minds meet\.<\/h1><p class="dh-lede">Books the best builders learn from\.<\/p>/);
  assert.equal(HOME_V2_LEDE, 'Books the best builders learn from.');
  assert.match(h, /href="\/browse\?q=first-time%20manager"/);
  assert.match(h, new RegExp(`id="fi">${FOUNDERS_TITLE}<`));
  assert.match(h, /href="\/best\/tech-picks\/"/);
  const at = (s) => h.indexOf(s);
  assert.ok(at('aria-labelledby="fi"') < at('aria-labelledby="wy"') && at('aria-labelledby="wy"') < at('aria-labelledby="sb"'), 'founders, Ways in, Stoa’s best');
  // Book b is in the founders rail, so Stoa's best skips it.
  const best = h.slice(at('aria-labelledby="sb"'), at('aria-labelledby="sj"'));
  assert.doesNotMatch(best, /\/book\/b"/);
  assert.match(best, /\/book\/a"/);
  // HOME-DISCOVER-V2: the award, path, recent and start rails leave Home.
  assert.doesNotMatch(h, /aria-labelledby="(?:aw|sp|rp|sh)"/);
  // Juno (#693): Ways in drops the tile the rail repeats.
  const ways = h.slice(at('aria-labelledby="wy"'), at('aria-labelledby="sb"'));
  assert.doesNotMatch(ways, /href="\/best\/tech-picks\/"/);
});

test('v2 off, or no founders rows: the home is as before', () => {
  for (const input of [{ ranked }, { ranked, founders: [], v2: true }]) {
    const h = discoverMain(input);
    assert.doesNotMatch(h, /dh-lede|id="fi"/);
    assert.ok(h.indexOf('aria-labelledby="sb"') < h.indexOf('aria-labelledby="wy"'), 'Stoa’s best, then Ways in');
  }
});

test('founders rail proof: a tech-group person leads, in 3 lines if one fits, else 4, never the count while one fits (Juno, #693)', async () => {
  const { foundersProof } = await import('../scripts/books.mjs');
  const short = foundersProof(['Mark Manson', 'David Heinemeier Hansson', 'Jo Li', 'A B', 'C D'], new Set(['David Heinemeier Hansson', 'Jo Li']));
  assert.equal(short.trust.text, 'Recommended by Jo Li and 4 more');
  assert.equal(short.proofLines, undefined);
  const long = foundersProof(['Mark Manson', 'Bruce Schneier', 'A B', 'C D', 'E F'], new Set(['Bruce Schneier']));
  assert.equal(long.trust.text, 'Recommended by Bruce Schneier and 4 more');
  assert.equal(long.proofLines, 4);
});

test('the lead rotates down the rail: someone who has not led yet, a repeat only when no one else fits (Juno, #693)', async () => {
  const { foundersProof } = await import('../scripts/books.mjs');
  const used = new Set();
  const tech = new Set(['Ken Norton', 'Will Larson']);
  assert.equal(foundersProof(['Ken Norton', 'Will Larson', 'A B'], tech, used).trust.text, 'Recommended by Ken Norton and 2 more');
  assert.equal(foundersProof(['Ken Norton', 'Will Larson', 'A B'], tech, used).trust.text, 'Recommended by Will Larson and 2 more');
  assert.equal(foundersProof(['Ken Norton', 'C D'], tech, used).trust.text, 'Recommended by Ken Norton and C D');
});

test('foundersProof: rotation skips a lead:no guest while another tech name fits (Juno, Nov 24)', async () => {
  const { foundersProof } = await import('../scripts/books.mjs');
  const tech = new Set(['Guest One', 'Will Larson']);
  assert.match(foundersProof(['Guest One', 'Will Larson', 'A B'], tech, new Set(), new Set(['Guest One'])).trust.text, /^Recommended by Will Larson/);
  // The flag names, never qualifies: a book whose only tech name is lead:no leads with the best other name, any group.
  assert.match(foundersProof(['A B', 'Guest One'], new Set(['Guest One']), new Set(), new Set(['Guest One'])).trust.text, /^Recommended by A B and Guest One/);
  assert.equal(foundersProof(['Guest One'], new Set(['Guest One']), new Set(), new Set(['Guest One'])).trust.text, 'Recommended by Guest One');
});
