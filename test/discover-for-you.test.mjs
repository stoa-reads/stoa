// For you on Discover (DZ-3, Juno; source GET /api/me/for-you, Rhea): when the row shows, what it draws, what it keeps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { forYouPicks, tileHtml, forYouRow, wouldShift, fitLeads, flag, FY_FLAG, FY_SUB, bestState, FOR_YOU_MAX } from '../site/discover-for-you.js';
import { forYouSlot } from '../scripts/gallery-browse.mjs';
import { railTile } from '../shared/discover/home.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const pick = (n) => ({ id: `b${n}`, title: `Book ${n}`, authors: ['A. Writer'], lead: 'Because you liked another book' });

test('the endpoint decides: the row shows for a ready answer with picks, and for nothing else', () => {
  const ready = { state: 'ready', picks: [pick(1), pick(2)] };
  assert.deepEqual(forYouPicks(ready).map((p) => p.id), ['b1', 'b2']);
  for (const state of ['empty', 'off', 'done']) assert.equal(forYouPicks({ state, picks: [pick(1)] }), null, state);
  assert.equal(forYouPicks({ state: 'ready', picks: [] }), null, 'ready with no picks');
  assert.equal(forYouPicks(null), null);
  assert.equal(forYouPicks({ state: 'ready', picks: [pick(1), { id: 'x' }, null, { title: '  ' }] }).length, 1, 'a pick without a title is dropped');
  assert.equal(forYouPicks({ state: 'ready', picks: Array.from({ length: 14 }, (_, i) => pick(i)) }).length, FOR_YOU_MAX);
});

const PARTS = {
  acts: (r) => `<a class="sv-s" href="${r.saveHref}" aria-label="Want to read ${r.title}">Want to read</a><a class="ri" href="${r.saveHref.replace('/save/', '/finished/')}">I’ve read it</a>`,
  cover: () => '<span class="cv-box"></span>',
};

test('the frame: For you, See all to /for-you, Tune what you see to /taste, a skeleton, and one shared rail tile to fill', () => {
  const html = forYouSlot(PARTS);
  assert.match(html, /<section class="dz-s dh-sec fy" id="for-you" aria-labelledby="dz-f" data-for-you(?: data-graded)?>/, "with grades on, the rail says so for the tile filler");
  assert.doesNotMatch(html, /data-for-you hidden/, 'shown by CSS, not the hidden attribute ([hidden] is !important here)');
  assert.match(html, /<div class="sec-h"><h2 class="sh" id="dz-f">For you<\/h2><a href="\/for-you">See all<\/a><\/div>/, 'the same heading element as its sibling sections');
  assert.match(html, /<p class="fy-tune"><a href="\/taste">Tune what you see<\/a><\/p>/);
  assert.equal((html.match(/class="card fy-sk" aria-hidden="true"/g) || []).length, 6);
  const tile = html.match(/<template class="fy-tile">([\s\S]*)<\/template>/)[1];
  assert.equal(tile, railTile({ id: '__ID__', path: '__PATH__', title: '__TITLE__', by: '__BY__', proof: '', saveHref: '/save/__ID__?from=__FROM__', tile: { t: '__T__', by: [[false, '__BY__', true]], p: '__LEAD__' } }, { ...PARTS, cover: () => '<span data-fy-cover></span>' }), 'railTile itself'); // PARTS.acts ignores the icon option
  assert.match(tile, /<a class="sv-s" href="\/save\/__ID__\?from=__FROM__"/);
  assert.doesNotMatch(forYouSlot(null), /<template/);
});

test('a tile: the shared tile filled, every value escaped; a book not on this site opens For you with no actions', () => {
  const tpl = forYouSlot(PARTS).match(/<template class="fy-tile">([\s\S]*)<\/template>/)[1];
  const p = { id: 'say-no', title: 'Say "No" <now>: & Why', authors: ['A. O\'Brien', 'B. Lee'], lead: 'Because <you> liked it' };
  const ours = tileHtml(tpl, p, { ours: true });
  assert.doesNotMatch(ours, /__(?:ID|PATH|FROM|TITLE|T|NAME|BY|LEAD)__/);
  assert.match(ours, /href="\/book\/say-no"/);
  assert.match(ours, /save\/say-no\?from=\/book\/say-no/);
  assert.match(ours, /<a class="t-a" href="\/book\/say-no">Say &quot;No&quot; &lt;now&gt;<\/a>/, 'the main title');
  assert.match(ours, /title="Say &quot;No&quot; &lt;now&gt;: &amp; Why"/);
  assert.match(ours, /title="A\. O&#39;Brien, B\. Lee"/);
  assert.match(ours, /<p class="tr"><span>Because &lt;you&gt; liked it<\/span><\/p>/);
  const other = tileHtml(tpl, p, { ours: false });
  assert.match(other, /href="\/for-you"/);
  assert.match(other, /<div class="sv-ri"><\/div><\/li>$/, 'no actions for a book the app’s save can’t find here');
  assert.doesNotMatch(tileHtml(tpl, { ...p, lead: '' }, { ours: true }), /class="tr"/, 'no lead, no proof line');
});

// A section, a store and fetch, with no DOM: enough for the paths that draw nothing.
const fakeSec = (top = 900) => ({
  removed: false,
  remove() {
    this.removed = true;
  },
  querySelector: (s) => (s === '.fy-rail' ? {} : s === 'template.fy-tile' ? { innerHTML: '<li class="card"></li>' } : null),
  nextElementSibling: { getBoundingClientRect: () => ({ top }) },
  classList: { add() {} },
});
const page = ({ flagged = false, painted = true, height = 812 } = {}) => ({
  doc: { documentElement: { hasAttribute: (a) => a === 'data-fy' && flagged } },
  win: { innerHeight: height, performance: { getEntriesByType: () => (painted ? [{ name: 'first-paint' }] : []) } },
});

test('a first row that would land inside the painted screen waits for the next visit: the flag is set, nothing moves', async () => {
  assert.equal(wouldShift(fakeSec(400), page()), true, 'no flag, painted, inside the screen');
  assert.equal(wouldShift(fakeSec(400), page({ flagged: true })), false, 'the room is held');
  assert.equal(wouldShift(fakeSec(400), page({ painted: false })), false, 'before first paint');
  assert.equal(wouldShift(fakeSec(900), page()), false, 'below the screen: drawn as now');
  const sec = fakeSec(400);
  const s = store();
  const fetchImpl = answer({ state: 'ready', picks: [pick(1)] });
  assert.equal(await forYouRow(sec, { fetchImpl, store: s, ...page() }), false);
  assert.equal(sec.removed, true);
  assert.equal(s.m.get(FY_FLAG), '1', 'shown, in its held place, from the next visit');
});
const store = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const answer = (body, status = 200) => async () => ({ ok: status < 400, status, json: async () => body });

test('with no Stoa’s best in the frame, empty and off go too; done, a 401 or a network error always do, and so does the flag', async () => {
  const cases = [answer({ state: 'empty', picks: [pick(1)] }), answer({ state: 'off', picks: [] }), answer({ state: 'done', picks: [] }), answer({}, 401), async () => Promise.reject(new Error('offline'))];
  for (const fetchImpl of cases) {
    const sec = fakeSec();
    const s = store({ [FY_FLAG]: '1' });
    assert.equal(await forYouRow(sec, { fetchImpl, store: s }), false);
    assert.equal(sec.removed, true);
    assert.equal(s.m.has(FY_FLAG), false);
  }
});

test('the one thing kept on this browser is the flag "1" or "best": never a pick, an id or a title', () => {
  const s = store();
  flag(true, s);
  assert.deepEqual([...s.m], [[FY_FLAG, '1']]);
  flag(true, s, 'best');
  assert.deepEqual([...s.m], [[FY_FLAG, 'best']]);
  flag(false, s);
  assert.equal(s.m.size, 0);
  flag(true, { setItem() { throw new Error('private window'); } }); // refused storage changes nothing
  const src = read('site/discover-for-you.js');
  assert.deepEqual([...src.matchAll(/\.setItem\(([^)]*)\)/g)].map((m) => m[1]), ['FY_FLAG, value']);
  assert.deepEqual([...src.matchAll(/flag\(true, store(?:, ([^)]*))?\)/g)].map((m) => m[1] || "'1'"), ["'best'", "'1'"]);
  assert.doesNotMatch(src, /sessionStorage|indexedDB|document\.cookie/);
});

test('session-state.js holds the row’s room before paint only when signed in and the flag is set; site.js loads the row only signed in', () => {
  const ss = read('site/session-state.js');
  const signedInBlock = ss.slice(ss.indexOf("if (has('stoa_state', 'in'))"), ss.indexOf('// Signed out here'));
  assert.match(signedInBlock, /const fy = localStorage\.getItem\('stoa\.fy'\);\n\s+if \(fy === '1' \|\| fy === 'best'\) document\.documentElement\.setAttribute\('data-fy', fy === 'best' \? 'best' : ''\)/);
  const css = read('site/css/reading-room.css');
  assert.match(css, /\.dz-all > \.fy\{display:none\}/);
  assert.match(css, /html\[data-signed-in\]\[data-fy\] \.dz-all > \.fy,\.dz-all > \.fy\.fy-in\{display:block\}/);
  const site = read('site/site.js');
  assert.match(site, /if \(forYouSec && signedIn\(\)\)\n  import\('\.\/discover-for-you\.js'\)/);
  assert.match(site, /localStorage\.removeItem\('stoa\.fy'\); \/\/ signed out/);
});

test('/discover carries the frame first in its block, above Ways in', { skip: !existsSync(new URL('../site/discover/index.html', import.meta.url)) }, () => {
  const html = read('site/discover/index.html');
  const fy = html.indexOf('data-for-you');
  assert.ok(fy > 0 && fy < html.indexOf('id="dz-w"'), 'For you sits above Ways in');
  assert.ok(html.indexOf('class="big-q sf"') < fy, 'under the search block');
});

test('a lead takes at most 2 lines: the fullest of the app’s forms that fits, else the last, whole', () => {
  const el = (forms) => ({ dataset: { leads: JSON.stringify(forms) }, textContent: forms[0] });
  const a = el(['You lean to History', 'A genre you lean to']);
  const b = el(['You lean to Philosophy and religion', 'A genre you lean to']);
  const c = el(['Recommended by Someone With A Very Long Name', 'Publicly recommended, also far too long']);
  fitLeads({ querySelectorAll: () => [a, b, c] }, { measure: (e) => Math.ceil(e.textContent.length / 16) });
  assert.deepEqual([a.textContent, b.textContent, c.textContent], ['You lean to History', 'A genre you lean to', 'Publicly recommended, also far too long']);
});

test('said once along the row (Juno on app #506): a repeat falls through to the next reason, else no lead', () => {
  const box = () => ({ hidden: false });
  const el = (alts) => {
    const tr = box();
    return { tr, dataset: { alts: JSON.stringify(alts) }, textContent: alts[0][0], closest: () => tr };
  };
  const a = el([['An author you liked'], ['You lean to History', 'A genre you lean to']]);
  const b = el([['An author you liked'], ['You lean to Philosophy and religion', 'A genre you lean to']]);
  const c = el([['An author you liked']]);
  const d = el([['Recommended by Antulio Echevarria II', 'Publicly recommended']]);
  const e = el([['Recommended by Nassim Nicholas Taleb', 'Publicly recommended'], ['New in 2025']]);
  fitLeads({ querySelectorAll: () => [a, b, c, d, e] }, { measure: (x) => Math.ceil(x.textContent.length / 16) });
  assert.deepEqual(
    [a, b, c, d, e].map((x) => x.textContent),
    ['An author you liked', 'A genre you lean to', '', 'Publicly recommended', 'New in 2025'],
  );
  assert.equal(c.tr.hidden, true, 'nothing left: its lead line goes');
  assert.equal(a.tr.hidden, false);
});

test('a tile carries every reason’s forms (alts) when the app sends them, else its lead’s', () => {
  assert.match(readFileSync(new URL('../site/discover-for-you.js', import.meta.url), 'utf8'), /span\.dataset\.alts = JSON\.stringify\(p\.alts\)/);
});

// Juno, Nov 29: a reader who has told Stoa nothing yet, or turned personal picks off, still sees For you: Stoa's best
// from the build's template (the shipped ranking, no member data), the same cards and count, with a line on why.
const el = (tag) => {
  const e = { tag, children: [], hidden: true, attrs: {}, set textContent(v) { this.children = [String(v)]; }, get textContent() { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); } };
  e.replaceChildren = (...c) => { e.children = c; };
  e.removeAttribute = (a) => { delete e.attrs[a]; };
  return e;
};
const bestSec = () => {
  const rail = el('ul');
  const sub = el('p');
  const best = { content: { childElementCount: 2, cloneNode: () => ({ best: true }) } };
  return { rail, sub, removed: false, classes: new Set(), remove() { this.removed = true; }, classList: { add(c) { this.owner.classes.add(c); } },
    querySelector(s) { return { '.fy-rail': rail, '.fy-sub': sub, 'template.fy-tile': { innerHTML: '<li class="card"></li>' }, 'template.fy-best': best }[s] || null; } };
};
const docFake = { createElement: (t) => el(t), dispatchEvent() {}, documentElement: { hasAttribute: () => true } };

test('empty and off draw Stoa’s best with their own line; the flag says best', async () => {
  assert.equal(bestState({ state: 'empty', picks: [] }), 'empty');
  assert.equal(bestState({ state: 'off', picks: [] }), 'off');
  assert.equal(bestState({ state: 'done' }), null);
  assert.equal(bestState(null), null);
  for (const state of ['empty', 'off']) {
    const sec = bestSec();
    sec.classList.owner = sec;
    const s = store();
    assert.equal(await forYouRow(sec, { fetchImpl: answer({ state, picks: [] }), store: s, doc: docFake, win: { innerHeight: 800 } }), true, state);
    assert.equal(sec.removed, false);
    assert.deepEqual(sec.rail.children, [{ best: true }], 'the build’s Stoa’s best tiles');
    assert.equal(sec.sub.hidden, false);
    assert.ok(sec.classes.has('fy-in'));
    assert.equal(s.m.get(FY_FLAG), 'best');
  }
  const sec = bestSec();
  sec.classList.owner = sec;
  await forYouRow(sec, { fetchImpl: answer({ state: 'empty', picks: [] }), store: store(), doc: docFake, win: { innerHeight: 800 } });
  assert.equal(sec.sub.textContent, 'Start with Stoa’s best. Mark a few books as read and this list becomes yours.');
  const off = bestSec();
  off.classList.owner = off;
  await forYouRow(off, { fetchImpl: answer({ state: 'off', picks: [] }), store: store(), doc: docFake, win: { innerHeight: 800 } });
  assert.equal(off.sub.textContent, 'Stoa’s best. Personal picks are off in Settings.');
  assert.equal(off.sub.children[1].href, '/settings');
  assert.deepEqual(Object.keys(FY_SUB).sort(), ['empty', 'off']);
});

test('the frame carries Stoa’s best as a template, and the empty line held for first paint', { skip: !existsSync(new URL('../site/discover/index.html', import.meta.url)) }, () => {
  const html = read('site/discover/index.html');
  const sec = html.slice(html.indexOf('data-for-you'), html.indexOf('</section>', html.indexOf('data-for-you')));
  assert.match(sec, /<p class="fy-sub" hidden>Start with Stoa’s best\. Mark a few books as read and this list becomes yours\.<\/p>/);
  const best = sec.slice(sec.indexOf('<template class="fy-best">'));
  assert.equal((best.match(/<li class="card/g) || []).length, 10, 'as many as a ready row');
  assert.doesNotMatch(best, /ml-a/, 'no More like this, as For you’s own tiles');
  assert.match(read('site/css/reading-room.css'), /html\[data-fy="best"\] \.fy \.fy-sub\[hidden\]\{display:block;visibility:hidden\}/);
});
