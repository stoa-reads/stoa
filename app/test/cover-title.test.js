// The cloth cover (a book with no art) never runs its title off the edge.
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

const { coverTitle, COVER_BREAKS } = await import('../public/shelf.js');
const { TITLE_BREAKS } = await import('../public/library/shelf/shelf.js');
const css = (await import('node:fs')).readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

// Vera on #267: a hand-added book's cloth cover cut "Internationalization" to "Internationaliz"; the rule below
// (hyphens: auto, overflow-wrap: anywhere) keeps any word on the cover. P2 12 (Vera's club walk, Juno): a soft hyphen
// between every letter ("Med-i-t-a-t-i-ons") is gone; a title carries one only at a break on file (TITLE_BREAKS).
test('a cover title carries a soft hyphen only at a break on file, never between every letter', () => {
  const shy = (t) => (coverTitle(t).match(/\u00AD/g) || []).length;
  assert.equal(coverTitle('Internationalization'), 'Internationalization');
  assert.equal(coverTitle('Meditations'), 'Meditations');
  assert.equal(coverTitle('Everything Is Tuberculosis'), 'Everything Is Tuberculosis');
  assert.equal(coverTitle('The Power Broker'), 'The Power Broker');
  assert.equal(coverTitle('Sapiens'), 'Sapiens');
  assert.equal(coverTitle(), '');
  // The morpheme breaks the spines use, and nowhere else.
  assert.equal(coverTitle('Superforecasting'), 'Super\u00ADforecasting');
  // A word with punctuation on it still finds its break (Forge, #424).
  assert.equal(coverTitle('Superforecasting: The Art'), 'Super\u00ADforecasting: The Art');
  for (const t of ['Superforecasting', 'Macroeconomics in Context', 'Antifragile'])
    assert.ok(shy(t) <= 2, `${t} carries ${shy(t)} soft hyphens`);
  // A long word gets the breaks on file, no more (.com #638's TITLE_BREAKS: Entre-pre-neur-ship).
  assert.equal(coverTitle('Acquiring Entrepreneurship'), 'Acquiring Entre\u00ADpre\u00ADneur\u00ADship');
});

test('the cloth cover title breaks a word only where a hyphen shows, 3 letters either side (Juno, #424)', () => {
  const rule = css.match(/\n\.cover-title \{[^}]*\}/)[0];
  assert.match(rule, /hyphens: auto/);
  assert.match(rule, /hyphenate-limit-chars: 6 3 3/);
  assert.match(rule, /-webkit-hyphenate-limit-before: 3/);
  assert.match(rule, /-webkit-hyphenate-limit-after: 3/);
  assert.match(rule, /overflow-wrap: normal/);
  assert.doesNotMatch(rule, /anywhere|break-all/);
  assert.match(rule, /calc\(clamp\(0\.5rem, 12cqi, 1\.75rem\) \* var\(--fit, 1\)\)/);
});

test('a cover title with a break on file is set hyphens: manual, so Chrome adds none of its own (Vera A on #625)', async () => {
  const { coverTitleEl } = await import('../public/cover.js');
  assert.match(css, /\n\.cover-title\.on-file \{\s*hyphens: manual;\s*-webkit-hyphens: manual;\s*\}/);
  const cls = (t) => String(coverTitleEl(t).className ?? coverTitleEl(t).getAttribute?.('class') ?? '');
  assert.match(cls('Superintelligence'), /\bon-file\b/);
  assert.match(cls('The Unaccountability Machine'), /\bon-file\b/);
  assert.doesNotMatch(cls('Meditations'), /\bon-file\b/);
});

test('the cover breaks are the spine breaks, entry for entry', () => {
  assert.deepEqual([...COVER_BREAKS], [...TITLE_BREAKS]);
});

test('on a club’s own address, now that the owner said yes, the cloth cover drops its soft hyphens too (door-hold.js)', async () => {
  const hold = await import('../public/door-hold.js');
  hold.holdDoor({ home: { clubId: 'gkqfrNGynQ' } });
  try {
    assert.equal(coverTitle('Meditations'), 'Meditations');
    assert.equal(coverTitle('The Power Broker'), 'The Power Broker');
  } finally {
    hold.holdDoor({});
  }
  assert.equal(coverTitle('Meditations'), 'Meditations');
});
