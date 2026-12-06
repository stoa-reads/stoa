// S6 (UX audit, Nov 28): a club's book shows where it is on your own shelf, and a tap never moves a book you have.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A small DOM: enough for the control to draw, repaint and take a click.
class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.children = [];
    this.parent = null;
    this.handlers = {};
    this.style = {};
    const set = new Set();
    this.classList = {
      add: (...c) => c.forEach((x) => set.add(x)),
      remove: (...c) => c.forEach((x) => set.delete(x)),
      toggle: (c, on) => (on ? set.add(c) : set.delete(c)),
      contains: (c) => set.has(c),
    };
    Object.defineProperty(this, 'className', {
      set: (v) => {
        String(v)
          .split(/\s+/)
          .filter(Boolean)
          .forEach((x) => set.add(x));
      },
      get: () => [...set].join(' '),
    });
  }
  setAttribute(k, v) {
    if (k === 'class') this.className = v;
    else this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  removeAttribute(k) {
    delete this.attrs[k];
  }
  addEventListener(type, fn) {
    (this.handlers[type] ||= []).push(fn);
  }
  append(...c) {
    for (const x of c) {
      const n = typeof x === 'string' ? x : x;
      if (n instanceof FakeEl) n.parent = this;
      this.children.push(n);
    }
  }
  after(n) {
    this._said = n?.textContent;
  }
  replaceChildren(...c) {
    this.children = [];
    this.append(...c);
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  get isConnected() {
    return true;
  }
  getClientRects() {
    return [];
  }
  set textContent(v) {
    this.children = [String(v)];
  }
  get textContent() {
    return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('');
  }
  querySelector(sel) {
    const cls = sel.replace(/^\./, '');
    for (const c of this.children)
      if (c instanceof FakeEl) {
        if (c.classList.contains(cls) || c.tagName.toLowerCase() === sel) return c;
        const d = c.querySelector(sel);
        if (d) return d;
      }
    return null;
  }
  async click() {
    for (const fn of this.handlers.click || []) await fn({ currentTarget: this, target: this });
  }
}
globalThis.Node = FakeNode;
globalThis.document = {
  createElement: (t) => new FakeEl(t),
  createElementNS: (_, t) => new FakeEl(t),
  addEventListener() {},
  querySelector: () => null,
  querySelectorAll: () => [],
  documentElement: new FakeEl('html'),
  body: new FakeEl('body'),
};

const calls = [];
let shelf = [];
globalThis.fetch = async (path, opts = {}) => {
  const method = opts.method || 'GET';
  const body = opts.body ? JSON.parse(opts.body) : undefined;
  calls.push({ method, path, body });
  let data = {};
  if (method === 'GET' && path === '/api/me/books') data = { books: shelf };
  if (method === 'POST' && path === '/api/me/books') data = { book: { id: 'new1', ...body, addedAt: '2026-11-29T00:00:00Z' } };
  return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
};

const { sameBook, stateWord, sinceLine, statusControl, forgetMine, STATES } = await import('../public/status-control.js');
const said = (b) => b._said || '';
const tick = () => new Promise((r) => setTimeout(r, 0));

test('the four states, and the three words with Didn’t finish', () => {
  assert.deepEqual(
    STATES.map(([, w]) => w),
    ['Want to read', 'Reading now', 'Read', 'Didn’t finish'],
  );
  assert.equal(stateWord('reading'), 'Reading now');
  assert.equal(stateWord('nonsense'), 'Want to read');
});

test('the same book: Open Library key, or title in any case with the first author, or the short title', () => {
  const club = { title: 'The Hard Thing About Hard Things', authors: ['Ben Horowitz'] };
  assert.ok(sameBook(club, { title: 'the hard thing about hard things', authors: ['Ben Horowitz'] }));
  assert.ok(
    sameBook({ title: 'SPQR', authors: ['Mary Beard'] }, { title: 'SPQR: A History of Ancient Rome', authors: ['Mary Beard'] }),
  );
  assert.ok(sameBook({ title: 'X', openLibraryKey: '/works/OL1W' }, { title: 'Y', openLibraryKey: '/works/OL1W' }));
  assert.ok(!sameBook(club, { title: 'The Hard Thing About Hard Things', authors: ['Someone Else'] }));
  assert.ok(!sameBook(club, null));
});

test('since line: this year without the year, another year with it', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  assert.equal(sinceLine('2026-11-23T12:00:00Z', now), 'On My Shelf since Nov 23');
  assert.equal(sinceLine('2025-03-02T12:00:00Z', now), 'On My Shelf since Mar 2, 2025');
  assert.equal(sinceLine(null, now), '');
});

test('a club book already in Reading now shows Reading now, and a tap opens the sheet instead of moving it', async () => {
  forgetMine();
  calls.length = 0;
  shelf = [
    {
      id: 'm1',
      title: 'The Hard Thing About Hard Things',
      authors: ['Ben Horowitz'],
      shelf: 'reading',
      addedAt: '2026-11-20T00:00:00Z',
    },
  ];
  let opened = 0;
  globalThis.document.body.append = () => opened++;
  globalThis.HTMLDialogElement = undefined;
  const btn = statusControl({ id: 'bk1', title: 'The Hard Thing About Hard Things', authors: ['Ben Horowitz'] });
  assert.equal(btn.querySelector('.st-w').textContent, 'Want to read');
  await tick();
  await tick();
  assert.equal(btn.querySelector('.st-w').textContent, 'Reading now');
  assert.equal(btn.getAttribute('aria-haspopup'), 'dialog');
  assert.ok(btn.querySelector('.st-v'), 'a chevron');
  // The sheet needs a real <dialog>; here it is enough that no write went out.
  await btn.click().catch(() => {});
  assert.deepEqual(
    calls.filter((c) => c.method !== 'GET'),
    [],
  );
});

test('a book not on your shelf: one tap puts it on Want to read, and the control shows it', async () => {
  forgetMine();
  calls.length = 0;
  shelf = [];
  const btn = statusControl({ id: 'bk2', title: 'High Output Management', authors: ['Andrew S. Grove'], year: 1983 });
  await tick();
  assert.equal(btn.getAttribute('aria-label'), 'Want to read High Output Management');
  await btn.click();
  const post = calls.find((c) => c.method === 'POST');
  assert.equal(post.path, '/api/me/books');
  assert.equal(post.body.shelf, 'want');
  assert.equal(post.body.title, 'High Output Management');
  assert.equal(btn.querySelector('.st-w').textContent, 'Want to read');
  assert.ok(btn.querySelector('.st-v'), 'now on the shelf: a chevron that opens the sheet');
});

test('a book the club has read and you don’t have: the first tap opens the sheet, and nothing is saved yet', async () => {
  forgetMine();
  calls.length = 0;
  shelf = [];
  let opened = 0;
  globalThis.document.body.append = () => opened++;
  const btn = statusControl({ id: 'bk3', title: 'High Output Management', authors: ['Andrew S. Grove'], status: 'read' });
  await tick();
  assert.equal(btn.querySelector('.st-w').textContent, 'Add to My Shelf');
  assert.equal(btn.getAttribute('aria-haspopup'), 'dialog');
  await btn.click().catch(() => {});
  assert.equal(opened, 1, `the sheet (${btn.parent ? '' : said(btn)})`);
  assert.deepEqual(
    calls.filter((c) => c.method !== 'GET'),
    [],
  );
});

test('club book cards use the status control, and "Add to My Shelf" is gone from them', () => {
  const src = readFileSync(new URL('../public/shelf.js', import.meta.url), 'utf8');
  assert.match(src, /const keepButton = \(book\) => statusControl\(book\);/);
  assert.doesNotMatch(src, /`Add to \$\{myShelf\(\)\}`/);
});
