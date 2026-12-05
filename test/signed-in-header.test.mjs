import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

// "Sign in" once still showed on stoareads.com while signed in. Every page with a Sign in in its header
// must read the signed-in state (session-state.js, before the page draws) and hide it when signed in; and no
// menu links to Clubs any more.

const SITE = new URL('../site/', import.meta.url).pathname;
const pages = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith('.html')) pages.push(p);
  }
};
walk(SITE);

test('every page whose header says Sign in reads the signed-in state and hides Sign in when signed in', () => {
  let checked = 0;
  for (const p of pages) {
    const html = readFileSync(p, 'utf8');
    const header = html.match(/<header[\s\S]*?<\/header>/)?.[0];
    if (!header || !/>Sign in</.test(header)) continue;
    checked++;
    const where = p.slice(SITE.length);
    // /browse carries it inline, allowed by its hash (scripts/browse-inline.mjs); every other page loads the file.
    if (where.replace(/\\/g, '/') === 'browse/index.html') assert.ok(html.includes(`<script>${readFileSync(new URL('../site/session-state.js', import.meta.url), 'utf8').trimEnd()}</script>`), where);
    else assert.match(html, /<script src="\/session-state\.js"><\/script>/, where);
    for (const a of header.match(/<a [^>]*>Sign in<\/a>/g)) assert.match(a, /data-signed-out-only/, `${where}: ${a}`);
    assert.match(header, /data-signout[^>]*data-signed-in-only|data-signed-in-only[^>]*>[\s\S]*?data-signout/, where);
  }
  assert.ok(checked >= 5, `checked ${checked}`);
});

test('no header or menu links to Clubs, except signed in and in the one-site mode', () => {
  for (const p of pages) {
    const header = (readFileSync(p, 'utf8').match(/<header[\s\S]*?<\/header>/)?.[0] || '').replace(/<span class="hd-dm hd-cm" data-signed-in-only><a href="\/clubs">Clubs<\/a><button class="hd-dm-b" type="button" aria-expanded="false" aria-controls="cm" aria-label="Your clubs" data-one-only>[\s\S]*?<\/button><div class="dm cm" id="cm" hidden><\/div><\/span>|<div class="pm-cl" data-signed-in-only><a class="pm-a" href="\/clubs">Clubs<\/a><button class="pm-cb" type="button" aria-expanded="false" aria-controls="pmc" aria-label="Your clubs" data-one-only><\/button><\/div><div class="pm-cm cm" id="pmc" hidden><\/div>|<a (?:class="pm-a" )?href="\/explore" data-signed-out-only>Clubs<\/a>/g, '');
    assert.doesNotMatch(header, />Clubs</, p.slice(SITE.length));
  }
});

// session-state.js in a pretend browser.
function run(cookie, path = '/book/spqr') {
  const jar = new Map(cookie ? cookie.split('; ').map((c) => c.split('=')) : []);
  const attrs = new Set();
  let went = null;
  const document = {
    get cookie() {
      return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    set cookie(c) {
      const [pair] = c.split('; ');
      const [k, v] = pair.split('=');
      if (/Max-Age=0/.test(c)) jar.delete(k);
      else jar.set(k, v);
    },
    documentElement: { setAttribute: (k) => attrs.add(k) },
  };
  const location = { pathname: path, search: '', replace: (u) => (went = u) };
  vm.runInNewContext(readFileSync(join(SITE, 'session-state.js'), 'utf8'), { document, location });
  return { signedIn: attrs.has('data-signed-in'), went, jar };
}

test('session-state.js: signed in draws the signed-in header; signed in here before tries one quiet hand-off', () => {
  assert.deepEqual([run('stoa_state=in').signedIn, run('stoa_state=in').went], [true, null]);
  // Never signed in on .com: nothing happens, for every visitor and crawler alike.
  assert.equal(run('').went, null);
  // Signed in here before, signed out now: one quiet try that comes back to this page.
  const once = run('stoa_seen=1');
  assert.equal(once.went, '/api/session/start?to=%2Fbook%2Fspqr&quiet=1');
  assert.equal(once.jar.get('stoa_quiet'), '1');
  // Not again within 30 minutes, and never from the hand-off's own page.
  assert.equal(run('stoa_seen=1; stoa_quiet=1').went, null);
  assert.equal(run('stoa_seen=1', '/session').went, null);
});
