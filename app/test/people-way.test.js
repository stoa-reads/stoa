// Site #666: People is in .com's Discover menu, search sheet Ways in and phone menu. The app's menus match (Forge, Nov 22):
// the one header drawn on stoareads.com lists it, and in the app shell /people opens on stoareads.com.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withOneHeader } from '../src/one-header.js';
import { peopleWayOn, discoverMenu } from '../public/discover/discover-parts.mjs';

test('the one header on stoareads.com reaches People through Browse on a phone and lists it in the Discover menu', () => {
  assert.equal(peopleWayOn(), true);
  const shell = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const html = withOneHeader(shell, '/');
  // Site #747: on a phone People is one route, Browse's People tab, so the phone menu links Browse, not /people.
  assert.match(html, /<a class="pm-a" href="\/browse">Browse<\/a>/);
  assert.doesNotMatch(html, /<a class="pm-a" href="\/people">/);
  assert.match(discoverMenu(), /href="\/people"/);
});

test('the app shell switches People on, and /people opens on stoareads.com', () => {
  const shellJs = readFileSync(new URL('../public/discover-shell.js', import.meta.url), 'utf8');
  assert.match(shellJs, /\nsetPeopleWay\(true\);\n/);
  assert.match(shellJs, /return `\$\{site\.replace\(\/\\\/\$\/, ''\)\}\$\{u\.pathname\}\$\{u\.search\}\$\{u\.hash\}`;/);
});
