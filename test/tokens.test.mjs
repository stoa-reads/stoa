// Gallery tokens and components (DESIGN-C.md §1 and §2, WS-19). The values are the spec's table, so a change
// here is a change to the spec; the dark set is WS-7a's dark (the app and core.css share it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { GALLERY_ONLY } from './mode.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const tokens = read('site/css/tokens.css');
const gallery = read('site/css/gallery.css');
const darkBlock = tokens.slice(tokens.indexOf('@media (prefers-color-scheme: dark)'));
const lightBlock = tokens.slice(tokens.indexOf(':root {'), tokens.indexOf('@media (min-width'));
const value = (block, name) => block.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1].trim();

const SPEC = {
  page: ['#f5f6f9', '#121314'],
  sunk: ['#e9ecf3', '#1a1c1e'],
  band: ['#0f1b3d', '#161b2c'],
  field: ['#ffffff', '#1a1c1e'],
  ink: ['#11152a', '#ecedee'],
  soft: ['#454a5e', '#b9bbc0'],
  faint: ['#62677a', '#94979d'],
  line: ['#dde0e9', '#2a2c30'],
  'line-strong': ['#c2c7d4', '#3c3f44'],
  accent: ['#2f44b5', '#a8bbf0'],
  'on-accent': ['#ffffff', '#0f1a3a'],
  'band-ink': ['#f3f5fb', '#ecedee'],
  'band-soft': ['#c3c9de', '#b9bbc0'],
  'band-accent': ['#aab8ff', '#a8bbf0'],
  proof: ['#b8912a', '#d9b85c'],
};

test('every Gallery colour token matches the spec, light and dark', () => {
  for (const [name, [light, dark]] of Object.entries(SPEC)) {
    assert.equal(value(lightBlock, name), light, `--${name} light`);
    assert.equal(value(darkBlock, name), dark, `--${name} dark`);
  }
});

test('the dark ground, text and accent are the ones core.css (WS-7a) already uses', () => {
  const core = read('site/css/core.css');
  const coreDark = core.slice(core.indexOf('@media (prefers-color-scheme: dark)'));
  assert.equal(value(coreDark, 'page'), SPEC.page[1]);
  assert.equal(value(coreDark, 'ink'), SPEC.ink[1]);
  assert.equal(value(coreDark, 'ink-soft'), SPEC.soft[1]);
  assert.equal(value(coreDark, 'ink-faint'), SPEC.faint[1]);
  assert.equal(value(coreDark, 'blue'), SPEC.accent[1]);
});

test('Newsreader and Public Sans are self-hosted with their OFL licences, and every face file exists (SPEC-TYPE-SYSTEM)', () => {
  const urls = [...tokens.matchAll(/url\('\/fonts\/([^']+)'\)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(urls)].sort(), [
    'newsreader-latin-500-normal.woff2',
    'public-sans-latin-400-normal.woff2',
    'public-sans-latin-600-normal.woff2',
  ]);
  for (const f of urls) assert.ok(existsSync(new URL(`../site/fonts/${f}`, import.meta.url)), f);
  for (const l of ['OFL-newsreader.txt', 'OFL-public-sans.txt']) assert.match(read(`site/fonts/${l}`), /SIL Open Font License, Version 1\.1/);
  assert.equal((tokens.match(/font-display: swap/g) || []).length, urls.length);
  assert.doesNotMatch(tokens + gallery, /fonts\.googleapis|fonts\.gstatic|Fraunces|Manrope/);
});

test('one display weight and two interface weights: gallery sets only Newsreader 500 and Public Sans 400 and 600', () => {
  const css = gallery.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of css.matchAll(/font(?:-weight)?:\s*(\d00)\b/g)) assert.ok(['400', '500', '600'].includes(m[1]), m[0]);
  for (const m of css.matchAll(/font:\s*(\d00)[^;]*var\(--display/g)) assert.equal(m[1], '500', m[0]);
  for (const m of css.matchAll(/font:\s*(\d00)[^;]*var\(--sans\)/g)) assert.notEqual(m[1], '500', m[0]);
  assert.doesNotMatch(css, /font-weight:\s*(700|bold)/);
});

test('no all-caps and no pills: two radii, controls 8 and cards 12 (R3-26), 3 for covers, and only the proof dot is round', () => {
  assert.doesNotMatch(gallery, /text-transform:\s*uppercase/);
  assert.match(tokens, /--r-control: 8px;\n  --r-card: 12px;/);
  const radii = [...gallery.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1].trim());
  // 2px is the focus ring and the suggestion covers; var(--rc) the covers.
  for (const r of radii) assert.match(r, /^(var\(--r-control\)|var\(--r-card\)|var\(--rc\)|2px|50%|var\(--r-card\) var\(--r-card\) 0 0)$/, r);
  const round = gallery.match(/\n([^\n{]+)\{[^}]*border-radius:\s*50%/);
  assert.equal(round[1].trim(), '.proof::before');
});

test('the proof colour is only ever the dot', () => {
  const uses = [...gallery.matchAll(/([^{}]+)\{[^}]*var\(--proof\)[^}]*\}/g)].map((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim());
  assert.deepEqual(uses, ['.proof::before']);
});

test('motion only runs when the reader has not asked for less', () => {
  // The sub-genre row's reveal is a 0 s step from hidden to visible after 1 s, not motion (Vera B, VB-65).
  const free = gallery.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}\n/, '').replace('animation: g-subs-show 0s 1s forwards;', '');
  assert.doesNotMatch(free, /transition:|animation:/);
  assert.match(gallery, /translateY\(-3px\)/);
});

test('hidden always hides, even on menus that set their own display', () => {
  assert.match(gallery, /\[hidden\] \{\s*display: none !important;/);
});

test('controls are at least 44px', () => {
  assert.match(tokens, /--tap: 44px;/);
  for (const sel of ['.btn {', '.chip {', '.view button {', '.save {', '.rail-arrows button {', '.hd-icon {'])
    assert.match(gallery.slice(gallery.indexOf(`\n${sel}`)), /^\n[^{]+\{[^}]*(min-height|height): var\(--tap\)/, sel);
});

test('no layout shift when the fonts arrive (Vera, CLS on /subject/business): measured Newsreader and Public Sans fallbacks, the lede measured in em, and the faces above the fold preloaded', { skip: GALLERY_ONLY }, () => {
  assert.match(tokens, /--display: 'Newsreader', 'Newsreader Fallback', 'Newsreader Fallback Noto',/);
  assert.match(tokens, /--sans: 'Public Sans', 'Public Sans Fallback',/);
  for (const w of [400, 600]) assert.match(tokens, new RegExp(`font-family: 'Public Sans Fallback';\\n  src: local\\([^\\n]+\\n  font-weight: ${w};\\n  size-adjust: [0-9.]+%;`), String(w));
  assert.match(tokens, /font-family: 'Newsreader Fallback';\n  src: local\('Times New Roman'\)[^\n]+\n  size-adjust: [0-9.]+%;/);
  const gallery = read('site/css/gallery.css');
  assert.match(gallery, /\.lede \{\n(?:  \/\*[^]*?\*\/\n)?  max-width: 23\.2em;/);
  const page = read('site/subject/business/index.html');
  for (const f of ['newsreader-latin-500-normal', 'public-sans-latin-400-normal', 'public-sans-latin-600-normal']) assert.match(page, new RegExp(`<link rel="preload" href="/fonts/${f}\\.woff2" as="font" type="font/woff2" crossorigin />`));
  assert.doesNotMatch(page, /fraunces|manrope/i);
});

test('pages that set no Public Sans 600 do not preload it (Forge and Vera on #497): about, ranking and the legal pages', { skip: GALLERY_ONLY }, () => {
  for (const path of ['about', 'about/ranking', 'privacy', 'terms']) assert.doesNotMatch(read(`site/${path}/index.html`), /public-sans-latin-600-normal/, path);
  assert.match(read('site/subject/business/index.html'), /public-sans-latin-600-normal/);
});
