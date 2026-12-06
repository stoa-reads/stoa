// Club walk 11-24 (Juno): a gathering page has one writing box. Before its start time, the "About this gathering"
// box, with its own prompt; once the start time has passed, only "What stuck with you" on the wall, with the posts
// made before still shown. Rendered against a small stand-in DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.children = [];
    this.className = '';
    this.style = {};
    this.dataset = {};
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  hasAttribute(k) {
    return k in this.attrs;
  }
  removeAttribute(k) {
    delete this.attrs[k];
  }
  addEventListener() {}
  // Enough for ui.js: these forms have no sticky submit bar, and nothing is submitted here.
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return [];
  }
  matches() {
    return false;
  }
  append(...c) {
    this.children.push(...c);
  }
  appendChild(c) {
    this.children.push(c);
    return c;
  }
  replaceChildren(...c) {
    this.children = c;
  }
  get textContent() {
    return this.children.map((c) => (typeof c === 'string' ? c : (c?.textContent ?? ''))).join('');
  }
  set textContent(v) {
    this.children = [String(v)];
  }
  all(pred, out = []) {
    for (const c of this.children)
      if (c instanceof FakeEl) {
        if (pred(c)) out.push(c);
        c.all(pred, out);
      }
    return out;
  }
}
globalThis.Node = FakeNode;
globalThis.document = {
  createElement: (t) => new FakeEl(t),
  createTextNode: (t) => t,
  addEventListener() {},
  documentElement: new FakeEl('html'),
};
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

const { threadSection } = await import('../public/talk.js');

const me = { member: { id: 'm1', role: 'member' }, club: { timezone: 'UTC' } };
const post = (id, body) => ({
  id,
  kind: 'comment',
  body,
  createdAt: 1_800_000_000_000,
  member: { id: 'm2', name: 'Ana' },
  replies: [],
  reactions: [],
});
const withPosts = async (posts, fn) => {
  const was = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ posts }), { status: 200 });
  try {
    return await fn();
  } finally {
    globalThis.fetch = was;
  }
};
const by = (el, tag) => el.all((e) => e.tagName === tag);

test('before it meets: the post box asks its own question, never "What stuck with you?"', async () => {
  const box = await withPosts([], () =>
    threadSection(me, 'gathering:g1', { title: 'About this gathering', say: 'Anything to share before you meet?' }),
  );
  const areas = by(box, 'TEXTAREA');
  assert.equal(areas.length, 1);
  assert.equal(areas[0].getAttribute('placeholder'), 'Anything to share before you meet?');
  assert.doesNotMatch(box.textContent, /stuck with you/i);
});

test('once it has met: posts made before stay, with no box to add one', async () => {
  const box = await withPosts([post('p1', 'I’ll bring the bourbon')], () =>
    threadSection(me, 'gathering:g1', { title: 'About this gathering', write: false }),
  );
  assert.equal(box.hidden, false);
  assert.equal(by(box, 'TEXTAREA').length, 0);
  assert.equal(by(box, 'FORM').length, 0);
  assert.match(box.textContent, /I’ll bring the bourbon/);
});

test('once it has met with nothing posted before: the thread is not drawn at all', async () => {
  const box = await withPosts([], () => threadSection(me, 'gathering:g1', { title: 'About this gathering', write: false }));
  assert.equal(box.hidden, true);
  assert.equal(box.children.length, 0);
});

test('the page switches at the start time, and passes it to the wall and What’s next', async () => {
  const src = await readFile(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  assert.match(
    src,
    /const met = g\.status === 'held' \|\| \(g\.status === 'set' && g\.startsAt != null && g\.startsAt <= Date\.now\(\)\)/,
  );
  assert.match(src, /say: met \? undefined : 'Anything to share before you meet\?'/);
  assert.match(src, /write: !quiet,/);
  assert.match(src, /const endedAt = g\.startsAt \?\? g\.endsAt \?\? 0;/);
  assert.doesNotMatch(src, /say: [^\n]*'What stuck with you\?'/);
});

test('between start and end the page always has somewhere to write (Vera, #710)', async () => {
  const src = await readFile(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  // The thread loses its box only where the wall's "What stuck" box is drawn: held, or no own-pick round.
  assert.match(src, /const quiet = stuck && \(g\.status === 'held' \|\| !\(await roundRead\)\);/);
  // The wall writes outside rounds whenever it has met; in a round the share-back waits for held.
  assert.match(src, /endedAt: stuck \? \(g\.startsAt \?\? g\.endsAt \?\? 0\) : null/);
  assert.match(src, /write: !r,/);
  assert.match(src, /g\.status === 'held' \? await afterSteps\(me, g, organizer, \{ stuck, round \}\) : null/);
  // Mid-meeting the thread's prompt is the plain one, never the before-meeting question.
  assert.match(src, /say: met \? undefined : 'Anything to share before you meet\?'/);
});

test('the pin choice goes once it has started; notes pinned before stay on the wall (Juno, #710)', async () => {
  const src = await readFile(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  assert.match(src, /pinNote: oneBox && !met,/);
});
