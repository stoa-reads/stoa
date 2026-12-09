import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SUBJECTS } from '../src/signals.js';

// taste.js is browser code; its pure parts are checked here as text and by import.
const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('the preferences page names every catalog subject and nothing else', async () => {
  globalThis.document ??= undefined;
  const { SUBJECT_NAMES, bookName } = await import('../public/taste.js');
  assert.deepEqual(Object.keys(SUBJECT_NAMES).sort(), [...SUBJECTS].sort());
  assert.equal(bookName('t:the-body|bill-bryson'), 'The Body, Bill Bryson');
  assert.equal(bookName('w:the-righteous-mind'), 'The Righteous Mind', 'no guessed author');
  assert.equal(bookName('w:guns-germs-and-steel-diamond'), 'Guns Germs and Steel Diamond');
  assert.equal(bookName('w:1491'), '1491');
  assert.equal(bookName('t:the-road-to-serfdom|f-a-hayek'), 'The Road to Serfdom, F A Hayek');
  assert.equal(bookName('t:spqr|'), 'Spqr');
});

test('Your taste is reachable from Settings, the old address comes to it, it works offline, and says what reset keeps', () => {
  const app = read('app.js');
  assert.match(
    app,
    /if \(path === '\/taste'\) \{[\s\S]{0,160}const ahead = api\('GET', '\/api\/me\/taste'\);[\s\S]{0,80}return await \(await tasteMod\(\)\)\.yourTastePage\(me, \{ render, navigate, config, ahead \}\)/,
  );
  assert.match(app, /path === '\/settings\/reading'\) \{\s*history\.replaceState\(null, '', '\/taste'\);\s*return route\(\);/);
  // A section of Settings since Dec 9 (settings-layout.js), where a bare link was.
  assert.match(
    read('settings-layout.js'),
    /h\('a', \{ href: '\/taste', 'data-link': true, class: 'button secondary' \}, 'Open Your taste'\)/,
  );
  assert.doesNotMatch(app, /href: '\/settings\/reading'/);
  for (const f of ['/taste.js', '/taste/taste.js', '/taste/taste.css'])
    assert.match(read('sw.js'), new RegExp(`'${f.replace(/\./g, '\\.')}'`));
  assert.match(read('index.html'), /<link rel="stylesheet" href="\/taste\/taste\.css" \/>/);
  const page = read('taste.js');
  assert.match(page, /Your shelf, reading log and stars stay/);
  assert.match(page, /Off unless you turn it on/);
  assert.doesNotMatch(page, /innerHTML/);
});

test('Your taste is the shared page first, then the app’s own cards; nothing on it reaches a model', () => {
  const page = read('taste.js');
  assert.match(page, /import \{ tastePage \} from '\.\/taste\/taste\.js';/);
  assert.match(page, /shared\.querySelector\('\.tst-main'\)\?\.append\(mine\)/);
  // The adapter: the stored taste, For you's engine order for the top 5 (no model, M0), the app's own §E strip.
  assert.match(page, /taste: \(\) => api\('GET', '\/api\/me\/taste'\)/);
  assert.match(page, /save: \(body\) => api\('PATCH', '\/api\/me\/taste', body\)/);
  assert.match(page, /api\('GET', '\/api\/me\/for-you'\)/);
  assert.match(page, /rateSite: appSite\(\{ navigate, config \}\)/);
  assert.doesNotMatch(page, /\/api\/ask|\/api\/picks\/ask|anthropic/i);
  // What only the app keeps stays, after the shared page: learned, club, reset.
  for (const s of ['What Stoa has learned', 'Use my preferences in club suggestions', 'Clear and start over'])
    assert.ok(page.includes(s), s);
  // The old tune card is gone: one place to edit the subjects and dials.
  assert.doesNotMatch(page, /function tuneCard/);
  // Beyond your usual is the shared page's now (.com #395), so the app draws it once, from there.
  assert.ok(!page.includes('Mix in genres outside my usual'));
  assert.ok(read('taste/taste.js').includes('Mix in genres outside my usual'));
});

test('My books sends rating to Your taste, as .com does; Home’s strip heading opens it too', () => {
  const lib = read('reading.js');
  assert.match(lib, /tasteHref: '\/taste',/);
  assert.doesNotMatch(lib, /nudge:/);
  assert.match(read('welcome.js'), /tasteHref: '\/taste',/);
});
