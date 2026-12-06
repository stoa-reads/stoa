// For you's lead in at most 2 lines (DZ-3): the fullest form that fits, measured; the last form stays; nothing cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fitLeads, LEAD_LINES } from '../public/lead-fit.js';

const el = (forms, text = forms[0]) => ({ dataset: { leads: JSON.stringify(forms) }, textContent: text });
const alt = (alts) => ({ dataset: { alts: JSON.stringify(alts) }, textContent: alts[0][0], hidden: false });
const root = (els) => ({ querySelectorAll: () => els });
// A pretend tile: a form's lines are its length over 16 characters a line.
const measure = (e) => Math.ceil(e.textContent.length / 16);

test('the fullest form that takes 2 lines or fewer; else the shortest, whole', () => {
  assert.equal(LEAD_LINES, 2);
  const fits = el(['You lean to History', 'A genre you lean to']);
  const long = el(['You lean to Philosophy and religion', 'A genre you lean to']);
  const none = el(['Recommended by Someone With A Very Long Name Indeed', 'Publicly recommended but long too, longer']);
  fitLeads(root([fits, long, none]), { measure });
  assert.equal(fits.textContent, 'You lean to History');
  assert.equal(long.textContent, 'A genre you lean to');
  assert.equal(none.textContent, 'Publicly recommended but long too, longer');
});

test('a wider screen gets the full form back on a refit', () => {
  const e = el(['You lean to Philosophy and religion', 'A genre you lean to'], 'A genre you lean to');
  fitLeads(root([e]), { measure: (x) => Math.ceil(x.textContent.length / 30) });
  assert.equal(e.textContent, 'You lean to Philosophy and religion');
});

test('bad data-leads is left alone', () => {
  const e = { dataset: { leads: '{"x":1}' }, textContent: 'as sent' };
  fitLeads(root([e]), { measure });
  assert.equal(e.textContent, 'as sent');
});

test('said once (Juno on #506): a repeat falls through to the next reason, measured on what is shown', () => {
  const a = alt([['An author you liked'], ['You lean to History', 'A genre you lean to']]);
  const b = alt([['An author you liked'], ['You lean to Philosophy and religion', 'A genre you lean to']]);
  const c = alt([['An author you liked']]);
  const d = alt([['Recommended by Antulio Echevarria II', 'Publicly recommended']]);
  const e = alt([['Recommended by Patrick Collison', 'Publicly recommended'], ['New in 2025']]);
  const f = alt([['Recommended by Tyler Cowen', 'Publicly recommended'], ['A genre you lean to']]);
  fitLeads(root([a, b, c, d, e, f]), { measure, once: true });
  assert.equal(a.textContent, 'An author you liked');
  // b's first reason repeats a's; its next reason, fitted, is the short form (the long one takes 3 lines).
  assert.equal(b.textContent, 'A genre you lean to');
  // c has nothing else: no lead at all.
  assert.equal(c.textContent, '');
  assert.equal(c.hidden, true);
  // d's full form takes 3 lines, so it shows the short one; e's full form fits and keeps the name.
  assert.equal(d.textContent, 'Publicly recommended');
  assert.equal(e.textContent, 'Recommended by Patrick Collison');
  // f's full form fits too. Had it been the short form, it would repeat d's.
  assert.equal(f.textContent, 'Recommended by Tyler Cowen');
  // On a narrow refit e and f fall back to the short form, a repeat of d's: e falls through to its next reason, and f's
  // next reason is b's words, so f shows none.
  fitLeads(root([a, b, c, d, e, f]), { measure: (x) => Math.ceil(x.textContent.length / 12), once: true });
  assert.equal(c.hidden, true);
  assert.equal(d.textContent, 'Publicly recommended');
  assert.equal(e.textContent, 'New in 2025');
  assert.equal(f.textContent, '');
  assert.equal(f.hidden, true, 'its next reason is shown above too, so none');
});

test('without once, every row keeps its first reason', () => {
  const a = alt([['An author you liked'], ['New in 2025']]);
  const b = alt([['An author you liked'], ['New in 2025']]);
  fitLeads(root([a, b]), { measure });
  assert.equal(b.textContent, 'An author you liked');
});

test('the For you page fits its leads; pickRow carries the forms; the sw caches the file', () => {
  assert.match(readFileSync(new URL('../public/foryou.js', import.meta.url), 'utf8'), /watchLeads\(document, \{ once: true \}\)/);
  assert.match(
    readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8'),
    /'data-alts': JSON\.stringify\(b\.alts\)[\s\S]*'data-leads': JSON\.stringify\(b\.leads \|\| \[b\.lead\]\)/,
  );
  assert.match(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), /'\/lead-fit\.js',/);
});
