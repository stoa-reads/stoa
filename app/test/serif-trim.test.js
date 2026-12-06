// Sprint 6 speed-app, Juno's ruling: Stoa's Literata is trimmed to weights 400 to 600 and optical sizes 10 to 44 (so every spine fits as before), and a
// club's own address keeps the full face until the owner says yes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { holdSerif, SERIF_TRIM_ON_CLUB_SITES, FULL_SERIF_LINK } from '../src/serif-hold.js';

const pub = new URL('../public/', import.meta.url).pathname;
const read = (f) => readFileSync(join(pub, f), 'utf8');
const cssFiles = (dir = pub) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? cssFiles(p) : p.endsWith('.css') ? [p] : [];
  });

test('the trimmed face is what Stoa preloads and declares, and it is under 70 KB', () => {
  assert.ok(statSync(join(pub, 'fonts/literata-text.woff2')).size <= 70 * 1024);
  assert.match(read('index.html'), /<link rel="preload" href="\/fonts\/literata-text\.woff2" as="font"/);
  assert.doesNotMatch(read('index.html'), /href="\/fonts\/literata\.woff2"/);
  assert.doesNotMatch(read('index.html'), /literata-italic/, 'the italic is never preloaded');
  const face = read('styles.css').match(
    /@font-face \{\s*font-family: 'Literata';\s*src: url\('fonts\/literata-text\.woff2'\)[^}]*\}/,
  );
  assert.ok(face, 'styles.css declares the trimmed face');
  assert.match(face[0], /font-weight: 400 600;/);
  assert.match(face[0], /font-display: swap;/);
});

test('no serif rule asks for a weight outside 400 to 600', () => {
  // The custom properties that name Literata, directly or through another one.
  const all = cssFiles().map((f) => [f, readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]);
  const serif = new Set();
  for (let grew = true; grew;) {
    grew = false;
    for (const [, css] of all)
      for (const [, name, value] of css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g))
        if (!serif.has(name) && (/Literata/.test(value) || [...serif].some((v) => value.includes(`var(${v})`)))) {
          serif.add(name);
          grew = true;
        }
  }
  assert.ok(serif.has('--font-display'));
  const bad = [];
  for (const [f, css] of all) {
    if (f.endsWith('literata-full.css')) continue;
    for (const [, sel, body] of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      const family = body.match(/font(?:-family)?\s*:\s*([^;]+)/)?.[1] || '';
      if (!/Literata/.test(family) && ![...serif].some((v) => family.includes(`var(${v})`))) continue;
      const weight = body.match(/font-weight\s*:\s*([^;]+)/)?.[1]?.trim();
      if (/\bsrc\s*:/.test(body) || !weight || /^var\(/.test(weight) || weight === 'inherit') continue;
      const n = { normal: 400, bold: 700, bolder: 900, lighter: 100 }[weight] ?? Number(weight);
      if (!(n >= 400 && n <= 600)) bad.push(`${f.slice(pub.length)} ${sel.trim()}: ${weight}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('a club’s own address keeps the full face: preloaded, and declared after styles.css', () => {
  assert.equal(SERIF_TRIM_ON_CLUB_SITES, false);
  const shell = read('index.html');
  const own = holdSerif(shell, { HOME_CLUB: 'gkqfrNGynQ' });
  assert.match(own, /<link rel="preload" href="\/fonts\/literata\.woff2" as="font"/);
  assert.doesNotMatch(own, /literata-text\.woff2/);
  assert.ok(own.indexOf(FULL_SERIF_LINK) > own.indexOf('<link rel="stylesheet" href="/styles.css" />'));
  assert.ok(own.indexOf(FULL_SERIF_LINK) < own.indexOf('/api/brand.css'));
  // Two full faces: the trimmed face's exact descriptors, so it replaces that face (with different ranges Chromium kept
  // the trimmed one for 400, Vera on #439), and today's full range, so an inherited bold gets the real 700 (Forge).
  const full = [...read('fonts/literata-full.css').matchAll(/@font-face \{([^}]*)\}/g)].map((m) => m[1]);
  assert.equal(full.length, 2);
  for (const f of full) assert.match(f, /src: url\('literata\.woff2'\)[\s\S]*font-style: normal;/);
  assert.match(full[0], /font-weight: 400 600;/);
  assert.match(full[1], /font-weight: 200 900;/);
  const trimmed = read('styles.css').match(/@font-face \{([^}]*literata-text[^}]*)\}/)[1];
  assert.equal(trimmed.match(/font-weight: [^;]+;/)[0], full[0].match(/font-weight: [^;]+;/)[0]);
  // Stoa's own shells are left alone.
  assert.equal(holdSerif(shell, {}), shell);
  assert.equal(holdSerif(shell, { SITE_URL: 'https://stoareads.com' }), shell);
});

test('every shell goes through the hold (withShare, used by the Worker and the local server)', () => {
  const share = readFileSync(new URL('../src/share.js', import.meta.url), 'utf8');
  assert.match(share, /return markOwnClub\(holdSerif\(html, env\), env\);\n\}/);
});

test('when the shell’s reads fail, a club’s own address still gets the full face (Forge, #439)', async () => {
  const { default: worker } = await import('../src/worker.js');
  const shell = read('index.html');
  const ASSETS = { fetch: async () => new Response(shell, { headers: { 'content-type': 'text/html' } }) };
  // No database, so shareFor throws and the Worker falls back to the plain shell.
  const DB = {
    prepare() {
      throw new Error('D1 is down');
    },
  };
  const env = { CLUB_SITES: { 'cltbb.com': { club: 'gkqfrNGynQ' } }, SITE_URL: 'https://stoareads.app', ASSETS, DB };
  const errors = console.error;
  console.error = () => {};
  try {
    const own = await worker.fetch(new Request('https://cltbb.com/'), env, { waitUntil() {} });
    assert.equal(own.status, 200);
    assert.equal(own.headers.get('cache-control'), 'private, no-cache');
    assert.equal(own.headers.get('etag'), null);
    const html = await own.text();
    assert.match(html, /<link rel="preload" href="\/fonts\/literata\.woff2" as="font"/);
    assert.ok(html.includes(FULL_SERIF_LINK));
    assert.doesNotMatch(html, /literata-text\.woff2/);
    const stoa = await worker.fetch(new Request('https://stoareads.app/'), env, { waitUntil() {} });
    assert.match(await stoa.text(), /literata-text\.woff2/);
  } finally {
    console.error = errors;
  }
});
