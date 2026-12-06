// UX-30 (Juno, 03:28 and 06:11 UTC Nov 14): on every picks rail, titles and authors wrap in full with no clamp and
// no ellipsis, and the cards in a rail share one height. Club own-domains (door-held) keep the old rails until the owner
// says yes (Forge, 06:11 UTC Nov 14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const esc = (s) => s.replace(/[.*()>:]/g, (c) => `\\${c}`);
const rule = (sel) => css.match(new RegExp(`\\n${esc(sel)} \\{[^}]*\\}`))?.[0] || '';
const unheld = css
  .split(/\n(?=[^\s}])/)
  .filter((r) => /cover-card|cover-scroll/.test(r.split('{')[0]) && !/door-held \./.test(r.split('{')[0]));

test('cover card titles and authors are never clamped or cut outside club own-domains', () => {
  for (const r of unheld) assert.doesNotMatch(r, /line-clamp|text-overflow: ellipsis|white-space: nowrap/, r);
  assert.match(rule('.cover-card strong'), /overflow-wrap: break-word;/);
  assert.match(rule('.cover-card .muted'), /overflow-wrap: break-word;/);
});

test('cards in a rail share one height', () => {
  assert.match(rule('html:not(.door-held) .cover-scroll > li'), /display: grid;/);
  // The card takes the first row and stretches; Discover's Save and "I've read it" sit in auto rows under it.
  assert.match(rule('html:not(.door-held) .cover-scroll > li'), /grid-template-rows: 1fr;/);
  assert.doesNotMatch(rule('html:not(.door-held) .cover-scroll .cover-card'), /height: 100%/);
});

test('club own-domains keep the old rails', () => {
  assert.match(rule('.door-held .cover-card strong'), /-webkit-line-clamp: 2;/);
  assert.match(rule('.door-held .cover-card .muted'), /text-overflow: ellipsis;/);
  assert.match(rule('.door-held .round-pick .cover-card strong'), /-webkit-line-clamp: 3;/);
});

test('rail cards lay out as a grid over button.plain, with title and author on their own lines', () => {
  assert.match(rule('html:not(.door-held) .cover-scroll .cover-card'), /display: grid;/);
  assert.match(
    css,
    /html:not\(\.door-held\) \.cover-card strong,\nhtml:not\(\.door-held\) \.cover-card \.muted \{\n {2}display: block;/,
  );
});

test('a short title never narrows its cover: the rail card has one full-width column (Vera)', () => {
  assert.match(rule('html:not(.door-held) .cover-scroll .cover-card'), /grid-template-columns: minmax\(0, 1fr\);/);
});
