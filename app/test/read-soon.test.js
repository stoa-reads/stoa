// Goal 6: a page's reads that need only an id start alongside the read that comes first (readSoon in ui.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { api, readSoon, SOON_MS } from '../public/ui.js';

const calls = [];
const withFetch = async (fn) => {
  const was = globalThis.fetch;
  calls.length = 0;
  let n = 0;
  globalThis.fetch = async (path, opts = {}) => {
    calls.push([opts.method || 'GET', path]);
    return new Response(JSON.stringify({ n: ++n, path }), { status: 200 });
  };
  try {
    return await fn();
  } finally {
    globalThis.fetch = was;
  }
};

test('a read started early is taken once by the next GET of the same path, with no second fetch', () =>
  withFetch(async () => {
    readSoon('/api/books');
    readSoon('/api/books'); // asked twice: still one read
    assert.deepEqual(await api('GET', '/api/books'), { n: 1, path: '/api/books' });
    assert.deepEqual(calls, [['GET', '/api/books']]);
    // Taken once: the next read is a fresh one.
    assert.equal((await api('GET', '/api/books')).n, 2);
    assert.equal(calls.length, 2);
  }));

test('any change drops the reads started early, so a later read never gets an answer from before it', () =>
  withFetch(async () => {
    readSoon('/api/notes?on=x');
    await api('POST', '/api/notes', { on: 'x', body: 'hi' });
    assert.equal((await api('GET', '/api/notes?on=x')).n, 3);
    assert.deepEqual(
      calls.map(([m]) => m),
      ['GET', 'POST', 'GET'],
    );
  }));

test('a read started early and never taken is dropped after a few seconds', (t) =>
  withFetch(async () => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    readSoon('/api/club/round?gathering=g1');
    t.mock.timers.tick(SOON_MS + 1);
    t.mock.timers.reset();
    await api('GET', '/api/club/round?gathering=g1');
    assert.equal(calls.length, 2);
  }));

test('a failed early read rejects the call that takes it, and is never an unhandled rejection', async () => {
  const was = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Nope' }), { status: 500 });
  try {
    readSoon('/api/posts?on=y');
    await new Promise((r) => setTimeout(r, 5));
    await assert.rejects(api('GET', '/api/posts?on=y'), /Nope/);
  } finally {
    globalThis.fetch = was;
  }
});

test('the gathering page starts its talk, notes, shelf and round reads before it waits on the gathering', () => {
  const src = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export async function gatheringPage('));
  const first = fn.indexOf('await api(');
  const on = 'encodeURIComponent(`gathering:${id}`)';
  assert.ok(fn.indexOf(on) < first);
  for (const path of [
    '`/api/posts?on=${on}`',
    '`/api/notes?on=${on}`',
    "'/api/books'",
    '`/api/club/round?gathering=${encodeURIComponent(id)}`',
  ])
    assert.ok(fn.indexOf(`readSoon(${path})`) > 0 && fn.indexOf(`readSoon(${path})`) < first, path);
  // The sections ask for exactly those paths, so each takes its answer.
  const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  assert.match(pub('talk.js'), /api\('GET', `\/api\/posts\?on=\$\{encodeURIComponent\(on\)\}`\)/);
  assert.match(pub('wall.js'), /api\('GET', `\/api\/notes\?on=\$\{encodeURIComponent\(on\)\}`\)/);
  assert.match(pub('pitches.js'), /api\('GET', '\/api\/books'\)/);
  assert.match(pub('rounds.js'), /\?gathering=\$\{encodeURIComponent\(gatheringId\)\}/);
});

test('the one change that goes out without api() (a keepalive delete as the page closes) clears them too', async () => {
  const { clearSoon } = await import('../public/ui.js');
  await withFetch(async () => {
    readSoon('/api/me/books');
    clearSoon();
    await api('GET', '/api/me/books');
    assert.equal(calls.length, 2);
  });
  const reading = readFileSync(new URL('../public/reading.js', import.meta.url), 'utf8');
  assert.match(reading, /const leaveDelete = \(id\) => \{\n\s*clearSoon\(\);/);
  // Every other fetch() in public/ is a read of a static file, never a change.
  const { readdirSync } = await import('node:fs');
  const dir = new URL('../public/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.js') && !['early.js', 'sw.js', 'ui.js'].includes(f))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const m of src.matchAll(/fetch\(([^)]*\)?[^)]*)\)/g))
      if (/method:/.test(m[0])) assert.ok(f === 'reading.js' && /keepalive/.test(m[0]), `${f}: ${m[0]}`);
  }
});
