import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { OLD_ONLY } from './mode.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('/books has the ask field, hidden until site.js shows it, sending to the app', { skip: OLD_ONLY }, () => {
  const page = read('site/books/index.html');
  assert.match(page, /<form class="ask" data-ask data-app="https:\/\/stoareads\.app" hidden>/);
  assert.match(page, /Tell us what you’re after/);
  assert.match(page, /Picks come from our list\. AI writes the reasons from our notes on each book\./);
  assert.ok(!/AI-powered|✨/i.test(page));
  const js = read('site/site.js');
  assert.match(js, /\/api\/picks\/ask/);
  assert.match(js, /Reasons are written by AI and can be wrong\./, "results say the reasons can be wrong (Juno)");
  assert.match(js, /setTimeout\(\(\) => stop\.abort\(\), 11000\)/, 'gives up after about eleven seconds, past the app’s 9 s wait');
  // The ask box on Discover (search.js) waits as long, so a slow answer from the app still lands.
  assert.match(read('site/search.js'), /setTimeout\(\(\) => stop\.abort\(\), 11000\)/);
  assert.match(read('site/_headers'), /connect-src 'self' https:\/\/stoareads\.app/);
});

test('the privacy page names Anthropic and what is sent', () => {
  const page = read('site/privacy/index.html');
  assert.match(page, /Anthropic<\/a><\/strong> runs Claude/);
  assert.match(page, /We send it the words you type and our list of books\./);
  assert.match(page, /drafts discussion questions, we send the book’s title, author and year, and the organizer’s note/);
  assert.match(page, /“Next for you” on your books in the app, we send the titles and authors on your list and which shelf each is on, never your notes or ratings/);
  assert.match(page, /We never send your name, email address or IP address\./);
});

test('no API key anywhere in the site', () => {
  const files = readdirSync(new URL('../site/', import.meta.url), { recursive: true }).filter((f) => /\.(js|html|css|json)$/.test(f));
  for (const f of files) assert.ok(!/ANTHROPIC_API_KEY|sk-ant-/.test(read(`site/${f}`)), `${f} mentions the key`);
});

test('S-004: answers restate the request, label partial fits, keep ?q= and never leave the reader stuck', () => {
  const js = read('site/site.js');
  assert.match(js, /<p class="ask-for">For “\$\{esc\(q\)\}”<\/p>/);
  assert.match(js, /Partly fits\. \$\{esc\(b\.missing/);
  assert.match(js, /url\.searchParams\.set\('q', q\)/, 'the request goes in the address');
  assert.match(js, /new URLSearchParams\(location\.search\)\.get\('q'\)/, 'and comes back from it');
  assert.match(js, /sessionStorage/, 'reload and Back reuse this tab’s answer');
  assert.match(js, /ask\.setAttribute\('aria-busy', 'true'\)/);
  assert.match(js, /Looking through our list…/);
  assert.match(js, /class="button secondary ask-retry">Try again</, 'errors offer a retry');
  assert.match(js, /Closest on our list:/);
  assert.match(js, /Tell us a little more/, 'too-short input says so');
  assert.match(js, /\/read\/\$\{encodeURIComponent\(b\.id\)\}/, 'Read with a club on every answer');
});

test('home ask suggests mixed, answerable examples instead of one fixed search', () => {
  const js = readFileSync(new URL('../site/site.js', import.meta.url), 'utf8');
  const list = js.match(/const examples = \[([^\]]+)\]/)[1].split(',').map((s) => s.trim().slice(1, -1));
  assert.ok(list.length >= 3);
  for (const t of list) assert.ok(t.length <= 24, t);
  assert.doesNotMatch(readFileSync(new URL('../site/index.html', import.meta.url), 'utf8'), /short on grief/);
});

// QA1-14: a too-short request clears ?q=, so a reload doesn't show the previous answer again.
test('a too-short ask clears the old request from the address', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../site/site.js', import.meta.url), 'utf8');
  assert.match(src, /if \(q\.length < 3\) \{\s*\/\/[^\n]*\n\s*setAddress\(''\);/);
});

// D-N4 (N-010): the app's picks still include fiction; the site shows only what it has pages for.
test('Ask keeps only picks and topics the site has pages for, else says nothing fits', async () => {
  const { inScope, scopeFrom, RETIRED } = await import('../site/ask-scope.js');
  const { FICTION_TOPICS } = await import('../scripts/books.mjs');
  assert.deepEqual([...RETIRED].sort(), [...FICTION_TOPICS].sort(), 'the fallback list matches the build');
  const scope = scopeFrom(JSON.parse(read('site/books.json')));
  assert.ok(scope.topics.has('history') && !scope.topics.has('novels'));
  const pick = (id, topic) => ({ id, topic: { id: topic, label: topic } });
  const mixed = { picks: [pick('stoner', 'novels'), pick('spqr', 'history')], topics: [{ id: 'short' }, { id: 'history' }], note: 'n' };
  const kept = inScope(mixed, scope);
  assert.deepEqual(kept.picks.map((b) => b.id), ['spqr']);
  assert.deepEqual(kept.topics.map((t) => t.id), ['history']);
  assert.equal(kept.note, undefined, 'a note written about the dropped pick goes too');
  assert.equal(inScope({ ...mixed, picks: [pick('spqr', 'history')] }, scope).note, 'n', 'kept when nothing was dropped');
  // A book id the site doesn't have, even under a nonfiction topic, is dropped too.
  assert.equal(inScope({ picks: [pick('not-on-site', 'history')] }, scope).picks.length, 0);
  // All fiction: no picks, the plain "nothing fits" note, and only site topics as next steps.
  const none = inScope({ picks: [pick('stoner', 'novels')], topics: [{ id: 'mysteries' }, { id: 'science' }], note: 'Stoner fits' }, scope);
  assert.deepEqual(none, { picks: [], topics: [{ id: 'science' }], note: 'Nothing on our list fits that yet.' });
  // Without books.json, the retired topics are still dropped.
  assert.deepEqual(inScope(mixed, null).picks.map((b) => b.id), ['spqr']);
  // An empty answer stays as the app sent it.
  assert.deepEqual(inScope({ picks: [], topics: [], note: 'x' }, scope), { picks: [], topics: [], note: 'x' });
  // site.js filters both fresh and remembered answers.
  const js = read('site/site.js');
  assert.match(js, /import \{ inScope, loadScope \} from '\.\/ask-scope\.js';/);
  assert.equal((js.match(/show\(q, inScope\((kept|data), await loadScope\(\)\)\)/g) || []).length, 2);
});
