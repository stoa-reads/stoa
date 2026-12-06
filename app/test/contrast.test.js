// W3-6: initials avatars read at 4.5:1 in any club's colors, light and dark.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrast, mix, readableInk } from '../public/contrast.js';
import { brandCss, mergeBrand } from '../src/brand.js';

test('the oklab mix matches what browsers render', () => {
  // Measured in Chromium by axe on app #150 (verify-app-150.md): 60% #E0B030 into the ink.
  assert.equal(mix('#E0B030', 60, '#111A2E'), '#857141');
  // #150's numbers for the default gold: 4.40:1 at 75%, 5.78:1 at 60%.
  const tint = mix('#B9831B', 14, '#FFFFFF');
  assert.equal(contrast(mix('#B9831B', 75, '#111A2E'), tint).toFixed(2), '4.40');
  assert.equal(contrast(mix('#B9831B', 60, '#111A2E'), tint).toFixed(2), '5.78');
  assert.equal(contrast('#000000', '#FFFFFF'), 21);
});

test('a bright club highlight gets more ink until it passes', () => {
  const { color, pct, tint } = readableInk('#E0B030', '#111A2E', '#FFFFFF');
  assert.ok(pct < 60, `pct ${pct}`);
  assert.ok(contrast(color, tint) >= 4.5);
});

test('every pigment passes 4.5:1 for the defaults and a spread of club colors, light and dark', () => {
  const base = mergeBrand();
  const spread = ['#E0B030', '#FFFF00', '#00FFFF', '#FF66CC', '#7A5A10', '#8A6410', '#FFFFFF', '#000000', '#777777'];
  for (let n = 0; n < 40; n++) spread.push(`#${((n * 2654435761) >>> 8).toString(16).padStart(6, '0').slice(0, 6)}`);
  for (const mode of ['light', 'dark']) {
    const { ink, surface } = base.colors[mode];
    for (const pigment of [...['primary', 'accent', 'highlight', 'success'].map((r) => base.colors[mode][r]), ...spread]) {
      const { color, tint } = readableInk(pigment, ink, surface);
      assert.ok(contrast(color, tint) >= 4.5, `${mode} ${pigment}: ${contrast(color, tint).toFixed(2)}`);
    }
  }
});

test('/api/brand.css carries the measured avatar colors for both schemes and follows the club', () => {
  const css = brandCss(mergeBrand({ colors: { light: { highlight: '#E0B030' } } }));
  const [light, dark] = css.split('@media (prefers-color-scheme: dark)');
  for (const part of [light, dark])
    for (const i of [0, 1, 2, 3]) assert.match(part, new RegExp(`--avatar-ink-${i}: #[0-9A-F]{6};`));
  const ink = light.match(/--avatar-ink-2: (#[0-9A-F]{6})/)[1];
  const tint = light.match(/--avatar-tint-2: (#[0-9A-F]{6})/)[1];
  assert.equal(tint, mix('#E0B030', 14, '#FFFFFF'));
  assert.ok(contrast(ink, tint) >= 4.5);
});
