// The stylesheet keeps to its tokens: no raw sizes, spacing, radii or shadows outside :root, no
// capitals except the wordmark, no middle dots in the interface. See docs/BRAND.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const outsideRoot = css.replace(/:root\s*\{[^}]*\}/g, '');

const TOKENISED = /^(font-size|padding(-[a-z]+)*|margin(-[a-z]+)*|gap|row-gap|column-gap|border-radius|box-shadow)$/;
// Hairline-sized details (1px to 3px) and em-relative nudges are fine; anything bigger is a token.
const ALLOWED = /^-?(0|[123]px|\d*\.?\d+em)$/;

function declarations(text) {
  const out = [];
  const re = /([a-z-]+)\s*:\s*([^;{}]+);/g;
  let m;
  while ((m = re.exec(text))) out.push([m[1], m[2].trim()]);
  return out;
}

test('sizes, spacing, radii and shadows come from tokens', () => {
  const raw = [];
  for (const [prop, value] of declarations(outsideRoot)) {
    if (!TOKENISED.test(prop)) continue;
    // The one exception: form fields under 16px make iPhones zoom in.
    if (value === 'max(16px, 1rem)') continue;
    const bare = value.replace(/var\([^()]*(\([^()]*\))?[^()]*\)/g, 'V');
    const numbers = bare.match(/-?\d*\.?\d+(px|rem|em)\b/g) || [];
    const bad = numbers.filter((n) => !ALLOWED.test(n));
    if (bad.length) raw.push(`${prop}: ${value}`);
  }
  assert.deepEqual(raw, [], 'Use a token from :root (--t-*, --s1 to --s9, --r-*, --float) instead');
});

test('only the wordmark is set in capitals', () => {
  const caps = [];
  const re = /([^{}]+)\{([^{}]*text-transform:\s*uppercase[^{}]*)\}/g;
  let m;
  while ((m = re.exec(outsideRoot))) caps.push(m[1].trim());
  assert.ok(
    caps.every((sel) => /brand|wordmark|lockup/.test(sel)),
    `Capitals outside the wordmark: ${caps.filter((s) => !/brand|wordmark|lockup/.test(s)).join(', ')}`,
  );
});

test('the interface has no middle-dot meta strings', () => {
  const dir = new URL('../public/', import.meta.url);
  const found = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const src = readFileSync(new URL(file, dir), 'utf8');
    // A middle dot inside a string literal shown to people ("David Grann · 2023").
    for (const line of src.split('\n'))
      if (!line.includes('// shown struck out') && /['`"][^'`"]*\s·\s[^'`"]*['`"]/.test(line))
        found.push(`${file}: ${line.trim()}`);
  }
  assert.deepEqual(found, []);
});

test('initials avatars take their text and tint from the measured brand values (W3-6)', () => {
  for (const i of [0, 1, 2, 3]) {
    assert.match(css, new RegExp(`--pigment-ink: var\\(--avatar-ink-${i}\\);`));
    assert.match(css, new RegExp(`--pigment-tint: var\\(--avatar-tint-${i}\\);`));
  }
  assert.match(css, /\.avatar-initials\[data-pigment\] \{\s*color: var\(--pigment-ink, /);
});
