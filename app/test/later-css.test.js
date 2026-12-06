// A member's club page leaves out the page stylesheets it doesn't use (first-visit weight, lever 2): the server takes
// them out of the shell, and app.js puts each back where index.html has it once the first page is drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LATER_CSS, withShare } from '../src/share.js';

const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const shell = pub('index.html');
const sheets = [...shell.matchAll(/<link rel="stylesheet" href="\/([^"]+)" \/>/g)].map((m) => m[1]);
const card = { title: 't', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 's' };
const HOSTED = { SITE_URL: 'https://stoareads.com' };
const has = (html, f) => html.includes(`<link rel="stylesheet" href="/${f}" />`);

test('every sheet left for later is one index.html blocks on, and styles.css never is', () => {
  for (const f of LATER_CSS) assert.ok(sheets.includes(f), f);
  assert.ok(!LATER_CSS.includes('styles.css'));
  assert.ok(!LATER_CSS.includes('discover/menu.css'), 'the header menu draws in the first paint');
});

test('only a member opening a club page on the hosted app gets the shell without them', () => {
  const member = withShare(shell, card, HOSTED, { signedIn: true, clubMember: true, clubName: 'Elm', path: '/club' });
  for (const f of LATER_CSS) assert.ok(!has(member, f), `${f} left out`);
  // styles.css itself comes as styles-club.css (test/club-css.test.js).
  assert.ok(has(member, 'styles-club.css') && has(member, 'discover/menu.css') && has(member, 'discover/cover-box.css'));
  const kept = [
    withShare(shell, card, HOSTED, { signedIn: false, path: '/club' }),
    withShare(shell, card, HOSTED, { signedIn: true, clubMember: false, path: '/settings' }),
    // A club's own address (cltbb) and a self-hosted Stoa keep their shell exactly.
    withShare(shell, card, { ...HOSTED, HOME_CLUB: 'x' }, { signedIn: true, clubMember: true, clubName: 'E', path: '/' }),
    withShare(shell, card, {}, { signedIn: true, clubMember: true, path: '/club' }),
  ];
  for (const html of kept) for (const f of LATER_CSS) assert.ok(has(html, f), f);
});

test('app.js puts each back before the sheet that follows it in index.html, so the cascade is the same', () => {
  const app = pub('app.js');
  const block = app.slice(app.indexOf('const LATER_CSS = ['), app.indexOf('];', app.indexOf('const LATER_CSS = [')));
  const pairs = [...block.matchAll(/\['([^']+)', '([^']+)'\]/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(
    pairs.map(([f]) => f),
    LATER_CSS,
    'the same sheets, in the same order',
  );
  const order = [...sheets, 'api/brand.css'];
  for (const [f, before] of pairs) {
    const next = order.slice(order.indexOf(f) + 1).find((s) => !LATER_CSS.includes(s));
    assert.equal(before, next, `${f} goes back before ${next}`);
  }
});

test('the sheets are asked for once the first page is drawn, and every later page waits for them', () => {
  const app = pub('app.js');
  assert.match(app, /firstPage\.then\(\(\) => \(\(firstSettled = true\), pageCss\(\)\)\);/);
  assert.match(
    app,
    /async function route\(\) \{\s*const token = \(routeToken \+= 1\);\s*clubRead = null;[^\n]*\n\s*\/\/[^\n]*\n\s*if \(firstSettled\) \{[\s\S]*?await pageCss\(\);[\s\S]*?if \(token !== routeToken\) return;/,
  );
  // Each finishes on load or on error, so a failed sheet never holds a page.
  assert.match(app, /onload: done,\s*onerror: done,/);
});

test('a move still waiting for the sheets past 150 ms marks the page busy, and clears it when they arrive (Juno)', () => {
  const app = pub('app.js');
  assert.match(
    app,
    /const slow = setTimeout\(\(\) => main\?\.setAttribute\('aria-busy', 'true'\), 150\);\s*await pageCss\(\);\s*clearTimeout\(slow\);\s*main\?\.removeAttribute\('aria-busy'\);/,
  );
  assert.match(pub('styles.css'), /main\[aria-busy='true'\] \{\s*opacity: 0\.6;\s*cursor: progress;/);
});
