// D-N3: the site-only files (SUBJECTS.md, BOOKS-SITE.md, QUESTIONS-SITE.md, editorial/<id>.md) merged
// over the shared BOOKS.md at build time. Formats: nonfiction-loop/TAXONOMY.md §7, BOOKPAGE-PILOT.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSubjects, parseSiteBooks, parseEditorial, applySite } from '../scripts/site-data.mjs';
import { build, parseBooks, readOverlay, FICTION_TOPICS } from '../scripts/books.mjs';
import { OLD_ONLY } from './mode.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const md = read('data/BOOKS.md');
const qmd = read('data/QUESTIONS.md');
const base = parseBooks(md);
const W = 'https://en.wikipedia.org/wiki/';
const nonfiction = base.filter((t) => !FICTION_TOPICS.has(t.id));

// SUBJECTS.md as it would be for today's shelves, with the changes passed in.
const subjectsMd = (edit = (s) => s) =>
  edit(nonfiction.map((t) => ({ id: t.id, label: t.label, gloss: t.gloss, start: t.start, books: t.books.map((b) => b.id), also: [] })))
    .map((s) => `## ${s.id} | ${s.label}\nGloss: ${s.gloss}\n${s.start ? `Start here: ${s.start}\n` : ''}Books: ${s.books.join(', ')}\n${s.also.length ? `Also: ${s.also.join(', ')}\n` : ''}`)
    .join('\n');

const NEW = `## Economics (new shelf)
| id | Title | Author | Year | Why read it | Notes |
|---|---|---|---|---|---|
| the-box | The Box | Marc Levinson | 2006 | How a plain steel box, the shipping container, remade world trade. | Source: ${W}The_Box_(Levinson_book) |
| poor-economics | Poor Economics | Abhijit V. Banerjee and Esther Duflo | 2011 | How poor households actually make choices, tested with field experiments. | Pages: 320 (first edition, Wikipedia: ${W}Poor_Economics). |
`;
const NEWQ = `### the-box
- Why did something as plain as a box change the world more than flashier inventions?
- Who gained most from cheaper shipping, and who paid for it?
- What ordinary object near you might be just as important and just as overlooked?
### poor-economics
- Which choice in the book made more sense to you once it was explained?
- What would you test first if you could run one experiment?
- Where do you think the authors' approach falls short?
`;
// The full-data pilot, as Theo wrote it in editorial/BOOKPAGE-PILOT.md.
const EMPEROR = `subjects: science
form: Biography (the author calls it a biography of a disease)
explores: Mukherjee, an oncologist, traces cancer from its first description in ancient Egypt through surgery, radiation, chemotherapy and the US "war on cancer". (22 words)
questions:
- How does disease shape history? [q-disease]
- Why has cancer been so hard to cure?
recognition:
- Pulitzer Prize for General Nonfiction, 2011 | ${W}The_Emperor_of_All_Maladies
- Guardian First Book Award, 2011 | same source
forYou (Stoa's view):
- curious: how medicine actually advances, through failures as much as breakthroughs.
- worth: It's a history of the disease, not a guide to treatment.
related:
- the-gene | The author's next book, on the history of the gene.
- the-ghost-map | Another disease story told through the people who fought it (once the overlay ships).
sources:
- Wikipedia, The Emperor of All Maladies | ${W}The_Emperor_of_All_Maladies | supports: year, pages, framing, coverage, prizes | checked Nov 2026
`;

test('with no site files, the site is built from BOOKS.md alone', () => {
  assert.deepEqual(applySite(base, {}), base.map((t) => ({ ...t, books: [...t.books] })));
  const { topics } = build(md, qmd, { subjects: '', books: '', questions: '', editorial: {} });
  assert.deepEqual(topics.map((t) => t.id), nonfiction.map((t) => t.id));
  assert.equal(typeof readOverlay().subjects, 'string');
});

test('SUBJECTS.md shelves books, adds new ones, relabels, orders, and drops a shelf it leaves out', { skip: OLD_ONLY }, () => {
  const subjects = subjectsMd((list) => {
    const character = list.find((s) => s.id === 'character');
    const philosophy = list.find((s) => s.id === 'philosophy');
    philosophy.books.push(...character.books);
    list.find((s) => s.id === 'thinking').label = 'Mind and behavior';
    const rest = list.filter((s) => s.id !== 'character' && s.id !== 'history');
    return [list.find((s) => s.id === 'history'), { id: 'economics', label: 'Economics', gloss: 'How wealth is made, shared and lost.', start: 'the-box', books: ['poor-economics', 'the-box'], also: ['spqr'] }, ...rest];
  });
  const { files, topics } = build(md, qmd, { subjects, books: NEW, questions: NEWQ, editorial: { 'emperor-of-all-maladies': EMPEROR } });
  assert.deepEqual(topics.slice(0, 2).map((t) => t.id), ['history', 'economics']);
  assert.ok(!topics.some((t) => t.id === 'character' || FICTION_TOPICS.has(t.id)));
  assert.ok(!files['site/books/character/index.html']);
  const eco = topics.find((t) => t.id === 'economics');
  assert.deepEqual(eco.books.map((b) => b.id), ['the-box', 'poor-economics'], 'Start here goes first');
  assert.deepEqual(eco.also, ['spqr']);
  assert.match(files['site/books/economics/the-box/index.html'], /change the world more than flashier inventions/);
  assert.equal(topics.find((t) => t.id === 'thinking').label, 'Mind and behavior');
  assert.equal(topics.find((t) => t.id === 'stoics').about, 'the Stoics', 'an unchanged label keeps its wording');
  // A Start here fact from BOOKS.md stays when it's still the same book.
  const bio = base.find((t) => t.id === 'biography');
  assert.deepEqual(topics.find((t) => t.id === 'biography').startBecause, bio.startBecause);
  // The editorial fields ride along in books.json, cleaned for display.
  const emperor = JSON.parse(files['site/books.json']).topics.flatMap((t) => t.books).find((b) => b.id === 'emperor-of-all-maladies').site;
  assert.equal(emperor.form, 'Biography');
  assert.equal(emperor.explores.endsWith('"war on cancer".'), true, 'the word count note is gone');
  assert.deepEqual(emperor.questions[0], { text: 'How does disease shape history?', q: 'q-disease' });
  assert.equal(emperor.recognition[1].url, `${W}The_Emperor_of_All_Maladies`, '"same source" resolves');
  assert.deepEqual(emperor.related.map((r) => r.id), ['the-gene'], 'a book the site does not build is left out');
  assert.equal(emperor.sources[0].checked, 'Nov 2026');
  assert.equal(read('data/BOOKS.md'), md, 'BOOKS.md is never written');
});

test('the site files stop the build on anything unsourced, unshelved or unknown', () => {
  const sub = subjectsMd();
  const go = (o) => () => build(md, qmd, { subjects: sub, books: '', questions: '', editorial: {}, ...o });
  assert.throws(() => parseSiteBooks(`| x | T | A | 2000 | Why. | Pages: 200. |`), /needs a source link/);
  assert.throws(go({ books: `| spqr | SPQR | Mary Beard | 2015 | Rome. | ${W}SPQR |` }), /already used/);
  assert.throws(go({ books: NEW }), /the-box needs exactly three questions/);
  assert.throws(go({ books: NEW, questions: NEWQ }), /no shelf: the-box, poor-economics/);
  assert.throws(go({ subjects: sub.replace(', rubicon', '') }), /no shelf: rubicon/);
  assert.throws(go({ subjects: `${sub}\n## extra | Extra\nGloss: g\nBooks: spqr\n` }), /spqr is on both/);
  assert.throws(go({ subjects: `${sub}\n## extra | Extra\nGloss: g\nBooks: stoner\n` }), /stoner is fiction/);
  assert.throws(go({ subjects: `${sub}\n## extra | Extra\nGloss: g\nBooks: nope\n` }), /no book nope/);
  assert.throws(go({ subjects: `${sub}\n## extra | Extra\nBooks: nope\n` }), /needs a Gloss/);
  assert.throws(() => applySite(base, { books: parseSiteBooks(NEW) }), /need data\/SUBJECTS.md/);
  const ed = (text) => go({ editorial: { spqr: text } });
  assert.throws(ed('form: Novel'), /form "Novel"/);
  assert.throws(ed('rating: 5'), /unknown key "rating"/);
  assert.throws(ed('questions:\n- A statement.'), /must be one question/);
  assert.throws(ed('recognition:\n- A prize, 2000'), /needs "<text> \| https/);
  assert.throws(ed(`explores: ${'word '.repeat(61)}`), /over 60 words/);
  assert.throws(ed('explores: A short line.'), /needs at least one source/);
  assert.throws(ed(`sources:\n- Wikipedia | ${W}SPQR`), /supports: \.\.\. \| checked/);
  assert.throws(go({ editorial: { stoner: 'form: Narrative' } }), /not a book on the site/);
  assert.throws(ed('subjects: nowhere'), /subject nowhere is not a shelf/);
  // The Start here fact needs its source, as in BOOKS.md.
  assert.throws(() => parseSubjects('## x | X\nStart here because: Very good.\n'), /needs \(Source/);
  assert.deepEqual(parseEditorial('x', 'related:\n- y | Why (once the overlay ships).').related, [{ id: 'y', why: 'Why.' }]);
  // Sage on #64: no hype words, and quotations stay short.
  assert.throws(ed('forYou:\n- curious: an essential read'), /"essential" is a hype word/);
  assert.throws(ed('related:\n- rubicon | A masterpiece on Rome.'), /hype word/);
  assert.throws(() => parseSiteBooks(`| x | T | A | 2000 | A must-read. | ${W}X |`), /"must-read" is a hype word/);
  assert.throws(ed(`explores: He says "${'word '.repeat(26).trim()}".`), /over 25 words/);
  // Theo on #64: Notes are for editors and never built; Aliases are for search only.
  assert.deepEqual(parseEditorial('x', `Notes: the 2025 edition has 720 pages.\nsources:\n- W | ${W}X | supports: year | checked Nov 2026`).sources.length, 1);
  assert.deepEqual(parseSubjects('## x | X\nGloss: g\nBooks: a\nAliases: money, markets\n')[0].aliases, ['money', 'markets']);
});

test('#66: books only on the site never link to the app’s /read/ page; Save works because the app knows them (app#183)', { skip: OLD_ONLY }, () => {
  const { files } = build();
  const ids = parseSiteBooks(readFileSync(new URL('../data/BOOKS-SITE.md', import.meta.url), 'utf8')).map((b) => b.id);
  assert.ok(ids.length > 0);
  const known = new Set(JSON.parse(readFileSync(new URL('../site/app-books.json', import.meta.url), 'utf8')).rows.map((r) => r[0] ?? r.id));
  for (const id of ids) assert.ok(known.has(id), `${id} is in app-books.json, which the app vendors`);
  for (const [path, body] of Object.entries(files)) {
    for (const id of ids) {
      for (const end of [`"`, `?`]) assert.ok(!body.includes(`href="/read/${encodeURIComponent(id)}${end}`), `${path} links /read/${id}`);
    }
  }
  const shelf = Object.entries(files).find(([p, b]) => /^site\/books\/[^/]+\/index\.html$/.test(p) && b.includes(`id="${ids[0]}"`))[1];
  assert.ok(shelf.includes('data-keep-row') && shelf.includes('src="/keep.js"'));
});
