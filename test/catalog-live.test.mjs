// Atlas D-S2-16: works already live (batch 4 C, 2026-11-03) keep their title, authors and date when a
// later batch is published, and no self-harm or suicide-method manual is ever in the catalog.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const lines = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const titleFix = (key) => readFileSync(new URL('../data/catalog/title-fixes.tsv', import.meta.url), 'utf8').split('\n').map((l) => l.split('\t')).find((r) => r[0] === key)?.[1];
const works = new Map(lines('../data/catalog/works.jsonl').map((w) => [w.id, w]));

for (const f of readdirSync(new URL('../data/catalog/live/', import.meta.url)).filter((f) => f.endsWith('.jsonl'))) {
  test(`live works in ${f} are unchanged: same title, authors and first publication`, () => {
    for (const c of lines(`../data/catalog/live/${f}`)) {
      const w = works.get(c.id);
      assert.ok(w, `${c.id} is still in works.jsonl`);
      // A sourced title fix (title-fixes.tsv) may change the title; otherwise only letter case may change.
      if (titleFix(w.key) !== w.title) assert.equal(w.title.toLowerCase(), c.title.toLowerCase(), c.id);
      assert.deepEqual(w.authors.map((a) => a.name), c.authors.map((a) => a.name), c.id);
      assert.deepEqual(w.first_published, c.first_published, c.id);
    }
  });
}

test('no self-harm or suicide-method manual is in the catalog (Final Exit, ol:OL1889832W)', () => {
  for (const w of works.values()) {
    assert.notEqual(w.key, 'ol:OL1889832W');
    assert.doesNotMatch(`${w.title} ${w.subtitle || ''}`, /\b(final exit|suicide (manual|methods?|handbook|guide)|self[- ]deliverance|peaceful pill)\b/i, w.id);
  }
});

// BD/BH (Ledger, round 2): sourced author and title fixes hold in the published catalog, and nobody is
// shown as both an author and a contributor (Theo's "with" rule; I'm Glad My Mom Died).
const tsv = (p) => {
  const [head, ...rows] = readFileSync(new URL(p, import.meta.url), 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  const cols = head.split('\t');
  return rows.map((r) => Object.fromEntries(r.split('\t').map((v, i) => [cols[i], v.trim()])));
};
const byKey = new Map([...works.values()].map((w) => [w.key, w]));

test('sourced author fixes are the published byline', () => {
  for (const r of tsv('../data/catalog/author-fixes.tsv')) {
    const w = byKey.get(r.key);
    if (!w) continue;
    assert.deepEqual(w.authors.map((a) => a.name), r.authors.split(/\s*;\s*/), r.key);
    (r.wd || '').split(/\s*;\s*/).forEach((q, i) => { if (q) assert.equal(w.authors[i].wd, q, `${r.key} wd`); });
  }
});

test('sourced title fixes are the published title', () => {
  for (const r of tsv('../data/catalog/title-fixes.tsv')) {
    const w = byKey.get(r.key);
    if (!w) continue;
    assert.equal(w.title, r.title, r.key);
    assert.equal(w.subtitle || '', r.subtitle || '', r.key);
    assert.equal(w.original_title || '', r.original_title || '', `${r.key} original_title (WS-56)`);
  }
});

test('no one is listed as both author and contributor', () => {
  for (const w of works.values()) {
    const names = new Set(w.authors.map((a) => a.name));
    for (const c of w.contributors || []) assert.ok(!names.has(c), `${w.id}: ${c}`);
  }
});

// Argmax Phase 1 (DR-22): a visible work is never also in quarantine.jsonl.
test('works.jsonl and quarantine.jsonl are disjoint for visible works', () => {
  const q = lines('../data/catalog/quarantine.jsonl');
  const visible = new Set([...works.values()].filter((w) => !w.hidden).map((w) => w.key));
  for (const r of q) assert.ok(!visible.has(r.key), `${r.key} is both visible and quarantined`);
});

test('work-level page count is an English print edition count that at least two editions agree on', () => {
  for (const w of works.values()) {
    if (!w.pages) continue;
    const eng = (w.editions || []).filter((e) => e.language === 'eng' && Number.isInteger(e.pages)).map((e) => e.pages);
    assert.ok(eng.includes(w.pages.count), w.id);
    assert.ok(Number(w.pages.basis.match(/\((\d+) agree\)/)?.[1]) >= 2, `${w.id}: ${w.pages.basis}`);
    assert.ok(w.pages.count >= 40, w.id);
  }
});

// Sage on #128: an object rendered as text ("[object Object] pages") must never reach a built page.
test('no built page prints [object Object]', () => {
  const root = new URL('../site/', import.meta.url);
  const bad = [];
  const walk = (dir) => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const u = new URL(d.name + (d.isDirectory() ? '/' : ''), dir);
      if (d.isDirectory()) walk(u);
      else if (/\.(html|json|js)$/.test(d.name) && readFileSync(u, 'utf8').includes('[object Object]')) bad.push(u.pathname);
    }
  };
  walk(root);
  assert.deepEqual(bad, []);
});

test('sourced first-publication dates are the published date (WS-23)', () => {
  for (const r of tsv('../data/catalog/date-fixes.tsv')) {
    const w = byKey.get(r.key);
    if (!w) continue;
    assert.equal(w.first_published.year, Number(r.date.match(/^-?\d+/)[0]), r.key);
    assert.equal(w.first_published.level, 'work', r.key);
    assert.equal(w.first_published.url, r.url, r.key);
    assert.match(r.url, /^https:\/\//, r.key);
  }
});

test('The Soul of a New Machine is filed under technology only, not arts (WS-23 override)', () => {
  const s = byKey.get('ol:OL98218W').subjects;
  assert.equal(s.home, 'technology');
  assert.deepEqual(s.also, []);
});

test('Business is the 13th subject (WS-46): its books are filed there, how-to stays search-only, the duplicate is hidden', async () => {
  const { applySubjectFix } = await import('../ingest/tools/apply-subject-fixes.mjs');
  const w = { id: 'x', subjects: { home: 'economics', sub: 'business', also: [] } };
  assert.deepEqual(applySubjectFix(w, { home: 'business', also_add: 'economics' }).subjects, { home: 'business', also: ['economics'] });
  assert.equal(applySubjectFix(w, { home: 'business', shelf: 'false' }).shelf, false);
  assert.equal(applySubjectFix({ ...w, shelf: false }, { also_add: 'business' }).shelf, false, 'never back on a shelf');
  const hidden = { ...w, hidden: { reason: 'duplicate' } };
  assert.equal(applySubjectFix(hidden, { home: 'business' }), hidden, 'a hidden work is never touched');
  const all = [...byKey.values()];
  const business = all.filter((x) => !x.hidden && x.subjects?.home === 'business');
  assert.ok(business.length >= 150);
  assert.ok(business.filter((x) => x.shelf !== false).length >= 5, 'some Business books are shelved');
  assert.equal(all.find((x) => x.id === 'source-code-suleyman').hidden?.duplicate_of, 'source-code-gates');
});
