// Fetches the app's private files from argmax-books at build time (ADR-0006 step 3, argmax-books stoa/app/): the
// engine (src/rec), prompts and model-call modules, personal ranking, X/YouTube tools, eval bundles and catalog data.
// They live only in that private repo, pinned here by commit in private.lock.json, and are never committed to this
// one. wrangler.toml's [build] command runs this before every deploy, preview upload and `wrangler dev`.
// Same script as stoareads-website scripts/fetch-private.mjs; keep the two in step.
//
//   node scripts/fetch-private.js            fetch what the lock pins (no-op while the lock pins no commit)
//   node scripts/fetch-private.js --check    say what would happen, change nothing
//   ARGMAX_LOCAL=<argmax-books checkout> node scripts/fetch-private.js
//                                             lanes: copy from a local checkout instead (no key; at whatever commit
//                                             that checkout is, stamped as local so a real build fetches again)
//
// The key is ARGMAX_READ_TOKEN: a fine-grained, read-only GitHub token on argmax-books only, set by the repo owner
// as a Workers Builds build secret and an Actions secret. This script never prints it, never writes it to disk and never puts it in a URL.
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
  if (lock.commit !== null && !SHA.test(lock.commit || ''))
    throw new Error('private.lock.json: commit must be a full 40-character sha, or null');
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
export function plan({ lock, hasToken, stamp = null, tracked = [], local = false }) {
  const { commit, map } = readLock(lock);
  if (commit === null) return { action: 'none', why: 'the lock pins no commit; inputs are still tracked in this repo' };
  const clash = Object.values(map).filter((to) => tracked.some((t) => t === to || t.startsWith(`${to}/`)));
  if (clash.length) throw new Error(`fetch-private: ${clash.join(', ')} still tracked by git; untrack before pinning a commit`);
  if (local) return { action: 'local', why: 'copying inputs from a local argmax-books checkout (ARGMAX_LOCAL)' };
  if (stamp?.commit === commit && !stamp.local) return { action: 'keep', why: `inputs already at ${commit.slice(0, 12)}` };
  if (!hasToken)
    throw new Error(
      'fetch-private: ARGMAX_READ_TOKEN is not set, and the private inputs are not here. Builds need the read-only key set in Workers Builds and Actions. To work without argmax, see docs/PRIVATE-FILES.md.',
    );
  return { action: 'fetch', why: `fetching inputs at ${commit.slice(0, 12)}` };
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
  const res = await fetch(tarballUrl(repo, commit), {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'stoa-build' },
  });
  if (!res.ok)
    throw new Error(`fetch-private: GitHub answered ${res.status} for the pinned commit (check the key's access and expiry)`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

const trackedPaths = (root, paths) => {
  try {
    return execFileSync('git', ['ls-files', '--', ...paths], { cwd: root, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
  } catch {
    return [];
  }
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const lock = JSON.parse(readFileSync(join(ROOT, 'private.lock.json'), 'utf8'));
  const stampFile = join(ROOT, STAMP);
  const stamp = existsSync(stampFile) ? JSON.parse(readFileSync(stampFile, 'utf8')) : null;
  const token = process.env.ARGMAX_READ_TOKEN || '';
  const tracked = lock.commit ? trackedPaths(ROOT, Object.values(lock.map || {})) : [];
  const local = process.env.ARGMAX_LOCAL ? resolve(process.env.ARGMAX_LOCAL) : '';
  const step = plan({ lock, hasToken: Boolean(token), stamp, tracked, local: Boolean(local) });
  console.log(`fetch-private: ${step.why}`);
  if (step.action === 'local' && !process.argv.includes('--check')) {
    const at = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: local, encoding: 'utf8' }).trim();
    place(local, lock.map, ROOT);
    writeFileSync(stampFile, JSON.stringify({ repo: lock.repo, commit: at, local: true }) + '\n');
    console.log(
      `fetch-private: placed ${Object.keys(lock.map).length} paths from local ${at.slice(0, 12)}${at === lock.commit ? '' : ` (the lock pins ${String(lock.commit).slice(0, 12)})`}`,
    );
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
