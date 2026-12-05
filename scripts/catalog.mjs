// The catalog tier (D-S2-1, PLAN.md row 2): ingested works from data/catalog/works.jsonl, the
// contract in ingest/SCHEMA.md (Ledger). One line per WORK. Unlike the curated Picks, a bad line never
// stops the build: it's set aside with its reason (the build prints the count and `--report` lists
// them), so one odd record can't block a deploy.
//
// What a catalog work gets on the site: a page at /book/<id> (flat, so a change of subject costs no
// redirect), noindex until it carries something a reader can't get from a bare catalog card
// (a sourced description, sourced recognition, or Picks status).

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { coverOf, validCover } from './covers.mjs';
import { titleMatches, verifiedIsbn10, isbn13 as validIsbn13, isbn10 as toIsbn10 } from './buy.mjs';

/**
 * The 13 subjects (WS-19 subjects v2: lives, mind and the merges; WS-46 adds business), plus the ids they replaced, so a work an
 * older ingest files under biography, thinking, religion, craft or travel is still built (the Gallery maps
 * it with gallery-subject.mjs subjectOf). `stoics` is a collection only.
 */
export const CATALOG_SUBJECTS = new Set([
  'history', 'lives', 'society', 'politics', 'economics', 'science', 'technology', 'health', 'mind', 'philosophy', 'nature', 'arts', 'business',
  'biography', 'thinking', 'religion', 'craft', 'travel',
]);

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
const DATE = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/;
const HTTPS = /^https:\/\/[^\s"<>]+$/;
// A source's stand-in for a title it doesn't have yet (Vera, Nov 12: Open Library's "Untitled Kim Spear"). Such a
// record never reaches a page, whatever let it into the catalog, until a first-party title replaces it. "Untitled"
// opens the title, or the whole title is "Unknown", "No title", "TBA" and the like ("Unknown Valor" is a real book).
const PLACEHOLDER_TITLE = /^\[?\s*(untitled\b.*|unknown( title)?|title unknown|no title|n\/a|tba|tbd|to be announced|title to be (announced|confirmed))\s*\]?$/i;
export const placeholderTitle = (t) => PLACEHOLDER_TITLE.test(String(t ?? '').trim());
const words = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

/**
 * The catalog's as-of date (YYYY-MM-DD): the newest `today` among data/catalog/runs/*.json (Ledger's
 * run reports), skipping dry runs. "New" and "Recent" count back from this, never from the clock, so
 * the same data always builds the same pages. null when no run has landed yet.
 */
export function readAsOf(dir) {
  const runs = join(dir, 'runs');
  if (!existsSync(runs)) return null;
  let best = null;
  for (const f of readdirSync(runs)) {
    if (!f.endsWith('.json')) continue;
    try {
      const r = JSON.parse(readFileSync(join(runs, f), 'utf8'));
      if (r.dry_run || typeof r.today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.today)) continue;
      if (!best || r.today > best) best = r.today;
    } catch {
      // a half-written report is skipped, never fatal
    }
  }
  return best;
}

/** The newest real ingest run (data/catalog/runs/*.json, dry runs skipped): { run, today, finished }, or null. */
export function readLastRun(dir) {
  const runs = join(dir, 'runs');
  if (!existsSync(runs)) return null;
  let best = null;
  for (const f of readdirSync(runs)) {
    if (!f.endsWith('.json')) continue;
    try {
      const r = JSON.parse(readFileSync(join(runs, f), 'utf8'));
      if (r.dry_run || typeof r.today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.today)) continue;
      const finished = typeof r.finished === 'string' ? r.finished : null;
      if (!best || r.today > best.today || (r.today === best.today && (finished || '') > (best.finished || ''))) best = { run: r.run || f.slice(0, -5), today: r.today, finished };
    } catch {
      // a half-written report is skipped, never fatal
    }
  }
  return best;
}

/**
 * Catalog freshness (web sprint AC J17 c2): when the catalog was last ingested, and how many works
 * that run or a later hand fix added or changed. Dates come from the records (first_ingested,
 * last_changed), never from the clock, so the same data builds the same file.
 */
export function freshness(works, run) {
  const latest = works.reduce((d, w) => (typeof w.last_changed === 'string' && w.last_changed > d ? w.last_changed : d), '');
  const since = run?.today || latest || null;
  const added = since ? works.filter((w) => typeof w.first_ingested === 'string' && w.first_ingested >= since).length : 0;
  const changed = since ? works.filter((w) => typeof w.last_changed === 'string' && w.last_changed >= since && !(w.first_ingested >= since)).length : 0;
  return { v: 1, last_ingest: run ? { run: run.run, date: run.today, finished: run.finished } : null, last_change: latest || null, works: works.length, since, added, changed };
}

/** Reads data/catalog/works.jsonl, or '' when there is none yet. */
export function readCatalog(dir) {
  if (!existsSync(join(dir, 'works.jsonl'))) return '';
  const text = readFileSync(join(dir, 'works.jsonl'), 'utf8');
  return onlySubjects(text, readPublish(dir));
}

/**
 * data/catalog/PUBLISH: which subjects' catalog works are published (D-S2-6 fallback: publish only the
 * subjects whose QA samples pass). One subject id a line, '#' comments allowed; `*` means every
 * subject. No file means every subject. An empty list publishes nothing.
 */
export function readPublish(dir) {
  const f = join(dir, 'PUBLISH');
  if (!existsSync(f)) return null;
  const ids = readFileSync(f, 'utf8').split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
  return ids.includes('*') ? null : new Set(ids);
}

/**
 * Keeps the works whose home subject is allowed, and drops `also` subjects that aren't, so no page of
 * an unpublished subject is built. A line that doesn't parse is kept for parseCatalog to set aside.
 */
export function onlySubjects(text, allow) {
  if (!allow) return text;
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let w;
    try {
      w = JSON.parse(line);
    } catch {
      out.push(line);
      continue;
    }
    if (!allow.has(w?.subjects?.home)) continue;
    const also = (w.subjects.also || []).filter((s) => allow.has(s));
    out.push(also.length === (w.subjects.also || []).length ? line : JSON.stringify({ ...w, subjects: { ...w.subjects, also } }));
  }
  return out.length ? `${out.join('\n')}\n` : '';
}

/**
 * Checks one parsed record against the contract. Returns a reason code, or null when it can be shown.
 * Only what the site renders or links is checked; QA-only fields (classification, raw) are not.
 */
// isbn: keys are works hand-built from publisher metadata when Open Library has no record (Theo, Nov 8).
export function problem(w) {
  if (!w || typeof w !== 'object') return 'not-an-object';
  if (typeof w.id !== 'string' || !SLUG.test(w.id)) return 'bad-id';
  if (typeof w.key !== 'string' || !/^(ol:OL\d+W|wd:Q\d+|prize:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?|isbn:97[89]\d{10})$/.test(w.key)) return 'bad-key';
  if (typeof w.title !== 'string' || !w.title.trim()) return 'no-title';
  if (placeholderTitle(w.title)) return 'placeholder-title';
  if (!Array.isArray(w.authors) || !w.authors.length || w.authors.some((a) => typeof a?.name !== 'string' || !a.name.trim())) return 'no-author';
  const fp = w.first_published;
  if (!fp || !Number.isInteger(fp.year) || fp.year < -3000 || fp.year > 2100) return 'no-first-published';
  if (fp.date != null && (!DATE.test(fp.date) || Number(fp.date.slice(0, 4)) !== fp.year)) return 'bad-first-published';
  if (!w.subjects || !CATALOG_SUBJECTS.has(w.subjects.home)) return 'unknown-subject';
  if ((w.subjects.also || []).some((s) => !CATALOG_SUBJECTS.has(s))) return 'unknown-subject';
  if (!Array.isArray(w.provenance) || !w.provenance.length) return 'no-provenance';
  if (w.provenance.some((p) => typeof p?.source !== 'string' || typeof p?.record !== 'string')) return 'bad-provenance';
  if (w.cover != null && !validCover(w.cover)) return 'bad-cover';
  if (w.description != null) {
    const bad = quoteProblem(w.description);
    if (bad) return bad;
  }
  if (w.recognition != null) {
    if (!Array.isArray(w.recognition)) return 'bad-recognition';
    for (const r of w.recognition) {
      if (typeof r?.prize !== 'string' || !Number.isInteger(r.year) || !['winner', 'shortlist', 'longlist', 'finalist'].includes(r.status) || !HTTPS.test(r.url || '')) return 'bad-recognition';
    }
  }
  return null;
}

/** The longest publisher description a book page quotes (back-cover copy, about 120 words). */
export const DESCRIPTION_MAX_WORDS = 120;

/**
 * A description as a page shows it. Library cataloguers end some Open Library and Library of Congress summaries with
 * a credit ("--BOOK JACKET", "-- Provided by publisher.", "--Page [4] of cover.", a bare "--" or "^"), often after a
 * quote mark that opens the summary and never closes. Those are dropped when shown; the stored text stays verbatim,
 * so its text_sha256 still matches the fetch (Vera B, #660).
 */
const CREDIT_TAIL = /\s*[-–—]{1,2}\s*(?:‡\w\s*)?\[?(?:(?:taken |adapted )?from\s+)?(?:the\s+)?(?:(?:inside|back|front)\s+(?:of\s+)?)*(?:(?:dust\s+|book\s+)?(?:jacket|cover|flap)(?:\s+flap)?|p(?:age|\.)\s*\[?\d*\]?\s*of\s+cover|amazon(?:\.com)?|novelist|internet|wikipedia|random house publishing|publishers?(?:['’]s)?(?:\s+(?:web\s*site|website|description|statement|marketing))?|provided by (?:the )?publisher)\]?\.?\s*$/i;
export function shownText(text) {
  let t = String(text || '').trim();
  for (;;) {
    const u = t.replace(CREDIT_TAIL, '').replace(/\s*[-–—]{2}\s*$/, '').replace(/\s*\^\s*$/, '').trim();
    if (u === t) break;
    t = u;
  }
  // The quote mark the credit's summary opened with, left without its close.
  const straight = (t.match(/"/g) || []).length;
  if (straight % 2 === 1) {
    if (t.startsWith('"')) t = t.slice(1).trim();
    else if (t.endsWith('"')) t = t.slice(0, -1).trim();
  }
  const open = (t.match(/“/g) || []).length;
  const close = (t.match(/”/g) || []).length;
  if (open > close && t.startsWith('“')) t = t.slice(1).trim();
  else if (close > open && t.endsWith('”')) t = t.slice(0, -1).trim();
  // A pair that wraps the whole summary, and no other quote marks in it, is the cataloguer's quoting, not the source's.
  if (/^"[^"]*"$/.test(t) || /^“[^“”]*”$/.test(t)) t = t.slice(1, -1).trim();
  return t;
}


/**
 * The one check for a sourced quote, a work's own `description` or a descriptions.jsonl row (Atlas, Nov 13): text, a
 * source name, an https page, at most 60 words. null when it passes, else the validate() reason.
 */
export function quoteProblem(d, max = 60) {
  if (!d || typeof d.text !== 'string' || !d.text.trim() || typeof d.source !== 'string' || !d.source.trim() || !HTTPS.test(d.url || '')) return 'bad-description';
  if (words(d.text) > max) return 'description-too-long';
  return null;
}

/**
 * PLAN.md §3: indexed only with a sourced description, sourced recognition, or as a Pick. A search-only work
 * (`shelf: false`, Theo's gate) is never indexed, whatever else it carries.
 * A sourced quote from descriptions.jsonl (`quote`, the row the page shows) counts only when the page also carries
 * Stoa's own content (`own`: genre reasons, evidence or a like-list), so a page whose only prose is a publisher's
 * blurb, copied on every bookshop, stays noindex (Atlas, Forge, Nov 13).
 */
export const indexable = (w, { quote = null, own = false } = {}) =>
  w.shelf !== false && Boolean(w.pick || w.description || w.recognition?.length || (own && quote && !quoteProblem(quote, DESCRIPTION_MAX_WORDS)));

/**
 * data/catalog/edition-skip.tsv (Theo, Juno R3-32): young-readers editions Open Library files under adult works (
 * Nov 14: no children's books). Header first: edition, isbn13 (";"-joined), work, reason, source_url. Returns the
 * listed OL edition keys and ISBN-13s.
 */
export function readEditionSkip(file = new URL('../data/catalog/edition-skip.tsv', import.meta.url)) {
  const keys = new Set();
  const isbns = new Set();
  if (!existsSync(file)) return { keys, isbns };
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim() || line.startsWith('#') || line.startsWith('edition\t')) continue;
    const [edition, isbn13] = line.split('\t');
    if (edition) keys.add(edition.trim());
    for (const i of (isbn13 || '').split(';')) if (i.trim()) isbns.add(i.trim());
  }
  return { keys, isbns };
}
let skipCache = null;
const editionSkip = () => (skipCache ??= readEditionSkip());

/**
 * A work without its listed editions (young-readers adaptations, or a record that misdescribes the book), matched by
 * edition key or by any listed ISBN-13 (OL sometimes files one ISBN under a second key). They leave Editions, the buy
 * edition and ISBN search alike. A listed edition goes even when it is the work's only one: each row is a checked,
 * first-party call, and Vibe's only OL record misdescribes it (Theo, BOTM-VIBE, Nov 15). The page then shows no
 * Editions, and its buy comes from buy-pins.tsv.
 */
export function withoutSkipped(w, skip = editionSkip(), clear = editionClear()) {
  const listed = (set, e) => set.keys.has(e?.key) || (e?.isbn13 || []).some((i) => set.isbns.has(i));
  // R3-52: a children's-imprint edition never shows on an adult book unless Theo has cleared it (edition-clear.tsv).
  const hit = (e) => listed(skip, e) || (CHILDRENS_IMPRINT.test(e?.publisher || '') && !listed(clear, e));
  const all = Array.isArray(w.editions) ? w.editions : [];
  const editions = all.filter((e) => !hit(e));
  const gone = new Set([...skip.isbns, ...all.filter(hit).flatMap((e) => e.isbn13 || [])]);
  const ids = w.ids?.isbn13 ? { ...w.ids, isbn13: w.ids.isbn13.filter((i) => !gone.has(i)) } : w.ids;
  if (editions.length === all.length && ids?.isbn13?.length === w.ids?.isbn13?.length) return w;
  return { ...w, editions, ...(ids ? { ids } : {}) };
}

/** Publishers that are children's imprints by name (Juno R3-52). */
export const CHILDRENS_IMPRINT = /children['’]?s|young readers?|juvenile|\bkids\b/i;

/**
 * data/catalog/edition-clear.tsv (Theo): children's-imprint editions checked and cleared for an adult book, such as UK
 * Bodley Head ISBNs that Open Library files under "Random House Children's Books". Same columns as edition-skip.tsv.
 */
export function readEditionClear(file = new URL('../data/catalog/edition-clear.tsv', import.meta.url)) {
  return readEditionSkip(file);
}
let clearCache = null;
const editionClear = () => (clearCache ??= readEditionClear());

/** Only what pages need. `signal` and `classification` never leave this module (SCHEMA.md). */
function forSite(work) {
  const w = withoutSkipped(work);
  const { signal, classification, ...rest } = w;
  const { pages, ...kept } = rest;
  const shown = shownPages(pages);
  return { ...kept, ...(shown ? { pages: shown } : {}), provenance: oneRowEach(w.provenance), subtitle: plainSubtitle(w.subtitle), first_published: shownFirst(w.first_published), buy: pinnedBuy(w, buyEdition(w.editions, w, editionTitles())) };
}

/**
 * data/catalog/buy-pins.tsv (Theo, Nov 9): an English print edition for a work, by exact ISBN-13 from its publisher's
 * page (source_url), for works whose catalog editions give no verified buy ("Buy on Amazon"
 * opens the book itself, never a search, so a work with no verified edition shows no button). Columns, tab-separated,
 * header first: work_id, isbn13, format, source_url, note, prefer. A pin never replaces a verified catalog buy, except a
 * row whose prefer column is "us": the US print edition wins over a verified UK one (Iris and Atlas, Nov 9: prefer US
 * editions). A 979- ISBN has no ISBN-10: such a work (or one with no ISBN) takes an asin column instead, read off the
 * untagged amazon.com product page listed in source_url (WS-61, Atlas, Nov 9). An ASIN row carries the Amazon page's title in asin_title
 * (checked against the work's). It is a print edition unless its kindle_only column is "yes" and its note says no print edition exists (Iris on #306). The pin's title is the work's own: the row is that work's edition.
 */
export function parseBuyPins(text = '') {
  const lines = text.split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  const head = (lines.shift() || '').split('\t').map((h) => h.trim());
  const at = (k) => head.indexOf(k);
  const out = new Map();
  if (['work_id', 'isbn13', 'format', 'source_url'].some((k) => at(k) < 0)) return out;
  for (const l of lines) {
    const c = l.split('\t').map((x) => x.trim());
    const isbn = validIsbn13(c[at('isbn13')]);
    const ten = toIsbn10(isbn);
    const format = c[at('format')] || '';
    const source = c[at('source_url')] || '';
    if (!/^[a-z0-9-]+$/.test(c[at('work_id')] || '') || !/^https:\/\//.test(source)) continue;
    const prefer = at('prefer') >= 0 && c[at('prefer')] === 'us';
    const asin = at('asin') >= 0 ? c[at('asin')] || '' : '';
    if (asin) {
      // No 978- edition: the ASIN and the untagged amazon.com page it was read from (verifiedAsin checks both).
      const asinSource = source.split(/\s+/).find((u) => /^https:\/\/(?:www|us)\.amazon\.com\/[^?#]*$/.test(u) && u.split('/').includes(asin));
      if (ten || !/^B0[0-9A-Z]{8}$/.test(asin) || !asinSource) continue;
      // Print by default (Iris on #306). Kindle only for a book with no print edition at all: kindle_only=yes and a
      // note saying so; Vera checks every such row.
      const kindleOnly = at('kindle_only') >= 0 && c[at('kindle_only')] === 'yes' && /no print edition/i.test(c[at('note')] || '');
      if (!kindleOnly && (!format || NOT_PRINT.test(format))) continue;
      // The Amazon page's own title (asin_title), so verifiedAsin compares the work with Amazon, not with itself (Vera on #306).
      const asinTitle = at('asin_title') >= 0 ? c[at('asin_title')] || '' : '';
      if (!asinTitle) { console.warn(`buy-pins: ASIN row ${c[at('work_id')]} dropped: no asin_title (Amazon's page title)`); continue; }
      out.set(c[at('work_id')], { isbn13: isbn, isbn10: null, asin, asinSource, asinTitle, format, source, ...(kindleOnly ? { kindleOnly: true } : {}), ...(prefer ? { prefer: true } : {}) });
      continue;
    }
    if (!ten || NOT_PRINT.test(format)) continue;
    out.set(c[at('work_id')], { isbn13: isbn, isbn10: ten, format, source, ...(prefer ? { prefer: true } : {}) });
  }
  return out;
}
let pinsCache = null;
const buyPins = () => (pinsCache ??= parseBuyPins(existsSync(new URL('../data/catalog/buy-pins.tsv', import.meta.url)) ? readFileSync(new URL('../data/catalog/buy-pins.tsv', import.meta.url), 'utf8') : ''));

export function pinnedBuy(w, buy, pins = buyPins()) {
  const pin = pins.get(w.id);
  if (!pin) return buy;
  if (!pin.prefer && buy && !buy.search && buy.title && toIsbn10(buy.isbn13) && titleMatches(w, buy.title)) return buy;
  const asin = pin.asin ? { asin: pin.asin, asinSource: pin.asinSource, ...(pin.kindleOnly ? { kindleOnly: true } : {}) } : {};
  return { isbn13: pin.isbn13, isbn10: pin.isbn10, ...asin, format: pin.format, edition: null, title: pin.asinTitle || w.title, source: pin.source };
}

// The buy path (web sprint; Cooper's scripts/buy.mjs reads `buy`). Not print: audio, ebook, and
// formats nobody can buy as a book (microform, sound recordings, CD-ROM, video).
const NOT_PRINT = /audio|cassette|\bcd\b|mp3|e-?book|kindle|digital|electronic|online|epub|pdf|microform|microfiche|sound|braille|video|dvd/i;
// An edition with no language recorded counts as English only when its ISBN is in an English
// registration group (978-0, 978-1, 979-8). OL leaves language blank on many new US editions.
const ENGLISH_GROUP = /^(?:9780|9781|9798)/;

// ISBN helpers live in buy.mjs (one copy; Forge on #153). Re-exported under the names tests use.
export { validIsbn13, toIsbn10 };

const formatRank = (f) => (!f ? 2 : /paper|soft|mass market/i.test(f) ? 0 : /hard|cloth|library/i.test(f) ? 1 : 2);

// Print-on-demand and facsimile reprint mills (Cooper, discovery-loop/rec/eval/pod-publishers-cooper.md,
// plus Dodo Press). Their editions are real but poor: chosen only when nothing else is in print.
const POD = /createspace|booksurge|independently published|kessinger|nabu press|biblio(?:bazaar|life)|lulu|books llc|general books|forgotten books|creative media partners|wentworth press|legare street|franklin classics|palala press|indypublish|hansebooks|literary licensing|hardpress|andesite press|trieste publishing|leopold classic|sagwan press|arkose press|scholar'?s choice|alpha editions|gale ecco|read books|read (?:&|and) co|pomona press|echo library|dodo press|books on demand|cosimo|tandem library|econo-?clad|peter smith|diane (?:books|pub)|wildside|borgo/i;
// Library-binding and large-print houses (Cooper, 0011 review): the right book, the wrong buy.
const LARGE_PRINT = /large print|large type|thorndike|g\.?\s?k\.? hall|isis publishing|harperluxe|readhowyouwant|turtleback|sagebrush/i;
// UK editions (WS-61, Atlas, Nov 9: prefer US editions; Vera's sample put ~250 shelf books on a UK edition). Amazon.com
// sells UK imports, often slower and dearer, so among editions that are otherwise equal a non-UK one wins. A UK
// edition still links direct when it is the only verified one. Imprints and registrant prefixes of UK houses only;
// a name both sides use (Penguin Books, Bloomsbury, Collins) counts only with a UK marker (Limited, Ltd, UK, London).
// Canadian, Australian and South African imprints count the same way: not the US edition.
const UK_GENERIC = /\b(?:limited|ltd|plc)\b/i;
const UK_PUBLISHER = /\b(?:uk|london)\b|allen lane|faber|hodder|headline|sceptre|john murray|jonathan cape|chatto|bodley head|harvill|hutchinson|ebury|transworld|bantam press|fourth estate|william collins|picador|pan macmillan|pan books|\babacus\b|little, brown book group|\bconstable\b|\borion\b|weidenfeld|gollancz|canongate|profile books|granta|serpent'?s tail|atlantic books|oneworld|icon books|souvenir press|quercus|riverrun|virago|\bwh allen\b|bloomsbury continuum|penguin random house uk|random house uk|vintage uk|arrow books|corgi|penguin uk|random house business|melville house uk|\bcanada\b|mcclelland|house of anansi|longman|pimlico|polity|papermac|\bpan\b|minerva|andre deutsch|macmillan hardback|bookmarks|laurence king|pluto press|teach yourself|authentic lifestyle|tellwell|allen & unwin|magabala|jonathan ball|secker|black inc/i;
const UK_PREFIX = /^978(?:06709|0241|000|0571|07475|14088|15266|15293|14711|14721|178|180|184|191|009|0349|0330|0224|07139|07181|13998|14746|14091|07538|0297|0575|14447|14735|15299)/;
// US registrant blocks (Iris on #310): Open Library files many US ISBNs under a UK distributor's name ("Norton &
// Company Limited, W. W." on 978-0-393, "Simon & Schuster, Limited" on 978-1-4767). A US block overrides only that
// generic Limited/Ltd/plc wording and a SHARED_IMPRINT name (below), never another UK imprint name or a UK prefix. Only blocks no UK or Canadian house shares:
// not 0-14 (Penguin), 0-19 (OUP), 0-670 (Viking UK), 0-385 and 0-307 (Doubleday and Random House Canada), 0-593
// (Transworld UK) or 0-316 (Little, Brown UK) (Vera on #310). 978-0-670-9 is Penguin UK (Viking, Portfolio UK) and counts as UK.
const US_PREFIX = /^978(?:0393|14767|14516|15011|19821|07432|0684|0671|006|0375|0525|0399|0374|08050|1250|162779|0544|0547|0358|0465|15416|158648|161039|0691|0674|0300|0226|0520|0262|08129|0679|159420|14000|08021|160819|163557|0312|1324|0802)/;
// Imprint names both countries use, where the ISBN decides: Picador (Picador USA on 978-0-312 and 978-1-250, Pan
// Macmillan's Picador on UK blocks) and (Grove) Weidenfeld (Grove's US imprint on 978-0-802). 978-1-324 is Norton's
// newer block, 978-0-312 St. Martin's, 978-0-802 Grove Atlantic (Theo, UK-to-US pass 2).
const SHARED_IMPRINT = /picador|weidenfeld/gi;
const ukEdition = (e, isbn) => {
  const pub = e?.publisher || '';
  // An imprint name both countries use ("Picador USA", "Bloomsbury USA") is not UK when the string says so.
  const saysUs = /\b(?:usa|u\.s\.a?\.?|america|new york)\b/i.test(pub);
  const named = US_PREFIX.test(isbn) ? pub.replace(SHARED_IMPRINT, '') : pub;
  return UK_PREFIX.test(isbn) || (UK_PUBLISHER.test(named) && !saysUs) || (UK_GENERIC.test(pub) && !US_PREFIX.test(isbn));
};
/**
 * 0 a non-UK edition whose record names a print binding (paperback or hardcover), else 1. Only such an edition
 * outranks a UK one: a formatless record may be the ebook, so it never displaces a UK print edition.
 */
const usPrintRank = (e, isbn) => (!ukEdition(e, isbn) && formatRank(e?.format) < 2 ? 0 : 1);
/** 0 an ordinary edition, 1 a print-on-demand reprint, 2 large print (Cooper's 30-link sample). */
const editionTier = (e) => (LARGE_PRINT.test(`${e.format || ''} ${e.publisher || ''}`) ? 2 : POD.test(e.publisher || '') ? 1 : 0);

/**
 * Editions Open Library has merged into the wrong work, so they are never a work's buy edition. Edition
 * records carry no title in works.jsonl, so this can't be checked by title at build time; each entry
 * names its evidence.
 */
export const NOT_THIS_WORK = new Map([
  ['ol:OL8989740M', "ISBN 1854373145 is the Tate's 2000 exhibition catalogue William Blake, not Ackroyd's Blake (Cooper, web-sprint/buy/SAMPLE-30-cooper.md)"],
]);

/**
 * The edition a buy link points at: an English print edition with a valid ISBN-13. 978- beats 979-
 * (only a 978 has an ISBN-10, which Amazon's /dp/ link needs), then an ordinary edition beats a
 * print-on-demand reprint and both beat large print, then a recorded English language
 * beats a blank one, then paperback, hardcover, unstated print; then the newest date, then the
 * lowest ISBN, so the same data always picks the same edition. Given the work and the edition
 * titles (readEditionTitles), an edition whose own title doesn't match the work's is never chosen,
 * and among 978s one with a known matching title beats one with no title on record. With no 978 edition the work gets
 * the search fallback with its reason. Never a price, stock or ASIN: only what the edition record says.
 */
export function buyEdition(editions, work = null, titles = null) {
  const cands = [];
  let mismatched = 0;
  for (const e of Array.isArray(editions) ? editions : []) {
    if ((e?.format && NOT_PRINT.test(e.format)) || NOT_THIS_WORK.has(e?.key)) continue;
    const lang = e?.language ?? null;
    if (lang !== null && lang !== 'eng') continue;
    for (const raw of e?.isbn13 || []) {
      const isbn = validIsbn13(raw);
      if (!isbn || (lang === null && !ENGLISH_GROUP.test(isbn))) continue;
      if (!e.format && LIKELY_EBOOK.test(isbn)) continue;
      const title = (titles ? (titles.get(e.key) ?? titles.get(`isbn:${isbn}`))?.title ?? null : null) ?? publisherTitle(work, isbn);
      if (work && title && !titleMatches(work, title)) {
        mismatched++;
        continue;
      }
      cands.push({ isbn, e, lang, title });
    }
  }
  if (!cands.length) return { search: true, reason: mismatched ? 'no-edition-with-this-title' : 'no-english-print-isbn' };
  const key = (c) => [c.isbn.startsWith('978') ? 0 : 1, c.title ? 0 : 1, editionTier(c.e), usPrintRank(c.e, c.isbn), c.lang === 'eng' ? 0 : 1, formatRank(c.e.format)];
  cands.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    const d = String(b.e.date || '').localeCompare(String(a.e.date || ''));
    return d || a.isbn.localeCompare(b.isbn);
  });
  const best = cands[0];
  const isbn10 = toIsbn10(best.isbn);
  if (!isbn10) return { search: true, reason: 'only-979-isbn' };
  return { isbn13: best.isbn, isbn10, format: best.e.format || null, edition: best.e.key || null, ...(best.title ? { title: best.title } : {}) };
}

/**
 * The work's own title for an edition its publisher's page names by exact ISBN (a buyer
 * sent to an Amazon search lands on an untagged product page). Open Library has no title row for these editions,
 * so before this they fell back to a search. Only a provenance row from the publisher that recorded the
 * editions, whose page URL carries this ISBN-13, counts: that page is the edition, under the work's title.
 */
export function publisherTitle(work, isbn) {
  if (!work?.title || !isbn) return null;
  const ok = (work.provenance || []).some((p) => /^publisher/.test(p?.source || '') && (p.fields || []).includes('editions') && new RegExp(`(^|\\D)${isbn}(\\D|$)`).test(String(p.record || '')));
  return ok ? work.title : null;
}

// ISBN blocks publishers use for ebooks (Vera, #153 review): with no format recorded, an edition in
// one of these is most likely the ebook, so it is never a buy edition. 978-0-520-95: University of
// California Press e-ISBNs; 978-1-4008: Princeton University Press e-ISBNs; 978-1-134, -1-135,
// -1-136, -1-315, -1-317: Taylor & Francis / Routledge e-ISBNs (Sage, #160 review).
const LIKELY_EBOOK = /^(?:978052095|97814008|978113[456]|978131[57])/;

/**
 * data/catalog/edition-titles.tsv: each catalog edition's own title from the Open Library editions
 * dump (edition, isbn13, title, subtitle). buyEdition checks a candidate's title against the work's
 * and passes the title on as `buy.title`, which buy.mjs needs before it links straight to a book.
 * A row keyed by ISBN (`isbn:978…`) is an OL edition record that carries one of our ISBNs.
 */
export function readEditionTitles(file = new URL('../data/catalog/edition-titles.tsv', import.meta.url)) {
  const map = new Map();
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line || line.startsWith('#') || line.startsWith('edition\t')) continue;
    const [edition, isbn13, title, subtitle] = line.split('\t');
    if (!title) continue;
    const row = { title, subtitle: subtitle || null };
    if (edition) map.set(edition, row);
    if (isbn13 && !map.has(`isbn:${isbn13}`)) map.set(`isbn:${isbn13}`, row);
  }
  return map;
}
let titlesCache = null;
const editionTitles = () => (titlesCache ??= readEditionTitles());

/**
 * The page count pages may show (Sage and Cooper on #128): works.jsonl keeps `pages` as
 * { count, basis }, and the site shows only the count, and only when at least two English print
 * editions agree. Anything else (a bare number, one edition, a malformed value) shows no length.
 */
export function shownPages(p) {
  if (!p || typeof p !== 'object' || !Number.isInteger(p.count) || p.count <= 0) return null;
  const agree = Number((String(p.basis || '').match(/\((\d+) agree\)/) || [])[1]);
  return agree >= 2 ? p.count : null;
}

/** A record cited twice by the pipeline is listed once, with the union of the fields it supports. */
export function oneRowEach(rows) {
  if (!Array.isArray(rows)) return rows;
  const byKey = new Map();
  for (const r of rows) {
    const k = `${r.source}\u0000${r.record}`;
    const seen = byKey.get(k);
    if (!seen) byKey.set(k, { ...r, fields: [...(r.fields || [])] });
    else for (const f of r.fields || []) if (!seen.fields.includes(f)) seen.fields.push(f);
  }
  return [...byKey.values()];
}

// Sage S2 (AC 5): a subtitle that is marketing copy is dropped and the plain title shown. Ledger strips
// these at ingest too; this is the site-side guard.
const MARKETING = /best[- ]?sell(?:er|ing)|#\s?1\b|\bnumber one\b|award[- ]winning|\bnow a major\b|\bsoon to be a major\b|\bnow an? (?:hbo|netflix|apple|amazon|hulu)\b/i;
export function plainSubtitle(s) {
  return typeof s === 'string' && s.trim() && !MARKETING.test(s) ? s : null;
}

/**
 * The first publication as the site may show it (SCHEMA.md; Atlas for the batch 4 publish; Sage C1, AC 12):
 * no year unless level is 'work'. An edition-level date can be a reprint's, and a `needs_check` date
 * isn't confirmed, so for both: no date anywhere (page, title, rows, read-next, JSON-LD, search, year
 * archives) and never New. Year and date become null; level, flag and source stay for QA.
 * - `era: 'BCE'`: the year is stored as a negative number, so sorting and filters put it first and
 *   it reads "300 BCE".
 */
export function shownFirst(fp) {
  if (fp.needs_check || fp.level !== 'work') return { ...fp, year: null, date: null, level: fp.needs_check ? 'unchecked' : fp.level };
  if (fp.era === 'BCE' && fp.year > 0) return { ...fp, year: -fp.year, date: null };
  return fp;
}

/**
 * Parses works.jsonl text. `pickIds` are the curated books already built: a `pick: true` line must be
 * one of them (its catalog data then rides on that page), and a non-pick line may not take a pick's id.
 * Returns { works, picks, rejected } where picks maps a pick id to its catalog record.
 */
export function parseCatalog(text, pickIds = new Set()) {
  const works = [];
  const picks = {};
  const rejected = [];
  const seen = new Set();
  const keys = new Set();
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    let w;
    try {
      w = JSON.parse(line);
    } catch {
      rejected.push({ line: i + 1, id: null, reason: 'not-json' });
      continue;
    }
    if (w && w.hidden) continue; // hidden, never deleted: the id stays reserved
    const reason = problem(w);
    if (reason) {
      rejected.push({ line: i + 1, id: typeof w?.id === 'string' ? w.id : null, reason });
      continue;
    }
    if (seen.has(w.id)) {
      rejected.push({ line: i + 1, id: w.id, reason: 'duplicate-id' });
      continue;
    }
    if (keys.has(w.key)) {
      rejected.push({ line: i + 1, id: w.id, reason: 'duplicate-key' });
      continue;
    }
    seen.add(w.id);
    keys.add(w.key);
    if (w.pick) {
      if (pickIds.has(w.id)) picks[w.id] = forSite(w);
      else rejected.push({ line: i + 1, id: w.id, reason: 'pick-unknown' });
      continue;
    }
    if (pickIds.has(w.id)) {
      rejected.push({ line: i + 1, id: w.id, reason: 'id-taken-by-pick' });
      continue;
    }
    works.push(forSite(w));
  }
  return { works, picks, rejected };
}

export const catalogPath = (w) => `/book/${w.id}`;
/**
 * data/catalog/pick-covers.tsv (Theo, curation sprint): covers for picks that have no catalog record,
 * each from an exact-ISBN English edition that Vera checked. Columns, tab-separated, header first:
 * pick_id, isbn13, isbn_source, cover_source, cover_id, and optionally zoom. cover_source is openlibrary
 * (a cover id) or google (a Google Books volume id, with zoom the largest checked size); any other row is skipped. Returns { pick_id: { source, id } }.
 */
export function parsePickCovers(text = '') {
  const lines = text.split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  const head = (lines.shift() || '').split('\t').map((h) => h.trim());
  const at = (k) => head.indexOf(k);
  if (['pick_id', 'isbn13', 'cover_source', 'cover_id'].some((k) => at(k) < 0)) return {};
  const out = {};
  for (const l of lines) {
    const c = l.split('\t').map((x) => x.trim());
    if (!/^[a-z0-9-]+$/.test(c[at('pick_id')] || '') || !/^97[89]\d{10}$/.test(c[at('isbn13')] || '')) continue;
    const source = c[at('cover_source')];
    const raw = c[at('cover_id')] || '';
    const zoom = at('zoom') >= 0 && c[at('zoom')] ? Number(c[at('zoom')]) : undefined;
    const cover = source === 'google' ? { source, id: raw, ...(zoom === undefined ? {} : { zoom }) } : { source, id: /^\d+$/.test(raw) ? Number(raw) : NaN };
    if (validCover(cover)) out[c[at('pick_id')]] = cover;
  }
  return out;
}

export const readPickCovers = (dir) => (existsSync(join(dir, 'pick-covers.tsv')) ? readFileSync(join(dir, 'pick-covers.tsv'), 'utf8') : '');

/**
 * The picks' catalog records with pick-covers.tsv filled in. A pick-covers row is a checked jacket, so it wins over
 * the cover the ingest rule chose, as a cover-pins.tsv row does for a catalog work (Being Mortal, intake 1: the
 * ingest picked a library copy over the pinned jacket).
 */
export function withPickCovers(picks, covers) {
  const out = { ...picks };
  for (const [id, cover] of Object.entries(covers)) out[id] = { ...(out[id] || {}), cover };
  return out;
}

/**
 * The picks' records with a buy edition from pick-covers.tsv, for picks whose catalog record has no verified one (#296:
 * 34 picks had no catalog record, so their links fell back to an Amazon search). A pick-covers row is an exact-ISBN English
 * edition that Vera checked, with isbn_source the publisher or Open Library page it came from; its title is the pick's
 * own (titleOf), since the row is the pick's edition by construction. A 979- ISBN has no ISBN-10, so it stays a search.
 */
export function withPickBuys(picks, text = '', titleOf = () => null) {
  const lines = text.split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  const head = (lines.shift() || '').split('\t').map((h) => h.trim());
  const at = (k) => head.indexOf(k);
  const out = { ...picks };
  if (at('pick_id') < 0 || at('isbn13') < 0) return out;
  for (const l of lines) {
    const c = l.split('\t').map((x) => x.trim());
    const id = c[at('pick_id')];
    const thirteen = validIsbn13(c[at('isbn13')]);
    const ten = toIsbn10(thirteen);
    const title = titleOf(id);
    if (!id || !ten || !title) continue;
    if (verifiedIsbn10({ title, ...(out[id] || {}) })) continue;
    const source = at('isbn_source') >= 0 && /^https:\/\//.test(c[at('isbn_source')] || '') ? c[at('isbn_source')] : undefined;
    out[id] = { ...(out[id] || {}), buy: { isbn13: thirteen, isbn10: ten, title, ...(source ? { source } : {}) } };
  }
  return out;
}

/** By cover id only, with ?default=false (scripts/covers.mjs, Forge #72). */
export const coverUrl = (w, size = 'M') => (w?.cover ? coverOf(w.cover, size) || null : null);
export const authorLine = (w) => {
  const names = w.authors.map((a) => a.name);
  return names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
};
