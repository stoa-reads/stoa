import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';
import { QUESTIONS, TOPICS } from '../src/books-data.js';

// SP-02: a club reading one of Stoa's picks gets the same reviewed questions as the book's page on
// stoareads.com (data/QUESTIONS.md), matched by the pick id the book was added with, never by title.

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const T0 = 1_800_000_000_000;
const DAY = 24 * 3_600_000;
const gatherings = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');
const shelf = readFileSync(new URL('../public/shelf.js', import.meta.url), 'utf8');
const ui = readFileSync(new URL('../public/ui.js', import.meta.url), 'utf8');

async function club() {
  const world = setup({ env: HOSTED, now: () => T0 });
  const res = await world.person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', {
    name: 'Ana',
    email: 'ana@x.org',
    password: 'a long password',
  });
  const org = world.person();
  await org('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
  assert.equal((await org('POST', '/api/me/clubs', { clubName: 'Porch', timezone: 'UTC' })).status, 201);
  return { ...world, org };
}

test('every picked book has exactly three reviewed questions, as on stoareads.com', () => {
  for (const t of TOPICS)
    for (const b of t.books) {
      assert.equal(QUESTIONS[b.id]?.length, 3, b.id);
      for (const q of QUESTIONS[b.id]) assert.ok(q.endsWith('?') && q.length <= 140, q);
    }
});

test('the public pick shows its questions, so "Read with a club" can name them before sign-in', async () => {
  const { person } = await club();
  const res = await person()('GET', '/api/picks/meditations');
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(res.body.book.questions, QUESTIONS.meditations);
});

test('a book added from a pick keeps its pick id and carries Stoa’s questions to its gathering', async () => {
  const { org, db } = await club();
  const added = await org('POST', '/api/books', { pickId: 'meditations' });
  assert.equal(added.status, 201, added.text);
  assert.equal(added.body.book.pickId, 'meditations');
  assert.deepEqual(added.body.book.stoaQuestions, QUESTIONS.meditations);
  assert.equal((await db.first('SELECT pick_id FROM books WHERE id = ?', [added.body.book.id])).pick_id, 'meditations');

  const made = await org('POST', '/api/gatherings', { bookId: added.body.book.id, startsAt: T0 + 7 * DAY });
  assert.equal(made.status, 201, made.text);
  const g = (await org('GET', `/api/gatherings/${made.body.gathering.id}`)).body.gathering;
  assert.deepEqual(g.book.stoaQuestions, QUESTIONS.meditations);
  assert.deepEqual(g.questions, [], 'nothing is added to the gathering until the organizer chooses to');

  // Adding them is the ordinary questions edit, so they stay editable afterwards.
  const patched = await org('PATCH', `/api/gatherings/${g.id}`, { questions: QUESTIONS.meditations });
  assert.equal(patched.status, 200, patched.text);
  assert.deepEqual(patched.body.gathering.questions, QUESTIONS.meditations);
});

test('a book found by search or typed in is never matched by title, even with the same name', async () => {
  const { org } = await club();
  const typed = await org('POST', '/api/books', { title: 'Meditations', authors: ['Marcus Aurelius'] });
  assert.equal(typed.status, 201, typed.text);
  assert.equal(typed.body.book.pickId, null);
  assert.deepEqual(typed.body.book.stoaQuestions, []);
});

test('the gathering and book pages label them as Stoa’s, and only organizers add them', () => {
  assert.match(ui, /STOA_QUESTIONS_TITLE = 'Stoa’s questions for this book'/);
  assert.match(ui, /They work before the ending, so come even if you haven’t finished\./);
  assert.match(gatherings, /h\('h2', \{ id: 'stoa-questions-title' \}, STOA_QUESTIONS_TITLE\)/);
  assert.match(gatherings, /h\('p', \{ class: 'muted' \}, STOA_QUESTIONS_SOURCE\)/);
  // After adding them, focus lands on the gathering's questions so screen readers hear the result.
  assert.match(gatherings, /focusAfterLoad = 'questions-title'/);
  assert.match(gatherings, /id: 'questions-title', tabindex: '-1'/);
  assert.match(gatherings, /organizer(?: && \(audit3Held\(\) \|\| [^\n]+\))?\s*\?\s*h\(\s*'p',\s*\{ class: 'actions' \}/);
  assert.match(gatherings, /questions: \[\.\.\.g\.questions, \.\.\.missing\]/);
  assert.ok(
    !/\/api\/(ask|questions)/.test(
      gatherings.slice(gatherings.indexOf('function stoaQuestions'), gatherings.indexOf('function questionDrafter')),
    ),
    'no AI call',
  );
  assert.match(shelf, /book\.stoaQuestions\?\.length/);
  assert.match(shelf, /STOA_QUESTIONS_TITLE/);
});
