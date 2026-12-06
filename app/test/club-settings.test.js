import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const mobile = readFileSync(new URL('../public/mobile.js', import.meta.url), 'utf8');
const brand = readFileSync(new URL('../public/brand.js', import.meta.url), 'utf8');

// UX-044: the club's settings get their own page; /settings stays personal.
test('club settings live on /club/settings, for organizers only', () => {
  assert.match(app, /if \(path === '\/club\/settings'\) return await clubSettingsPage\(me\);/);
  const page = app.slice(app.indexOf('async function clubSettingsPage('));
  assert.match(page.slice(0, page.indexOf('\n}\n')), /role !== 'organizer'\) return navigate\('\/settings'\)/);
  assert.match(
    page,
    /clubSection\(\),\s*nextBookSection\(\),\s*(?:\/\/[^\n]*\n\s*)?hosted\(\) \? null : clubLookSection\(navigate\)/,
  );
  const mine = app.slice(app.indexOf('async function settingsPage('), app.indexOf('async function clubSettingsPage('));
  assert.doesNotMatch(mine, /clubSection\(|clubLookSection\(/, '/settings no longer holds the club');
  assert.doesNotMatch(
    mine,
    /href: '\/club\/settings'/,
    'the club’s settings are reached from the club (About), not your account',
  );
  assert.match(app.slice(app.indexOf('async function membersPage(')), /href: '\/club\/settings'/);
});

test('organizers reach club settings from the club’s own sheet, and links point there', () => {
  assert.match(mobile, /me\?\.role === 'organizer' \? item\('\/club\/settings', 'Club settings'\)/);
  assert.doesNotMatch(app, /item\('\/club\/settings'/, 'not in the Me menu');
  assert.doesNotMatch(app, /'\/settings#the-club'/);
  assert.match(brand, /navigate\('\/club\/settings#club-look'\)/);
});
