// wirePanel for a host that draws its bars later and owns history (the app's router): bind() and { history }.
// .com passes neither, so its behaviour is unchanged (the popstate listener and pushState stay as they were).
import test from 'node:test';
import assert from 'node:assert/strict';
import { wirePanel } from '../shared/discover/search-field.js';

const listeners = () => {
  const on = {};
  return { on, addEventListener: (t, f) => (on[t] ||= []).push(f), fire: (t, e = {}) => (on[t] || []).forEach((f) => f(e)) };
};
const classes = () => ({ add() {}, remove() {} });
function host({ wide = false } = {}) {
  const pushes = [];
  const win = { ...listeners(), matchMedia: () => ({ matches: wide }), history: { state: null, pushState: (s) => pushes.push(s), back: () => pushes.push('back') }, location: { search: '' }, innerWidth: 375 };
  const mkInput = () => ({ ...listeners(), value: '', form: null, setAttribute() {}, closest: () => null, focus() {}, blur() {}, select() {}, setSelectionRange() {} });
  const own = mkInput();
  const d = { ...listeners(), id: 'ss', open: false, style: { setProperty() {} }, classList: classes(), setAttribute() {}, contains: (x) => x === own, querySelector: (s) => (s === 'input[name="q"]' ? own : null) };
  d.showModal = () => (d.open = true);
  d.close = () => {
    if (!d.open) return;
    d.open = false;
    d.fire('close');
  };
  const doc = { ...listeners(), defaultView: win, documentElement: { classList: classes() }, querySelector: () => null, querySelectorAll: () => [] };
  return { win, doc, d, mkInput, pushes };
}

test('bind() wires a bar drawn later, once', () => {
  const h = host();
  const panel = wirePanel(h.doc, h.d, { load: async () => ({ wireSheet: () => ({ use() {}, opened() {} }) }) });
  const bar = h.mkInput();
  panel.bind(bar);
  panel.bind(bar);
  assert.equal(bar.on.focus.length, 1, 'one focus listener after two binds');
  bar.fire('focus');
  assert.equal(h.d.open, true, 'the bar opens search');
});

test('with { history }, wirePanel pushes and goes back through the host, and adds no popstate listener', () => {
  const h = host();
  const calls = [];
  const panel = wirePanel(h.doc, h.d, { history: { push: () => calls.push('push'), back: () => calls.push('back') } });
  assert.equal(h.win.on.popstate, undefined);
  panel.openFull('stoics');
  panel.close();
  assert.deepEqual(calls, ['push', 'back']);
  // The router went back itself: close({ byBack: true }) takes no second step back.
  panel.openFull('');
  panel.close({ byBack: true });
  assert.deepEqual(calls, ['push', 'back', 'push']);
  assert.deepEqual(h.pushes, [], 'the window history is not touched');
});

test('without { history }, .com keeps pushState, back and its popstate listener', () => {
  const h = host();
  const panel = wirePanel(h.doc, h.d, {});
  assert.equal(h.win.on.popstate.length, 1);
  panel.openFull('');
  assert.deepEqual(h.pushes, [{ ss: 1 }]);
});
