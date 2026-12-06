import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripSecrets } from '../src/secret-params.js';

const go = (u, method = 'GET') => stripSecrets(new Request(u, { method }), new URL(u));

test('a page address loses its password, code and token parameters with a 303, and keeps the rest', () => {
  for (const [u, to] of [
    ['https://stoareads.app/login?email=a%40b.c&password=hunter2', '/login?email=a%40b.c'],
    ['https://stoareads.app/settings?currentPassword=x&newPassword=y', '/settings'],
    ['https://stoareads.app/club?recoveryToken=abc&tab=members', '/club?tab=members'],
    ['https://stoareads.app/login?code=123456', '/login'],
    ['https://cltbb.com/?token=t&secret=s&otp=1&pin=2&passcode=3', '/'],
  ]) {
    const r = go(u);
    assert.equal(r.status, 303, u);
    assert.equal(r.headers.get('location'), to, u);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
  }
  assert.equal(go('https://stoareads.app/login?password=x', 'HEAD').status, 303);
});

test('the real secret-carrying flows survive: OAuth code under /api/, #token, tokens in the path (Forge)', () => {
  assert.equal(go('https://stoareads.app/api/auth/google/callback?code=4%2F0Ab&state=s&scope=email'), null);
  assert.equal(go('https://stoareads.app/login'), null); // a #token never reaches the server
  const r = go('https://stoareads.app/login?password=x');
  assert.equal(r.headers.get('location'), '/login'); // no fragment of its own, so the browser keeps #token
  assert.equal(go('https://stoareads.app/unsubscribe/AbC123dEf456GhI789jKl012MnO345pQ'), null);
  assert.equal(go('https://stoareads.app/unsubscribe/AbC123dEf456GhI789jKl012MnO345pQ', 'HEAD'), null);
});

test('anything else goes on as before: no secret, /api/, or not GET or HEAD', () => {
  assert.equal(go('https://stoareads.app/discover?q=stoic&genre=ai'), null);
  assert.equal(go('https://stoareads.app/book/x?ref=code-review'), null);
  assert.equal(go('https://stoareads.app/api/auth/google/callback?code=abc&state=s'), null);
  assert.equal(go('https://stoareads.app/login?password=x', 'POST'), null);
});

test('the Worker strips secrets before the one-site rescue reads the address', () => {
  const w = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.ok(w.indexOf('stripSecrets(request, url)') > 0);
  assert.ok(w.indexOf('stripSecrets(request, url)') < w.indexOf('await oneRescue('));
  assert.ok(w.indexOf("url.pathname.startsWith('/api/')") < w.indexOf('stripSecrets(request, url)'));
});

test('every app form posts, so a submit before its handler never puts a field in the address', () => {
  const ui = readFileSync(new URL('../public/ui.js', import.meta.url), 'utf8');
  assert.match(ui, /h\('form', \{ method: 'post', \.\.\.attrs, novalidate: true \}/);
  const g = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  assert.match(g, /'form',\s*\{\s*method: 'post',\s*class: 'attendance-form'/);
  // The one-site Sign out form (app.js) posts too.
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /h\('form', \{ method: 'post', action: '\/logout', hidden: true \}\)/);
  // No other file builds a form of its own.
  for (const f of ['app.js', 'mobile.js', 'clubs.js', 'reading.js', 'gatherings.js', 'ui.js']) {
    const src = readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
    const n = (src.match(/h\(\s*'form'/g) || []).length;
    assert.equal(n, { 'ui.js': 1, 'gatherings.js': 1, 'app.js': 1 }[f] || 0, f);
  }
});
