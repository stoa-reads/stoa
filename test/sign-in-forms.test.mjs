// No sign-in form can ever put what was typed in an address (Vera, live, Nov 13: a tap 0.4 s after the form drew made
// a native GET, /login?email=…&password=…). Forge's four checks and Atlas's: every form posts to /si/held, every submit
// button ships disabled until its module wires it, the Worker answers /si/held without reading the body or calling
// the app, and a sign-in address that carries a password, email, code or token is answered with the same page without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../worker/site.js';
import { signInFiles } from '../scripts/sign-in.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const SITE = 'https://stoareads.com';
const forms = (html) => [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map((m) => m[0]);
const openTag = (form) => form.match(/^<form\b[^>]*>/)[0];

function env(flag) {
  const calls = [];
  return {
    calls,
    ONE_SITE: flag,
    ASSETS: { fetch: async (req) => (calls.push(['assets', new URL(req.url ?? req).pathname]), new Response('<p>page</p>', { status: 200, headers: { 'content-type': 'text/html' } })) },
    APP: { fetch: async (req) => (calls.push(['app', new URL(req.url).pathname]), new Response('{}', { status: 200 })) },
  };
}

test('every form on the light sign-in page and /start posts to /si/held; none can GET what was typed', () => {
  const pages = { 'sign-in': signInFiles()['site/sign-in/index.html'], start: read('site/start/index.html'), 'start source': read('pages/start.html') };
  for (const [name, html] of Object.entries(pages)) {
    const own = forms(html).filter((f) => !/role="search"/.test(openTag(f)));
    assert.ok(own.length >= (name === 'sign-in' ? 4 : 1), name);
    for (const f of own) {
      const tag = openTag(f);
      assert.match(tag, /\bmethod="post"/, `${name}: ${tag}`);
      assert.match(tag, /\baction="\/si\/held(\?new=1)?"/, `${name}: ${tag}`);
      // The create forms come back to the create page.
      if (/name="name"/.test(f)) assert.match(tag, /action="\/si\/held\?new=1"/, `${name}: ${tag}`);
      // Every submit button ships disabled (a disabled default button also stops Enter from submitting).
      const submits = [...f.matchAll(/<button\b[^>]*type="submit"[^>]*>/g)].map((m) => m[0]);
      assert.ok(submits.length >= 1, `${name}: ${tag}`);
      for (const b of submits) assert.match(b, /\bdisabled\b/, `${name}: ${b}`);
    }
  }
});

test('no built page anywhere has a password field in a form without method="post"', () => {
  const walk = (dir, out = []) => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p, out);
      else if (n.endsWith('.html')) out.push(p);
    }
    return out;
  };
  let seen = 0;
  for (const file of walk(new URL('../site', import.meta.url).pathname)) {
    const html = readFileSync(file, 'utf8');
    if (!html.includes('type="password"')) continue;
    for (const f of forms(html)) if (f.includes('type="password"')) {
      seen++;
      assert.match(openTag(f), /\bmethod="post"/, file);
    }
  }
  assert.ok(seen >= 1);
});

test('the modules enable their submit buttons only once every form is wired', () => {
  const client = read('scripts/sign-in/client.mjs');
  const wired = client.lastIndexOf("addEventListener('click', () => {\n    swap(mode);");
  const enable = client.indexOf("for (const b of doc.querySelectorAll('main form button[type=\"submit\"]')) b.disabled = false;");
  assert.ok(wired > 0 && enable > wired);
  const start = read('site/start.js');
  assert.ok(start.indexOf('button.disabled = false; // wired') > start.indexOf("form.addEventListener('submit'"));
});

test('POST /si/held: a 303 back to the page, the body never read, no app call, no cookie, in or out of the mode', async () => {
  for (const [flag, cookie] of [['off', ''], ['canary', 'stoa_one=1; stoa_one_on=1'], ['on', 'stoa_one_on=1']]) {
    for (const [q, to] of [['', '/login'], ['?new=1', '/start'], ['?new=1&x=2', '/login'], ['?to=https://evil.example', '/login']]) {
      const e = env(flag);
      const req = new Request(`${SITE}/si/held${q}`, { method: 'POST', body: 'email=a%40b.c&password=hunter22', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' } });
      const r = await worker.fetch(req, e);
      assert.equal(r.status, 303, `${flag} ${q}`);
      assert.equal(r.headers.get('location'), to);
      assert.match(r.headers.get('cache-control'), /no-store/);
      assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
      assert.equal(r.headers.getSetCookie().length, 0, `${flag} ${q}`);
      assert.equal(req.bodyUsed, false);
      assert.deepEqual(e.calls, []);
    }
  }
  assert.match(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'), /"\/logout", "\/si\/held",/);
});

test('a sign-in address with a password, email, code or token: a 303 to the same page without them, the rest kept', async () => {
  for (const flag of ['off', 'canary', 'on']) {
    for (const [p, to] of [
      ['/login?email=a%40b.c&password=hunter22', '/login'],
      ['/login?to=%2Fbrowse&password=x', '/login?to=%2Fbrowse'],
      ['/start?new=1&name=A&email=a%40b.c&password=x&website=', '/start?new=1'],
      ['/sign-in?code=ABCD-EFGH', '/sign-in'],
      ['/login/?token=abc', '/login'],
    ]) {
      const e = env(flag);
      for (const method of ['GET', 'HEAD']) {
        const r = await worker.fetch(new Request(`${SITE}${p}`, { method, headers: flag === 'canary' ? { cookie: 'stoa_one=1; stoa_one_on=1' } : {} }), e);
        assert.equal(r.status, 303, `${flag} ${p}`);
        assert.equal(r.headers.get('location'), to, `${flag} ${p}`);
        assert.match(r.headers.get('cache-control'), /private, no-store/);
        assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
        assert.doesNotMatch(JSON.stringify([...r.headers]), /hunter22|a%40b|ABCD|abc\b/);
      }
      assert.deepEqual(e.calls, []);
    }
    // Nothing to take out: the page as before.
    const plain = await worker.fetch(new Request(`${SITE}/login?to=%2Fbrowse`), env(flag));
    assert.notEqual(plain.status, 303, flag);
  }
});

test('the sign-in pages send no Referer: the light page in the mode, /start out of it', async () => {
  const e = env('on');
  e.ASSETS.fetch = async () => new Response('<!doctype html><p>light</p>', { status: 200, headers: { 'content-type': 'text/html' } });
  assert.equal((await worker.fetch(new Request(`${SITE}/login`), e)).headers.get('referrer-policy'), 'no-referrer');
  const off = await worker.fetch(new Request(`${SITE}/start`), env('off'));
  assert.equal(off.status, 200);
  assert.equal(off.headers.get('referrer-policy'), 'no-referrer');
});
