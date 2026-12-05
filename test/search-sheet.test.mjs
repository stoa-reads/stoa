// The search sheet's pure parts (SPEC-DISCOVER-SYSTEM §4-5): recent searches stay in this browser and survive a
// storage that refuses; subjects match by name and by their match words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readRecent, addRecent, removeRecent, recentShown, subjectMatches } from '../site/search-sheet.js';
import { SUBJECT_LINKS, SUBJECT_WORDS } from '../shared/discover/discover-parts.mjs';

const mem = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };

test('recent searches: newest first, no repeats, at most five, and nothing breaks without storage', () => {
  const s = mem();
  for (const q of ['cold war', 'Snyder', 'stoics', 'rome', 'cold war', 'a', 'decisions', 'sleep']) addRecent(q, s);
  assert.deepEqual(readRecent(s), ['sleep', 'decisions', 'cold war', 'rome', 'stoics']);
  assert.deepEqual(readRecent(broken), []);
  assert.doesNotThrow(() => addRecent('rome', broken));
  assert.doesNotThrow(() => removeRecent('rome', broken));
});

test('a query finds subjects by name or match word, never by a short word', () => {
  const subjects = SUBJECT_LINKS.map((s) => ({ ...s, words: SUBJECT_WORDS[s.id] }));
  const names = (q) => subjectMatches(q, subjects).map((s) => s.label);
  assert.deepEqual(names('psychology'), ['Psychology']);
  assert.deepEqual(names('design'), ['Design and the arts']);
  assert.deepEqual(names('stoic'), ['Philosophy and religion']);
  assert.deepEqual(names('books on better decisions'), ['Psychology']);
  assert.deepEqual(names('memoir'), ['Biography and memoir']);
  assert.deepEqual(names('of a'), []);
  assert.equal(SUBJECT_LINKS.length, 13);
  for (const s of SUBJECT_LINKS) assert.ok(SUBJECT_WORDS[s.id]?.length, s.id);
});

test('one interpret path and one set of groups for /browse and the sheet (SPEC-DISCOVER-SYSTEM §5, §7)', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const js = read('site/search.js');
  // The sheet and /browse read a goal the same way, and the sheet says what it was read as.
  assert.match(js, /export async function readRequest\(q, c, ix, found, read = get\)/);
  assert.match(js, /if \(!n && !found\.ask\) found = await readRequest\(q, c, ix, found\);/);
  assert.match(js, /const readLine = what\.length \? `Searching for \$\{andList\(what\)\}` : found\.readAs\?\.how \? `Books \$\{found\.readAs\.how\}` : '';/);
  // /browse: Authors (at most 10) and Subjects after the books, paged by 20.
  assert.match(js, /authorsIn\(q, shown, 10\)/);
  assert.match(js, /const pageSize = G\?\.rr && !inline \? 20 : PAGE_MAX;/);
  assert.match(read('site/search-sheet.js'), /if \(!got\.meant\) return \{ got, line: got\.readLine \|\| '' \};/);
  // S3 (DZ-5): a sentence drops the "Searching for…" read line; a spelling line stays.
  assert.match(read('site/search-sheet.js'), /if \(line && !\(sentence && !got\.meant\)\) lines\.push\(el\('p', 'ss-read', line\)\);/);
  // /discover: Ways in, all 13 subjects, then The Stoics among the other collections; a Ways in view skips the block.
  if (!existsSync(new URL('../site/discover/index.html', import.meta.url))) return;
  const html = read('site/discover/index.html');
  const dz = html.slice(html.indexOf('<div class="dz-all dh-home" id="dz-all">'), html.indexOf('<div class="find-tools">'));
  // SPEC-HOME §8: the home's Ways in cards, with The Stoics among them (DZ-1).
  // Topic lists: Ways in links to every list on /best, and a By topic block follows it.
  // Reading paths (Juno, Nov 29) sits beside All lists once the build makes paths.
  assert.match(dz, />Ways in<\/h2>(?:<span class="sec-hl"><a href="\/paths">Reading paths<\/a>)?<a href="\/best">All lists<\/a>(?:<\/span>)?<\/div><ul class="dh-ways dz-ways">/);
  assert.match(dz, /<h2 class="sh" id="dz-t">By topic<\/h2><ul class="dh-ways dz-ways">/);
  // DZ-1 (PL19): all 20 genres as tiles, one style, no "More genres".
  assert.equal([...dz.matchAll(/class="dh-sj"/g)].length, 21, "20 genres, then All books (R3-47)");
  assert.doesNotMatch(dz, /More genres|dh-mg/);
  assert.equal([...dz.matchAll(/href="\/subject\//g)].length, 20);
  // The Stoics is a tile until the Best of lists fill Ways in; then the Stoic path stands for it.
  if (dz.includes('href="/best/tech-picks"')) assert.match(dz, /<a class="dh-way" href="\/collection\/modern-stoic-path" aria-description="[^"]+">/);
  else assert.match(dz, /<a class="dh-way" href="\/collection\/the-stoics" aria-description="[^"]+">/);
  assert.match(read('site/browse-q.js'), /classList\.add\('d-view'\)/);
});

test('authors are named only when every word typed is in the name, most books first', async () => {
  const { authorsIn } = await import('../site/search-sheet.js');
  const rows = [{ authors: 'Timothy Snyder' }, { authors: 'Timothy Snyder' }, { authors: 'Mary Beard' }, { authors: 'Snyder Smith and Timothy Snyder' }];
  assert.deepEqual(authorsIn('snyder', rows), [{ name: 'Timothy Snyder', n: 3 }, { name: 'Snyder Smith', n: 1 }]);
  assert.deepEqual(authorsIn('timothy snyder', rows, 10), [{ name: 'Timothy Snyder', n: 3 }]);
  assert.deepEqual(authorsIn('books', rows), []);
});

test('a plain answer holding every word is never replaced by a goal reading (Vera, Rhea on #347)', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const at = new URL('../site/search-index.json', import.meta.url);
  if (!existsSync(at)) return;
  const c = JSON.parse(readFileSync(at, 'utf8'));
  const { readRequest } = await import('../site/search.js');
  const { parseIntent } = await import('../site/candidates.js');
  // "the history of byzantium" names History in two words: a goal, but its plain answer holds every word.
  assert.ok(parseIntent('the history of byzantium', c).subjects.length);
  let fetched = 0;
  for (const q of ['Deep Work', 'the history of byzantium', "Man's Search for Meaning"]) {
    const found = [{ i: 0 }];
    assert.equal(await readRequest(q, c, { books: [] }, found, async () => (fetched++, {})), found, q);
  }
  assert.equal(fetched, 0);
});

test('The Stoics is one tap from the search sheet on every page (WS-57): Go to finds it from "stoic", and it is not matched as a genre', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  assert.match(read('site/search-sheet.js'), /querySelectorAll\('#ss-s ~ \.sj a\[data-words\]'\)/);
  if (!existsSync(new URL('../site/book/republic-plato/index.html', import.meta.url))) return;
  const html = read('site/book/republic-plato/index.html');
  if (!html.includes('<dialog class="ss"')) return; // the gallery-off build has no sheet
  const sheet = html.slice(html.indexOf('<dialog class="ss"'), html.indexOf('</dialog>', html.indexOf('<dialog class="ss"')));
  assert.match(sheet, /<ul class="ss-lists" hidden><li><a href="\/collection\/the-stoics" data-words="stoic stoics stoicism" data-n="[1-9]\d*">The Stoics<\/a>/);
  assert.doesNotMatch(sheet, /More collections/);
  assert.match(read('site/search.js'), /out = \[...found, ...out.filter\(\(b\) => !seen.has\(b.i\)\)\];/); // part-match hits first (Rhea)
  assert.match(read('site/search.js'), /if \(!structured\(intent\) && found\.length && found\.partial\) \{/); // goals only
  assert.match(read('site/search-sheet.js'), /home\.querySelectorAll\('\.ss-sec:not\(\.ss-recent\)'\)/); // no match shows Try, Browse and Ways in again (Juno)
});

test('Recent: a ✕ takes one search out; three show on a phone, five on a wide screen (SPEC-SEARCH-BAR §3)', () => {
  const m = new Map();
  const s = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  for (const q of ['one', 'two', 'three']) addRecent(q, s);
  assert.deepEqual(removeRecent('TWO', s), ['three', 'one']);
  assert.deepEqual(readRecent(s), ['three', 'one']);
  assert.deepEqual(removeRecent('x', { getItem: () => '[]', setItem: () => { throw new Error('full'); } }), []);
  assert.equal(recentShown(false), 3);
  assert.equal(recentShown(true), 5);
});

test('Try and Browse are filled at the end of the build: the bank’s lines open their stored answer, counts are what the genre page calls All', async () => {
  const { fillSheet, searchSheet, TRY_FALLBACK } = await import('../shared/discover/discover-parts.mjs');
  const sheet = searchSheet({ icons: { search: '<svg data-i="s"></svg>', close: '' } });
  const filled = fillSheet(sheet, { lines: [{ id: 'st-01', text: 'Starting a company' }, { id: 'pd-02', text: 'A <b> & "q"' }], counts: { startups: 1234, business: 0 }, icon: '<i></i>' });
  assert.match(filled, /<li><a href="\/discover\?line=st-01#ask" data-line="st-01"><i><\/i><span>Starting a company<\/span><\/a><\/li><li><a href="\/discover\?line=pd-02#ask" data-line="pd-02"><i><\/i><span>A &lt;b&gt; &amp; &quot;q&quot;<\/span>/);
  assert.match(filled, /<span>Startups<\/span><span class="sj-n">1,234<\/span>/);
  assert.match(filled, /<span>Business<\/span><span class="sj-n"><\/span>/, 'no count, never a zero');
  assert.doesNotMatch(filled, /<!--/);
  // Without the bank: the three searches that pass SPEC-SEARCH §2, run as searches.
  const plain = fillSheet(sheet, {});
  for (const q of TRY_FALLBACK) assert.ok(plain.includes(`<a href="/browse?q=${encodeURIComponent(q)}"><span>${q}</span></a>`), q);
  assert.equal(fillSheet('<p>x</p>', {}), '<p>x</p>');
  // The panel swaps in a fresh pick once per load, ids only; a line is never a search or a model call.
  const js = (await import('node:fs')).readFileSync(new URL('../site/search-sheet.js', import.meta.url), 'utf8');
  assert.match(js, /a\.href = `\/discover\?line=\$\{encodeURIComponent\(l\.id\)\}#ask`;/);
  // Never a swap after the sheet shows (Juno, #467): the sheet reads lines that are already here, synchronously, and
  // the panel asks for them on idle or at warm.
  assert.match(js, /lines = opts\.tries\(\);\n    \} catch \{\}\n    if \(!Array\.isArray\(lines\)\) return;/);
  assert.doesNotMatch(js, /opts\.tries\(\)\)\s*\.then/);
  const field = (await import('node:fs')).readFileSync(new URL('../shared/discover/search-field.js', import.meta.url), 'utf8');
  assert.match(field, /wireSheet\(d, \{ tries: \(\) => lines \}\)/);
  assert.match(field, /if \(tries\) \(after \? Promise\.resolve\(after\)\.catch\(\(\) => \{\}\)\.then\(\(\) => later\(ask\)\) : later\(ask\)\);/);
  assert.match(field, /const late = !sheet;[\s\S]*sheet\.opened\(\{ swap: !late \}\);/);
  assert.match(js, /opened\(\{ swap = true \} = \{\}\) \{\n      drawRecent\(\);\n      if \(swap\) swapTry\(\);/);
  assert.match(field, /input\.addEventListener\('touchstart', ask, \{ once: true, passive: true \}\);/);
  const site = (await import('node:fs')).readFileSync(new URL('../site/site.js', import.meta.url), 'utf8');
  assert.match(site, /return pickPrompts\(data\.bank \|\| \[\], \{\}, \{ seed, tapped \}\)\.slice\(1, 4\);/);
});

test('as you type (SPEC-SEARCH-BAR §4): only the start of a word that matches is semi-bold', async () => {
  const { matchParts } = await import('../site/search-sheet.js');
  assert.deepEqual(matchParts('Robert A. Caro', 'caro'), [['Robert A. ', false], ['Caro', true]]);
  assert.deepEqual(matchParts('Lives of the Stoics', 'stoic'), [['Lives of the ', false], ['Stoic', true], ['s', false]]);
  assert.deepEqual(matchParts('Éloge de la folie', 'elo'), [['Élo', true], ['ge de la folie', false]]);
  assert.deepEqual(matchParts('The Power Broker', 'the books'), [['The Power Broker', false]]); // "the", "books" mark nothing
  assert.deepEqual(matchParts('Sapiens', 'xyz'), [['Sapiens', false]]);
});

test('Go to (§4): a page the query names comes first, above the books; a word that only leads to one stays after', async () => {
  const { goTo, countLine } = await import('../site/search-sheet.js');
  const topics = [
    { href: '/subject/philosophy/stoicism', label: 'Stoicism', parent: 'Philosophy', n: 6 },
    { href: '/subject/history/military-history', label: 'Military history', parent: 'History', n: 91 },
    { href: '/subject/psychology/cognitive-psychology', label: 'Cognitive psychology', parent: 'Psychology and behavior', n: 11 },
  ];
  const genres = [
    { href: '/subject/philosophy', label: 'Philosophy', words: ['philosophy', 'stoic'], n: 64 },
    { href: '/subject/politics', label: 'Politics', words: ['politics', 'power'], n: 136 },
    { href: '/subject/psychology', label: 'Psychology', words: ['psychology', 'behavior'], n: 36 },
    { href: '/subject/history', label: 'History', words: ['history'], n: 283 },
  ];
  const lists = [
    { href: '/collection/the-stoics', label: 'The Stoics', words: ['stoic', 'stoics', 'stoicism'], n: 7 },
    { href: '/collection/modern-stoic-path', label: 'A modern Stoic path', words: ['stoic', 'path'], n: 18, path: true },
  ];
  const label = (r) => `${r.label} (${r.meta})`;
  const stoic = goTo('stoic', { genres, topics, lists });
  assert.equal(stoic.first, true);
  assert.deepEqual(stoic.rows.map(label), ['Stoicism (Topic, in Philosophy)', 'The Stoics (List)', 'A modern Stoic path (List)']);
  const psy = goTo('psychology', { genres, topics, lists });
  assert.deepEqual(psy.rows.map(label), ['Psychology (Genre)', 'Cognitive psychology (Topic, in Psychology and behavior)']);
  // "power" leads to Politics but names no page: the books stay first, and the author comes before the genre.
  const power = goTo('power', { authors: [{ name: 'Samantha Power', n: 1 }], genres, topics, lists });
  assert.equal(power.first, false);
  assert.deepEqual(power.rows.map(label), ['Samantha Power (Author)', 'Politics (Genre)']);
  // An author on their own: no page, books first; at most three rows.
  assert.deepEqual(goTo('caro', { authors: [{ name: 'Robert A. Caro', n: 2 }], genres, topics, lists }), { rows: [{ kind: 'author', href: '/browse?q=Robert%20A.%20Caro', label: 'Robert A. Caro', meta: 'Author', n: 2 }], first: false });
  assert.ok(goTo('history', { genres, topics, lists }).rows.length <= 3);
  assert.deepEqual(goTo('of', { genres, topics, lists }).rows, []);
  // Counts are real or absent (§6).
  assert.equal(countLine({ n: 6 }), '6 books');
  assert.equal(countLine({ n: 1 }), '1 book');
  assert.equal(countLine({ n: 18, path: true }), '18 books, in order');
  assert.equal(countLine({ n: undefined }), '');
  assert.equal(countLine({ name: 'x' }), '');
});

test('the keyboard walk (§4): Down from none takes the first row, Up the last, and the ends stop', async () => {
  const { stepTo } = await import('../site/search-sheet.js');
  assert.equal(stepTo(-1, 5, 'ArrowDown'), 0);
  assert.equal(stepTo(-1, 5, 'ArrowUp'), 4);
  assert.equal(stepTo(4, 5, 'ArrowDown'), 4);
  assert.equal(stepTo(0, 5, 'ArrowUp'), 0);
  assert.equal(stepTo(2, 5, 'ArrowDown'), 3);
  assert.equal(stepTo(-1, 0, 'ArrowDown'), -1);
});

test('the sheet names a list only with the count the build made, and a count token never reaches a page', async () => {
  const { fillSheet, searchSheet, SHEET_LISTS } = await import('../shared/discover/discover-parts.mjs');
  const html = searchSheet({ icons: { search: '<svg></svg>', close: '' } });
  assert.match(html, /data-n="\{\{cn:the-stoics\}\}"/);
  const out = fillSheet(html, { counts: { startups: 1234 }, lists: { 'the-stoics': 7 } });
  assert.match(out, /href="\/collection\/the-stoics" data-words="stoic stoics stoicism" data-n="7">The Stoics/);
  assert.match(out, /href="\/collection\/modern-stoic-path" data-words="[^"]+" data-n="" data-path="">/); // not built: no count, never named
  assert.match(out, /data-n="1,234"/);
  assert.doesNotMatch(out, /\{\{|<!--gn:/);
  assert.ok(SHEET_LISTS.every((l) => l.words.length));
});

test('Vera on #478: no heading inside the listbox’s tree, "Searching" moves nothing, typing paints inside 150 ms', async () => {
  const { readFileSync } = await import('node:fs');
  const js = readFileSync(new URL('../shared/discover/search-sheet.js', import.meta.url), 'utf8');
  assert.match(js, /h\.setAttribute\('aria-hidden', 'true'\);/);
  assert.match(js, /timer = setTimeout\(run, 80\);/);
  const css = readFileSync(new URL('../shared/discover/menu.css', import.meta.url), 'utf8');
  assert.match(css, /\.ss-res\{position:relative;padding-top:20px\}/);
  assert.match(css, /\.ss-wait\{position:absolute;top:0;left:0;margin:0;/);
  assert.match(css, /\.ss-res > \.ss-wait \+ \* > \.ss-g:first-child\{margin-top:0\}/);
});

test('S3: in the sheet a sentence leads with Ask Stoa, and See all results stays last (Juno, DZ-5)', async () => {
  const { readFileSync } = await import('node:fs');
  const js = readFileSync(new URL('../site/search-sheet.js', import.meta.url), 'utf8');
  assert.match(js, /const sentence = q\.split\(\/\\s\+\/\)\.filter\(Boolean\)\.length >= 4 && !got\.strong && !\(got\.authors \|\| \[\]\)\.length;/);
  assert.match(js, /`Ask Stoa: “\$\{q\}”`/);
  assert.match(js, /box\.append\(\.\.\.\(ask \? \[ask\] : \[\]\), \.\.\.groups, rowsOf\('ss-end', end\)\);/);
  assert.doesNotMatch(js, /'Ask in your own words'\)\)\);/);
});
