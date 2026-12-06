import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appSource } from './app-source.js';

const app = appSource();
const explore = readFileSync(new URL('../public/explore.js', import.meta.url), 'utf8');

test('qa-j2 F8: signing up to read a book carries the welcome through to "Name your club"', () => {
  assert.match(app, /\? `\/read\/\$\{read\}\?welcome`/);
  assert.match(app, /navigate\(`\/clubs\/new\?pick=\$\{id\}\$\{fresh \? '&welcome' : ''\}`\)/);
});

test('S-A16: a refused Join puts focus back on the Join button', () => {
  assert.match(explore, /status\.classList\.add\('error'\);\s*\/\/[^\n]*\n\s*button\.focus\(\);/);
});
