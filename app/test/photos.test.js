import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { securityHeaders } from '../src/security-headers.js';

const ui = readFileSync(new URL('../public/ui.js', import.meta.url), 'utf8');

// UX-041: photos and logos are read as data: URLs, which the CSP allows; blob: URLs were blocked.
test('photos are read as data: URLs, which the Content-Security-Policy allows', () => {
  const resize = ui.slice(ui.indexOf('export function resizePhoto('));
  assert.match(resize, /readAsDataURL\(file\)/);
  assert.doesNotMatch(resize.slice(0, resize.indexOf('\n}\n')), /createObjectURL/);
  const csp = Object.entries(securityHeaders()).find(([k]) => /content-security-policy/i.test(k))?.[1] || '';
  assert.match(csp, /img-src 'self' data:/);
});

test('a photo avatar is drawn at the size asked for, like the initials one', () => {
  const avatar = ui.slice(ui.indexOf('export function avatar('), ui.indexOf('export function avatar(') + 600);
  assert.match(avatar, /h\('img'[^)]*style: `--size:\$\{size\}px`/);
});

test('an unreadable photo or logo gets a neutral message', () => {
  assert.match(ui, /That image couldn’t be read\. Try a JPG or PNG\./);
  assert.doesNotMatch(ui, /That photo couldn’t be read/);
});

// UX-046: the club logo uses the same button pattern as the profile photo, with a real label.
test('the club logo is picked with a labelled button, not the raw file input', () => {
  const brand = readFileSync(new URL('../public/brand.js', import.meta.url), 'utf8');
  assert.match(brand, /type: 'file', accept: 'image\/png,image\/jpeg,image\/webp', class: 'sr-only'/);
  assert.match(brand, /h\('label', \{ class: 'button secondary photo-pick logo-pick' \}, logoInput, logoPickText\)/);
  assert.match(brand, /'Upload a logo'/);
  assert.match(brand, /'Change logo'/);
  assert.doesNotMatch(brand, /h\('label', \{\}, 'Your own logo'\)/);
});
