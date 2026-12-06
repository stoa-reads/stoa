// SP08-02..04: a session that ends mid-use, "Which club?" with a link from the other club, and a
// used sign-in link opened again while signed in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { appSource } from './app-source.js';

const read = (f) => readFile(new URL(`../public/${f}`, import.meta.url), 'utf8');

async function callApi(path, { status, error, taken, method = 'POST' }) {
  const listeners = [];
  globalThis.window = {
    addEventListener: (type, fn) => listeners.push(fn),
    dispatchEvent(ev) {
      if (taken) ev.preventDefault();
      return !ev.defaultPrevented;
    },
  };
  globalThis.fetch = async () => ({ ok: status < 400, status, json: async () => ({ error }) });
  const { api } = await import('../public/ui.js');
  try {
    await api(method, path, {});
    return null;
  } catch (e) {
    return e;
  } finally {
    delete globalThis.window;
  }
}

test('SP08-02: an ended session on a signed-in page says so, other 401s keep their words', async () => {
  const ended = await callApi('/api/me/profile', { status: 401, error: 'Please sign in', taken: true });
  assert.equal(ended.code, 'signed-out');
  assert.match(ended.message, /signed out\. Sign in again/);
  // Nobody signed in (the app didn't take it): the server's words stand.
  const visitor = await callApi('/api/me/profile', { status: 401, error: 'Please sign in', taken: false });
  assert.equal(visitor.message, 'Please sign in');
  // A wrong password is a 401 too, and is never "signed out".
  const wrong = await callApi('/api/auth/password', { status: 401, error: 'That email and password don’t match', taken: true });
  assert.equal(wrong.message, 'That email and password don’t match');
  // Confirming an email signed out has its own 401 and its own page (#133): left alone.
  const confirm = await callApi('/api/email/confirm', {
    status: 401,
    error: 'Sign in to the account this email is for',
    taken: true,
  });
  assert.equal(confirm.message, 'Sign in to the account this email is for');
  // Checking who's signed in is how routing finds out, not an interruption.
  const me = await callApi('/api/me', { status: 401, error: 'Please sign in', taken: true, method: 'GET' });
  assert.equal(me.message, 'Please sign in');
  // Saving the profile is PATCH /api/me, and that is an interruption.
  const profile = await callApi('/api/me', { status: 401, error: 'Please sign in', taken: true, method: 'PATCH' });
  assert.equal(profile.code, 'signed-out');
});

test('SP08-02: the app shows one alert that signs in again and comes back to this page', async () => {
  const app = appSource();
  const handler = app.slice(app.indexOf("window.addEventListener('stoa:signedout'"), app.indexOf('function setHeader('));
  assert.match(handler, /if \(!currentMember\) return;\n\s+e\.preventDefault\(\);/);
  assert.match(handler, /role: 'alert'/);
  assert.match(handler, /pendingPath\.put\(here\), navigate\('\/'\)/);
  assert.match(handler, /again\.focus\(\);/);
  // The form says only that nothing was saved; the alert carries the why (Juno's nit 1).
  assert.match(
    await read('ui.js'),
    /if \(err\.code === 'signed-out'\) \{\n\s+[^\n]*\n\s+status\.textContent = saved\n\s+\? '[^']+'\n\s+: keepDraft\(el\)\n\s+\? '[^']+'\n\s+: 'Not saved\.';/,
  );
  assert.match(app, /function render\([^]*?document\.querySelector\('\.toast\.signed-out'\)\?\.remove\(\);/);
  assert.match(await read('styles.css'), /\.toast\.signed-out button \{\n\s+min-height: 2\.75rem;/);
});

test('SP08-03: a reopened page that is not in the chosen club goes to the porch with a note', async () => {
  const app = appSource();
  const router = app.slice(app.indexOf('async function routeTo('), app.indexOf('/** The light through the colonnade'));
  assert.match(router, /const reopened = restoring === path;\n\s+restoring = null;/);
  assert.match(router, /if \(reopened && e instanceof ApiError && e\.status === 404 && routedAs\?\.club\) \{/);
  assert.match(router, /switch clubs from the club’s name at the top of Club/);
});

test('SP08-04: a used link opened while signed in carries on to the same place', async () => {
  const app = appSource();
  const login = app.slice(app.indexOf('async function loginPage('), app.indexOf('async function confirmEmailPage('));
  assert.match(
    login,
    /const to = onward\(\);\n\s+const next = fresh && to === '\/' && !\(BASE && readDeviceShelf\(\)\.length\) \? '\/welcome\/subjects' : to;\n(?:\s+\/\/[^\n]*\n)+\s+if \(BASE\) return location\.replace\(clubHref\(next === '\/' \? DOOR : next\)\);\n\s+navigate\(next\);\n\s+\} catch \(e\) \{/,
  );
  assert.match(
    login,
    /if \(await loadMe\(\)\.catch\(\(\) => null\)\) \{\n\s+tellNext\('You’re already signed in\.'\);\n\s+return navigate\(onward\(\)\);/,
  );
  assert.match(login, /'\/clubs\/new\?welcome'/);
});
