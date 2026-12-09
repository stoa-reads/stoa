import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('Settings starts the devices read before it waits on the club and the reader', () => {
  const page = app.slice(app.indexOf('async function settingsPage('), app.indexOf('async function settingsPage(') + 4000);
  const ahead = page.indexOf("api('GET', '/api/me/sessions')");
  const wait = page.indexOf('await Promise.all(');
  assert.ok(ahead > 0 && wait > 0 && ahead < wait, 'the sessions read starts first');
  assert.match(page, /devices\.catch\(\(\) => \{\}\)/, 'an early failure is never an unhandled rejection');
  assert.match(page, /loadDevices\(devices\)/, 'the list draws from that read');
});

test('loadDevices reads afresh when it is not handed a read (after Sign out other devices)', () => {
  assert.match(app, /async function loadDevices\(ahead = null\)/);
  assert.match(app, /await \(ahead \|\| api\('GET', '\/api\/me\/sessions'\)\)/);
  // The password form calls it from settings-layout.js (off the first load since Dec 9), handed in by accountSection.
  const layout = readFileSync(new URL('../public/settings-layout.js', import.meta.url), 'utf8');
  assert.match(layout, /else loadDevices\(\);/);
  assert.match(app, /sl\.passwordCard\(m, \{ route, loadDevices, newPasswordField \}\)/);
});
