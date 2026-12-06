import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';
import { readFileSync } from 'node:fs';
import { FICTION, PICKS, SHELVES, pickById, yearNumber, bookNotes } from '../src/picks.js';
import { render, parseBooks } from '../scripts/books.js';
import { booksFromExport, parseCsv } from '../public/import.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const now = () => 1_800_000_000_000; // 2027-01-15

async function signUp(person, body) {
  const res = await person({ origin: SITE })('POST', '/api/accounts', body);
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

test('the topics are short, every book has a reason, and ids are unique', () => {
  const ids = PICKS.map((b) => b.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const shelf of SHELVES) {
    assert.ok(shelf.books.length >= 5 && shelf.books.length <= 10, `${shelf.id} has 5 to 10 books`);
    assert.ok(shelf.blurb && shelf.blurb.length <= 120, shelf.id);
    assert.ok(shelf.label && shelf.label.length <= 24, `${shelf.id} has a short label`);
  }
  for (const b of PICKS) {
    assert.match(b.id, /^[a-z0-9-]+$/);
    assert.ok(b.why && b.why.length <= 120, `${b.title}: a short reason`);
    assert.ok(['fiction', 'nonfiction'].includes(b.kind), b.title);
    assert.ok(Number.isInteger(b.year) && b.yearLabel, b.title);
    assert.ok(!/·/.test(b.why), 'no middle dots');
    if (b.free) assert.match(b.free, /^https:\/\/www\.gutenberg\.org\/ebooks\/\d+$/);
  }
});

test('the picks are exactly the books in data/BOOKS.md, the same list stoareads.com shows', () => {
  const md = readFileSync(new URL('../data/BOOKS.md', import.meta.url), 'utf8');
  const qs = readFileSync(new URL('../data/QUESTIONS.md', import.meta.url), 'utf8');
  assert.equal(
    readFileSync(new URL('../src/books-data.js', import.meta.url), 'utf8'),
    render(md, qs),
    'run node scripts/books.js',
  );
  const rows = md
    .split('\n')
    .filter((l) => /^\| [a-z0-9-]+ \|/.test(l) && !l.startsWith('| id |'))
    .map((l) =>
      l
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim()),
    );
  assert.equal(PICKS.length, rows.length);
  for (const [id, title, author, year, why] of rows) {
    const b = pickById.get(id);
    assert.ok(b, `${id} is a pick`);
    assert.equal(b.title, title);
    assert.equal(b.authors.join(' and '), author);
    assert.equal(b.yearLabel, year);
    assert.equal(b.why, why);
  }
  assert.deepEqual(
    SHELVES.map((s) => s.id),
    [
      'novels',
      'history',
      'short',
      'science',
      'mysteries',
      'biography',
      'imagined',
      'philosophy',
      'stoics',
      'character',
      'thinking',
      'craft',
      'nature',
    ],
  );
  // SP-03: fiction is its own shelves, not one at the end; every book on them is fiction.
  for (const s of SHELVES)
    for (const b of PICKS.filter((p) => p.shelf === s.id))
      assert.equal(b.kind, ['novels', 'short', 'mysteries', 'imagined'].includes(s.id) ? 'fiction' : 'nonfiction', b.id);
  assert.equal(pickById.get('the-remains-of-the-day').kind, 'fiction');
  assert.equal(pickById.get('postwar').kind, 'nonfiction');
});

test('V-005: each topic starts with its one "Start here" book from BOOKS.md, as on stoareads.com', () => {
  const md = readFileSync(new URL('../data/BOOKS.md', import.meta.url), 'utf8');
  for (const shelf of SHELVES) {
    const line = md
      .split('\n## ')
      .find((s) => s.startsWith(`${shelf.id} |`))
      .match(/^Start here:\s*([a-z0-9-]+)\s*$/m);
    assert.ok(line, `${shelf.id} has a Start here line`);
    assert.equal(shelf.start, line[1]);
    assert.equal(shelf.books[0].id, shelf.start, `${shelf.id} lists it first`);
    const marked = PICKS.filter((b) => b.shelf === shelf.id && b.start);
    assert.deepEqual(
      marked.map((b) => b.id),
      [shelf.start],
      `${shelf.id} marks exactly one`,
    );
  }
  assert.throws(() => parseBooks(md.replace('Start here: meditations', 'Start here: walden')), /not a book in stoics/);
  const discover = readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8');
  assert.match(discover, /book\.start \? h\('span', \{ class: 'pick-row-label' \}, 'Start here'\)/);
  assert.match(discover, /href: '#how-we-pick'/);
  assert.match(discover, /id: 'how-we-pick'/);
});

test('years and notes from BOOKS.md become what the app shows and saves', () => {
  assert.equal(yearNumber('c. 180'), 180);
  assert.equal(yearNumber('1946'), 1946);
  assert.equal(yearNumber('c. 399 BC (written later)'), -399);
  assert.deepEqual(bookNotes('Pulitzer Prize, 1975. Over 1,000 pages.'), {
    prize: 'Pulitzer Prize, 1975',
    free: null,
    pages: null,
    length: null,
    lengthLabel: null,
  });
  // S-003: a length only with a source, as a band.
  assert.equal(
    bookNotes('Pages: 608 (first edition, Wikipedia: https://en.wikipedia.org/wiki/SPQR).').lengthLabel,
    'Long read, about 608 pages',
  );
  assert.equal(pickById.get('spqr').length, 'long');
  assert.equal(pickById.get('enchiridion').lengthLabel, 'Short read, under 50 pages');
  assert.equal(pickById.get('meditations').length, null);
  assert.equal(bookNotes('Gutenberg 205.').free, 'https://www.gutenberg.org/ebooks/205');
  assert.equal(bookNotes('Public domain; Gutenberg number to verify before linking.').free, null);
  assert.equal(pickById.get('meditations').free, 'https://www.gutenberg.org/ebooks/2680');
});

test('anyone signed in, club or not, gets the shelves; signed out does not', async () => {
  const { person } = setup({ env: HOSTED, now });
  assert.equal((await person()('GET', '/api/picks')).status, 401);
  const ana = await signUp(person, { name: 'Ana Lima', email: 'ana@x.org' });
  const res = await ana('GET', '/api/picks');
  assert.equal(res.status, 200, res.text);
  // Nonfiction only (squad/MISSION.md): the fiction shelves stay in BOOKS.md but aren't offered.
  assert.deepEqual(
    res.body.shelves.map((s) => s.id),
    SHELVES.filter((s) => !FICTION.has(s.id)).map((s) => s.id),
  );
  assert.ok(res.body.shelves.every((s) => s.books.every((b) => b.kind === 'nonfiction')));
  const stoics = res.body.shelves.find((s) => s.id === 'stoics');
  assert.equal(stoics.label, 'The Stoics');
  const meditations = stoics.books.find((b) => b.id === 'meditations');
  assert.equal(meditations.cover, '/api/covers/pick/meditations?v=1');
  assert.deepEqual(meditations.authors, ['Marcus Aurelius']);
  assert.equal(meditations.yearLabel, 'c. 180');

  const club = setup({ now });
  const { org } = await newClub(club.person);
  assert.equal((await org('GET', '/api/picks')).status, 200);
});

test('one picked book can be read signed out, by its stoareads.com id', async () => {
  const { person } = setup({ env: HOSTED, now });
  const res = await person()('GET', '/api/picks/meditations');
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.book.title, 'Meditations');
  assert.deepEqual(res.body.book.topic, { id: 'stoics', label: 'The Stoics' });
  assert.equal((await person()('GET', '/api/picks/nope')).status, 404);
  assert.equal((await person()('GET', '/api/picks')).status, 401, 'the full list still needs sign-in');
});

test('a picked book’s cover is looked up once by title and author, then remembered', async () => {
  const calls = [];
  const fetchImpl = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith('https://openlibrary.org/search.json')) {
      const q = new URL(url).searchParams.get('q');
      return Response.json({ docs: q.includes('Stoner') ? [{ cover_i: 77 }] : [] });
    }
    return new Response('', { status: 404 });
  };
  const { person, db } = setup({ env: HOSTED, now, fetchImpl });
  const visitor = person();
  assert.equal((await visitor.raw('GET', '/api/covers/pick/nope?s=M')).status, 404);
  const res = await visitor.raw('GET', '/api/covers/pick/stoner?s=M');
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), 'https://covers.openlibrary.org/b/id/77-M.jpg?default=false');
  assert.ok(!calls.some((c) => c.startsWith('https://covers.openlibrary.org/')), 'the image itself is never fetched by Stoa');
  const saved = await db.first('SELECT cover_url FROM pick_covers WHERE id = ?', ['stoner']);
  assert.equal(saved.cover_url, 'https://covers.openlibrary.org/b/id/77-M.jpg');
  const before = calls.filter((c) => c.includes('search.json')).length;
  assert.equal((await visitor.raw('GET', '/api/covers/pick/stoner?s=L')).status, 302);
  assert.equal(calls.filter((c) => c.includes('search.json')).length, before, 'not searched again');
});

const GOODREADS = [
  'Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies',
  '1,"Dune (Dune, #1)",Frank Herbert,"Herbert, Frank",,"=""0441172717""","=""9780441172719""",5,4.27,Ace,Paperback,604,1990,1965,2024/03/15,2024/01/02,,,read,"Loved it.<br/><br/>Spice, ""obviously"".",,,1,0',
  '2,Middlemarch,George Eliot,"Eliot, George",,"=""""","=""""",0,3.99,Penguin,Paperback,880,2003,1871,,2024/02/01,to-read,to-read (#1),to-read,,,,0,0',
  '3,The Wager,David Grann,"Grann, David",,,,0,4.1,Doubleday,Hardcover,352,2023,2023,,2024/02/01,currently-reading,,currently-reading,,,,0,0',
  '4,Bad Book,Someone,"One, Some",,,,1,2,X,Paperback,100,2020,2020,,2024/02/01,did-not-finish,,did-not-finish,,,,0,0',
].join('\n');

test('a Goodreads export becomes books, with ratings, reviews and dates', () => {
  const rows = parseCsv('a,"b, c","d ""e"""\r\n1,"two\nlines",3\n');
  assert.deepEqual(rows, [
    ['a', 'b, c', 'd "e"'],
    ['1', 'two\nlines', '3'],
  ]);
  const { source, books, other } = booksFromExport(GOODREADS);
  assert.equal(source, 'Goodreads');
  assert.equal(other, 1, 'did-not-finish stays behind');
  const [dune, middlemarch, wager] = books;
  assert.deepEqual(dune, {
    title: 'Dune',
    authors: ['Frank Herbert'],
    isbn: '9780441172719',
    pages: 604,
    year: 1965,
    rating: 5,
    note: 'Loved it.\n\nSpice, "obviously".',
    finishedOn: '2024-03-15',
    shelf: 'read',
  });
  assert.equal(middlemarch.shelf, 'want');
  assert.equal(middlemarch.isbn, undefined);
  assert.equal(middlemarch.rating, undefined);
  assert.equal(wager.shelf, 'reading');
  assert.equal(booksFromExport('Name,Email\nAna,a@x.org'), null);
});

test('a StoryGraph export works too, rounding quarter stars to halves', () => {
  const csv =
    'Title,Authors,Contributors,ISBN/UID,Format,Read Status,Date Added,Last Date Read,Dates Read,Read Count,Moods,Pace,Character- or Plot-Driven?,Strong Character Development?,Loveable Characters?,Diverse Characters?,Flawed Characters?,Star Rating,Review,Content Warnings,Content Warning Description,Tags,Owned?\n' +
    'Orbital,Samantha Harvey,,9780802161543,paperback,read,2025/01/01,2025/01/05,2025/01/01-2025/01/05,1,,,,,,,,4.25,So calm.,,,,No\n' +
    'Flesh,David Szalay,,,hardcover,to-read,2025/01/01,,,0,,,,,,,,,,,,,No\n';
  const { source, books } = booksFromExport(csv);
  assert.equal(source, 'The StoryGraph');
  assert.equal(books[0].rating, 4.5);
  assert.equal(books[0].finishedOn, '2025-01-05');
  assert.equal(books[0].note, 'So calm.');
  assert.equal(books[1].shelf, 'want');
});

test('importing adds books in one go and skips ones already there', async () => {
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, { name: 'Ana Lima', email: 'ana@x.org' });
  await ana('POST', '/api/me/books', { title: 'The Wager', authors: ['David Grann'] });
  const { books } = booksFromExport(GOODREADS);
  const res = await ana('POST', '/api/me/books/import', { books: [...books, { title: '' }] });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(res.body, { added: 2, skipped: 2 });

  const mine = (await ana('GET', '/api/me/books')).body.books;
  const dune = mine.find((b) => b.title === 'Dune');
  assert.equal(dune.shelf, 'read');
  assert.equal(dune.rating, 5);
  assert.equal(dune.finishedOn, '2024-03-15');
  assert.equal(dune.note, 'Loved it.\n\nSpice, "obviously".');
  assert.match(dune.cover, /^\/api\/covers\/mine\//);
  const want = mine.filter((b) => b.shelf === 'want');
  assert.deepEqual(
    want.map((b) => b.title),
    ['The Wager', 'Middlemarch'],
    'a book already here keeps its place',
  );

  // The same file again adds nothing.
  assert.deepEqual((await ana('POST', '/api/me/books/import', { books })).body, { added: 0, skipped: 3 });
  assert.equal((await ana('POST', '/api/me/books/import', { books: new Array(101).fill(books[0]) })).status, 400);
  assert.equal((await person()('POST', '/api/me/books/import', { books })).status, 401);
});

test('a Start here pick says why to trust it, always with a source (S-S02)', () => {
  // Every "because" line names where the fact was read, as a real https link.
  for (const s of SHELVES) {
    const start = pickById.get(s.start);
    assert.ok(start?.start, s.id);
    if (!start.because) continue;
    assert.match(start.because.url, /^https:\/\/\S+$/, s.id);
    assert.ok(start.because.source && start.because.text.endsWith('.'), s.id);
  }
  assert.equal(pickById.get('spqr').because.text, 'Finalist for the 2015 National Book Critics Circle Award in nonfiction.');
  assert.equal(pickById.get('spqr').because.source, 'Wikipedia');
  // Only the Start here book carries it, and a topic with no sourced fact shows none.
  assert.equal(pickById.get('rubicon').because, undefined);
  assert.equal(pickById.get('meditations').because, undefined);
  // A line without a source is refused at build time, so an unsourced claim can't ship.
  const md =
    '## t | T\nPlain gloss: g\nStart here: a\nStart here because: Very good.\n\n| id | Title | Author | Year | Why read it | Notes |\n|---|---|---|---|---|---|\n| a | A | B | 2000 | Why. | |\n';
  assert.throws(() => parseBooks(md), /needs a source/);
  // The sheet links the source; the row shows the fact in place of a prize.
  const discover = readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8');
  assert.match(discover, /`Source: \$\{book\.because\.source\}`/);
  assert.match(discover, /book\.because\?\.text \|\| book\.prize/);
});

test('UX pass #5: every pick can be saved straight from its row, and the save is a signal the server accepts', async () => {
  const { bookRef } = await import('../src/signals.js');
  // The row's Want to read sends kind "saved" with "p:<id>"; each pick id must be a key the signals API takes.
  for (const b of PICKS) assert.equal(bookRef(`p:${b.id}`), `p:${b.id}`);
  const src = readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8');
  const row = src.slice(src.indexOf('export function pickRow'), src.indexOf('/** One of the picks you don'));
  assert.match(row, /class: 'secondary small pick-save'/);
  assert.match(row, /'aria-label': `Want to read \$\{book.title\}`/);
  // The button sits beside the row's own button, never inside it (a button in a button is invalid HTML).
  assert.ok(row.indexOf('    action,\n') > row.lastIndexOf("class: 'pick-row plain'"));
  // Juno: a just-saved row offers Undo, which takes the book off the list again.
  assert.match(row, /'Undo'/);
  assert.match(row, /api\('DELETE', `\/api\/me\/books\/\$\{encodeURIComponent\(added.id\)\}`\)/);
  // Sage: a failed save says why on screen, not only in a tooltip.
  assert.match(row, /class: 'pick-save-error error', role: 'alert'/);
  assert.match(src, /kind: 'saved', book: ref, surface/);
  assert.match(src, /if \(shelf === 'want' && ref\)/, 'only Want to read counts as a save; Reading and Read are shelves already');
});

test('MISSION: Ask chooses only from nonfiction picks; members keep their own fiction books', async () => {
  const { DISCOVER_PICKS, DISCOVER_SHELVES, discoverById } = await import('../src/picks.js');
  assert.ok(DISCOVER_PICKS.length > 0 && DISCOVER_PICKS.every((b) => b.kind === 'nonfiction'));
  assert.ok(DISCOVER_SHELVES.every((s) => !FICTION.has(s.id)));
  assert.ok(!discoverById.has('the-remains-of-the-day') && pickById.has('the-remains-of-the-day'), 'hidden, not deleted');
  for (const f of ['../src/ask.js']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.match(src, /DISCOVER_PICKS as PICKS, DISCOVER_SHELVES as SHELVES, discoverById as pickById/, f);
  }
  // A fiction book already on someone's list is untouched: it still gets its cover and questions by pick id.
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, { name: 'Ana Lima', email: 'ana@x.org' });
  const added = await ana('POST', '/api/me/books', {
    title: 'The Remains of the Day',
    authors: ['Kazuo Ishiguro'],
    shelf: 'read',
  });
  assert.equal(added.status, 201, added.text);
  const mine = await ana('GET', '/api/me/books');
  assert.ok(mine.body.books.some((b) => b.title === 'The Remains of the Day'));
  assert.equal((await ana('GET', '/api/picks/the-remains-of-the-day')).status, 200, 'old stoareads.com links still open');
});

test('#165 follow-ups (Vera): a network failure reads as plain words, and Undo takes back the save signal', async () => {
  const { plainError } = await import('../public/ui.js');
  assert.equal(plainError(new TypeError('Failed to fetch')), 'Couldn’t save. Check your connection and try again.');
  assert.equal(plainError(new TypeError('Load failed'), 'undo'), 'Couldn’t undo that. Check your connection and try again.');
  assert.equal(plainError(new Error('That book is already on your list')), 'That book is already on your list');
  const src = readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8');
  assert.match(src, /api\('DELETE', `\/api\/me\/signals\/saved\/\$\{encodeURIComponent\(ref\)\}`\)/);
});

test('#170 (Vera): Undo works on an Ask row too; the Ask box gets every Map method a pick row uses', () => {
  const src = readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8');
  const wrapper = src.match(/askBox\(\{[\s\S]*?mine: \{([\s\S]*?)\},\n/)[1];
  const used = new Set([...src.matchAll(/\bmine\.(\w+)\(/g)].map((m) => m[1]));
  for (const m of used) assert.match(wrapper, new RegExp(`\\b${m}: \\(`), `askBox's mine wrapper lacks ${m}`);
  assert.ok(used.has('delete'), 'Undo deletes from mine');
});
