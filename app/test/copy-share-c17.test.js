// Audit C17 (Juno, Nov 23): wherever a link is handed over on a phone, Copy comes first and Share after it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('the invite box and the add-by-email links both show Copy then Share, from one helper', () => {
  assert.match(app, /function shareLink\(url, title, text\) \{\n {2}if \(!navigator\.share\) return null;/);
  assert.match(app, /const shareButton = shareLink\(link, `Join \$\{club\.name\}`, `Join \$\{club\.name\} on StoaReads`\);/);
  assert.match(app, /h\('code', \{ id: 'invite-link', title: link \}, shown\), copyButton, shareButton\)/);
  assert.match(app, /h\('code', \{ title: url \}, url\.replace\(\/\^https\?:\\\/\\\/\/, ''\)\), copyButton, shareButton\)/);
  assert.ok(!/on Stoa`, url/.test(app), 'shared text says StoaReads');
});

test('a personal sign-in link gets Copy only, never Share, and says it is for them alone (Forge on #707)', () => {
  assert.match(app, /const shareButton = personal \? null : shareLink\(url, club\.name, `\$\{club\.name\} on StoaReads`\);/);
  assert.match(app, /added\.url \? linkLine\(added\.url, 'Copy link', true\) : null,/);
  assert.match(app, /'This link signs them in\. Send it only to them\.'/);
  // The club's invite link still shares.
  assert.match(app, /added\.emailed \? null : linkLine\(added\.inviteUrl, 'Copy link'\),/);
});
