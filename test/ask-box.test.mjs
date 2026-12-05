// First prompts in "Tell us what you're after" (SPEC-FIRST-PROMPTS): the bank and stored answers the page reads, the
// box drawn with the new-reader set, and the behaviour: Back keeps the four, a tap serves the stored answer and sends
// nothing, typed words go only to the host.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { askBox, ASK_FINE } from '../shared/discover/ask-box.mjs';
import { chooseLines, swapLines, wireAsk, readSets, readTapped } from '../shared/discover/ask-box.js';
import { promptsData, defaultPrompts } from '../scripts/prompts.mjs';
import { pickPrompts } from '../site/rec/prompts.js';
import { GALLERY_ONLY } from './mode.mjs';

const file = (p) => new URL(`../${p}`, import.meta.url);
const store = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
};

test('site/prompts.json: every line has a stored answer of books with a page here, and nothing typed or personal', { skip: GALLERY_ONLY }, () => {
  const d = JSON.parse(readFileSync(file('site/prompts.json'), 'utf8'));
  assert.ok(d.bank.length >= 100, `${d.bank.length} lines`);
  assert.match(d.h, /^[0-9a-f]{12}$/);
  for (const l of d.bank) {
    assert.deepEqual(Object.keys(l).filter((k) => !['id', 'text', 'genre', 'sub', 'kind', 'sensitive'].includes(k)), [], l.id);
    const ids = d.answers[l.id];
    assert.ok(ids?.length >= 3, `${l.id} has ${ids?.length} books`);
    for (const id of ids) assert.ok(existsSync(file(`site/book/${id}/index.html`)), `${l.id}: ${id} has no page`);
  }
  assert.deepEqual(Object.keys(d.answers).sort(), d.bank.map((l) => l.id).sort());
  // From 1000 px the three lines sit in equal columns, one line each: 40 characters is the longest that fits (Theo's
  // bank rule, 12 to 40). The widest today, "Leadership lessons from the military", is 270 of 285 px at 1000.
  for (const l of d.bank) assert.ok(l.text.length <= 40, `${l.id} is ${l.text.length} characters`);
  assert.ok(Object.values(d.of).length >= 5);
});

test('site/prompts.json is what the build makes from the bank (no hand edits)', { skip: GALLERY_ONLY }, () => {
  const d = JSON.parse(readFileSync(file('site/prompts.json'), 'utf8'));
  const { data } = promptsData();
  assert.deepEqual(data, d);
});

test('/discover carries the new-reader set in the HTML: placeholder and three lines, buttons, and the fine print', { skip: GALLERY_ONLY }, () => {
  const html = readFileSync(file('site/discover/index.html'), 'utf8');
  const d = JSON.parse(readFileSync(file('site/prompts.json'), 'utf8'));
  const [hint, ...rest] = defaultPrompts(d);
  assert.ok(html.includes(`placeholder="${hint.text.replace(/'/g, '&#39;')}" data-id="${hint.id}"`));
  for (const l of rest) assert.ok(html.includes(`<button type="button" class="ask-line" data-id="${l.id}">`), l.id);
  // Typed asks now send from stoareads.com, so Juno's line is under the field, once (Atlas's condition).
  assert.equal(html.split(ASK_FINE.replace(/’/g, '’')).length - 1, 1);
  // Directly under the field and Ask, above the tapped lines, so it never reads as being about a tap (Juno on #451).
  assert.ok(html.indexOf('class="ask-fine"') > html.indexOf('class="ask-row"'));
  assert.ok(html.indexOf('class="ask-fine"') < html.indexOf('class="ask-try-h"'));
  // The heading first, then the search bar, then the box (Juno, Nov 12).
  const at = (x) => html.indexOf(x);
  assert.ok(at('id="rs-t"') > 0 && at('id="rs-t"') < at('class="big-q') && at('class="big-q') < at('data-ask-box'));
  assert.equal(html.match(/id="rs-t"/g).length, 1);
});

test('askBox: the shared markup, escaped, with the fine print only where the host sends typed words', () => {
  const lines = [{ id: 'a-1', text: 'One <b>' }, { id: 'a-2', text: 'Two' }, { id: 'a-3', text: 'Three' }, { id: 'a-4', text: 'Four' }];
  const html = askBox(lines);
  assert.ok(html.includes('placeholder="One &lt;b&gt;" data-id="a-1"'));
  assert.equal((html.match(/class="ask-line"/g) || []).length, 3);
  assert.ok(!html.includes('ask-fine'));
  assert.ok(askBox(lines, { fine: true }).includes(ASK_FINE));
  assert.match(ASK_FINE, /Your books and account don’t go with it/);
  // No bank: today's fixed placeholder and no lines.
  const bare = askBox([]);
  assert.ok(bare.includes('placeholder="How the mind fools us"'));
  assert.ok(!bare.includes('ask-line'));
});

const bank = [
  { id: 'x-1', text: 'One', genre: 'history', kind: 'topic' },
  { id: 'x-2', text: 'Two', genre: 'science', kind: 'need' },
  { id: 'x-3', text: 'Three', genre: 'health', kind: 'moment' },
  { id: 'x-4', text: 'Four', genre: 'economics', kind: 'topic' },
  { id: 'x-5', text: 'Five', genre: 'psychology', kind: 'need' },
];

test('chooseLines: Back or Forward gets the four the reader left; a new load passes the last sets and the tapped', () => {
  const session = store();
  const local = store();
  local.setItem('stoa.asks.tapped', JSON.stringify(['x-5']));
  let seen = null;
  const pick = (b, reader, opts) => ((seen = opts), b.filter((l) => !opts.tapped.includes(l.id)).slice(0, 4));
  const first = chooseLines({ bank }, {}, { pick, session, local, back: false, seed: 's1' });
  assert.deepEqual(first.map((l) => l.id), ['x-1', 'x-2', 'x-3', 'x-4']);
  assert.deepEqual(seen, { seed: 's1', last: [], recent: [], tapped: ['x-5'] });
  assert.deepEqual(readSets(session), [['x-1', 'x-2', 'x-3', 'x-4']]);
  const back = chooseLines({ bank }, {}, { pick: () => assert.fail('no pick on Back'), session, local, back: true });
  assert.deepEqual(back.map((l) => l.id), ['x-1', 'x-2', 'x-3', 'x-4']);
  chooseLines({ bank }, {}, { pick, session, local, back: false, seed: 's2' });
  assert.deepEqual(seen.last, ['x-1', 'x-2', 'x-3', 'x-4']);
  // A kept id the bank no longer has: a fresh pick, never a short set.
  session.setItem('stoa.asks.sets', JSON.stringify([['x-1', 'gone', 'x-3', 'x-4']]));
  assert.equal(chooseLines({ bank }, {}, { pick, session, local, back: true, seed: 's3' }).length, 4);
});

test('the real picker with chooseLines: four different lines, none tapped', () => {
  const d = JSON.parse(readFileSync(file('site/prompts.json'), 'utf8'));
  const session = store();
  const local = store();
  const tapped = d.bank.slice(0, 20).map((l) => l.id);
  local.setItem('stoa.asks.tapped', JSON.stringify(tapped));
  const lines = chooseLines(d, {}, { pick: pickPrompts, session, local, back: false, seed: 'x' });
  assert.equal(new Set(lines.map((l) => l.id)).size, 4);
  assert.ok(lines.every((l) => !tapped.includes(l.id)));
});

// A small stand-in for the page: just what ask-box.js touches.
function fakePage() {
  const listeners = {};
  const mk = (cls, extra = {}) => ({ className: cls, dataset: {}, textContent: '', closest: () => null, ...extra });
  const input = mk('', { value: '', placeholder: 'How the mind fools us', focus() {} });
  const lines = [1, 2, 3].map((i) => mk('ask-line', { dataset: { id: `d-${i}` }, textContent: `Default ${i}` }));
  lines.forEach((b) => (b.closest = (s) => (s === '.ask-line' ? b : null)));
  const results = { innerHTML: '', kids: [], append(...k) { this.kids.push(...k); }, replaceChildren(...k) { this.kids = k; } };
  const form = {
    querySelector: (s) => (s === '.ask-row input' ? input : s === '.ask-results' ? results : null),
    querySelectorAll: (s) => (s === '.ask-line' ? lines : []),
    addEventListener: (t, f) => (listeners[t] = f),
    contains: () => true,
  };
  const win = {
    sessionStorage: store(),
    localStorage: store(),
    location: { search: '' },
    performance: { getEntriesByType: () => [{ type: 'navigate' }] },
    crypto: { getRandomValues: (a) => a.fill(7) },
    document: { createElement: (t) => mk('', { tag: t }) },
  };
  return { form, input, lines, results, win, fire: (t, e) => listeners[t](e) };
}

test('wireAsk: swaps the words in place; a tap serves the stored answer and sends nothing; edited words go to the host', async () => {
  const pg = fakePage();
  const answers = Object.fromEntries(bank.map((l) => [l.id, [`${l.id}-a`, `${l.id}-b`, `${l.id}-c`]]));
  const drawn = [];
  const typed = [];
  let loads = 0;
  const lines = await wireAsk(pg.form, {
    load: async () => (loads++, { h: 'h', bank, answers }),
    pick: (b) => b.slice(1, 5),
    render: async (ids, line) => drawn.push([ids, line]),
    sendTyped: (q) => typed.push(q),
    win: pg.win,
  });
  assert.deepEqual(lines.map((l) => l.id), ['x-2', 'x-3', 'x-4', 'x-5']);
  assert.equal(pg.input.placeholder, 'Two');
  assert.deepEqual(pg.lines.map((b) => [b.dataset.id, b.textContent]), [['x-3', 'Three'], ['x-4', 'Four'], ['x-5', 'Five']]);
  // A tap: the field is left alone and not focused, the stored answer is drawn and its label takes focus, the id is
  // kept as tapped, the host sends nothing (Juno, Nov 12).
  let focused = 0;
  pg.input.focus = () => assert.fail('a tap must not focus the field');
  pg.results.firstElementChild = { focus: () => focused++ };
  pg.fire('click', { target: pg.lines[0], preventDefault() {} });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(pg.input.value, '');
  assert.equal(focused, 1);
  assert.equal(pg.results.firstElementChild.tabIndex, -1);
  assert.deepEqual(drawn, [[answers['x-3'], { id: 'x-3', text: 'Three' }]]);
  assert.deepEqual(typed, []);
  assert.deepEqual(readTapped(pg.win.localStorage), ['x-3']);
  pg.input.focus = () => {};
  // The same words typed and asked: still the stored answer. Other words: the reader's own, to the host.
  pg.input.value = 'Three';
  pg.fire('submit', { preventDefault() {} });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(drawn.length, 2);
  pg.input.value = 'Three, but shorter';
  pg.fire('submit', { preventDefault() {} });
  assert.deepEqual(typed, ['Three, but shorter']);
  // Too short: the note, nothing sent.
  pg.input.value = 'ab';
  pg.fire('submit', { preventDefault() {} });
  assert.equal(typed.length, 1);
  assert.match(pg.results.kids[0].textContent, /Tell us a little more/);
  assert.equal(loads, 1);
  // Nothing typed is ever kept.
  for (const s of [pg.win.sessionStorage, pg.win.localStorage]) for (const v of s.m.values()) assert.ok(!/shorter|ab"/.test(v));
});

test('wireAsk: with the bank unreadable the default lines stay, and a tap says so instead of failing silently', async () => {
  const pg = fakePage();
  const lines = await wireAsk(pg.form, { load: async () => Promise.reject(new Error('blocked')), pick: () => assert.fail(), render: async () => assert.fail(), win: pg.win });
  assert.deepEqual(lines, []);
  assert.equal(pg.input.placeholder, 'How the mind fools us');
  assert.equal(pg.lines[0].textContent, 'Default 1');
  pg.fire('click', { target: pg.lines[0], preventDefault() {} });
  await new Promise((r) => setTimeout(r, 0));
  assert.match(pg.results.kids[0].textContent, /couldn’t show these books/);
});

test('#ask= only fills the field and leaves the address at #ask; ?line= serves that line', async () => {
  const pg = fakePage();
  pg.win.location.hash = '#ask=history%20of%20rome';
  pg.win.location.pathname = '/discover';
  let addr = null;
  pg.win.history = { state: null, replaceState: (s, t, u) => (addr = u) };
  const sent = [];
  await wireAsk(pg.form, { load: async () => ({ bank, answers: {} }), pick: (b) => b.slice(0, 4), render: async () => {}, sendTyped: (q) => sent.push(q), win: pg.win });
  assert.equal(pg.input.value, 'history of rome');
  assert.equal(addr, '/discover#ask');
  assert.deepEqual(sent, []);
  const pg2 = fakePage();
  pg2.win.location.search = '?line=x-2';
  const drawn = [];
  await wireAsk(pg2.form, { load: async () => ({ bank, answers: { 'x-2': ['a', 'b', 'c'] } }), pick: (b) => b.slice(0, 4), render: async (ids) => drawn.push(ids), win: pg2.win });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(pg2.input.value, '');
  assert.deepEqual(drawn, [['a', 'b', 'c']]);
});

test('the served copy of ask-box.js is the shared one, and a tap path holds no network call of its own', () => {
  const src = readFileSync(file('shared/discover/ask-box.js'), 'utf8');
  assert.equal(readFileSync(file('site/ask-box.js'), 'utf8'), src);
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(src));
});

test('search.js: typed words go only to this site’s /api/picks/ask, as { q }, signed in; signed out they stay in the field', () => {
  const s = readFileSync(file('site/search.js'), 'utf8');
  const host = s.slice(s.indexOf('export async function askBoxOn'), s.indexOf("if (typeof document !== 'undefined') {"));
  assert.ok(host.length > 200);
  // One request, same-origin, to the app's existing endpoint through this site's Worker (Atlas, 09:00 UTC Nov 12).
  assert.deepEqual(host.match(/win\.fetch\('[^']+'/g), ["win.fetch('/api/picks/ask'"]);
  assert.match(host, /credentials: 'same-origin'/);
  assert.match(host, /body: JSON\.stringify\(\{ q \}\)/);
  assert.ok(!/stoareads\.app|\$\{app\}|APP\b/.test(host), 'nothing goes straight to the app');
  // Only the words: nothing about the reader's books, ratings or account is read into the ask.
  const send = host.slice(host.indexOf('const sendTyped'), host.indexOf('const ready = wireAsk('));
  assert.ok(!/taste|\/api\/me|localStorage|sessionStorage/.test(send));
  // Signed out: sign in first; the words are not in the sign-in address (to= is the page only).
  assert.match(send, /hasAttribute\('data-signed-in'\)/);
  assert.match(send, /\/api\/session\/start\?to=\$\{encodeURIComponent\(back\)\}/);
  assert.match(send, /const back = `\$\{win\.location\.pathname\}\$\{win\.location\.search\}`/);
  assert.ok(!s.includes('#ask-q'));
  // Elsewhere typed words still travel only in a fragment to the box, never in a query.
  assert.match(s, /\$\{base\}\/discover#ask=\$\{encodeURIComponent\(q\)\}/);
  assert.ok(!/[?&]ask=/.test(s));
});

test('the ask field has no name, so no submit can put typed words in an address', () => {
  assert.ok(!askBox([]).includes('name="ask"'));
});

test('browse-q.js: ?line= keeps the Discover block (and the box) in view', () => {
  const s = readFileSync(file('site/browse-q.js'), 'utf8');
  assert.match(s, /k !== 'line' && k !== 'ask'/);
});

test('each line is a button the size of its whole row, so a tap anywhere on the 44 or 56 px row sends it (Vera on #444)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../shared/discover/ask-box.css', import.meta.url), 'utf8');
  assert.match(css, /\.ask-try li\{display:flex;[^}]*height:44px/);
  assert.match(css, /\.ask-line\{display:flex;align-items:center;box-sizing:border-box;width:100%;min-height:44px;/);
  assert.match(css, /\.ask-try li\{height:56px\}/);
});

// R3-71 (Vera B's VB-34, Juno): signed out, Ask reads "Sign in to ask" from first paint; a press keeps the words (the
// text only, this tab, 30 minutes) through sign-in and asks them on return; signed in, the box is unchanged.
test('R3-71: the button says "Sign in to ask" signed out, from the HTML, and "Ask" signed in', () => {
  assert.match(askBox([], { signIn: true }), /<button class="button ask-go" type="submit"><span data-signed-in-only>Ask<\/span><span data-signed-out-only>Sign in to ask<\/span><\/button>/);
  assert.match(askBox([]), /<button class="button ask-go" type="submit">Ask<\/button>/, 'the app and any host without sign-in keep plain Ask');
  const css = readFileSync(file('site/css/reading-room.css'), 'utf8');
  assert.match(css, /\[data-signed-in\] \[data-signed-out-only\],:root:not\(\[data-signed-in\]\) \[data-signed-in-only\]/);
});

test('R3-71: a signed-out press with nothing typed signs in; with words, they wait for the return', async () => {
  const pg = fakePage();
  const typed = [];
  await wireAsk(pg.form, { load: async () => ({ h: 'h', bank, answers: {} }), pick: (b) => b.slice(1, 5), render: async () => {}, sendTyped: (q) => typed.push(q), signIn: () => true, win: pg.win });
  pg.input.value = '';
  pg.fire('submit', { preventDefault() {} });
  pg.input.value = 'a calm book for a hard week';
  pg.fire('submit', { preventDefault() {} });
  assert.deepEqual(typed, ['', 'a calm book for a hard week']);
});

test('R3-71: keepAsk and takeAsk hold the words once, for 30 minutes, in this tab only', async () => {
  const { keepAsk, takeAsk } = await import('../site/search.js');
  const ss = store();
  ss.removeItem = (k) => ss.m.delete(k);
  const win = { sessionStorage: ss };
  assert.equal(keepAsk(win, 'books on Rome'), true);
  assert.deepEqual([...win.sessionStorage.m.keys()], ['stoa.ask']);
  assert.equal(takeAsk(win), 'books on Rome');
  assert.equal(takeAsk(win), '', 'asked once');
  keepAsk(win, 'books on Rome');
  assert.equal(takeAsk(win, Date.now() + 31 * 60 * 1000), '', 'stale words are dropped');
  assert.equal(keepAsk({ get sessionStorage() { throw new Error('denied'); } }, 'x y z'), false);
  const s = readFileSync(file('site/search.js'), 'utf8');
  const host = s.slice(s.indexOf('export async function askBoxOn'), s.indexOf("if (typeof document !== 'undefined') {"));
  assert.match(host, /if \(!q \|\| keepAsk\(win, q\)\) return win\.location\.assign\(href\);/);
  assert.match(host, /hasAttribute\('data-signed-in'\) \? takeAsk\(win\) : ''/);
});

test('R3-79 (VB-38): when Ask finds no fit, the reader gets Search’s own rows for the same words, never a dead end', () => {
  const s = readFileSync(file('site/search.js'), 'utf8');
  const host = s.slice(s.indexOf('export async function askBoxOn'), s.indexOf("if (typeof document !== 'undefined') {"));
  const instead = host.slice(host.indexOf('const strongFind'), host.indexOf('const sendTyped'));
  assert.ok(instead.length > 100);
  // Search's own books for the same words, in its order and rows, but only the strong matches (Rhea's strongMatches),
  // under one plain lead-in; with none, the honest "nothing yet" and the words offered to Search (Juno).
  assert.match(instead, /const strong = strongMatches\(ix, search\(ix, q\)\);/);
  assert.match(instead, /orderedSearch\(c, ix, q\)\.filter\(\(b\) => strong\.has\(b\.i\)/);
  assert.match(instead, /found\.books\.map\(rowFor\)/);
  assert.match(instead, /'rs-list find-list ask-list'/);
  assert.match(instead, /No close fit among Stoa’s picks\. These match your words:/);
  assert.match(instead, /if \(!found\.books\?\.length\) return \[p\('ask-note', 'Nothing on Stoa fits that yet\.'\), steps\(searchThese\(q\)\)\];/);
  assert.match(instead, /See all \$\{found\.total\.toLocaleString\('en'\)\} results/);
  assert.ok(!/fetch\(|sendBeacon/.test(instead));
  assert.ok(!instead.includes('Try fewer words'));
  // The no-fit branch uses it, and the app's "short list" count line is no longer shown there.
  const send = host.slice(host.indexOf('const sendTyped'), host.indexOf('return wireAsk('));
  assert.match(send, /if \(!books\.length\) \{\s*box\.replaceChildren\(head, \.\.\.\(await searchedInstead\(q\)\)\);/);
  assert.ok(!send.includes("data.note || 'Nothing on our list fits that yet.'"));
});

test('VB-49 (Theo, Rhea): under the picks, strong matches not yet on Stoa’s shelf, with the genre pages’ label', () => {
  const s = readFileSync(file('site/search.js'), 'utf8');
  const host = s.slice(s.indexOf('export async function askBoxOn'), s.indexOf("if (typeof document !== 'undefined') {"));
  const find = host.slice(host.indexOf('const strongFind'), host.indexOf('const searchedInstead'));
  assert.match(find, /strong\.has\(b\.i\) && !\(offShelf && ix\.books\[b\.i\]\?\.pick\)/);
  const send = host.slice(host.indexOf('const sendTyped'), host.indexOf('return wireAsk('));
  // Asked alongside the picks, so the box draws once; never more than three, never a book already picked.
  assert.ok(send.indexOf("strongFind(q, 6, { offShelf: true })") < send.indexOf("win.fetch('/api/picks/ask'"));
  assert.match(send, /\.filter\(\(b\) => !picked\.has\(b\.id\)\)\.slice\(0, 3\)/);
  assert.match(send, /rest\.push\(p\('ask-for ask-off', 'Not yet on Stoa’s shelf\.'\), ol2\)/);
  assert.match(send, /more\.map\(\(b\) => rowFor\(\{ \.\.\.b, why: '', grade: null, pub: null \}\)\)/);
  assert.match(send, /'Reasons are written by AI and can be wrong\.'\), \.\.\.rest\);/);
});

test('VB-49: the off-shelf label sits a section below the AI line', () => {
  assert.match(readFileSync(file('site/css/reading-room.css'), 'utf8'), /\.ask-results \.ask-for\.ask-off\{margin-top:32px\}/);
});
