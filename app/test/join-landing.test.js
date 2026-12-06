// Dead-ends walk, .com (Nov 14): joining a club on stoareads.com landed on "Page not found" at /me?welcome, because
// stoareads.com serves no /me. A join there lands on /clubs?joined, which opens the club just joined and says so once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('the shell sends a join to /clubs?joined on stoareads.com and to /me?welcome elsewhere', () => {
  const app = read('public/app.js');
  assert.match(app, /const JOINED = BASE \? '\/clubs\?joined' : '\/me\?welcome';/);
  assert.match(app, /const joined = \(\) => \(BASE \? \(leave\(\), location\.assign\(JOINED\)\) : navigate\(JOINED\)\);/);
  assert.doesNotMatch(app, /navigate\('\/me\?welcome'\)/, 'no join navigates to /me?welcome directly');
  // /clubs opens your club as /club, keeping ?joined for the club home's one line.
  assert.match(app, /history\.replaceState\(null, '', `\/club\$\{location\.search\}`\);/);
  assert.match(app, /if \(!new URLSearchParams\(location\.search\)\.has\('joined'\)\) return null;/);
  assert.match(read('public/explore.js'), /location\.assign\(BASE \? '\/clubs\?joined' : '\/me\?welcome'\);/);
});

test('a Google or GitHub join through stoareads.com lands on /clubs?joined', () => {
  const oauth = read('src/oauth.js');
  assert.match(oauth, /^import \{ isOneSite \} from '\.\/one-site\.js';$/m);
  assert.match(oauth, /const joinedPath = isOneSite\(request\) \? '\/clubs\?joined' : '\/me\?welcome';/);
  assert.doesNotMatch(oauth, /signIn\([^)]*'\/me\?welcome'\)/);
  assert.equal((oauth.match(/signIn\([^)]*, joinedPath\)/g) || []).length, 3);
});
