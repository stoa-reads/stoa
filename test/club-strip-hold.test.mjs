// R3-23: Discover's Your clubs strip lands in room held from first paint, so it never moves the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { drawStrip, stripShape, stripFlag, YCR_FLAG, STRIP_MAX } from '../site/my-clubs.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// A small DOM: enough for drawStrip (tree, attributes, rects).
function makeDoc({ heldAttr = null, allTop = 400, innerHeight = 800, innerWidth = 375, stripHeight = 161, allHeight = 2000, sectionTops = [] } = {}) {
  const attrsOf = (el) => el._a;
  class El {
    constructor(tag) {
      Object.assign(this, { tagName: tag.toUpperCase(), _a: new Map(), children: [], parent: null, style: {}, className: '', textContent: '', id: '' });
      this.ownerDocument = doc;
    }
    setAttribute(k, v) { this._a.set(k, String(v)); }
    getAttribute(k) { return this._a.has(k) ? this._a.get(k) : null; }
    removeAttribute(k) { this._a.delete(k); }
    hasAttribute(k) { return this._a.has(k); }
    addEventListener() {}
    append(...n) { for (const c of n) { c.remove?.(); c.parent = this; this.children.push(c); } }
    prepend(...n) { for (const c of n.reverse()) { c.remove?.(); c.parent = this; this.children.unshift(c); } }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
    before(n) { const p = this.parent; n.remove(); n.parent = p; p.children.splice(p.children.indexOf(this), 0, n); }
    replaceWith(n) { const p = this.parent; const i = p.children.indexOf(this); n.remove(); n.parent = p; p.children[i] = n; this.parent = null; }
    *walk() { for (const c of this.children) { yield c; yield* c.walk(); } }
    querySelector(sel) {
      for (const e of this.walk()) {
        if (sel === '#dz-all' && e.id === 'dz-all') return e;
        const m = sel.match(/^\[([\w-]+)\]$/);
        if (m && attrsOf(e).has(m[1])) return e;
      }
      return null;
    }
    getBoundingClientRect() {
      if (this.id === 'dz-all') return { top: allTop, width: 335, height: allHeight };
      return { top: this._top ?? allTop, width: 335, height: this.className.includes('ycr') ? stripHeight : 0 };
    }
  }
  const doc = {
    createElement: (t) => new El(t),
    documentElement: null,
    defaultView: { innerHeight, innerWidth },
    querySelector: (s) => main.querySelector(s),
  };
  doc.documentElement = new El('html');
  if (heldAttr) doc.documentElement.setAttribute('data-ycr', heldAttr);
  const main = new El('main');
  const all = new El('div');
  all.id = 'dz-all';
  const hold = new El('section');
  hold.className = 'dz-s ycr ycr-hold';
  hold.setAttribute('data-ycr-hold', '');
  const ways = new El('section');
  ways.className = 'dz-s dh-sec';
  all.append(hold, ways);
  // More Discover sections under Ways in, each at its own top in the window as it is scrolled now.
  const more = sectionTops.map((t, i) => Object.assign(new El('section'), { className: 'dz-s', id: `s${i}`, _top: t }));
  all.append(...more);
  main.append(all);
  return { doc, main, all, hold, ways, more };
}

function withStorage(fn, init = {}) {
  const store = new Map(Object.entries(init));
  const prev = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  try {
    fn(store);
  } finally {
    globalThis.localStorage = prev;
  }
}

const club = (i) => ({ memberId: `m${i}`, clubId: `c${i}`, club: `Club ${i}`, reading: { title: 'Deep Work', authors: ['Cal Newport'], cover: null }, choosing: false, voteId: null, next: null, round: null });

test('the flag is the strip’s shape, height and window width only: never a club or a book', () => {
  assert.equal(YCR_FLAG, 'stoa.ycr');
  assert.equal(STRIP_MAX, 2);
  assert.deepEqual([0, 1, 2, 3, 7].map(stripShape), [null, '1', '2', '2+', '2+']);
  assert.equal(stripFlag('2+', 283.9, 375), '2+|284|375');
  assert.equal(stripFlag(null, 100, 375), null);
});

test('room held (data-ycr): the strip takes the frame’s place, Ways in stays put, and its height is kept for next time', () => {
  withStorage((store) => {
    const { doc, main, all, hold, ways } = makeDoc({ heldAttr: '1' });
    const sec = drawStrip(main, [club(0)]);
    assert.ok(sec && sec.hasAttribute('data-club-strip'));
    assert.equal(all.children[0], sec, 'in the frame’s place, first in the block');
    assert.equal(all.children[1], ways);
    assert.equal(hold.parent, null, 'the frame is gone');
    assert.equal(store.get('stoa.ycr'), '1|161|375');
    assert.ok(!JSON.stringify([...store.values()]).includes('Club'), 'no club name kept');
    assert.ok(doc);
  });
});

// A first visit with empty storage (Vera B's Nov 21 walk): the club still shows, under the first screen (Juno, the R3-92 rule).
for (const [innerWidth, innerHeight] of [[375, 812], [1366, 768]]) {
  test(`cold storage at ${innerWidth}: drawn in front of the first section under the fold, nothing on screen moves, height kept`, () => {
    withStorage((store) => {
      const { main, all, ways, more } = makeDoc({ heldAttr: null, allTop: 400, innerHeight, innerWidth, stripHeight: 332, sectionTops: [620, innerHeight + 40, innerHeight + 700] });
      assert.equal(store.size, 0, 'nothing kept on this browser yet');
      const sec = drawStrip(main, [club(0), club(1), club(2)]);
      assert.ok(sec && sec.hasAttribute('data-club-strip'), 'the strip is on the page this visit');
      assert.deepEqual(all.children, [ways, more[0], sec, more[1], more[2]], 'after everything on screen, before the first section under it');
      assert.equal(sec.hasAttribute('aria-hidden'), false);
      assert.deepEqual([sec.style.position, sec.style.visibility, sec.style.width], ['', '', ''], 'in the flow and seen, as any section');
      assert.equal(store.get('stoa.ycr'), `2+|332|${innerWidth}`, 'the next visit holds its room at the top');
      assert.equal(drawStrip(main, [club(0), club(1), club(2)]), null, 'never drawn twice');
      assert.equal(all.children.filter((c) => c.hasAttribute('data-club-strip')).length, 1);
    });
  });
}

test('cold storage, then the next visit: room held, the strip is at the top and only there', () => {
  withStorage((store) => {
    const cold = makeDoc({ heldAttr: null, sectionTops: [900] });
    assert.ok(drawStrip(cold.main, [club(0)]));
    const flag = store.get('stoa.ycr');
    assert.equal(flag, '1|161|375');
    assert.deepEqual(runSessionState({ flag }), { ycr: '1', h: '161px' }, 'session-state.js holds the room before paint');
    const next = makeDoc({ heldAttr: '1', sectionTops: [900] });
    const sec = drawStrip(next.main, [club(0)]);
    assert.equal(next.all.children[0], sec, 'in the frame’s place');
    assert.equal(next.all.children.filter((c) => c.hasAttribute('data-club-strip')).length, 1, 'not under the fold as well');
  });
});

test('cold storage on a short page: no section starts under the fold, so it goes after the last one, still off screen', () => {
  withStorage((store) => {
    const { main, all, ways, more } = makeDoc({ heldAttr: null, allTop: 400, innerHeight: 812, allHeight: 700, sectionTops: [600] });
    const sec = drawStrip(main, [club(0)]);
    assert.deepEqual(all.children, [ways, more[0], sec]);
    assert.equal(store.get('stoa.ycr'), '1|161|375');
  });
});

test('cold storage and nothing off screen at all: not drawn this visit, but its height is learnt unseen for the next', () => {
  withStorage((store) => {
    const { main, all, ways } = makeDoc({ heldAttr: null, allTop: 400, innerHeight: 812, allHeight: 300, stripHeight: 332 });
    assert.equal(drawStrip(main, [club(0), club(1), club(2)]), null);
    assert.deepEqual(all.children, [ways], 'nothing new in the block, and the frame is gone');
    assert.equal(store.get('stoa.ycr'), '2+|332|375');
  });
});

test('no room held but the place is below the screen: drawn now, nothing on screen moves', () => {
  withStorage((store) => {
    const { main, all } = makeDoc({ heldAttr: null, allTop: 900, innerHeight: 812 });
    const sec = drawStrip(main, [club(0), club(1)]);
    assert.equal(all.children[0], sec);
    assert.equal(store.get('stoa.ycr'), '2|161|375');
  });
});

test('no clubs any more: the frame and the flag both go', () => {
  withStorage(
    (store) => {
      const { main, hold } = makeDoc({ heldAttr: '2' });
      assert.equal(drawStrip(main, []), null);
      assert.equal(hold.parent, null);
      assert.equal(store.has('stoa.ycr'), false);
    },
    { 'stoa.ycr': '2|240|375' },
  );
});

// session-state.js, run as the browser runs it, in <head> before paint.
function runSessionState({ cookie = 'stoa_state=in', flag = null, innerWidth = 375 } = {}) {
  const attrs = new Map();
  const props = new Map();
  const documentElement = { setAttribute: (k, v) => attrs.set(k, v), style: { setProperty: (k, v) => props.set(k, v) } };
  const ls = { getItem: (k) => (k === 'stoa.ycr' ? flag : null), setItem() {}, removeItem() {} };
  const ctx = { document: { cookie, documentElement, querySelector: () => null, addEventListener() {} }, localStorage: ls, window: { innerWidth }, location: { pathname: '/discover', search: '', replace() {} } };
  vm.runInNewContext(read('site/session-state.js'), ctx);
  return { ycr: attrs.get('data-ycr'), h: props.get('--ycr-h') };
}

test('session-state.js: the shape always, the height only at the same window width, nothing signed out or for junk', () => {
  assert.deepEqual(runSessionState({ flag: '2+|284|375' }), { ycr: '2+', h: '284px' });
  assert.deepEqual(runSessionState({ flag: '2+|284|390' }), { ycr: '2+', h: undefined }, 'another width: the usual height');
  assert.deepEqual(runSessionState({ flag: '1|0|0' }), { ycr: '1', h: undefined });
  assert.deepEqual(runSessionState({ flag: '1|161|375', cookie: '' }), { ycr: undefined, h: undefined }, 'signed out');
  for (const junk of ['3', '2+|9e9|375', '<b>|1|375', ''])
    assert.equal(runSessionState({ flag: junk }).h, undefined, junk);
  assert.equal(runSessionState({ flag: '3' }).ycr, undefined);
});

test('the frame is in /discover’s block, first, shown only signed in with the flag; signing out drops the flag', () => {
  const css = read('site/css/reading-room.css');
  assert.match(css, /\.dz-all > \.ycr-hold\{display:none;/);
  assert.match(css, /html\[data-signed-in\]\[data-ycr\] \.dz-all > \.ycr-hold\{display:block;height:var\(--ycr-h,137px\)\}/);
  assert.match(read('site/site.js'), /localStorage\.removeItem\('stoa\.ycr'\)/);
  assert.match(css, /html:has\(\[data-club-strip\]\) \.dz-club\{display:none\}/, 'the strip shown, Read with others drops');
  if (!fs.existsSync(new URL('../site/discover/index.html', import.meta.url))) return;
  const html = read('site/discover/index.html');
  const at = html.indexOf('data-ycr-hold');
  assert.ok(at > 0 && at < html.indexOf('data-for-you') && at < html.indexOf('id="dz-w"'), 'first in the block, above For you and Ways in');
  assert.match(html, /<section class="dz-s ycr ycr-hold" data-ycr-hold aria-hidden="true">/);
  if (fs.existsSync(new URL('../site/browse/index.html', import.meta.url)))
    assert.equal(read('site/browse/index.html').includes('data-ycr-hold'), false, 'Discover only');
});

// R3-92 (Juno): Home shows the same strip, right under the Book of the month and Today's book pair, in held room.
function runSessionStateHome({ cookie = 'stoa_state=in', flag = null, innerWidth = 375 } = {}) {
  const attrs = new Map();
  const props = new Map();
  const documentElement = { setAttribute: (k, v) => attrs.set(k, v), style: { setProperty: (k, v) => props.set(k, v) } };
  const ls = { getItem: (k) => (k === 'stoa.ycrh' ? flag : null), setItem() {}, removeItem() {} };
  const ctx = { document: { cookie, documentElement, querySelector: () => null, addEventListener() {} }, localStorage: ls, window: { innerWidth }, location: { pathname: '/', search: '', replace() {} } };
  vm.runInNewContext(read('site/session-state.js'), ctx);
  return { ycrh: attrs.get('data-ycrh'), h: props.get('--ycrh-h'), ycr: attrs.get('data-ycr') };
}

test('Home has its own flag, read before paint like Discover’s, and never mixed with it (R3-92)', async () => {
  const { YCR_HOME_FLAG } = await import('../site/my-clubs.js');
  assert.equal(YCR_HOME_FLAG, 'stoa.ycrh');
  assert.deepEqual(runSessionStateHome({ flag: '2+|280|375' }), { ycrh: '2+', h: '280px', ycr: undefined });
  assert.deepEqual(runSessionStateHome({ flag: '1|134|390' }), { ycrh: '1', h: undefined, ycr: undefined });
  assert.equal(runSessionStateHome({ flag: '1|134|375', cookie: '' }).ycrh, undefined, 'signed out');
  assert.equal(runSessionStateHome({ flag: '<b>|1|375' }).ycrh, undefined);
  assert.match(read('site/site.js'), /localStorage\.removeItem\('stoa\.ycrh'\)/);
  assert.match(read('site/site.js'), /document\.querySelector\('main\[data-discover\], main\.dh-home, \.bk-acts'\)/);
  const js = read('site/my-clubs.js');
  assert.match(js, /doc\.querySelector\('main\[data-discover\], main\.dh-home'\)/);
  assert.match(js, /const key = home \? YCR_HOME_FLAG : YCR_FLAG;/);
  assert.match(js, /el\(doc, 'section', home \? 'w sec ycr' : 'dz-s ycr'\)/, 'the same strip, in Home’s column');
});

test('Home’s frame sits right after the hero block and shows only signed in with data-ycrh (R3-92, R3-96)', () => {
  const css = read('site/css/reading-room.css');
  assert.match(css, /main\.dh-home > \.ycr-hold\{display:none;box-sizing:border-box;overflow:hidden\}/);
  assert.match(css, /html\[data-signed-in\]\[data-ycrh\] main\.dh-home > \.ycr-hold\{display:block;height:var\(--ycrh-h,137px\)\}/);
  if (!fs.existsSync(new URL('../site/index.html', import.meta.url))) return;
  const html = read('site/index.html');
  if (!html.includes('class="w dh-hero"')) return; // the gallery-off home has no hero block and no frame
  const hero = html.indexOf('</section>', html.indexOf('class="w dh-hero"'));
  const line = html.indexOf('data-td-line');
  const disc = html.indexOf('class="w dh-disc');
  const hold = html.indexOf('data-ycr-hold');
  assert.ok(hold > Math.max(hero, line) && hold < html.indexOf('aria-labelledby="sb"'), 'after the hero and Today’s line, before Stoa’s best');
  assert.ok(disc < 0 || disc > html.indexOf('aria-labelledby="sb"'), 'the disclosure is not under Today’s book: it sits at the foot of Home');
  assert.match(read('site/my-clubs.js'), /\['\[data-td-line\]', '\.dh-hero'\]\.map\(\(s\) => main\.querySelector\(s\)\)\.find\(shown\)/);
  assert.match(html, /<section class="w sec ycr ycr-hold" data-ycr-hold aria-hidden="true"><h2 class="sh">Your clubs<\/h2><\/section>/);
});

// R3-94 (Juno): Home's first visit draws the strip too, under the first screen, by the same rule as Discover's.
function makeHome({ heldAttr = null, innerHeight = 768, innerWidth = 1366, pairBottom = 700, tops = [], stripHeight = 137, staleDisc = false } = {}) {
  let doc;
  class El {
    constructor(tag, className = '') {
      Object.assign(this, { tagName: tag.toUpperCase(), _a: new Map(), children: [], parent: null, style: {}, className, textContent: '', id: '' });
      this.ownerDocument = doc;
      this.classList = { contains: (c) => this.className.split(/\s+/).includes(c) };
    }
    setAttribute(k, v) { this._a.set(k, String(v)); }
    getAttribute(k) { return this._a.has(k) ? this._a.get(k) : null; }
    removeAttribute(k) { this._a.delete(k); }
    hasAttribute(k) { return this._a.has(k); }
    addEventListener() {}
    get nextElementSibling() { const p = this.parent; return p ? p.children[p.children.indexOf(this) + 1] ?? null : null; }
    append(...n) { for (const c of n) { c.remove(); c.parent = this; this.children.push(c); } }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
    before(n) { const p = this.parent; n.remove(); n.parent = p; p.children.splice(p.children.indexOf(this), 0, n); }
    after(n) { const p = this.parent; n.remove(); n.parent = p; p.children.splice(p.children.indexOf(this) + 1, 0, n); }
    replaceWith(n) { const p = this.parent; const i = p.children.indexOf(this); n.remove(); n.parent = p; p.children[i] = n; this.parent = null; }
    *walk() { for (const c of this.children) { yield c; yield* c.walk(); } }
    querySelector(sel) {
      for (const e of this.walk()) {
        const a = sel.match(/^\[([\w-]+)\]$/);
        if (a ? e._a.has(a[1]) : sel.startsWith('.') && e.classList.contains(sel.slice(1))) return e;
      }
      return null;
    }
    getClientRects() { return this._hidden ? [] : [this.getBoundingClientRect()]; }
    getBoundingClientRect() {
      // A strip laid out 0 px wide wraps tall (Vera B, #633): 367 px, not its real height.
      if (this.classList.contains('ycr')) { const h = this.style.width === '0px' ? 367 : stripHeight; return { top: 0, bottom: h, width: 1100, height: h }; }
      if (this._hidden) return { top: 0, bottom: 0, width: 0, height: 0 };
      const top = this._top ?? 0;
      return { top, bottom: top + (this._h ?? 300), width: 1100, height: this._h ?? 300 };
    }
  }
  doc = { createElement: (t) => new El(t), defaultView: { innerHeight, innerWidth }, querySelector: (s) => main.querySelector(s) };
  doc.documentElement = new El('html');
  if (heldAttr) doc.documentElement.setAttribute('data-ycrh', heldAttr);
  const main = new El('main', 'dh-home');
  const hero = Object.assign(new El('section', 'w dh-hero'), { _top: 0, _h: 300 });
  const pair = Object.assign(new El('div', 'w sec bm-pair'), { _top: pairBottom - 300, _h: 300 });
  const hold = new El('section', 'w sec ycr ycr-hold');
  hold.setAttribute('data-ycr-hold', '');
  const secs = tops.map((t, i) => Object.assign(new El('section', 'w sec'), { id: `h${i}`, _top: t, _h: 300 }));
  const disc = staleDisc ? Object.assign(new El('p', 'w dh-disc buy-n'), { _hidden: true }) : null;
  main.append(hero, pair, ...(disc ? [disc] : []), hold, ...secs);
  return { doc, main, pair, hold, secs, disc };
}

for (const [innerWidth, innerHeight] of [[1366, 768], [375, 812]]) {
  test(`Home, cold at ${innerWidth}: the pair ends on screen, so the strip goes before the first section under the fold (R3-94)`, () => {
    withStorage((store) => {
      const { main, pair, secs } = makeHome({ innerWidth, innerHeight, pairBottom: 700, tops: [700, innerHeight + 30, innerHeight + 330] });
      const sec = drawStrip(main, [club(0), club(1)]);
      assert.ok(sec && sec.hasAttribute('data-club-strip'), 'the club shows on the first visit');
      assert.equal(sec.hasAttribute('aria-hidden'), false);
      assert.deepEqual(main.children.slice(1), [pair, secs[0], sec, secs[1], secs[2]], 'nothing on screen moves; the frame is gone');
      assert.equal(store.get('stoa.ycrh'), `2|137|${innerWidth}`, 'the next visit holds its room right after the pair');
      assert.equal(store.get('stoa.ycr'), undefined, 'Discover’s flag is not touched');
      assert.equal(drawStrip(main, [club(0), club(1)]), null, 'never drawn twice');
    });
  });
}

test('Home, cold: sections that run on under the fold with none starting there take the strip after the last (R3-94)', () => {
  withStorage(() => {
    const { main, secs } = makeHome({ pairBottom: 500, tops: [500] }); // one 300px section from 500 to 800, past 768
    const sec = drawStrip(main, [club(0)]);
    assert.ok(sec);
    assert.equal(main.children.at(-1), sec);
    assert.equal(main.children.at(-2), secs[0]);
  });
});

test('Home, cold: with everything after the pair on screen, the strip waits for the next visit (R3-94)', () => {
  withStorage((store) => {
    const { main } = makeHome({ innerHeight: 2000, pairBottom: 700, tops: [700, 1000] });
    assert.equal(drawStrip(main, [club(0)]), null);
    assert.equal(main.querySelector('[data-club-strip]'), null);
    assert.equal(store.get('stoa.ycrh'), '1|137|1366', 'its height is learnt for the held frame');
  });
});

test('Home, then the next visit: data-ycrh holds the room after the pair and the strip takes the frame (R3-94)', () => {
  withStorage(() => {
    const { main, pair, hold } = makeHome({ heldAttr: '1', pairBottom: 700, tops: [700, 1000] });
    const sec = drawStrip(main, [club(0)]);
    assert.ok(sec);
    assert.equal(main.children[2], sec, 'right after the pair, where the frame was');
    assert.equal(main.children[1], pair);
    assert.equal(hold.parent, null);
  });
});

test('Home, stale month: a hidden disclosure is never the anchor, so the strip is measured at full width (Vera B, #633)', () => {
  withStorage((store) => {
    const { main } = makeHome({ innerHeight: 2000, pairBottom: 700, tops: [700, 1000], staleDisc: true });
    assert.equal(drawStrip(main, [club(0)]), null);
    assert.equal(store.get('stoa.ycrh'), '1|137|1366', 'its real height, not 367 from a 0 px wide probe');
  });
});
