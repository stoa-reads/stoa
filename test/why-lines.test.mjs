// The catalog page's "why it matters" line (POLICY §7a, Theo). The build only reads
// data/catalog/why-lines.jsonl; the rules below decide what may go in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rejects, sentences, pick, readWhyLines, WHY_FILE, HOLD } from '../scripts/why-lines.mjs';
import { build, readOverlay, whySource } from '../scripts/books.mjs';
import { OLD_ONLY } from './mode.mjs';

const lead = (text) => ({ text, title: 'Fixture Book', revid: 123, url: 'https://en.wikipedia.org/wiki/Fixture_Book' });

test('each §7a sentence test rejects what it should, with its rule', () => {
  assert.equal(rejects('The book traces the collapse of the Weimar Republic and the rise of the Nazi Party.'), '');
  assert.match(rejects('x'.repeat(161) + '.'), /^1 /);
  assert.match(rejects('It shows you how markets work.'), /^3 /);
  assert.match(rejects('Discover the hidden history of money.'), /^4 /);
  assert.match(rejects('Why do empires fall?'), /^4 /);
  assert.match(rejects('A masterful account of the war in the Pacific.'), /^5 /);
  assert.match(rejects('The book became a New York Times bestseller in 2011.'), /^5 /);
  assert.match(rejects('The book has sold over 2 million copies worldwide.'), /^6 /);
  assert.match(rejects('It is considered an influential study of the state.'), /^7 /);
  assert.match(rejects('Sapiens is a 2011 book by Yuval Noah Harari.', { title: 'Sapiens', authors: ['Yuval Noah Harari'], year: 2011 }), /^2\.3 /);
  assert.equal(rejects('Guns, Germs, and Steel is a 1997 book by Jared Diamond that argues geography shaped which societies conquered others.', { title: 'Guns, Germs, and Steel', authors: ['Jared Diamond'], year: 1997 }), '');
});

test('a sentence that only restates the book’s own details is skipped for the next (§7a test 2, Juno #143)', () => {
  const meta = { title: 'The Wages of Destruction', subtitle: 'The Making and Breaking of the Nazi Economy', authors: ['Adam Tooze'], publisher: 'Allen Lane', year: 2006 };
  assert.match(rejects('The Wages of Destruction is a 2006 book by British historian Adam Tooze.', meta), /^2\.3 no content cue/);
  assert.match(rejects('It was published by Allen Lane in 2006.', meta), /^2\.3 /);
  assert.equal(rejects('It traces how the Nazi economy’s limits shaped Hitler’s war.', meta), '');
  const log = [];
  const got = pick({ meta, lead: lead('The Wages of Destruction is a 2006 book by British historian Adam Tooze. It was published by Allen Lane in 2006. It traces how the Nazi economy’s limits shaped Hitler’s war.') }, (s, r) => log.push(r));
  assert.equal(got.sentence, 'It traces how the Nazi economy’s limits shaped Hitler’s war.');
  assert.equal(log.length, 2);
  assert.ok(log.every((r) => /^2\.\d /.test(r)), 'each skip is logged with its test 2 rule for Vera');
  assert.equal(pick({ meta, lead: lead('The Wages of Destruction is a 2006 book by Adam Tooze. It was published by Allen Lane in 2006.') }), null, 'no line when nothing else is said');
});

test('Sage’s four title-only stubs are skipped (#143)', () => {
  assert.match(rejects('Why Nations Fail: The Origins of Power, Prosperity, and Poverty is a 2012 book by Daron Acemoglu and James Robinson.', { title: 'Why Nations Fail', subtitle: 'The Origins of Power, Prosperity, and Poverty', authors: ['Daron Acemoglu', 'James A. Robinson'], year: 2012 }), /^2\.\d /);
  assert.match(rejects('How the Scots Invented the Modern World is a 2001 book by Arthur Herman.', { title: 'How the Scots Invented the Modern World', authors: ['Arthur Herman'], year: 2001 }), /^2\.\d /);
  assert.match(rejects('The Guns of August is a 1962 book.', { title: 'The Guns of August', authors: ['Barbara W. Tuchman'], year: 1962 }), /^2\.\d /);
  assert.match(rejects('The Prince (Italian: Il Principe) is a 16th-century political treatise written by the Italian diplomat Niccolò Machiavelli.', { title: 'The Prince', authors: ['Niccolò Machiavelli'], year: 1532 }), /^2\.\d /, 'accents and hyphens (Vera)');
  assert.match(rejects('Being and Nothingness is a 1943 book by Jean-Paul Sartre.', { title: 'Being and Nothingness', authors: ['Jean-Paul Sartre'], year: 1943 }), /^2\.\d /, 'a hyphenated name');
  assert.match(rejects('Democracy in America is a book by Alexis de Tocquevílle.', { title: 'Democracy in America', authors: ['Alexis de Tocqueville'] }), /^2\.\d /, 'an accent on one side only');
  assert.match(rejects('History of the Peloponnesian War is an account by Thucydides.', { title: 'History of the Peloponnesian War', authors: ['Thucydides'] }), /^2\.\d /);
});

test('no revision id, no line; a gap left by the extract is never shown (Sage, #143)', () => {
  const noRev = { text: 'It traces the history of the river trade along the Danube.', title: 'Fixture Book', url: 'https://en.wikipedia.org/wiki/Fixture_Book' };
  const log = [];
  assert.equal(pick({ lead: noRev }, (s, r) => log.push(r)), null);
  assert.deepEqual(log, ['no revision id']);
  assert.match(rejects('Smith ( ; born 1950) traces the river trade along the Danube.'), /gap/);
  assert.match(rejects('It was written () about the river trade along the Danube.'), /gap/);
});

test('a stub moves on to the next sentence; any other failure ends the lead', () => {
  const log = [];
  const got = pick({ lead: lead('Fixture Book is a 2001 book by A. Writer. It traces the history of the river trade along the Danube.') }, (s, r) => log.push(r));
  // "A. Writer." is an initial, so the split is uncertain and nothing from the lead is used.
  assert.equal(got, null);
  assert.match(log[0], /split/);
  const ok = pick({ lead: lead('Fixture Book is a 2001 book by Ann Writer. It traces the history of the river trade along the Danube. More.') });
  assert.equal(ok.sentence, 'It traces the history of the river trade along the Danube.');
  assert.equal(ok.source, 'wikipedia');
  assert.equal(ok.license, 'CC BY-SA 4.0');
  assert.equal(pick({ lead: lead('A remarkable study of trade. It traces the history of the river trade.') }), null, 'a promotional first sentence is not skipped past');
});

test('sentences are whole: never cut, never past the third', () => {
  const s = sentences('One is here. Two is here. Three is here. Four is here.');
  assert.deepEqual(s.map((x) => x.s), ['One is here.', 'Two is here.', 'Three is here.']);
  assert.ok(sentences('Written in the U.S. Army archives, it is long.')[0].unsure);
});

test('a Wikidata description is used only when it reads as a sentence', () => {
  assert.equal(pick({ description: { text: '1997 book by Jared Diamond', url: 'https://www.wikidata.org/wiki/Q1' } }), null);
});

test('the Sources entry names Wikipedia, links the revision and states the licence', () => {
  const li = whySource({ source: 'wikipedia', title: 'Fixture Book', revid: 123, url: 'https://en.wikipedia.org/wiki/Fixture_Book' });
  assert.match(li, /href="https:\/\/en\.wikipedia\.org\/w\/index\.php\?oldid=123"/);
  assert.match(li, /Wikipedia, “Fixture Book”/);
  assert.match(li, /CC BY-SA 4\.0/);
  assert.match(whySource({ source: 'wikidata', url: 'https://www.wikidata.org/wiki/Q1' }), /CC0/);
});

test('a line shows under the head, with its source; with no file, no page has one', { skip: OLD_ONLY }, () => {
  const overlay = readOverlay();
  if (!existsSync(WHY_FILE)) {
    assert.equal(readWhyLines().size, 0);
    const { files } = build(undefined, undefined, overlay);
    for (const [f, h] of Object.entries(files)) if (f.startsWith('site/book/')) assert.ok(!h.includes('class="book-why"'), f);
  }
  const id = build(undefined, undefined, overlay).catalog.works[0].id;
  overlay.why = new Map([[id, { id, sentence: 'It traces the history of the river trade along the Danube.', source: 'wikipedia', title: 'Fixture Book', revid: 123, url: 'https://en.wikipedia.org/wiki/Fixture_Book' }]]);
  const page = build(undefined, undefined, overlay).files[`site/book/${id}/index.html`];
  const at = page.indexOf('<header class="book-head">');
  const end = page.indexOf('</header>', at);
  assert.ok(!page.slice(at, end).includes('book-why'), 'not inside the head column (Juno, #143)');
  const lede = page.slice(end, page.indexOf('</div>', end));
  assert.match(lede, /^<\/header>\s*<div class="book-lede">/, 'directly after the head');
  assert.match(lede, /<p class="book-why" data-verbatim>It traces the history of the river trade along the Danube\.<\/p>/);
  assert.match(page, /oldid=123/);
});

test('the why line runs full width on phones and in the right column on desktop, in sans (Juno, #143)', () => {
  const css = ['core', 'home', 'books', 'pages'].map((n) => readFileSync(new URL(`../site/css/${n}.css`, import.meta.url), 'utf8')).join('\n');
  assert.match(css, /'cover head'\s*'lede lede'\s*'act act'/);
  assert.match(css, /'side head'\s*'side lede'/);
  assert.match(css, /\.catalog-page \.book-lede \.book-why \{[^}]*font: 400 1\.125rem \/ 1\.5 var\(--ui\)/);
});

// §7a test 2 v2 (Theo, 12:12 UTC). The sentences are the ones in Theo's 30-line spot-check
// (qa/why-lines-spotcheck-theo-v1.md), copied from the first 344 lines.
test('test 2 v2: Theo’s weak lines fail, each with its rule', () => {
  const m = (title, authors = [], year, subtitle) => ({ title, subtitle, authors, year });
  const weak = [
    ['Pale Blue Dot: A Vision of the Human Future in Space is a 1994 book by the astronomer Carl Sagan.', m('Pale Blue Dot', ['Carl Sagan'], 1994), /^2\.3 no content cue/],
    ['Dopesick: Dealers, Doctors, and the Drug Company that Addicted America is a 2018 non-fiction book by American author Beth Macy.', m('Dopesick', ['Beth Macy'], 2018), /^2\.3 no content cue/],
    ['Doppelganger: A Trip into the Mirror World is a 2023 memoir and political analysis by Canadian author, social activist, and filmmaker Naomi Klein.', m('Doppelganger', ['Naomi Klein'], 2023), /^2\.3 no content cue/],
    ['13 Bankers: The Wall Street Takeover and the Next Financial Meltdown is a 2010 book written by economist Simon Johnson and historian James Kwak.', m('13 Bankers', ['Simon Johnson', 'James Kwak'], 2010), /^2\.3 no content cue/],
    ['It is a continuation of Godwin’s earlier memoirs, Mukiwa.', m('When a Crocodile Eats the Sun', ['Peter Godwin']), /^2\.4 .*"continuation"/],
    ['It is the first of three installments, followed by Almost a Woman and The Turkish Lover.', m('When I Was Puerto Rican', ['Esmeralda Santiago']), /^2\.4 .*"followed by"|^2\.4 .*"installments"/],
    ['The book is subtitled Notes on a Bright Continent in the United States and Breaking Stereotypes of Modern Africa in the United Kingdom.', m('Africa Is Not a Country', ['Dipo Faloyin']), /^2\.4 .*"subtitled"/],
    ['It garnered nominations in 2003 for the Governor-General’s Literary Award (Canada) and the National Book Critics Circle Award.', m('Michelangelo and the Pope’s Ceiling', ['Ross King']), /^2\.4 .*"nominations"/],
    ['The Theory of Money and Credit is a 1912 economics book written by Ludwig von Mises, originally published in German as Theorie des Geldes.', m('The Theory of Money and Credit', ['Ludwig von Mises'], 1912), /^2\.4 .*"originally published"/],
    ['Derrick Jensen is an American environmental activist, author and ecophilosopher in the anarcho-primitivist tradition.', m('The Culture of Make Believe', ['Derrick Jensen']), /^2\.1 not about the book/],
  ];
  for (const [s, meta, rule] of weak) assert.match(rejects(s, meta), rule, s);
});

test('test 2 v2: Theo’s good lines pass', () => {
  const good = [
    ['The book explores the subject of causality and causal inference from statistical and philosophical points of view for a general audience.', { title: 'The Book of Why', authors: ['Judea Pearl', 'Dana Mackenzie'] }],
    ['In it, Bookchin outlines the possible form anarchism might take under conditions of post-scarcity.', { title: 'Post-Scarcity Anarchism', authors: ['Murray Bookchin'] }],
    ['The Uses of Literacy is a book written by Richard Hoggart and published in 1957, examining the influence of mass media in the United Kingdom.', { title: 'The Uses of Literacy', authors: ['Richard Hoggart'], year: 1957 }],
    ['American Fascists profiles the rise of an American Christian right, and argues that the politically active bloc possesses the features of a fascist movement.', { title: 'American Fascists', authors: ['Chris Hedges'] }],
    ['Free to Choose: A Personal Statement is a 1980 book by economists Milton and Rose Friedman that advocates free market principles.', { title: 'Free to Choose', authors: ['Milton Friedman', 'Rose Friedman'], year: 1980 }],
  ];
  for (const [s, meta] of good) assert.equal(rejects(s, meta), '', s);
});

test('test 2 v2: the subject phrase never supplies the cue, and 3 content words must follow it', () => {
  // "A Portrait of" sits in the subtitle, before "is": not a cue.
  assert.match(rejects('The Pity of It All: A Portrait of Jews In Germany, 1743–1933 is a 2002 book by Israeli journalist and author Amos Elon.', { title: 'The Pity of It All', authors: ['Amos Elon'], year: 2002 }), /^2\.3 no content cue/);
  // v2.1: two content words after the cue are enough; one is not, and years don't count.
  assert.equal(rejects('A Short History of Progress is a non-fiction book and lecture series by Ronald Wright about societal collapse.', { title: 'A Short History of Progress', authors: ['Ronald Wright'] }), '');
  assert.match(rejects('The Downing Street Years is a memoir by Margaret Thatcher, former Prime Minister of the United Kingdom, covering her premiership of 1979 to 1990.', { title: 'The Downing Street Years', authors: ['Margaret Thatcher'] }), /^2\.3 too little after "covering" \(left: premiership\)/);
  // "analyses" only as a verb.
  assert.match(rejects('Fixture Book is a collection of long analyses written by one economist over decades.', { title: 'Fixture Book' }), /^2\.3 no content cue/);
  assert.equal(rejects('Fixture Book analyses the wage records of English mill towns after 1840.', { title: 'Fixture Book' }), '');
});

test('test 2 v2: fragments fail, and the splitter never splits after trans., ed., c. or vol.', () => {
  assert.match(rejects('Kautilya’s Arthashastra (IAST: Kauṭilyam Arthaśāstram; transl.', { title: 'Arthashastra' }), /^2\.5 fragment/);
  assert.match(rejects('It traces the river trade (from Vienna to the Black Sea over centuries.'), /^2\.5 fragment: unbalanced/);
  assert.match(rejects('It traces the river trade from Vienna to the Black Sea, ed.'), /^2\.5 fragment: ends on an abbreviation/);
  const s = sentences('The book was issued in vol. 2 of the series, c. 1995, and traces the hunt for a universal language. It traces the long European hunt for a universal language. More here.');
  assert.deepEqual(s.map((x) => [x.s, x.unsure]), [
    ['The book was issued in vol. 2 of the series, c. 1995, and traces the hunt for a universal language.', false],
    ['It traces the long European hunt for a universal language.', false],
    ['More here.', false],
  ]);
  // Before a capital, a skipped abbreviation may be a real end, so the sentence is unsure (Vera, #150).
  for (const lead of ['The rooms were lit. It examines the gas lamps of London.', 'It needs vitamin C. It examines diet at sea.', 'He wrote to his friend Ed. It examines the letters.', 'It runs to 400 pp. It examines the letters.', 'The Search for the Perfect Language (trans. James Fentress) is a 1993 book by Umberto Eco. It traces the hunt.']) {
    assert.equal(sentences(lead)[0].unsure, true, lead);
    assert.equal(pick({ lead: { text: lead, title: 'Fixture Book', revid: 1, url: 'https://en.wikipedia.org/wiki/Fixture_Book' } }), null, lead);
  }
});

test('test 2 v2: an author or series sentence moves on to sentences 2 and 3; a broken fragment ends the lead', () => {
  const meta = { title: 'The Culture of Make Believe', authors: ['Derrick Jensen'] };
  const log = [];
  const got = pick({ meta, lead: lead('Derrick Jensen is an American environmental activist, author and ecophilosopher in the anarcho-primitivist tradition. It is the sequel to his earlier book on the same land. The book traces how hatred of the other is built into industrial civilization.') }, (s, r) => log.push(r));
  assert.equal(got.sentence, 'The book traces how hatred of the other is built into industrial civilization.');
  assert.deepEqual(log.map((r) => r.slice(0, 3)), ['2.1', '2.4']);
  assert.equal(pick({ meta, lead: lead('It traces the river trade (from Vienna to the Black Sea over centuries. It traces how hatred of the other is built into industrial civilization.') }), null);
});

test('test 2 v2.1: a "(First) published in YEAR (by X)," preamble is metadata (Theo)', () => {
  assert.equal(rejects('First published in 2014 by Fourth Estate, it offers a definition of feminism for the 21st century.', { title: 'We Should All Be Feminists', authors: ['Chimamanda Ngozi Adichie'] }), '');
  assert.equal(rejects('Published in 1990, the book traces the decline of the river trade along the Danube.', { title: 'Fixture Book' }), '');
  assert.equal(rejects('Published in 2003 by Simon & Schuster, the biographical work details the life and times of prominent U.S. statesman and Founding Father Benjamin Franklin.', { title: 'Benjamin Franklin', subtitle: 'An American Life', authors: ['Walter Isaacson'], year: 2003 }), '');
  assert.match(rejects('First published in 2001, Derrick Jensen is an American environmental activist in the anarcho-primitivist tradition.', { title: 'The Culture of Make Believe', authors: ['Derrick Jensen'] }), /^2\.1 /, 'a preamble then an author sentence still fails (Sage)');
  assert.equal(rejects('The 2003 book traces the decline of the river trade along the Danube basin.', { title: 'Fixture Book' }), '', 'one word between "the" and book (Theo)');
  assert.match(rejects('The landmark book traces the decline of the river trade along the Danube basin.', { title: 'Fixture Book' }), /^5 /, 'not a promotional one');
  assert.match(rejects('The very long book traces the decline of the river trade along the Danube basin.', { title: 'Fixture Book' }), /^2\.1 /, 'exactly one word');
  assert.match(rejects('Published in 1990 by Fixture Press, Smith traces the decline of the river trade along the Danube.', { title: 'Fixture Book' }), /^2\.1 /, 'only "it", "the book" or "the work" may follow');
});

test('a held line never shows, whatever the file says (Theo: human-universe-cox)', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'why-')), 'why.jsonl');
  writeFileSync(f, ['human-universe-cox', 'fixture-ok'].map((id) => JSON.stringify({ id, sentence: 'It traces the river trade.' })).join('\n') + '\n');
  assert.deepEqual([...readWhyLines(f).keys()], ['fixture-ok']);
  assert.ok(HOLD.has('human-universe-cox'));
});

test('Sage’s #150 probes', () => {
  const diamond = { title: 'Collapse', subtitle: 'How Societies Choose to Fail or Succeed', authors: ['Jared Diamond'], year: 2005 };
  assert.equal(rejects('Collapse: How Societies Choose to Fail or Succeed is a 2005 book by Jared Diamond about societal collapse.', diamond), '');
  assert.match(rejects('Published in 2003, Diamond is an American geographer who wrote about collapse.', diamond), /^2\.1 /);
  assert.match(rejects('Diamond is an American geographer who wrote about societal collapse and environmental change.', diamond), /^2\.1 /);
  assert.equal(rejects('Published in 2003 by Simon & Schuster, the biographical work details the life of Benjamin Franklin.', { title: 'Benjamin Franklin', authors: ['Walter Isaacson'] }), '');
  assert.equal(rejects('The Guns of August is a 1962 book about the first month of World War I.', { title: 'The Guns of August', authors: ['Barbara W. Tuchman'], year: 1962 }), '');
});

test('a lead that names none of the author surnames gives no line (Sage, #150)', () => {
  const log = [];
  // The real Human Universe lead names Cox (he presents the series), so this guard alone would not
  // have caught it. A passive cue with "by" now fails it (below), and the hold list keeps it off too.
  const other = lead('Human Universe is a British television series broadcast on BBC Two. The series explores the place of humans in the universe and how we came to be.');
  assert.equal(pick({ meta: { title: 'Human Universe', authors: ['Brian Cox'] }, lead: other }, (s, r) => log.push(r)), null);
  assert.equal(log.at(-1), 'lead: no author named');
  assert.match(rejects('Human Universe is a British television series broadcast on BBC Two, presented by Professor Brian Cox.', { title: 'Human Universe', authors: ['Brian Cox'] }), /^2\.4 .*"television series"/);
  assert.match(rejects('Fixture Book is a 1990 collection of lectures, presented by Professor Brian Cox.', { title: 'Fixture Book' }), /^2\.3 no content cue/, 'a passive cue with "by" is a credit');
  assert.ok(pick({ meta: { title: 'Fixture Book', authors: ['Ann Writer'] }, lead: lead('Fixture Book is a book by Ann Writer. It traces the history of the river trade along the Danube.') }));
});

test('test 2.4: tie-in and marketing words fail; a plain "based on" stays (Theo, Vera #150)', () => {
  const m = { title: 'Fixture Book' };
  for (const s of [
    'The book accompanied the television series and traces the lives of extremists in Britain.',
    'The book is a companion to the series and traces the history of the river trade.',
    'The book is a tie-in that traces the history of the river trade along the Danube.',
    'The book was promoted as a look at the decision to invade Iraq in the spring.',
    'The book is based on the documentary and traces the history of the river trade.',
  ]) assert.match(rejects(s, m), /^2\.4 /, s);
  assert.equal(rejects('The book is based on interviews with river pilots and traces the history of the Danube trade.', m), '');
});
