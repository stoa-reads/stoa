import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { SECURITY_HEADERS } from '../src/security-headers.js';

const shell = '<!doctype html><html><head><!-- share --><!-- /share --></head><body></body></html>';
const env = {
  ASSETS: { fetch: async () => new Response(shell, { headers: { 'content-type': 'text/html' } }) },
  // A database that isn't there: the page still comes back, with its headers.
  DB: {
    prepare() {
      throw new Error('no database here');
    },
  },
};

test('the app shell the Worker serves carries the security headers, even when its preview fails', async () => {
  const log = console.error;
  console.error = () => {};
  try {
    for (const path of ['/', '/join/abc123']) {
      const res = await worker.fetch(new Request(`https://stoareads.app${path}`), env, { waitUntil() {} });
      assert.equal(res.status, 200);
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) assert.equal(res.headers.get(name), value, `${path} ${name}`);
      assert.match(await res.text(), /<!doctype html>/);
    }
  } finally {
    console.error = log;
  }
});

test("stoareads.app: a club page adds the club's look for its space on first paint; your own pages do not", async () => {
  const page =
    '<!doctype html><html><head><link rel="stylesheet" href="/api/brand.css" /></head><body><main id="main" tabindex="-1"></main></body></html>';
  const site = {
    ...env,
    SITE_URL: 'https://stoareads.com',
    ASSETS: { fetch: async () => new Response(page, { headers: { 'content-type': 'text/html' } }) },
  };
  const log = console.error;
  console.error = () => {};
  try {
    const get = async (path) =>
      (await worker.fetch(new Request(`https://stoareads.app${path}`), site, { waitUntil() {} })).text();
    for (const path of ['/club', '/club/about', '/gatherings/abc', '/shelf', '/books/x']) {
      const html = await get(path);
      assert.match(html, /href="\/api\/brand\.css\?scope=club" data-club-brand/, path);
      assert.match(html, /<main id="main" class="club-space"/, path);
    }
    for (const path of ['/', '/me', '/me/books', '/discover', '/settings', '/clubs']) {
      const html = await get(path);
      // (The brand read ahead, /api/brand?scope=club, is on every shell: share.js readAhead.)
      assert.doesNotMatch(html, /brand\.css\?scope=club|club-space/, path);
    }
  } finally {
    console.error = log;
  }
});

test('an address the app has no page for is a 404, with the same shell; a book link from stoareads.com goes there', async () => {
  const site = { ...env, SITE_URL: 'https://stoareads.com' };
  const log = console.error;
  console.error = () => {};
  try {
    const get = (path, e = site) => worker.fetch(new Request(`https://stoareads.app${path}`), e, { waitUntil() {} });
    for (const path of ['/nope', '/wp-admin', '/me/elsewhere', '/clubs', '/discover/extra']) {
      const res = await get(path);
      assert.equal(res.status, 404, path);
      assert.match(await res.text(), /<!doctype html>/, `${path} still draws the page`);
      assert.equal(res.headers.get('x-content-type-options'), SECURITY_HEADERS['x-content-type-options']);
    }
    for (const path of [
      '/',
      '/me/shelf',
      '/me/shelf/AbC123',
      '/discover',
      '/@ana',
      '/join/x',
      '/collection/the-stoics',
      '/best/2026',
      '/books/AbC123',
    ]) {
      assert.equal((await get(path)).status, 200, path);
    }
    for (const [path, to] of [
      ['/book/spqr', 'https://stoareads.com/book/spqr'],
      ['/books/the-gene', 'https://stoareads.com/book/the-gene'],
    ]) {
      const res = await get(path);
      assert.equal(res.status, 302, path);
      assert.equal(res.headers.get('location'), to);
    }
    // My books is now My Shelf: the old addresses answer 301, query kept, relative so they land on the site that asked.
    for (const [path, to] of [
      ['/me/books', '/me/shelf'],
      ['/me/books/', '/me/shelf'],
      ['/me/books?tab=read', '/me/shelf?tab=read'],
      ['/me/books/AbC123?from=home', '/me/shelf/AbC123?from=home'],
    ]) {
      const res = await get(path);
      assert.equal(res.status, 301, path);
      assert.equal(res.headers.get('location'), to, path);
    }
    // A self-hosted Stoa (no website): no redirect, and its unknown pages are still 404s.
    assert.equal((await get('/book/spqr', env)).status, 404);
  } finally {
    console.error = log;
  }
});
