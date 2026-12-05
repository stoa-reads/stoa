// WS-54: one container for header, main and footer on every page, so content starts on the header's line at every width.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const C = 'max-width:var(--maxw);margin:0 auto;padding:0 var(--gut)';

test('the reading room and the Gallery share one container: --maxw 1280, --gut 20 then 40 from 900', () => {
  const tokens = read('site/css/tokens.css');
  assert.match(tokens, /--maxw: 1280px;/);
  assert.match(tokens, /--gut: 20px;/);
  assert.match(tokens, /@media \(min-width: 900px\) \{\s*:root \{\s*--gut: 40px;/);
  const rr = read('site/css/reading-room.css');
  assert.match(rr, /:root\{--maxw:1280px;--gut:20px\}\n@media \(min-width:900px\)\{:root\{--gut:40px\}\}/);
  for (const sel of ['.w', '.hd-in', '.ft-in', '.wrap']) assert.ok(rr.includes(`\n${sel}{${C}`), `reading-room ${sel}`);
  const shell = read('site/css/shell.css');
  for (const sel of ['.hd-in', '.ft-in']) assert.ok(shell.includes(`${sel}{${C}`), `shell ${sel}`);
  for (const [f, css] of [['reading-room.css', rr], ['shell.css', shell]]) assert.doesNotMatch(css, /max-width:1200px/, `${f}: no second container width`);
  // Home's shared stylesheet keeps its own 32px for the app; .com gives home the page gutter.
  assert.ok(rr.includes('main.dh-home .w{padding-inline:var(--gut)}'));
  assert.ok(rr.includes('main.dh-home .dh-rail{margin-right:calc(var(--gut) * -1);padding-right:var(--gut)}'));
  // Rails bleed on a phone and stop at the column's edge from 900 (Juno, PR 396).
  assert.ok(rr.includes('@media (min-width:900px){main.dh-home .dh-rail{margin-right:0;padding-right:0}}'));
  assert.ok(shell.includes('@media (min-width:900px){.gx .rail{margin-right:0;padding-right:0}}'));
  assert.match(read('site/css/gallery.css'), /@media \(min-width: 900px\) \{\s*\.rail \{\s*margin-right: 0;\s*padding-right: 0;/);
});

test('a scrolling rail from 900 shows n tiles and 0.4 of the next, on every rail (Juno, PR 396)', () => {
  const peek = (gap, v) => new RegExp(`calc\\(\\(100% - var\\(${v}\\) \\* ${gap}px\\) / \\(var\\(${v}\\) \\+ 0\\.4\\)\\)`);
  const rails = readFileSync(new URL('../shared/discover/rails.css', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../shared/discover/home.css', import.meta.url), 'utf8');
  const shell = readFileSync(new URL('../site/css/shell.css', import.meta.url), 'utf8');
  const gallery = readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  const rr = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  // One tile size per width on every home rail (Nt3-J1): the same n and gap for rails, the Stoic path and Stoa's best,
  // and a rail with few tiles keeps that width instead of stretching to fill.
  assert.match(rails, new RegExp(`\\.rail\\{--dh-rail-n:4;display:grid;grid-auto-flow:column;grid-auto-columns:${peek(24, '--dh-rail-n').source};`));
  assert.match(rails, new RegExp(`\\.path\\{--dh-rail-n:4;display:grid;grid-auto-flow:column;grid-auto-columns:${peek(24, '--dh-rail-n').source};gap:24px`));
  assert.match(rails, /\.path\{[^}]*overflow-x:auto;[^}]*scrollbar-width:none\}/, "the path scrolls inside the column, never the page (Vera on PR 403)");
  assert.doesNotMatch(rails, /\.(rail|path)\{[^}]*(\),1fr\)|repeat\(5,1fr\))/);
  assert.match(rails, /@media \(min-width:1100px\)\{:where\(\.dh-rails\) :is\(\.rail,\.path\)\{--dh-rail-n:5\}\}/);
  assert.match(rails, /@media \(min-width:1240px\)\{:where\(\.dh-rails\) :is\(\.rail,\.path\)\{--dh-rail-n:6\}\}/);
  assert.match(home, /\.dh-rail \{ --dh-rail-n: 4; gap: 24px; \}/);
  assert.match(home, new RegExp(`\\.dh-rail li \\{ width: ${peek(24, '--dh-rail-n').source}; \\}`));
  assert.match(home, /@media \(min-width: 1100px\) \{ \.dh-rail \{ --dh-rail-n: 5; \} \}\n@media \(min-width: 1240px\) \{ \.dh-rail \{ --dh-rail-n: 6; \} \}/);
  assert.match(rr, new RegExp(`main\\.dh-home \\.dh-rail\\{--dh-rail-n:4;gap:24px\\}main\\.dh-home \\.dh-rail li\\{width:${peek(24, '--dh-rail-n').source}\\}`));
  // Under 900 every home tile is 140 px with a 16 px gap.
  assert.match(home, /\.dh-rail \{ display: flex; gap: 16px;/);
  assert.match(home, /\.dh-rail li \{ flex: none; width: 140px;/);
  assert.match(rails, /:where\(\.dh-rails\) \.path\{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:140px;/);
  assert.match(rails, /:where\(\.dh-rails\) \.rail\{grid-auto-columns:140px;/);
  assert.match(shell, new RegExp(`\\.gx \\.rail\\{--rail-n:4;grid-auto-columns:${peek(24, '--rail-n').source}`));
  assert.match(gallery, new RegExp(`--rail-n: 3;\\s*grid-auto-columns: ${peek(28, '--rail-n').source}`));
});

test('the book page facts label fits on one line: the label column is as wide as its longest label (Nt3-J2)', () => {
  const css = read('site/css/gallery.css');
  assert.match(css, /\.facts \{[^}]*grid-template-columns: minmax\(96px, max-content\) minmax\(0, 1fr\);/);
  assert.match(css, /\.facts dt \{\s*padding-right: 16px;/);
});

test('book page source link is a 24 px target without changing its line (Nt4-1)', () => {
  const css = readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  assert.match(css, /\.bk-body \.an-src a \{\s*display: inline-block;\s*padding: 0 0 4px;\s*margin: 0 0 -4px;\s*\}/);
});

test('book page recommender name is a 24 px target without changing its 22 px line (VB-74)', () => {
  const css = readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  assert.match(css, /\.bk-body \.an-dl dd \{[^}]*line-height: 22px;/);
  assert.match(css, /\.bk-body \.an-dl a\.ev-who \{\s*display: inline-block;\s*max-width: 100%;\s*padding: 2px 0 0;\s*margin: -2px 0 0;\s*\}/);
});
