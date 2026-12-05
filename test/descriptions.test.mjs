// WS-23 §3.6 (Theo): sourced book descriptions, data/catalog/descriptions.jsonl. Each is a quote of at most
// 120 words (the publisher's back-cover copy) from a prize body, the publisher or Open Library, with its page and fetch time. Never generated,
// never from Amazon, Goodreads or a review site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DESCRIPTION_MAX_WORDS } from '../scripts/catalog.mjs';

const lines = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const ids = new Set(lines('../data/catalog/works.jsonl').map((w) => w.id));
const rows = lines('../data/catalog/descriptions.jsonl');

test('every description is a cited quote of at most 120 words about a catalog book', () => {
  const seen = new Set();
  for (const r of rows) {
    assert.ok(ids.has(r.id), `${r.id} is in works.jsonl`);
    assert.ok(!seen.has(r.id), `${r.id} has one description`);
    seen.add(r.id);
    assert.equal(r.kind, 'quote', r.id);
    assert.ok(['prize', 'publisher', 'loc', 'wikipedia', 'openlibrary', 'googlebooks', 'hardcover', 'apple'].includes(r.source), r.id);
    assert.ok(r.text.trim() && r.text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length <= DESCRIPTION_MAX_WORDS, `${r.id}: at most ${DESCRIPTION_MAX_WORDS} words`);
    assert.match(r.url, /^https:\/\//, r.id);
    // The same check the build's indexing uses (catalog.mjs words(): dashes count), so the two counts never disagree (Vera, #527).
    assert.equal(quoteProblem(r, DESCRIPTION_MAX_WORDS), null, `${r.id}: quoteProblem at ${DESCRIPTION_MAX_WORDS} words`);
    // Two sentences run together ("psychology.The") means a lost paragraph break in the fetch (Vera, #524).
    assert.doesNotMatch(r.text, /\p{Ll}{2}[.!?]\p{Lu}\p{Ll}/u, `${r.id}: sentences run together`);
    // A trim that stopped at an initial ("Herbert P.", "George W.") leaves half a sentence (Vera, #536).
    for (const p of r.text.split('\n\n')) assert.doesNotMatch(p, /(?:^|\s)(?:\p{Lu}|vs)\.$/u, `${r.id}: ends mid-sentence`);
    // Edition and format copy describes a printing, not the book (Vera B's scan, Nov 14).
    assert.doesNotMatch(r.text, /\b(?:new|updated|revised|anniversary|paperback|special|expanded) edition\b|\bnew (?:preface|foreword|afterword|introduction|conclusion)\b|\bnow (?:available )?(?:in paperback|as an e-?book)\b/i, `${r.id}: edition or format copy`);
    assert.doesNotMatch(r.url, /amazon\.|goodreads\.|kirkusreviews\.com\/book-reviews|bookbrowse|supersummary/i, r.id);
    // Batch 21: publisher copy reached through the Library of Congress record says so ("Excerpt from the publisher, via the Library of Congress").
    if (r.source === 'hardcover') { assert.equal(r.label, '', r.id); assert.equal(r.backfill, true, `${r.id}: marked for backfill`); assert.match(r.url, /^https:\/\/hardcover\.app\/books\/[a-z0-9-]+$/, r.id); }
    else if (r.source === 'apple') { assert.equal(r.label, 'Description from Apple Books', r.id); assert.match(r.url, /^https:\/\/books\.apple\.com\/[a-z]{2}\/(?:book|audiobook)\/[^?#\s]*\/id\d+$/, r.id); assert.equal(String(r.apple_id), r.url.match(/\/id(\d+)$/)[1], `${r.id}: apple_id matches its url`); }
    else assert.match(r.label || '', /^(?:From |Excerpt from Wikipedia$|Excerpt from the publisher, via the Library of Congress$)/, r.id);
    if (/via the Library of Congress$/.test(r.label)) assert.match(r.url, /^https:\/\/lccn\.loc\.gov\/\d+$/, `${r.id}: links the lccn record`);
    assert.match(r.fetched, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/, r.id);
  }
});

// CLAUDE.md rule 6 (Vera and Forge, Nov 14): from batch 9 on, each row carries its terms status, the hash of the page
// it was fetched from (as fetch-log.jsonl recorded it) and the hash of its own text after NFC, so drift shows without a re-fetch.
import { createHash } from 'node:crypto';
test('publisher, Wikipedia and Open Library rows carry terms, page_sha256 and a text_sha256 that matches their text', () => {
  const recent = rows.filter((r) => r.batch >= 9);
  assert.ok(recent.length > 0);
  for (const r of recent) {
    assert.equal(r.terms, { wikipedia: 'cc-by-sa-4.0', openlibrary: 'openlibrary-quote', loc: 'loc-catalog-summary' }[r.source] || 'publisher-quote', r.id);
    assert.match(r.page_sha256 || '', /^[0-9a-f]{64}$/, r.id);
    assert.equal(r.text_sha256, createHash('sha256').update(r.text.normalize('NFC')).digest('hex'), `${r.id}: text unchanged since the fetch`);
  }
});

// The book page shows each one in About the book, as a quote with its source linked; books without a row show
// nothing new. Discover rows never carry these quotes (Juno).
import { existsSync } from 'node:fs';
import { GALLERY_ONLY } from './mode.mjs';
import { descriptionLine, SHOWN_SOURCES, hardcoverScreen } from '../scripts/books.mjs';

test('descriptionLine: About this book, a <blockquote cite> with no drawn quote marks and never an ellipsis, then the source (F.2, Nt4-J1)', () => {
  const r = { text: 'A history of the land between.', source: 'publisher', label: 'From the publisher', url: 'https://example.org/b' };
  assert.equal(
    descriptionLine(r).trim(),
    '<section class="about" aria-labelledby="about-title"><h2 class="sh" id="about-title">About this book</h2><blockquote class="desc" cite="https://example.org/b"><p>A history of the land between.</p></blockquote><p class="about-src"><a href="https://example.org/b" rel="noopener">From the publisher<span aria-hidden="true">&nbsp;↗</span></a></p></section>',
  );
  assert.doesNotMatch(descriptionLine({ ...r, partial: true }), /…/, 'a stray partial flag never draws an ellipsis');
  assert.equal(descriptionLine(undefined), '');
  assert.match(descriptionLine({ ...r, source: 'openlibrary', label: 'From Open Library' }), /From Open Library/, 'Open Library shows when it is the only source (Juno, Nov 16)');
  assert.equal(descriptionLine({ ...r, source: 'prize', label: 'From the prize' }), '', 'prize citations stay in the data');
  // The publisher's own words stay as they are, inner quotes included; Open Library's JSON record becomes its page.
  assert.match(descriptionLine({ ...r, text: 'The oath to "do no harm" holds', url: 'https://openlibrary.org/works/OL1W.json' }), /<p>The oath to &quot;do no harm&quot; holds<\/p><\/blockquote><p class="about-src"><a href="https:\/\/openlibrary\.org\/works\/OL1W" rel="noopener">/);
});

test('every book with a publisher, Wikipedia or Open Library description shows About this book once; prize text never shows (Juno #343, Nov 16)', { skip: GALLERY_ONLY }, () => {
  const page = (id) => new URL(`../site/book/${id}/index.html`, import.meta.url);
  // Apple rows show with Apple's badge, credited "Description from Apple Books" (apple-badge.test.mjs has the rules).
  const shown = (x) => SHOWN_SOURCES.has(x.source) || x.source === 'apple';
  for (const r of rows.filter((x) => x.source === 'apple')) {
    const html = readFileSync(page(r.id), 'utf8');
    assert.equal((html.match(/<section class="about"/g) || []).length, 1, r.id);
    assert.ok(html.includes(`<a href="${r.url.replaceAll('&', '&amp;')}" rel="noopener">Description from Apple Books`), `${r.id}: Apple credit`);
    assert.match(html, /<p class="apple-b"><a href="https:\/\/books\.apple\.com\//, `${r.id}: Apple badge`);
  }
  for (const r of rows.filter((x) => !shown(x))) assert.doesNotMatch(readFileSync(page(r.id), 'utf8'), /class="about"/, `${r.id}: ${r.source} hidden`);
  for (const r of rows.filter((x) => SHOWN_SOURCES.has(x.source))) {
    const html = readFileSync(page(r.id), 'utf8');
    assert.equal((html.match(/<section class="about"/g) || []).length, 1, r.id);
    assert.equal((html.match(/<blockquote class="desc"/g) || []).length, 1, `${r.id}: one description`);
    assert.ok(html.indexOf('<section class="about"') > html.indexOf('class="w sec bk-body"'), `${r.id}: in the body`);
    const url = r.url.replace(/^(https:\/\/openlibrary\.org\/works\/OL\d+W)\.json$/, '$1').replaceAll('&', '&amp;').replaceAll("'", '&#39;'); // the page escapes both in attributes ("The_Caliph's_House")
    if (r.source === 'hardcover') { assert.doesNotMatch(html, /hardcover\.app|about-src/, `${r.id}: no Hardcover credit or link`); continue; }
    assert.ok(html.includes(`<a href="${url}" rel="noopener">${r.label}`), r.id);
    if (r.partial) assert.match(html, /<blockquote class="desc" cite="[^"]+"><p>[^<]*…<\/p>/, r.id);
    // The source's own words, as they are: no quotation marks of ours around them.
    if (!/^["“]/.test(r.text.trim())) assert.doesNotMatch(html, /<blockquote class="desc"[^>]*><p>“/, `${r.id}: no drawn quote marks`);
  }
  const described = new Set(rows.map((r) => r.id));
  for (const id of ['spqr', 'the-guns-of-august', 'team-of-rivals']) if (!described.has(id) && existsSync(page(id))) assert.doesNotMatch(readFileSync(page(id), 'utf8'), /class="about"/, id);
});

// Back-cover copy of up to 120 words. A blank line in the publisher's text starts a new paragraph.
import { indexable, quoteProblem, shownText } from '../scripts/catalog.mjs';

test('descriptionLine: a blank line in the text gives one <p> per paragraph, inside one quote', () => {
  const r = { text: 'First paragraph.\n\nSecond paragraph.', source: 'publisher', label: 'From the publisher', url: 'https://example.org/b' };
  assert.match(descriptionLine(r), /<blockquote class="desc" cite="https:\/\/example\.org\/b"><p>First paragraph\.<\/p><p>Second paragraph\.<\/p><\/blockquote>/);
});

test('a publisher quote of up to 120 words counts toward indexable; one longer does not', () => {
  const quote = (n) => ({ text: Array(n).fill('word').join(' ') + '.', source: 'publisher', url: 'https://example.org/b' });
  const w = { shelf: true };
  assert.equal(indexable(w, { quote: quote(DESCRIPTION_MAX_WORDS), own: true }), true);
  assert.equal(indexable(w, { quote: quote(DESCRIPTION_MAX_WORDS + 1), own: true }), false);
  assert.equal(quoteProblem(quote(61)), 'description-too-long', "a work's own description field keeps its 60-word limit");
});

// Juno, 02:19 UTC Nov 21: the Library of Congress's catalogue summary where no other source is found, verbatim, credited
// "From the Library of Congress" and linked to the book's lccn.loc.gov record. Jacket copy LoC quotes is never used.
test('Library of Congress rows link the lccn record, carry the summary as written, and never quoted jacket copy', () => {
  for (const r of rows.filter((x) => x.source === 'loc')) {
    assert.match(r.url, /^https:\/\/lccn\.loc\.gov\/\d+$/, r.id);
    assert.ok(['From the Library of Congress', 'Excerpt from the Library of Congress'].includes(r.label), r.id);
    assert.doesNotMatch(r.text, /--\s*(?:book jacket|publisher|provided by|from publisher)|provided by (?:the )?publisher|\[[^\]]*\]\s*$/i, `${r.id}: quoted jacket or publisher copy, or a cataloguer's note`);
    assert.match(r.text.trim(), /[.!?]$/, `${r.id}: whole sentences`);
  }
  const r = { text: 'Traces a rivalry.', source: 'loc', label: 'From the Library of Congress', url: 'https://lccn.loc.gov/2008299161' };
  assert.match(descriptionLine(r), /<a href="https:\/\/lccn\.loc\.gov\/2008299161" rel="noopener">From the Library of Congress<span aria-hidden="true">&nbsp;↗<\/span><\/a>/);
});

// Juno, 05:45 UTC Nov 16: Wikipedia's lead where no publisher text is found, as whole sentences of at most 120 words,
// "Excerpt from Wikipedia" when the lead was shortened, linked to the fetched revision and to CC BY-SA 4.0.
test('Wikipedia rows cite the fetched revision and the licence, and say Excerpt when the lead was shortened', () => {
  for (const r of rows.filter((x) => x.source === 'wikipedia')) {
    assert.match(r.url, /^https:\/\/en\.wikipedia\.org\/w\/index\.php\?title=[^&]+&oldid=\d+$/, `${r.id}: the fetched revision`);
    assert.ok(r.url.endsWith(`oldid=${r.revision_id}`), r.id);
    assert.equal(r.license, 'CC BY-SA 4.0', r.id);
    assert.equal(r.license_url, 'https://creativecommons.org/licenses/by-sa/4.0/', r.id);
    assert.ok(['From Wikipedia', 'Excerpt from Wikipedia'].includes(r.label), r.id);
    assert.equal(r.text_sha256, createHash('sha256').update(r.text.normalize('NFC')).digest('hex'), r.id);
    assert.match(r.text.trim(), /[.!?”"’)]$/, `${r.id}: ends at a sentence boundary`);
    assert.doesNotMatch(r.text, /\[(?:\d+|citation needed)\]|https?:\/\/|^#|\(ISBN/m, `${r.id}: no citation marks, links or markup`);
  }
  for (const r of rows.filter((x) => x.source === 'openlibrary')) assert.match(r.url, /^https:\/\/openlibrary\.org\/works\/OL\d+W(?:\.json)?$/, r.id);
});

// Google Books: the volume's own description, credited and linked to that volume, under the API terms.
test('Google Books rows link their volume, say From Google Books and carry the API terms', () => {
  for (const r of rows.filter((x) => x.source === 'googlebooks')) {
    assert.match(r.url, /^https:\/\/books\.google\.com\/books\?id=[\w-]+$/, r.id);
    assert.equal(r.url, `https://books.google.com/books?id=${r.volume_id}`, r.id);
    assert.equal(r.label, 'From Google Books', r.id);
    assert.equal(r.terms, 'googlebooks-api', r.id);
    assert.equal(r.text_sha256, createHash('sha256').update(r.text.normalize('NFC')).digest('hex'), r.id);
  }
  assert.match(descriptionLine({ text: 'A book about things.', source: 'googlebooks', label: 'From Google Books', url: 'https://books.google.com/books?id=abc' }), /From Google Books/);
});

test('descriptionLine: a Wikipedia quote names its licence after the credit, and never shows without it', () => {
  const r = { text: 'A book about things.', source: 'wikipedia', label: 'Excerpt from Wikipedia', url: 'https://en.wikipedia.org/w/index.php?title=X&oldid=1', license: 'CC BY-SA 4.0', license_url: 'https://creativecommons.org/licenses/by-sa/4.0/' };
  assert.match(descriptionLine(r), /<p class="about-src"><a href="https:\/\/en\.wikipedia\.org\/w\/index\.php\?title=X&amp;oldid=1" rel="noopener">Excerpt from Wikipedia<span aria-hidden="true">&nbsp;↗<\/span><\/a>, <a href="https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/" rel="noopener license">CC BY-SA 4\.0<\/a><\/p>/);
  assert.equal(descriptionLine({ ...r, license_url: '' }), '');
});

// Juno on #635: a credit line joins its parts with a comma, never a middle dot ("From Wikipedia ↗, CC BY-SA 4.0").
test('no built book page has a middle dot in its description credit line', { skip: GALLERY_ONLY }, () => {
  const dir = new URL('../site/book/', import.meta.url);
  let seen = 0;
  for (const id of readdirSync(dir)) {
    const f = new URL(`${id}/index.html`, dir);
    if (!existsSync(f)) continue;
    const m = readFileSync(f, 'utf8').match(/<p class="about-src">[\s\S]*?<\/p>/);
    if (!m) continue;
    seen++;
    assert.ok(!m[0].includes(' · ') && !m[0].includes('&middot;'), `${id}: ${m[0]}`);
  }
  assert.ok(seen > 1000, `credit lines checked (${seen})`);
});

// Vera B's #660 scan: library cataloguers' credits ("--BOOK JACKET", "-- Provided by publisher.", a bare "--" or "^")
// and the quote they leave open never reach a page, for every source; the stored text stays as fetched.
test('no shown description ends with a cataloguer credit or keeps an unmatched quote (Vera B, #660)', () => {
  assert.equal(shownText('"A history of the land between."--BOOK JACKET'), 'A history of the land between.');
  assert.equal(shownText('A life in 2014"--'), 'A life in 2014');
  assert.equal(shownText('Plain text. -- Provided by publisher.'), 'Plain text.');
  assert.equal(shownText('Text.^'), 'Text.');
  assert.equal(shownText('He said "no" and left.'), 'He said "no" and left.');
  // Other wordings in the catalog (Vera B's re-scan at d320a11).
  for (const tail of ['-- Back cover.', '”--Dust jacket flap.', '”--Publisher’s website.', '”--[book jacket].', '-- publisher’s statement.', '--publisher marketing.', '”--P. of cover.', '--AMAZON.', '”--Amazon.com.', '”--NoveList.', '”--Inside dust jacket', '” -- inside front jacket flap.', '”--Wikipedia.', '”--From Book flap.', '-- from cover.', '”--Internet.', '”--Page 4 of cover.', '--Random House Publishing', '-- ‡c From back cover.'])
    assert.equal(shownText(`“A whole sentence.${tail}`), 'A whole sentence.', tail);
  // Real endings with a dash stay as they are.
  const end = { 'huna-elgendy': '”—We Will Remain Here.', 'long-for-this-world-weiner': 'And if we could--would we want to?', 'spiders-of-allah-hider': 'holy wars--from Israel to Iraq.', 'sound-of-a-wild-snail-eating-bailey': '"Neohelix albolabris"--A common woodland snail.', 'little-book-of-currency-trading-lien': 'how it works-- and how you can profit from it.', 'franklin-d-roosevelt-and-the-new-deal-leuchtenburg': 'transformation--for our time and for all time.', 'curious-mind-grazer': 'curiosity--can change your life"' };
  for (const [id, tail] of Object.entries(end)) {
    const r = rows.find((x) => x.id === id);
    if (r) assert.ok(shownText(r.text).endsWith(tail), `${id} keeps its own ending`);
  }
  for (const r of rows) {
    const t = shownText(r.text);
    assert.ok(t.length > 0, r.id);
    assert.doesNotMatch(t, /[-–—]{1,2}\s*(?:‡\w\s*)?\[?(?:(?:taken |adapted )?from\s+)?(?:the\s+)?(?:(?:inside|back|front)\s+(?:of\s+)?)*(?:(?:dust\s+|book\s+)?(?:jacket|cover|flap)(?:\s+flap)?|p(?:age|\.)\s*\[?\d*\]?\s*of\s+cover|amazon(?:\.com)?|novelist|internet|wikipedia|random house publishing|publishers?(?:['’]s)?(?:\s+(?:web\s*site|website|description|statement|marketing))?|provided by (?:the )?publisher)\]?\.?$|[-–—]{2}$|\^$/i, `${r.id}: credit tail shown`);
    assert.doesNotMatch(t, /^(?:[^.!?]{1,40} -- ){4}/, `${r.id}: a table of contents, not a description`);
    // The quote a cataloguer opened the summary with (a quote the source left open mid-text is the source's own).
    if (/^["“]|["”]$/.test(t)) assert.equal((t.match(/"/g) || []).length % 2, 0, `${r.id}: unmatched quote shown`);
  }
});

// Hardcover rows: a stopgap, marked for backfill with publisher copy.
test('Hardcover rows show the text with no credit line or link, and only while marked for backfill', () => {
  const r = { text: 'A book about things.', source: 'hardcover', label: '', url: 'https://hardcover.app/books/x', backfill: true };
  const h = descriptionLine(r);
  assert.match(h, /<blockquote class="desc"><p>A book about things\.<\/p><\/blockquote><\/section>/);
  assert.doesNotMatch(h, /about-src|hardcover|cite=/);
  assert.equal(descriptionLine({ ...r, backfill: false }), '');
  for (const x of rows.filter((y) => y.source === 'hardcover')) assert.match(x.terms, /^hardcover-ugc: /, x.id);
});

test('Hardcover gap text carries no jacket matter: blurbs, praise, edition notes or contents (Vera A, #673)', () => {
  assert.ok(hardcoverScreen('A "lively, fast-paced history" (Adam Hochschild, bestselling author of American Midnight) of anarchism.'));
  assert.ok(hardcoverScreen('This edition features a new translation of both texts.'));
  assert.ok(hardcoverScreen('Table of Contents: 1. The Start'));
  assert.ok(hardcoverScreen("'Remarkable.' Max Hastings, THE SUNDAY TIMES"));
  assert.ok(hardcoverScreen('THE SUNDAY TIMES BESTSELLER A history.'));
  assert.ok(hardcoverScreen('Winner, Bancroft Prize. A history.'));
  assert.equal(hardcoverScreen('A history of the anarchist movement in America and the state that rose to crush it.'), false);
  const rows = readFileSync('data/catalog/descriptions.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.source === 'hardcover');
  const bad = rows.filter((r) => hardcoverScreen(r.text)).map((r) => r.id);
  assert.deepEqual(bad, [], 'screened rows must be dropped from the data, not just hidden');
  const vera = ['african-and-caribbean-people-in-britain-adi', 'alexander-the-great-arrian', 'american-anarchy-willrich', 'among-schoolchildren-kidder'];
  for (const id of vera) assert.ok(!rows.some((r) => r.id === id), id);
});
