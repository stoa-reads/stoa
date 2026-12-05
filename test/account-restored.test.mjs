// Account deletion (SPEC-DELETE-ACCOUNT): a sign-in during the grace period lands on .com; site.js shows one calm
// status line from /api/me's restored, then tells the app it was shown (DELETE /api/me/restored).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('restored: one role=status line under the header, then DELETE /api/me/restored; nothing otherwise', () => {
  const js = read('site/site.js');
  assert.ok(js.includes("export const RESTORED_LINE = 'Your account is back. Nothing was erased.';"));
  assert.match(js, /if \(me\?\.restored !== true \|\| document\.querySelector\('\.hd-back'\)\) return;/);
  assert.match(js, /line\.setAttribute\('role', 'status'\);/);
  assert.match(js, /textContent: RESTORED_LINE/);
  assert.match(js, /fetch\('\/api\/me\/restored', \{ method: 'DELETE', credentials: 'same-origin', keepalive: true \}\)/);
  // Shown before the app is told, so a failed DELETE only means the line shows once more next time.
  assert.ok(js.indexOf("line.setAttribute('role', 'status')") < js.indexOf("fetch('/api/me/restored'"));
  for (const css of ['site/css/reading-room.css', 'site/css/shell.css']) assert.match(read(css), /\.hd-back\{margin:0;padding:12px max\(var\(--gut\),calc\(\(100% - var\(--maxw\)\) \/ 2 \+ var\(--gut\)\)\);/, css);
});
