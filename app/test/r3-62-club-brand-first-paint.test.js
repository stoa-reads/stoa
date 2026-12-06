import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withShare } from '../src/share.js';

// R3-62: on a club's own address the header's brand is the club's from the first paint, and a signed-in reader's
// phone header is centred from the first paint, so the brand never moves while the app starts.
const shell = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const stoa = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
const club = { ...stoa, siteName: 'Books & <Bourbon>' };
const env = { SITE_URL: 'https://stoareads.com' };
const home = { ...env, HOME_CLUB: 'MKsyVXwPBu' };

test('a club’s own address prints the club’s name in the header, escaped', () => {
  const html = withShare(shell, club, home, { signedIn: false });
  assert.ok(!html.includes('<span data-brand-name>Stoa</span>'));
  assert.ok(html.includes('<span data-brand-name>Books &amp; &lt;Bourbon&gt;</span>'));
  assert.ok(html.includes('aria-label="Books &amp; &lt;Bourbon&gt; home"'));
  assert.ok(html.includes('<meta name="apple-mobile-web-app-title" content="Books &amp; &lt;Bourbon&gt;" />'));
});

test('Stoa’s own addresses keep the Stoa name', () => {
  for (const [e, c] of [
    [env, club],
    [home, stoa],
  ]) {
    const html = withShare(shell, c, e, { signedIn: true });
    assert.ok(html.includes('<span data-brand-name>Stoa</span>'));
  }
});

test('a signed-in reader on a club’s own address starts with the tab bar’s class; others do not', () => {
  assert.ok(withShare(shell, club, home, { signedIn: true }).includes('<body class="has-tabs">'));
  assert.ok(!withShare(shell, club, home, { signedIn: false }).includes('has-tabs'));
  assert.ok(!withShare(shell, club, env, { signedIn: true }).includes('<body class="has-tabs">'));
});

test('a brand redraw before the router has read the session leaves the tab bar alone', () => {
  assert.match(app, /if \(!\(fromBrand && !routerDrewHeader && !me\)\) tabBar\(/);
});
