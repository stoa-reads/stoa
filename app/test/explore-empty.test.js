// VA1: signed-in Explore with no open club printed "null" under "Open invite" (a null child spread into
// replaceChildren). The empty state's parts are elements only, signed in or out.
import { test } from 'node:test';
import assert from 'node:assert/strict';

class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.children = [];
    this.className = '';
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  addEventListener() {}
  // What field() and form() ask of an element (public/ui.js).
  matches(sel) {
    return sel.split(',').some((t) => t.trim().toUpperCase() === this.tagName);
  }
  querySelector() {
    return null;
  }
  append(...c) {
    this.children.push(...c);
  }
  get textContent() {
    return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('');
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
globalThis.document = { createElement: (t) => new FakeEl(t), addEventListener() {}, documentElement: new FakeEl('html') };
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

const { emptyState } = await import('../public/explore.js');

test('Explore’s empty state never holds a null or the text "null", signed in or out', () => {
  for (const me of [null, { member: { id: 'm1' } }])
    for (const config of [{}, { site: 'https://stoareads.com' }]) {
      const parts = emptyState(me, config, () => {});
      assert.ok(
        parts.every((p) => p instanceof FakeEl),
        JSON.stringify({ me: Boolean(me), config }),
      );
      const text = parts.map((p) => p.textContent).join(' ');
      assert.doesNotMatch(text, /\bnull\b|\bundefined\b/);
      assert.match(text, /Open invite/);
      assert.equal(/Have an account\?/.test(text), !me);
    }
});

test('invite-only, signed out: Sign in leads, the invite line under it, the invite field kept, no Start a club (R3-112)', () => {
  const parts = emptyState(null, { site: 'https://stoareads.com', inviteOnly: true }, () => {});
  const text = parts.map((p) => p.textContent).join(' ');
  assert.match(parts[0].textContent, /^Sign in$/);
  assert.match(parts[1].textContent, /Have an invite\? Open the link you were sent to join\./);
  assert.match(text, /Open invite/);
  assert.doesNotMatch(text, /Start a club|Create free account|\bnull\b/);
  // Signed in, a member can still start one.
  assert.match(
    emptyState({ member: { id: 'm1' } }, { site: 'https://stoareads.com', inviteOnly: true }, () => {})
      .map((p) => p.textContent)
      .join(' '),
    /Start a club/,
  );
});
