// Personal sweep F2 (sprint-6/personal-e2e/FINDINGS.md; Rhea's rule, 22:43 UTC Nov 14): an imported book takes Stoa's
// own title and authors when its ISBN, or its short title and first author's surname, find exactly one public book.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setup } from './helpers.js';
import { isbn13, matchCatalog, shortTitle, surname } from '../src/catalog.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const now = () => 1_800_000_000_000;

test('src/catalog-isbn.js is built from data/CATALOG-ISBN.json and data/CATALOG.json', () => {
  execFileSync(process.execPath, ['scripts/catalog-isbn.js', '--check'], { cwd: new URL('..', import.meta.url) });
});

test('the short title and surname forms', () => {
  assert.equal(shortTitle('The Hard Thing About Hard Things: Building a Business'), 'hard thing about hard things');
  assert.equal(shortTitle('Thinking, Fast and Slow'), 'thinking fast and slow');
  assert.equal(shortTitle('An Économie: x'), 'economie');
  assert.equal(surname(['Cal Newport', 'Someone Else']), 'newport');
  assert.equal(surname(['Martin Luther King Jr.']), 'king');
});

test('an ISBN-10 becomes its ISBN-13; anything else is no ISBN', () => {
  assert.equal(isbn13('1455586692'), '9781455586691');
  assert.equal(isbn13('="1455586692"'), '9781455586691');
  assert.equal(isbn13('9781455586691'), '9781455586691');
  assert.equal(isbn13('12345'), null);
});

test('Deep Work with its Goodreads subtitle is Stoa’s Deep Work', () => {
  const b = matchCatalog({ title: 'Deep Work: Rules for Focused Success in a Distracted World', authors: ['Cal Newport'] });
  assert.equal(b?.id, 'deep-work');
  assert.equal(b.title, 'Deep Work');
});

test('an ISBN-10 alone finds the book, whatever the title says', () => {
  assert.equal(matchCatalog({ title: 'Something else', authors: ['Nobody'], isbn: '1455586692' })?.id, 'deep-work');
});

test('a title two authors share needs the right surname; another author is no match', () => {
  assert.equal(matchCatalog({ title: 'Blueprint', authors: ['Robert Plomin'] })?.id, 'blueprint-plomin');
  assert.equal(
    matchCatalog({ title: 'Blueprint: How DNA Makes Us Who We Are', authors: ['Robert Plomin'] })?.id,
    'blueprint-plomin',
  );
  assert.equal(matchCatalog({ title: 'Blueprint', authors: ['Jane Doe'] }), null);
  assert.equal(matchCatalog({ title: 'Deep Work', authors: [] }), null);
});

test('importing: an ISBN match stores Stoa’s title and authors, a title match shows them, a stranger stays as it is', async () => {
  const { person, db } = setup({ env: HOSTED, now });
  const res = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Ana Test', email: 'ana@example.test' });
  const ana = person();
  await ana('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
  const sent = await ana('POST', '/api/me/books/import', {
    books: [
      {
        title: 'Deep Work: Rules for Focused Success in a Distracted World',
        authors: ['Cal Newport'],
        shelf: 'read',
        rating: 5,
        finishedOn: '2024-03-01',
      },
      { title: 'Zzqx Unknown Book', authors: ['Nobody Real'], shelf: 'want' },
      { title: 'Thinking, Fast & Slow (Kindle)', authors: ['D. Kahneman'], isbn: '9780374533557', shelf: 'want' },
    ],
  });
  assert.equal(sent.status, 200, sent.text);
  assert.equal(sent.body.added, 3);
  // Stored: an ISBN match takes Stoa's title and authors; a title match keeps the file's own (Forge, #522).
  const stored = (await db.all('SELECT title, authors FROM reader_books')).map((r) => [r.title, JSON.parse(r.authors)]);
  assert.ok(
    stored.some(([t]) => t === 'Deep Work: Rules for Focused Success in a Distracted World'),
    JSON.stringify(stored),
  );
  assert.ok(
    stored.some(([t, a]) => t === 'Thinking, Fast and Slow' && a[0] === 'Daniel Kahneman'),
    JSON.stringify(stored),
  );
  const { books } = (await ana('GET', '/api/me/books')).body;
  const deep = books.find((b) => b.title === 'Deep Work');
  assert.ok(deep, JSON.stringify(books.map((b) => b.title)));
  assert.deepEqual([deep.authors, deep.rating, deep.shelf, deep.finishedOn], [['Cal Newport'], 5, 'read', '2024-03-01']);
  assert.ok(books.some((b) => b.title === 'Zzqx Unknown Book'));
  // Your shelf says which of your books Stoa has a page for (F2b), and only those.
  assert.equal(deep.stoa, 'deep-work');
  assert.equal(books.find((b) => b.title === 'Zzqx Unknown Book').stoa, undefined);
  // The same file again: the matched book is already here.
  const again = await ana('POST', '/api/me/books/import', {
    books: [{ title: 'Deep Work: Rules for Focused Success in a Distracted World', authors: ['Cal Newport'], shelf: 'read' }],
  });
  assert.deepEqual([again.body.added, again.body.skipped], [0, 1]);
});

test('the private book page links Stoa’s own page for it, in Juno’s words, only when there is one (F2b)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../public/reading.js', import.meta.url), 'utf8');
  assert.match(src, /book\.stoa && \(BASE \|\| config\.site\) && !audit4Held\(\)\s+\? h\(\s+'p',\s+\{ class: 'on-stoa' \},/);
  assert.match(src, /h\('a', \{ href: `\$\{BASE \? '' : config\.site\}\/book\/\$\{book\.stoa\}` \}, 'See this book on Stoa'\)/);
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  // The page's own link look, not the red of Remove (Juno).
  assert.doesNotMatch(css, /\.my-book-page \.on-stoa a \{\n\s+color:/);
  assert.match(
    css,
    /@media \(pointer: coarse\) \{\n\s+\.my-book-page \.on-stoa a \{\n\s+display: inline-flex;\n\s+align-items: center;\n\s+min-height: 2\.75rem;/,
  );
});

test('a book imported before F2 shows Stoa’s title and link, keeps its stored title, and is never added twice', async () => {
  const { person, db } = setup({ env: HOSTED, now });
  const res = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Bo Test', email: 'bo@example.test' });
  const bo = person();
  await bo('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
  const long = 'Deep Work: Rules for Focused Success in a Distracted World';
  assert.equal((await bo('POST', '/api/me/books', { title: long, authors: ['Cal Newport'], shelf: 'read' })).status, 201);
  const [shown] = (await bo('GET', '/api/me/books')).body.books;
  assert.deepEqual([shown.title, shown.stoa], ['Deep Work', 'deep-work']);
  assert.equal((await db.first('SELECT title FROM reader_books')).title, long);
  const again = await bo('POST', '/api/me/books/import', { books: [{ title: long, authors: ['Cal Newport'], shelf: 'read' }] });
  assert.deepEqual([again.body.added, again.body.skipped], [0, 1]);
});

test('a club’s own address gets Stoa’s title and the Stoa link too (keep Books and Bourbon aligned, DOOR_AUDIT4)', async () => {
  const { readFileSync } = await import('node:fs');
  const { DOOR_AUDIT4, holdDoor, audit4Held } = await import('../public/door-hold.js');
  assert.equal(DOOR_AUDIT4, true);
  holdDoor({ home: { app: 'https://stoareads.app' } });
  assert.equal(audit4Held(), false);
  holdDoor({});
  assert.equal(audit4Held(), false);
  // The server's match keeps its club-address guard on the switch, so it is matchCatalog there too while DOOR_AUDIT4 is on.
  const src = readFileSync(new URL('../src/reading.js', import.meta.url), 'utf8');
  assert.match(src, /const stoaMatch = env\.HOME_CLUB && !DOOR_AUDIT4 \? \(\) => null : matchCatalog;/);
  assert.match(src, /const ours = stoaMatch\(\{ title: b\.title/);
  assert.match(src, /const exact = stoaMatch\(\{ isbn: body\?\.isbn \}\);\s+ours = exact \|\| stoaMatch\(body\);/);
});
