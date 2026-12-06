// W2-5: npm run check:site-data reports drift between the app's and the site's book data, and
// never changes a file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstDifference } from '../scripts/site-data.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const script = join(root, 'scripts/site-data.js');

function run(siteDir) {
  const env = { ...process.env, SITE_DATA_DIR: siteDir };
  delete env.GITHUB_TOKEN;
  return spawnSync(process.execPath, [script], { env, encoding: 'utf8' });
}

function siteCopy() {
  const dir = mkdtempSync(join(tmpdir(), 'stoa-site-data-'));
  for (const name of ['BOOKS.md', 'QUESTIONS.md']) copyFileSync(join(root, 'data', name), join(dir, name));
  return dir;
}

test('the same files pass', () => {
  const res = run(siteCopy());
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /ok {4}data\/BOOKS\.md/);
  assert.match(res.stdout, /ok {4}data\/QUESTIONS\.md/);
  assert.match(res.stdout, /books-data\.js is built/);
});

test('a changed question fails, names the line, and changes nothing', () => {
  const dir = siteCopy();
  const before = readFileSync(join(root, 'data/QUESTIONS.md'), 'utf8');
  writeFileSync(join(dir, 'QUESTIONS.md'), before.replace(/\?/, '?!'));
  const res = run(dir);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /DRIFT data\/QUESTIONS\.md differs .* first at line \d+/);
  assert.match(res.stderr, /Nothing was changed/);
  assert.equal(readFileSync(join(root, 'data/QUESTIONS.md'), 'utf8'), before);
});

test('no site files to compare with is an error, not a pass', () => {
  const res = run(join(tmpdir(), 'no-such-stoa-site-data'));
  assert.equal(res.status, 2);
  assert.match(res.stderr, /could not read the site's data/);
});

test('firstDifference finds the first differing line, including a missing end', () => {
  assert.equal(firstDifference('a\nb', 'a\nb'), null);
  assert.deepEqual(firstDifference('a\nb', 'a\nc'), { line: 2, app: 'b', site: 'c' });
  assert.deepEqual(firstDifference('a', 'a\nb'), { line: 2, app: '(end of file)', site: 'b' });
});
