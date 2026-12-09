import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Speed, step 2 (#387): pages load when first opened. discover.js keeps the book panel's site and Amazon tag
// (setPanelSite, amazonTagged), and app.js sets them only through discoverMod(). So every lazy page whose module
// reaches discover.js must load it through discoverMod first, or its panels lose tag=stoareads-20, the disclosure,
// rel="sponsored" and the Full page link (Vera, #387).

const PUB = new URL('../public/', import.meta.url);
const src = (f) => readFileSync(new URL(f, PUB), 'utf8');
const norm = (from, rel) => new URL(rel, new URL(from, PUB)).href.slice(PUB.href.length);
const staticDeps = (f) =>
  [...src(f).matchAll(/^\s*(?:import|export)\b[^'"]*?\bfrom\s+['"](\.[^'"]+)['"]|^\s*import\s+['"](\.[^'"]+)['"]/gm)].map((m) =>
    norm(f, m[1] || m[2]),
  );
function reachesDiscover(f, seen = new Set()) {
  if (seen.has(f)) return false;
  seen.add(f);
  return staticDeps(f).some((d) => d === 'discover.js' || reachesDiscover(d, seen));
}

const app = src('app.js');
const loaders = [...app.matchAll(/^const (\w+Mod) = (once|withPanel)\(\(\) => import\('\.\/([\w-]+\.js)'\)/gm)]
  .map(([, name, how, file]) => ({ name, how, file }))
  .filter((l) => l.name !== 'discoverMod');

test('discoverMod sets the panel site and tag, from start()’s config, as it loads discover.js', () => {
  assert.match(
    app,
    /const discoverMod = once\(\(\) => import\('\.\/discover\.js'\)\.then\(\(m\) => \(m\.setPanelSite\(\.\.\.panelSite\), m\)\)\);/,
  );
  // Side by side: the page's module and discover.js are asked for at once, and the page gets its module only once
  // discoverMod() has set the site and tag.
  assert.match(
    app,
    /const withPanel = \(load\) => once\(\(\) => Promise\.all\(\[discoverMod\(\), load\(\)\]\)\.then\(\(\[, m\]\) => m\)\);/,
  );
  assert.match(app, /panelSite = \[config\.home \? null : config\.site, config\.amazonTag\];\s/);
  const start = app.slice(app.indexOf('async function start()'));
  assert.ok(start.indexOf('panelSite = [config.home') < start.indexOf('await route();'), 'set before the first page');
  assert.ok(!reachesDiscover('app.js'), 'app.js itself never loads discover.js up front');
});

test('every lazy page that imports discover.js loads through discoverMod; the others do not wait for it', () => {
  assert.ok(loaders.length >= 12, `found ${loaders.length} loaders`);
  for (const { name, how, file } of loaders) {
    assert.equal(how, reachesDiscover(file) ? 'withPanel' : 'once', `${name} (${file})`);
  }
  // No other dynamic import in app.js gets around the loaders.
  const dynamic = [...app.matchAll(/import\('\.\/([\w-]+\.js)'\)/g)].map((m) => m[1]);
  // discover-shell.js: Discover's header doors, loaded once the first page has drawn (first-visit weight, (b)).
  // device-shelf.js and reading-page.js: off the first load, asked for where they're used; neither reaches discover.js.
  // settings-layout.js: Settings' sections and list (Juno, Dec 9), asked for with the page.
  for (const f of ['device-shelf.js', 'reading-page.js', 'settings-layout.js']) assert.ok(!reachesDiscover(f), f);
  assert.deepEqual(
    dynamic.sort(),
    [
      'discover-shell.js',
      'discover.js',
      'device-shelf.js',
      'reading-page.js',
      'settings-layout.js',
      ...loaders.map((l) => l.file),
    ].sort(),
  );
});

// home-top.js draws Home's rails with homeTop(), which loads collections-view.js; only lobby.js (a withPanel page)
// calls it. discover-shell.js loads home-top.js for its genre tops alone, which draw no book panel.
const LOADED_AFTER_PANEL = new Set(['home-top.js']);

test('a page module that imports a panel page later does so only once discover.js is already loaded', () => {
  const callers = readdirSync(PUB).filter((n) => n.endsWith('.js') && /\bhomeTop\b/.test(src(n)) && n !== 'home-top.js');
  assert.deepEqual(callers, ['lobby.js'], 'homeTop() is drawn by the lobby only');
  assert.ok(reachesDiscover('lobby.js'));
  for (const f of readdirSync(PUB).filter((n) => n.endsWith('.js') && n !== 'app.js' && n !== 'sw.js')) {
    for (const [, rel] of src(f).matchAll(/import\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
      const target = norm(f, rel);
      if (target === 'discover.js' || reachesDiscover(target)) {
        assert.ok(
          reachesDiscover(f) || f === 'discover.js' || LOADED_AFTER_PANEL.has(f),
          `${f} loads ${target} before discover.js is set`,
        );
      }
    }
  }
});
