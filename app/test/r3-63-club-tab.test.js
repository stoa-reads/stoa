import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const mobile = readFileSync(new URL('../public/mobile.js', import.meta.url), 'utf8');

test('on a club’s own address the header tab says Club, as the phone’s tab bar does (R3-63)', () => {
  assert.match(app, /hasClub && config\.home\s*\? link\(to\.club, 'Club', isClubPage\(here, hosted\(\)\), 'nav-club'\)/);
  assert.match(mobile, /hosted \? 'Clubs' : 'Club'/);
});
