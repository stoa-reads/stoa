import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lobby = readFileSync(new URL('../public/lobby.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('Home: a club with a gathering set links straight to it, switching club first when needed', () => {
  assert.match(lobby, /const path = `\/gatherings\/\$\{c\.nextId\}`;/);
  assert.match(lobby, /c\.current\s*\?\s*h\('a', \{ class: 'home-club-next', href: path, 'data-link': true \}/);
  assert.match(lobby, /onclick: \(\) => open\(c, path\)/);
});

test('Home: For you is one tap away when it is on', () => {
  assert.match(lobby, /config\.forYou\s*\?\s*h\(\s*'p',\s*\{ class: 'home-foryou' \}/);
  assert.match(lobby, /href: '\/for-you'/);
});

test('Start a club leads the Your clubs sheet, not the club row (Juno, PR 7)', () => {
  const mobile = readFileSync(new URL('../public/mobile.js', import.meta.url), 'utf8');
  const sheet = mobile.slice(mobile.indexOf('export function openClubSheet'));
  assert.ok(sheet.indexOf("'/clubs/new'") < sheet.indexOf("'/club/settings'"));
  assert.doesNotMatch(app, /club-nav-start|club-nav-top/);
});
