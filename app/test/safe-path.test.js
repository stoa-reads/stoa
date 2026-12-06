// W3-8: the only places Stoa sends someone after sign-in are paths on this site, checked after
// decoding, on the server (emailed ?to=) and in the app (?to= and the kept page).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safePath } from '../public/safe-path.js';
import { appSource } from './app-source.js';

test('normal deep links still work', () => {
  for (const ok of [
    '/members',
    '/shelf?tab=read',
    '/gatherings/abc123',
    '/me/books?saved=x',
    '/discover?q=stoic%20books',
    '/@ada',
    '/explore/AbC123',
  ])
    assert.equal(safePath(ok), ok, ok);
});

test('anything that is or decodes to another site, a backslash or a scheme is refused', () => {
  for (const bad of [
    '//x',
    '/%2F%2Fx',
    '/%2f%2fx',
    '/%252F%252Fx', // double-encoded
    '/%25252F%25252Fx', // and again
    '/\\x',
    '/%5Cx',
    '/%5cx',
    '%2F%2Fx',
    'javascript:alert(1)',
    '/javascript:alert(1)',
    '/javascript%3Aalert(1)',
    'https://evil.example',
    '/https:%2F%2Fevil.example',
    '/a//b',
    '/a/%2F/b',
    '/%0Aevil',
    '/%00',
    '/%E0%A4%A', // a broken escape
    'members', // relative
    '',
    '/' + 'a'.repeat(200),
    null,
    42,
  ])
    assert.equal(safePath(bad), null, String(bad));
});

test('the server and the app both use it', async () => {
  const { readFile } = await import('node:fs/promises');
  const club = await readFile(new URL('../src/club.js', import.meta.url), 'utf8');
  assert.match(club, /const to = safePath\(body\.to\);/);
  const app = appSource();
  assert.equal((app.match(/safePath\(/g) || []).length, 9); // + the one-site door's ?to= (doorTo) and toDoor's
  const oauth = await readFile(new URL('../src/oauth.js', import.meta.url), 'utf8');
  assert.match(oauth, /safePath\(url\.searchParams\.get\('to'\)\)/);
  assert.doesNotMatch(app, /NEXT_PATH/);
});
