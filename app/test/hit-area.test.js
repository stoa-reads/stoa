// R3-25: every standalone club control is a 44 px target on every pointer, not only on a phone (pointer: coarse).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const css = pub('styles.css');
const club = pub('styles-club.css');

// The top-level part of the sheet: every @media block taken out, so a rule found here applies to every pointer.
function topLevel(src) {
  let out = '';
  let depth = 0;
  let inMedia = false;
  for (let i = 0; i < src.length; i++) {
    if (!inMedia && depth === 0 && src.startsWith('@media', i)) inMedia = true;
    const c = src[i];
    if (c === '{') depth++;
    if (!inMedia) out += c;
    if (c === '}') {
      depth--;
      if (inMedia && depth === 0) inMedia = false;
    }
  }
  return out;
}

const rule = (src, sel) => {
  const flat = topLevel(src.replace(/\/\*[\s\S]*?\*\//g, ''));
  const found = [...flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, s]) => s.split(',').some((x) => x.trim() === sel));
  return found.map(([, , body]) => body).join(';');
};

test('quiet text actions and the Club settings link are 44 px tall on every pointer', () => {
  for (const sel of ['.link-button.tap', 'button.link-button.tap', '.link-button.tap-a2', 'a.tap', '.club-settings-link > a']) {
    assert.match(rule(css, sel), /min-height:\s*var\(--tap\)/, sel);
    assert.match(rule(css, sel), /display:\s*inline-flex/, sel);
  }
});

test('36 to 40 px buttons keep their look and grow an unseen 44 px hit area', () => {
  for (const sel of [
    '.roster .manage',
    '.segmented button',
    '.rsvp button',
    'button.pick-one',
    'button.keep-book',
    '.panel-facts > .panel-members',
  ]) {
    assert.match(rule(css, sel), /position:\s*relative/, sel);
    const after = rule(css, `${sel}::after`);
    assert.match(after, /inset:\s*calc\(50% - var\(--tap\) \/ 2\) 0/, sel);
    assert.match(after, /content:\s*''/, sel);
  }
  assert.match(css, /--tap: 2\.75rem;/);
});

test("the composer's sideways-scrolling kinds keep room for that hit area without moving the row", () => {
  const body = rule(css, '.composer-row .segmented');
  assert.match(body, /margin:\s*calc\(-1 \* var\(--s1\)\) 0/);
  assert.match(body, /padding:\s*var\(--s1\) 0/);
});

test("Discover's Pick one for me on a club address carries the hit-area class", () => {
  assert.match(pub('discover.js'), /'secondary small pick-one'/);
});

test('the club first-paint sheet has the same hit areas', () => {
  for (const sel of ['.link-button.tap', '.club-settings-link > a', '.roster .manage', '.segmented button']) {
    assert.ok(rule(club, sel), sel);
  }
});

test('wrapped composer kinds sit 8 px apart, so neighbouring hit areas meet rather than overlap', () => {
  assert.match(css, /\.composer-row \.segmented:has\(> :nth-child\(3\)\) \{[^}]*row-gap: var\(--s2\)/);
});

test('Remove from My Shelf is a 44 px quiet action', () => {
  assert.match(pub('reading.js'), /class: 'link-button danger-link tap'/);
});
