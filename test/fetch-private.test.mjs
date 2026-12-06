// The deploy-time fetch of Stoa's private inputs from argmax-books (scripts/fetch-private.mjs, ADR-0006). No network:
// only the lock checks, the plan and the copy step are tested.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { readLock, plan, place, tarballUrl } from '../scripts/fetch-private.mjs';

const lock = JSON.parse(readFileSync(new URL('../private.lock.json', import.meta.url), 'utf8'));
const sha = 'a'.repeat(40);

test('the lock pins a full argmax-books commit, and the inputs are no longer tracked here (ADR-0006 cutover)', () => {
  readLock(lock);
  assert.equal(lock.repo, 'stoa-reads/argmax-books');
  assert.match(lock.commit, /^[0-9a-f]{40}$/);
  const tracked = execFileSync('git', ['ls-files', '--', ...Object.values(lock.map)], { cwd: new URL('..', import.meta.url), encoding: 'utf8' }).trim();
  assert.equal(tracked, '', 'private inputs are tracked in this repo again');
  const root = new URL('..', import.meta.url);
  for (const to of Object.values(lock.map)) {
    const probe = to.endsWith('.json') ? to : `${to}/probe.json`;
    assert.doesNotThrow(() => execFileSync('git', ['check-ignore', '-q', '--no-index', probe], { cwd: root }), `${to} is not git-ignored`);
  }
});

test('a local argmax checkout stands in for the key, and is never mistaken for the pinned fetch', () => {
  const pinned = { ...lock, commit: sha };
  assert.equal(plan({ lock: pinned, hasToken: false, local: true }).action, 'local');
  assert.equal(plan({ lock: pinned, hasToken: true, stamp: { commit: sha, local: true } }).action, 'fetch');
});

test('the lock refuses short shas, other repos shapes and paths that leave the tree', () => {
  assert.throws(() => readLock({ ...lock, commit: 'abc123' }), /40-character/);
  assert.throws(() => readLock({ ...lock, repo: 'https://github.com/x/y' }), /owner\/name/);
  assert.throws(() => readLock({ ...lock, map: { 'stoa/data': '../x' } }), /bad path/);
  assert.throws(() => readLock({ ...lock, map: { '/etc': 'data/x' } }), /bad path/);
});

test('a pinned commit needs the key unless that commit is already here, and never mixes with tracked inputs', () => {
  const pinned = { ...lock, commit: sha };
  assert.throws(() => plan({ lock: pinned, hasToken: false, env: { CI: 'true' } }), /ARGMAX_READ_TOKEN is not set/);
  assert.equal(plan({ lock: pinned, hasToken: false, env: {} }).action, 'open'); // a laptop with no key: the sample
  assert.equal(plan({ lock: pinned, hasToken: true }).action, 'fetch');
  assert.equal(plan({ lock: pinned, hasToken: false, stamp: { commit: sha } }).action, 'keep');
  assert.equal(plan({ lock: pinned, hasToken: true, stamp: { commit: 'b'.repeat(40) } }).action, 'fetch');
  assert.throws(() => plan({ lock: pinned, hasToken: true, tracked: ['data/catalog/works.jsonl'] }), /still tracked/);
});

test('the token never goes in a URL or a message', () => {
  assert.equal(tarballUrl('stoa-reads/argmax-books', sha), `https://api.github.com/repos/stoa-reads/argmax-books/tarball/${sha}`);
  const src = readFileSync(new URL('../scripts/fetch-private.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /console\.\w+\([^)]*token/i);
  assert.doesNotMatch(src, /writeFileSync\([^)]*token/);
});

test('place copies each mapped path out of the tree and replaces what was there', () => {
  const tree = mkdtempSync(join(tmpdir(), 'tree-'));
  const root = mkdtempSync(join(tmpdir(), 'root-'));
  mkdirSync(join(tree, 'stoa/data/rank'), { recursive: true });
  writeFileSync(join(tree, 'stoa/data/rank/ranking.json'), '{"new":1}');
  mkdirSync(join(root, 'data/rank'), { recursive: true });
  writeFileSync(join(root, 'data/rank/old.json'), 'old');
  place(tree, { 'stoa/data/rank': 'data/rank' }, root);
  assert.equal(readFileSync(join(root, 'data/rank/ranking.json'), 'utf8'), '{"new":1}');
  assert.equal(existsSync(join(root, 'data/rank/old.json')), false);
  assert.throws(() => place(tree, { 'stoa/missing': 'data/x' }, root), /not in the pinned commit/);
  symlinkSync('/etc/hostname', join(tree, 'stoa/data/rank/link.json'));
  assert.throws(() => place(tree, { 'stoa/data/rank': 'data/rank' }, root), /symlink/);
  rmSync(tree, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});

test('while the engine maps onto site/rec, rec/ is never served (site/.assetsignore)', () => {
  const ignore = readFileSync(new URL('../site/.assetsignore', import.meta.url), 'utf8').split('\n').map((l) => l.trim());
  if (Object.values(lock.map).includes('site/rec')) assert.ok(ignore.some((l) => /^\/?rec\/?(\*\*)?$/.test(l)), 'site/.assetsignore must list rec/');
});

test('the site build fetches first', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.scripts.books, /^node scripts\/fetch-private\.mjs && /);
});

test('open mode: never in Workers Builds, only on request in other CI, the default on a laptop with no key', async () => {
  const { openMode, plan } = await import('../scripts/fetch-private.mjs');
  assert.equal(openMode({ hasToken: false, env: { WORKERS_CI: '1', CI: 'true' } }), '');
  assert.equal(openMode({ hasToken: false, env: { WORKERS_CI: '1', STOA_OPEN: '1' } }), '');
  assert.equal(openMode({ hasToken: false, env: { CI: 'true' } }), '');
  assert.equal(openMode({ hasToken: false, env: { WORKERS_CI_BUILD_UUID: 'x', STOA_OPEN: '1' } }), '');
  assert.match(openMode({ hasToken: false, env: { CI: 'true', STOA_OPEN: '1' } }), /STOA_OPEN/);
  assert.match(openMode({ hasToken: false, env: {} }), /no ARGMAX_READ_TOKEN/);
  assert.equal(openMode({ hasToken: true, env: {} }), '');
  const lock = { repo: 'stoa-reads/argmax-books', commit: 'a'.repeat(40), map: { 'stoa/data/rank': 'data/rank' } };
  assert.throws(() => plan({ lock, hasToken: false, env: { WORKERS_CI: '1', CI: 'true' } }), /ARGMAX_READ_TOKEN is not set/);
  assert.equal(plan({ lock, hasToken: false, env: {} }).action, 'open');
  assert.equal(plan({ lock, hasToken: false, stamp: { commit: lock.commit }, env: {} }).action, 'keep'); // real inputs stay
  assert.equal(plan({ lock, hasToken: true, stamp: { commit: lock.commit }, env: { STOA_OPEN: '1' } }).action, 'open');
  // A real build after an open one fetches again rather than keeping the sample.
  assert.equal(plan({ lock, hasToken: true, stamp: { commit: null, open: true }, env: {} }).action, 'fetch');
});

test('open mode places only what open/ holds and clears the other private destinations', async () => {
  const { placeOpen } = await import('../scripts/fetch-private.mjs');
  const { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = mkdtempSync(join(tmpdir(), 'open-'));
  mkdirSync(join(root, 'open/data/rank'), { recursive: true });
  writeFileSync(join(root, 'open/data/rank/ranking.json'), '{}');
  mkdirSync(join(root, 'data/evidence'), { recursive: true });
  writeFileSync(join(root, 'data/evidence/old.jsonl'), 'real');
  placeOpen(join(root, 'open'), { a: 'data/rank', b: 'data/evidence' }, root);
  assert.equal(readFileSync(join(root, 'data/rank/ranking.json'), 'utf8'), '{}');
  assert.equal(existsSync(join(root, 'data/evidence')), false);
});

test('the deploy runs the open-mode tripwire first (Forge, stoa #2)', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.scripts.deploy, /^node scripts\/assert-not-open\.mjs && wrangler deploy$/);
});
