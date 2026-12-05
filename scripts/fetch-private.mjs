// Fetches Stoa's private build inputs from argmax-books at deploy time (ADR-0006, argmax-books): the catalog, the
// ranking export, evidence and the engine the build runs. They live only in that private repo, pinned here by
// commit in private.lock.json, and are never committed to this one.
//
//   node scripts/fetch-private.mjs            fetch what the lock pins (no-op while the lock pins no commit)
//   node scripts/fetch-private.mjs --check    say what would happen, change nothing
//   ARGMAX_LOCAL=<argmax-books checkout> node scripts/fetch-private.mjs
//                                             lanes: copy from a local checkout instead (no key; at whatever commit
//                                             that checkout is, stamped as local so a real build fetches again)
//   STOA_OPEN=1 node scripts/fetch-private.mjs
//                                             open mode: use the public stand-ins in open/ (a 60-book sample and
//                                             stub scripts). Also what a build with no key does outside CI, so a
//                                             fresh clone builds. Never in Workers Builds: production needs the key.
//
// The key is ARGMAX_READ_TOKEN: a fine-grained, read-only GitHub token on argmax-books only, which the owner sets as a
// Workers Builds secret himself. This script never prints it, never writes it to disk and never puts it in a URL.
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, cpSync, mkdirSync, lstatSync, readdirSync } from 'node:fs';
import { join, dirname, resolve, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const STAMP = '.private-inputs.json';
const SHA = /^[0-9a-f]{40}$/;
const REPO = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

/** Throws unless the lock is well formed: a repo, a full commit sha or null, and relative paths that stay inside. */
export function readLock(lock) {
  if (!lock || !REPO.test(lock.repo || '')) throw new Error('private.lock.json: repo must be owner/name');
  if (lock.commit !== null && !SHA.test(lock.commit || '')) throw new Error('private.lock.json: commit must be a full 40-character sha, or null');
  const map = lock.map || {};
  for (const [from, to] of Object.entries(map))
    for (const p of [from, to])
      if (!p || isAbsolute(p) || p.split('/').includes('..') || p === '.') throw new Error(`private.lock.json: bad path "${p}"`);
  return { repo: lock.repo, commit: lock.commit, map };
}

/**
 * What to do, from the lock, whether a token is set, the stamp of the last fetch and which destinations git tracks.
 * Returns { action: 'none' | 'fetch' | 'keep', why } or throws when the build cannot go on.
 */
export function plan({ lock, hasToken, stamp = null, tracked = [], local = false, env = {} }) {
  const { commit, map } = readLock(lock);
  if (commit === null) return { action: 'none', why: 'the lock pins no commit; inputs are still tracked in this repo' };
  const clash = Object.values(map).filter((to) => tracked.some((t) => t === to || t.startsWith(`${to}/`)));
  if (clash.length) throw new Error(`fetch-private: ${clash.join(', ')} still tracked by git; untrack before pinning a commit`);
  if (local) return { action: 'local', why: 'copying inputs from a local argmax-books checkout (ARGMAX_LOCAL)' };
  const open = openMode({ hasToken, env });
  // Asked for (STOA_OPEN=1), open mode wins; otherwise real inputs already here at the pinned commit are kept.
  if (open && env.STOA_OPEN === '1') return { action: 'open', why: open };
  if (stamp?.commit === commit && !stamp.local && !stamp.open) return { action: 'keep', why: `inputs already at ${commit.slice(0, 12)}` };
  if (open) return { action: 'open', why: open };
  if (!hasToken) throw new Error('fetch-private: ARGMAX_READ_TOKEN is not set, and the private inputs are not here. Builds need the read-only key the owner sets in Workers Builds.');
  return { action: 'fetch', why: `fetching inputs at ${commit.slice(0, 12)}` };
}

/**
 * Whether to build from open/ (the public sample and stand-ins), and why; '' when not. Workers Builds never does:
 * a production build with no key must fail, not deploy the sample. In other CI only when asked (STOA_OPEN=1, set
 * for fork pull requests), so a lost secret fails our own CI instead of quietly testing the sample. On a laptop
 * with no key it is the default, so a fresh clone builds.
 */
export function openMode({ hasToken, env = {} }) {
  // Any Workers Builds variable (WORKERS_CI, WORKERS_CI_BUILD_UUID, ...) counts, and so does CI; the deploy itself is
  // guarded again by scripts/assert-not-open.mjs.
  if (Object.keys(env).some((k) => k === 'WORKERS_CI' || k.startsWith('WORKERS_CI_'))) return '';
  if (env.STOA_OPEN === '1') return 'open mode (STOA_OPEN=1): building from the public sample in open/';
  if (!hasToken && !env.CI) return 'open mode: no ARGMAX_READ_TOKEN, so building from the public sample in open/ (see CONTRIBUTING.md)';
  return '';
}

/** Open mode: clears every private destination, then copies what open/ holds for them (the rest stay absent). */
export function placeOpen(open, map, root) {
  for (const to of Object.values(map)) {
    const dest = join(root, to);
    if (relative(root, dest).startsWith('..')) throw new Error(`fetch-private: ${to} leaves the repo`);
    rmSync(dest, { recursive: true, force: true });
    const src = join(open, to);
    if (!existsSync(src)) continue;
    noLinks(src);
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(src, dest, { recursive: true });
  }
}

/** The GitHub API tarball URL for a commit. The token goes in a header, never in the URL. */
export const tarballUrl = (repo, commit) => `https://api.github.com/repos/${repo}/tarball/${commit}`;

/** Throws on any symlink at or under path (Forge): a stray link in argmax must not point the build outside the tree. */
export function noLinks(path) {
  const st = lstatSync(path);
  if (st.isSymbolicLink()) throw new Error(`fetch-private: ${path} is a symlink; the pinned inputs must hold none`);
  if (st.isDirectory()) for (const f of readdirSync(path)) noLinks(join(path, f));
}

/** Copies each mapped path out of an extracted tree (the tarball's single top folder) into root. */
export function place(tree, map, root) {
  for (const [from, to] of Object.entries(map)) {
    const src = join(tree, from);
    if (!existsSync(src)) throw new Error(`fetch-private: ${from} is not in the pinned commit`);
    noLinks(src);
    const dest = join(root, to);
    if (relative(root, dest).startsWith('..')) throw new Error(`fetch-private: ${to} leaves the repo`);
    rmSync(dest, { recursive: true, force: true });
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(src, dest, { recursive: true });
  }
}

async function download(repo, commit, token, file) {
  // fetch drops the Authorization header on the cross-origin redirect to codeload.github.com, whose URL carries its
  // own short-lived grant; neither URL is ever printed.
  const res = await fetch(tarballUrl(repo, commit), { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'stoa-build' } });
  if (!res.ok) throw new Error(`fetch-private: GitHub answered ${res.status} for the pinned commit (check the key's access and expiry)`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

const trackedPaths = (root, paths) => {
  try { return execFileSync('git', ['ls-files', '--', ...paths], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean); }
  catch { return []; }
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const lock = JSON.parse(readFileSync(join(ROOT, 'private.lock.json'), 'utf8'));
  const stampFile = join(ROOT, STAMP);
  const stamp = existsSync(stampFile) ? JSON.parse(readFileSync(stampFile, 'utf8')) : null;
  const token = process.env.ARGMAX_READ_TOKEN || '';
  const tracked = lock.commit ? trackedPaths(ROOT, Object.values(lock.map || {})) : [];
  const local = process.env.ARGMAX_LOCAL ? resolve(process.env.ARGMAX_LOCAL) : '';
  const step = plan({ lock, hasToken: Boolean(token), stamp, tracked, local: Boolean(local), env: process.env });
  console.log(`fetch-private: ${step.why}`);
  if (step.action === 'open' && !process.argv.includes('--check')) {
    placeOpen(join(ROOT, 'open'), lock.map, ROOT);
    writeFileSync(stampFile, JSON.stringify({ repo: lock.repo, commit: null, open: true }) + '\n');
  }
  if (step.action === 'local' && !process.argv.includes('--check')) {
    const at = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: local, encoding: 'utf8' }).trim();
    place(local, lock.map, ROOT);
    writeFileSync(stampFile, JSON.stringify({ repo: lock.repo, commit: at, local: true }) + '\n');
    console.log(`fetch-private: placed ${Object.keys(lock.map).length} paths from local ${at.slice(0, 12)}${at === lock.commit ? '' : ` (the lock pins ${String(lock.commit).slice(0, 12)})`}`);
  }
  if (step.action === 'fetch' && !process.argv.includes('--check')) {
    const tmp = mkdtempSync(join(tmpdir(), 'stoa-private-'));
    try {
      const file = join(tmp, 'inputs.tar.gz');
      await download(lock.repo, lock.commit, token, file);
      const out = join(tmp, 'tree');
      mkdirSync(out);
      execFileSync('tar', ['-xzf', file, '-C', out, '--strip-components=1', '--no-same-owner']);
      place(out, lock.map, ROOT);
      writeFileSync(stampFile, JSON.stringify({ repo: lock.repo, commit: lock.commit }) + '\n');
      console.log(`fetch-private: placed ${Object.keys(lock.map).length} paths`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
}
