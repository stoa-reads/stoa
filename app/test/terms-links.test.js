import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appSource } from './app-source.js';

// QA1-08: joining straight from an invite creates an account, so it shows the same terms and
// privacy agreement as the StoaReads sign-up, and Help links to the full policy.

const app = appSource();
const help = readFileSync(new URL('../public/help.js', import.meta.url), 'utf8');

test('the invite join form links the StoaReads terms and privacy policy on a hosted Stoa', () => {
  const join = app.slice(app.indexOf('async function joinPage('), app.indexOf('const SAME_JOIN_ON_CLUB_SITES'));
  assert.match(join, /'By joining you agree to the '/);
  assert.match(join, /href: onSite\('\/terms'\)/);
  assert.match(join, /href: onSite\('\/privacy'\)/);
});

test('Help links to the full privacy policy and terms on a hosted Stoa', () => {
  assert.match(help, /href: `\$\{config\.site\}\/privacy` \}, 'privacy policy'/);
  assert.match(help, /href: `\$\{config\.site\}\/terms` \}, 'terms'/);
});
