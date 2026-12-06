// The build-time fetch of the app's private files from argmax-books stoa/app/ (scripts/fetch-private.js, ADR-0006
// step 3). No network: only the lock checks, the plan and the copy step are tested.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { readLock, plan, place, tarballUrl } from '../scripts/fetch-private.js';

const lock = JSON.parse(readFileSync(new URL('../private.lock.json', import.meta.url), 'utf8'));
const sha = 'a'.repeat(40);

test('the lock pins a full argmax-books commit, and the private files are no longer tracked here (ADR-0006 step 3)', () => {
  readLock(lock);
  assert.equal(lock.repo, 'stoa-reads/argmax-books');
  assert.match(lock.commit, /^[0-9a-f]{40}$/);
  const tracked = execFileSync('git', ['ls-files', '--', ...Object.values(lock.map)], {
    cwd: new URL('..', import.meta.url),
    encoding: 'utf8',
  }).trim();
  assert.equal(tracked, '', 'private inputs are tracked in this repo again');
  const root = new URL('..', import.meta.url);
  for (const to of Object.values(lock.map)) {
    const probe = /\.[a-z]+$/.test(to) ? to : `${to}/probe.json`;
    assert.doesNotThrow(
      () => execFileSync('git', ['check-ignore', '-q', '--no-index', probe], { cwd: root }),
      `${to} is not git-ignored`,
    );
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
  assert.throws(() => readLock({ ...lock, map: { 'stoa/app/src': '../x' } }), /bad path/);
  assert.throws(() => readLock({ ...lock, map: { '/etc': 'data/x' } }), /bad path/);
});

test('a pinned commit needs the key unless that commit is already here, and never mixes with tracked inputs', () => {
  const pinned = { ...lock, commit: sha };
  assert.throws(() => plan({ lock: pinned, hasToken: false }), /ARGMAX_READ_TOKEN is not set/);
  assert.equal(plan({ lock: pinned, hasToken: true }).action, 'fetch');
  assert.equal(plan({ lock: pinned, hasToken: false, stamp: { commit: sha } }).action, 'keep');
  assert.equal(plan({ lock: pinned, hasToken: true, stamp: { commit: 'b'.repeat(40) } }).action, 'fetch');
  assert.throws(() => plan({ lock: pinned, hasToken: true, tracked: ['src/rec/index.js'] }), /still tracked/);
});

test('the token never goes in a URL or a message', () => {
  assert.equal(tarballUrl('stoa-reads/argmax-books', sha), `https://api.github.com/repos/stoa-reads/argmax-books/tarball/${sha}`);
  const src = readFileSync(new URL('../scripts/fetch-private.js', import.meta.url), 'utf8');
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

test('every mapped path comes from argmax stoa/app/ at the same path', () => {
  for (const [from, to] of Object.entries(lock.map)) assert.equal(from, `stoa/app/${to}`);
});

test('the Worker build fetches first: wrangler runs fetch-private before deploy, preview and dev', () => {
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /^\[build\]\ncommand = "node scripts\/fetch-private\.js"$/m);
  const ci = readFileSync(new URL('../../.github/workflows/app.yml', import.meta.url), 'utf8');
  assert.ok(ci.indexOf('node scripts/fetch-private.js') < ci.indexOf('npm run check'), 'CI fetches before lint and tests');
});
