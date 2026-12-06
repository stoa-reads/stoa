// SP08-i: a form that fails because the session ended keeps what was typed for the same person on
// the same page, and puts it back once after they sign in again.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};
const { keepDraft, restoreDraft, setDraftOwner, dropDraft, api } = await import('../public/ui.js');

// Like the DOM: defaultValue / defaultChecked are how the page made the field.
const input = (name, value = '', type = 'text', extra = {}) => ({
  tagName: 'INPUT',
  name,
  value,
  type,
  defaultValue: value,
  defaultChecked: Boolean(extra.checked),
  ...extra,
});
const textarea = (name, value = '') => ({ tagName: 'TEXTAREA', name, value, type: 'textarea', defaultValue: value });
const formOf = (...elements) => ({ elements, hasAttribute: () => false });
const NOTES = () =>
  formOf(
    input('title'),
    textarea('notes'),
    input('password'),
    input('pw', 'secret', 'password'),
    input('code', 'x', 'hidden'),
    input('public', 'yes', 'checkbox', { checked: false }),
    input('when', 'evening', 'radio', { checked: false }),
    input('when', 'morning', 'radio', { checked: true }),
  );
const PAGE = '/gatherings/abc';
const T = Date.now(); // setDraftOwner sweeps against the clock when not told otherwise

beforeEach(() => {
  mem.clear();
  setDraftOwner(null);
});

function typed() {
  const f = NOTES();
  f.elements[0].value = 'March meeting';
  f.elements[1].value = 'Read books 1 to 4.';
  f.elements[5].checked = true;
  f.elements[6].checked = true;
  f.elements[7].checked = false;
  return f;
}

test('kept for the same person on the same page, put back once, never a password or hidden value', () => {
  setDraftOwner('m1');
  assert.equal(keepDraft(typed(), PAGE, T), true);
  const saved = JSON.parse(mem.get('stoa.draft'));
  assert.equal(saved.owner, 'm1');
  assert.ok(!('pw' in saved.values) && !('code' in saved.values), 'no password, no hidden field');
  assert.ok(!JSON.stringify(saved).includes('secret'));

  // Signed out, then back in as the same person, on the same page.
  setDraftOwner(null);
  setDraftOwner('m1');
  const fresh = NOTES();
  assert.equal(restoreDraft(fresh, PAGE, T + 60_000), true);
  assert.equal(fresh.elements[0].value, 'March meeting');
  assert.equal(fresh.elements[1].value, 'Read books 1 to 4.');
  assert.equal(fresh.elements[3].value, 'secret', 'a password field is left as the page made it');
  assert.equal(fresh.elements[5].checked, true);
  assert.equal(fresh.elements[6].checked, true);
  assert.equal(fresh.elements[7].checked, false);
  assert.equal(mem.has('stoa.draft'), false, 'used once');
  assert.equal(restoreDraft(NOTES(), PAGE, T + 61_000), false);
});

test('someone else signing in on the device drops it', () => {
  setDraftOwner('m1');
  keepDraft(typed(), PAGE, T);
  setDraftOwner('m2');
  assert.equal(mem.has('stoa.draft'), false);
  assert.equal(restoreDraft(NOTES(), PAGE, T + 1000), false);
});

test('another page or another form leaves it alone; two hours on, it is gone', () => {
  setDraftOwner('m1');
  keepDraft(typed(), PAGE, T);
  assert.equal(restoreDraft(NOTES(), '/shelf', T + 1000), false);
  assert.equal(restoreDraft(formOf(input('title')), PAGE, T + 1000), false, 'a different form');
  assert.equal(mem.has('stoa.draft'), true);
  assert.equal(restoreDraft(NOTES(), PAGE, T + 2 * 60 * 60 * 1000 + 1), false);
  assert.equal(mem.has('stoa.draft'), false);
});

test('nothing typed, or nobody signed in: nothing kept', () => {
  setDraftOwner('m1');
  assert.equal(keepDraft(NOTES(), PAGE, T), false);
  setDraftOwner(null);
  assert.equal(keepDraft(typed(), PAGE, T), false);
  assert.equal(mem.size, 0);
});

test('signing out on purpose drops it', async () => {
  setDraftOwner('m1');
  keepDraft(typed(), PAGE, T);
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  await api('POST', '/api/logout');
  assert.equal(mem.has('stoa.draft'), false);
  dropDraft();
});

test('the form keeps it when the session ended, says so, and the app names who is signed in', async () => {
  const ui = await readFile(new URL('../public/ui.js', import.meta.url), 'utf8');
  assert.match(ui, /: keepDraft\(el\)\s*\? 'Not saved\. What you typed is kept for when you sign in again\.'/);
  // Juno: the "kept" note is a page notice at the top, not the submit bar's status.
  assert.match(
    ui,
    /restoreDraft\(el\)\) pageNotice\(el, 'We kept what you typed before you were signed out\. Check it, then save\.'\)/,
  );
  assert.match(ui, /h\('p', \{ class: 'page-notice', role: 'status' \}\)/);
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /currentMember = me;\n\s+setDraftOwner\(me\?\.id\);/);
});

test('an old draft is swept on any page load, even with nobody signed in (Sage)', () => {
  setDraftOwner('m1', T);
  keepDraft(typed(), PAGE, T);
  setDraftOwner(null, T + 60_000);
  assert.equal(mem.has('stoa.draft'), true, 'within two hours, signed out: still there for its owner');
  setDraftOwner(null, T + 2 * 60 * 60 * 1000 + 1);
  assert.equal(mem.has('stoa.draft'), false, 'past two hours: gone, though nobody signed in');
});

test('confirmation forms opt out with data-no-draft', async () => {
  setDraftOwner('m1');
  const f = typed();
  f.hasAttribute = (a) => a === 'data-no-draft';
  assert.equal(keepDraft(f, PAGE, T), false);
  assert.equal(mem.size, 0);
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.equal(app.match(/'data-no-draft': true/g).length, 2, 'delete club, remove member');
  // Deleting your account is its own page now: its password and typed-confirmation forms keep no draft either.
  const del = await readFile(new URL('../public/delete-account.js', import.meta.url), 'utf8');
  assert.equal(del.match(/'data-no-draft': true/g).length, 2, 'confirm it’s you, typed confirmation');
});
