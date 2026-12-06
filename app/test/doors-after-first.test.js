// First-visit weight, (b): Discover's header doors (discover-shell.js and the shared search pieces) load once the
// first page has drawn, not before it, except where the app's own nav draws them in place (stoareads.app).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const app = pub('app.js');

test('app.js never imports discover-shell.js up front, and the shell never preloads it', () => {
  assert.doesNotMatch(app, /^import[^;]*from '\.\/discover-shell\.js';/m);
  assert.match(
    app,
    /const shellMod = \(\) => \(shellLoad \?\?= import\('\.\/discover-shell\.js'\)\.then\(\(m\) => \(shell = m\)\)\);/,
  );
  for (const f of ['discover-shell.js', 'discover/discover-parts.mjs', 'discover/search-field.js', 'discover/home.mjs'])
    assert.doesNotMatch(pub('index.html'), new RegExp(`modulepreload" href="/${f.replace('.', '\\.')}"`), f);
  // The header's own menus (Your clubs, the phone menu, Sign out) stay wired at once.
  assert.match(app, /^import \{ wireSiteHeader \} from '\.\/discover\/site-header\.js';/m);
});

test('.com’s header gets its search once the first page has drawn; stoareads.app’s nav waits for it before', () => {
  const wire = app.slice(app.indexOf('function wireOneHeader('), app.indexOf('function setHeader('));
  assert.match(
    wire,
    /firstPage\s*\.then\(shellMod\)\s*\.then\(\(\) => \(doors\(\)\.adopt\(hd\), shell\.fitFields\(\)\)\)\s*\.catch\(\(\) => \{\}\);/,
  );
  const start = app.slice(app.indexOf('async function start('));
  assert.match(
    start,
    /if \(hosted\(\) && !oneHeader\(\)\) await shellMod\(\)\.catch\(\(\) => \{\}\);\s*try \{\s*await route\(\);\s*\} finally \{\s*firstDrawn\(\);\s*\}/,
  );
});

test('nothing uses the doors before they are in: each use checks for them', () => {
  assert.match(app, /const doors = \(\) =>\s*shell &&/);
  assert.match(app, /requestAnimationFrame\(\(\) => shell\?\.fitFields\(\)\)/);
  assert.match(app, /if \(doors\(\)\?\.popped\(\)\) return;/);
  for (const use of app.matchAll(/doors\(\)\.(\w+)\(/g)) {
    const before = app.slice(Math.max(0, use.index - 200), use.index);
    assert.ok(/shell( &&|\s*\?)|adopt/.test(before + use[1]), `doors().${use[1]} without a check`);
  }
});
