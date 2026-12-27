// Builds the book pages on stoareads.com from data/BOOKS.md, the one hand-checked list of books.
//
//   node scripts/books.mjs         writes site/books/**, site/books.json
//   node scripts/books.mjs --check exits 1 if those files are out of date (the tests run this too)
//
// The pages are plain static HTML so they work without JavaScript and can be found in search.
// Don't edit books here or in the generated pages: change data/BOOKS.md and run this again.

import { withPathLink, readPaths, pathsFrom, pathsIndexMain, pathMain, pathPath, PATHS_PATH, PATHS_EXTRA } from './paths.mjs';
import { readNextShards } from './read-next.mjs';
import { compareMain, COMPARE_PATH, COMPARE_TITLE, COMPARE_DESCRIPTION, COMPARE_EXTRA } from './compare.mjs';
import { gradeOf, gradesOn } from './grade.mjs';
import { moduleGraph, modulePreloads } from './module-graph.mjs';
import { brandTitle } from './page-title.mjs';
import { defaultRecognitionLine, pendingAsOf, houseDate } from './row.mjs';
import { readAnalysis, defaultUnranked, whyLine, analysisBlock } from './analysis.mjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { searchPage, SEARCH_FORM } from './search.mjs';
import { parseSiteBooks, parseSubjects, parseEditorial, applySite } from './site-data.mjs';
import { APP, ACCOUNT_NOTE, appLink } from './entry.mjs';
import { keepRowButton, keptPage, keptSharedPage } from './keep.mjs';
import { listings, listPath, allSection, rowHtml } from './subjects.mjs';
import { newPages, newIn } from './new.mjs'; // PLAN row 4 (Mason)
import { homeMain, HOME_START, HOME_END, readRanking, rankArea, SAVE_ICON, isRanked, basisLines, nameList, NOT_RANKED, standingLine } from './home.mjs'; // web sprint home (Iris)
import { landingFiles } from './landing.mjs';
import { readBotm, botmNow, currentBotm, botmBadge, botmBuyReady, pastBotm, monthLabel, BOTM_LABEL, BOTM_PATH, BOTM_INTRO } from './botm.mjs';
import { readCatalog, readAsOf, readLastRun, freshness, parseCatalog, indexable, catalogPath, coverUrl, authorLine, readPickCovers, parsePickCovers, withPickCovers, withPickBuys, shownText } from './catalog.mjs';
import { COVER_CREDIT, COVER_HOST, GB_HOST, creditFor } from './covers.mjs';
import { readEvidence, evidenceBlocks, recommendationItems, RECOMMENDED } from './evidence.mjs'; // discovery IA §2
import { curl, curlHtml } from '../site/typo.js';
import { readWhyLines } from './why-lines.mjs';
import { buyAnchor, readBuyConfig, verifiedIsbn10 } from './buy.mjs'; // web sprint buy path (Cooper)
import { readBuyExceptions, successorBuy, successorLine, freeAnchor, printLine } from './buy-exceptions.mjs'; // SPEC-SHELL §7.9a
import { readSimilar, similarRows } from './similar.mjs'; // A8, SPEC-SIMILAR-BOOKS
import { readMoreLike, moreLikeRows, genreLabels } from './more-like.mjs'; // More like this (engine 58)
import { galleryOn, galleryHead, galleryHeader, galleryFooter, bookMain, bookCard, preloadPriority, rankSlot, signinOn, setMoreLike, SAVE_ICON as G_SAVE } from './gallery.mjs'; // WS-19 (Iris)
import { browsePeopleMain, PEOPLE_PATH } from './browse-people.mjs';
import { browseMain, roomBrowseMain } from './gallery-browse.mjs';
import { homeMain as galleryHomeMain, spotlightIndex } from './gallery-home.mjs';
import { readShortTitles, readShortNames, tileProofInfo, readSurnames, fitsTile } from './tile-proof.mjs';
import { SURNAME_BREAKS, LONG_SURNAME, surname as spineSurname } from '../shared/library/shelf/shelf.js';
import { I_SEARCH, readingRoomOn, readingRoomHead, readingRoomHeader, readingRoomFooter, roomShell, oldShell, discoverMain, homeParts, botmArchiveMain, trustLine, setBestLink, setHomeFeature, readHomeFeature, featureHtml, myBooksMain, tasteMain, homeV2, HOME_TOPICS, TOPIC_MIN, RANKED_MAX as HOME_RAIL_MAX, homeTopicFiles } from './reading-room.mjs';
import { getBest, fillSheet, SOCIETY_WAY, setPeopleWay, setInviteOnly, setLists, getLists, waysItems, topicItems, setPathsWay } from '../shared/discover/discover-parts.mjs';
import { bestLists, bestListPath, BEST_INDEX_PATH } from './best-lists.mjs'; // Best of lists (HOME-DISCOVER-V2 v2.1)
import { booksCount, wayCards } from '../shared/discover/home.mjs';
import { bestPath, bestTitle, withMore, yearEndFor, yearEndLine, yearEndSeason, OTHER_YEAR_MIN } from './gallery-best.mjs'; // DIRECTION §16 // Reading Room (Juno's spec)
import { readEditions, editionRows, editionsFeed, releasedEditions, societyMain, leadFor, SOCIETY_WEEKS_AHEAD, weeksAfter, PREVIEW_MAX, NAME as SOCIETY_NAME, PICKS_MAX as SOCIETY_PICKS } from './society.mjs'; // The Stoa Society (SPEC-SOCIETY.md)
import { isTech, peopleMode, peopleOf, namesById, namesByGroup, byPersonIndex, recommendedBy, indexPeople, peopleIndexMain, featuredLists, oneOffLeads, LEAD_CHECKED, leadTier, personPageMain, citeLink, peoplePath, hasPage, shortRole, PEOPLE_PER, INDEX_PER } from './people.mjs'; // PEOPLE-AND-LISTS §1–§3 (Iris)
import { authorsOf, authorMain, recommendersOf, recommenderMain, linkedBy, PER_PAGE as P_PER_PAGE } from './gallery-people.mjs';
import { aboutMain, rankingMain, gradesMain, legalMain, notFoundMain, notFoundRoomMain } from './gallery-pages.mjs';
import { COLLECTIONS, collectionPath, prizeMenu, prizesOf, prizePath, familyOf, SHORTLISTED, PER_PAGE as C_PER_PAGE } from './gallery-collection.mjs';
import * as SC from '../shared/collections/collections.mjs'; // queue #6: one renderer for .com and the app
import { readPeople, readHeld, readLike, personPages, likePages, likePicks } from './list-pages.mjs'; // SPEC-LIST-PAGES (sprint 5)
import { jsonRow, bestJsonRow, coversJson, homeRowsJson, rowsJson, prizeHostsJson, COM_PARTS } from './collection-rows.mjs';
import { readGenreMap, genrePlan, FEW_AT } from './gallery-genre.mjs'; // Genres v2 (SPEC-GENRES-SWITCH §3)
import { readGenres } from './genres.mjs';
import { inviteOnlyBuild } from './invite-flag.mjs';
import { signInFiles, joinFiles, inviteFiles } from './sign-in.mjs'; // the light sign-in page (SPEC-LIGHT-SIGN-IN)
import { GENRES, shortLink } from '../shared/discover/genres.mjs';
import { promptsData, liveBooks, defaultPrompts } from './prompts.mjs'; // first prompts (SPEC-FIRST-PROMPTS)
import { pageStore, absorb, entriesOf } from './page-store.mjs'; // pages kept compressed while the build runs (Forge, Nov 23)
import { SUBJECTS_V2, SUBJECT_OF, RETIRED, subjectOf, subjectStates, subjectPath, subjectMain, recentStandouts, PICKS_HEAD, PER_PAGE as G_PER_PAGE, LONG_PAGES } from './gallery-subject.mjs';
// Invite-only Stoa: no Create free account in the header while wrangler.toml's INVITE_ONLY is on (invite-flag.mjs).
setInviteOnly(inviteOnlyBuild());

const BUY = readBuyConfig();

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://stoareads.com';
/** How many of a person's picks the search sheet shows under their row (F1, UX audit Nov 28). */
const FIND_PICKS = 3;

// Short names for the topic buttons and page titles. A topic missing here uses its heading up to
// the first comma.
const SHORT = {
  stoics: { label: 'The Stoics', about: 'the Stoics' },
  philosophy: { label: 'Philosophy for living', about: 'philosophy for living' },
  history: { label: 'History', about: 'history' },
  science: { label: 'Science', about: 'science' },
  biography: { label: 'Biography and memoir', about: 'lives worth knowing' },
  character: { label: 'Character', about: 'character and how to live' },
  craft: { label: 'Craft', about: 'craft and good work' },
  thinking: { label: 'Thinking clearly', about: 'thinking clearly' },
  nature: { label: 'Nature', about: 'nature and place' },
};

/**
 * N-010 (D-N1, 2026-11-03): Stoa is nonfiction only. These four fiction topics stay in BOOKS.md,
 * which is byte-identical with the app's copy (club books link to its picks by id), but the site
 * doesn't build them. Their old addresses redirect in site/_redirects.
 */
export const FICTION_TOPICS = new Set(['novels', 'short', 'mysteries', 'imagined']);

/** The topics the site builds: everything in BOOKS.md but the fiction ones. */
export const siteTopics = (topics) => topics.filter((t) => !FICTION_TOPICS.has(t.id));

/** Parses BOOKS.md: one `## id | Title` heading per topic, a gloss line, then a table of books. */
export function parseBooks(md) {
  const topics = [];
  let topic = null;
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    const head = line.match(/^## ([a-z0-9-]+) \| (.+)$/);
    if (head) {
      const [, id, title] = head;
      const short = SHORT[id] || {};
      const label = short.label || title.split(',')[0];
      topic = { id, title, label, about: short.about || label.toLowerCase(), gloss: '', start: null, books: [] };
      topics.push(topic);
      continue;
    }
    if (line.startsWith('## ')) {
      topic = null;
      continue;
    }
    if (!topic) continue;
    const gloss = line.match(/^Plain gloss[^:]*:\s*(.+)$/);
    if (gloss) {
      topic.gloss = gloss[1];
      continue;
    }
    const start = line.match(/^Start here:\s*([a-z0-9-]+)\s*$/);
    if (start) {
      topic.start = start[1];
      continue;
    }
    // Why a newcomer can trust the Start here pick: one checked fact and where it was read (S-S02).
    // The same rule as the app's scripts/books.js: a line without a source stops the build.
    const because = line.match(/^Start here because:\s*(.+?)\s*\(([^:()]+):\s*(https:\/\/\S+)\)\s*$/);
    if (because) {
      topic.startBecause = { text: because[1], source: because[2].trim(), url: because[3] };
      continue;
    }
    if (/^Start here because:/.test(line)) throw new Error(`BOOKS.md: "${line}" needs a source: (Name: https://...)`);
    if (!line.startsWith('|') || /^\|\s*(id|-)/.test(line)) continue;
    const cells = line.slice(1, -1).split('|').map((c) => c.trim());
    const [id, title, author, year, why, notes = ''] = cells;
    topic.books.push({ id, title, author, year, why, notes });
  }
  // The "Start here" book goes first in its topic. It must be one of that topic's books.
  for (const t of topics) {
    if (!t.start) continue;
    const i = t.books.findIndex((b) => b.id === t.start);
    if (i < 0) throw new Error(`BOOKS.md: Start here "${t.start}" is not a book in ${t.id}`);
    t.books.unshift(...t.books.splice(i, 1));
  }
  return topics;
}

/**
 * Parses QUESTIONS.md (L2-02): `### <id>` then exactly three `- ` questions. Every book in BOOKS.md
 * needs its three, and a question for a book that isn't there stops the build.
 */
export function parseQuestions(md, topics) {
  const ids = new Set(topics.flatMap((t) => t.books.map((b) => b.id)));
  const out = {};
  let id = null;
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    const head = line.match(/^### ([a-z0-9-]+)$/);
    if (head) {
      id = head[1];
      if (!ids.has(id)) throw new Error(`QUESTIONS.md: "${id}" is not a book in BOOKS.md`);
      if (out[id]) throw new Error(`QUESTIONS.md: "${id}" appears twice`);
      out[id] = [];
      continue;
    }
    if (line.startsWith('#')) {
      id = null;
      continue;
    }
    if (id && line.startsWith('- ')) {
      const q = line.slice(2).trim();
      if (!q.endsWith('?') || q.length > 140) throw new Error(`QUESTIONS.md: "${q}" must be one question under 140 characters`);
      out[id].push(q);
    }
  }
  for (const b of ids) if (out[b]?.length !== 3) throw new Error(`QUESTIONS.md: ${b} needs exactly three questions`);
  return out;
}

/** What a reader sees under a book: a checked prize, and a free copy when it's public domain. */
export function bookNotes(notes) {
  const prizes = notes
    .split(/(?<=\.)\s+/)
    .filter((s) => /\b(Prize|Award|Nobel)\b/.test(s))
    // An author's own prize isn't the book's (NEW-BOOKS.md: "copy must not imply otherwise").
    .filter((s) => !/^Authors?\b/.test(s.trim()))
    // The source in brackets is for checking; the page shows the fact (D-N3 rows carry one).
    .map((s) => s.replace(/\s*\((?:[^()]|\([^()]*\))*https:\/\/(?:[^()]|\([^()]*\))*\)/g, '').trim());
  const gutenberg = notes.match(/Gutenberg (\d+)/);
  return { prizes, free: gutenberg ? `https://www.gutenberg.org/ebooks/${gutenberg[1]}` : null, ...bookLength(notes) };
}

/**
 * How long a book is, only when BOOKS.md says so with a source: "Pages: 608 (first edition, ...)",
 * or "Under 50 pages". Shown as a band, because page counts change from edition to edition.
 */
export function bookLength(notes = '') {
  const counted = notes.match(/\bPages: (\d+) \(/);
  if (counted) {
    const pages = Number(counted[1]);
    const band = pages < 200 ? 'short' : pages > 400 ? 'long' : 'medium';
    const words = { short: 'Short read', medium: 'Medium length', long: 'Long read' }[band];
    return { pages, length: band, lengthLabel: `${words}, about ${pages} pages` };
  }
  const under = notes.match(/\bUnder (\d+) pages\b/);
  if (under) return { pages: Number(under[1]), length: 'short', lengthLabel: `Short read, under ${under[1]} pages` };
  return { pages: null, length: null, lengthLabel: null };
}

/** The same title always gets the same cloth, as in the app (public/shelf.js). */
export function tone(title = '') {
  let n = 0;
  for (const ch of title) n = (n * 31 + ch.codePointAt(0)) >>> 0;
  return String(n % 4);
}

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Takes the shared header and footer from an existing page so every page stays the same. */
function chrome() {
  const page = readFileSync(join(root, 'pages/open-source.html'), 'utf8');
  const header = page.slice(page.indexOf('  <body>'), page.indexOf('    <main id="main">'));
  const footer = page.slice(page.indexOf('    </main>') + '    </main>\n'.length);
  return {
    header: header.replaceAll(' aria-current="page"', '').replace('<a href="/books">', '<a href="/books" aria-current="page">'),
    footer,
  };
}

// Book pages give the first screen to the book: on phones the header search folds to an icon (SPEC §3).
const compact = (parts) => ({ ...parts, header: parts.header.replace('<header class="site-header">', '<header class="site-header compact">') });
// The header's New is the current page on /books/new and its subject and year pages.
const onNew = (parts) => ({ ...parts, header: parts.header.replaceAll(' aria-current="page"', '').replaceAll('<a href="/books/new">', '<a href="/books/new" aria-current="page">') });
// /search has its own field, so the header doesn't carry a second one (Iris critique §3).
const noSearch = (parts) => ({ ...parts, header: parts.header.replaceAll(' aria-current="page"', '').replace('<header class="site-header">', '<header class="site-header no-search">').replace(/\n *<form class="header-search"[\s\S]*?<\/form>/, '').replace(/\n *<a class="search-link"[^\n]*<\/a>/, '') });

// A topic's own preview card (scripts/og.mjs draws them); every other page uses the site's card.
const GENERIC_IMAGE = { src: '/img/og.png?v=4', alt: 'StoaReads: Where great minds meet, over a row of columns.' };

function head({ title: name, description, path, image = GENERIC_IMAGE }) {
  const url = SITE + path;
  const title = brandTitle(name);
  return `<!doctype html>
<html lang="en" class="no-js">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="theme-color" content="#f7f7f6" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#121314" media="(prefers-color-scheme: dark)" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="StoaReads" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:image" content="${SITE}${image.src}" />
    <meta property="og:image:alt" content="${esc(image.alt)}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="${url}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${SITE}${image.src}" />
    <meta name="stoa-app" content="" />
    <link rel="canonical" href="${url}" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/img/apple-touch-icon.png" />
    <link rel="preload" href="/fonts/newsreader-latin-500-normal.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="/fonts/public-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin />
    <script src="/session-state.js"></script>
    <link rel="stylesheet" href="/css/core.css" />
    <link rel="stylesheet" href="/css/books.css" />
    <script type="module" src="/site.js"></script>
  </head>
`;
}

// A title word over 12 letters sets in a smaller size on the drawn cover rather than breaking mid-word.
const longWord = (title) => title.split(/\s+/).some((w) => w.length > 11);
const cloth = (book) =>
  `<span class="cloth" data-tone="${tone(book.title)}" aria-hidden="true"><span class="cloth-title"${longWord(book.title) ? ' data-long' : ''}>${esc(book.title)}</span><span class="cloth-author">${esc(book.author)}</span></span>`;

function topicNav(topics, current) {
  const links = topics
    .map(
      (t) =>
        `<li><a href="/books/${t.id}"${t.id === current ? ' aria-current="page"' : ''}>${esc(t.label)}</a></li>`,
    )
    .join('');
  return `<nav class="topic-nav" aria-label="Topics"><ul role="list">${links}</ul></nav>`;
}

// Ask for a book (V-009): shown by site.js, which sends the words to the app (stoareads.app
// /api/picks/ask) and shows up to three books from this same list. Without JavaScript it stays hidden.
const ASK = `<form class="ask" data-ask data-app="${APP}" hidden>
          <label for="ask-q">Tell us what you’re after</label>
          <div class="ask-row">
            <input id="ask-q" name="q" type="text" maxlength="300" autocomplete="off" enterkeyhint="search" placeholder="How the mind fools us" required />
            <button class="button" type="submit">Ask</button>
          </div>
          <p class="ask-fine">Picks come from our list. AI writes the reasons from our notes on each book.</p>
          <div class="ask-results" aria-live="polite"></div>
        </form>`;

// How the lists are made, at the foot of every books page. The app links here (#how-we-pick).
// "Works, not editions" is PLAN v2 §10.11. Where a page also lists catalog books, the first claim
// narrows to Stoa picks, so it stays true: catalog books are not hand-picked.
/**
 * R3-30 (Juno, UX audit round 3): a book page's Editions, one row per edition. Open Library often holds the same
 * edition twice (one record per data source), so editions that share any ISBN-13 are one row: the first record, with
 * a missing format, publisher or date filled from its twins. Rows that would read the same are one row too. Editions
 * with nothing to show (no date, publisher or ISBN) are left out, as before.
 */
export function bookEditions(w) {
  const out = [];
  const byIsbn = new Map();
  const seen = new Set();
  for (const raw of w.editions || []) {
    if (!(raw.date || raw.publisher || raw.isbn13?.length)) continue;
    // VB-50 (Vera B on #623): a date that doesn't start with a year ("undefined" in the catalogue) is no date.
    const e = { ...raw, format: editionFormat(raw.format), publisher: editionPublisher(raw.publisher), date: /^\d{4}/.test(raw.date || '') ? raw.date : null };
    const twin = (e.isbn13 || []).map((i) => byIsbn.get(i)).find(Boolean);
    if (twin) {
      for (const k of ['format', 'publisher', 'date']) if (!twin[k] && e[k]) twin[k] = e[k];
      for (const i of e.isbn13 || []) if (!byIsbn.has(i)) byIsbn.set(i, twin);
      continue;
    }
    out.push(e);
    for (const i of e.isbn13 || []) byIsbn.set(i, e);
  }
  // R3-51: a row with no ISBN repeats an ISBN row of the same publisher and year; its format, if new, joins that row.
  const pubYear = (e) => `${(e.publisher || '').toLowerCase().replace(/[^a-z0-9]/g, '')}|${(e.date || '').slice(0, 4)}`;
  const withIsbn = new Map();
  for (const e of out) if (e.isbn13?.length && e.publisher && e.date) if (!withIsbn.has(pubYear(e))) withIsbn.set(pubYear(e), e);
  return out.filter((e) => {
    if (!e.isbn13?.length && e.publisher && e.date) {
      const twin = withIsbn.get(pubYear(e));
      if (twin) {
        if (!twin.format && e.format) twin.format = e.format;
        return false;
      }
    }
    return true;
  }).filter((e) => {
    // VB-51 (Vera B on #623): a row with no ISBN and no publisher is a bare year, which names no edition.
    if (!e.isbn13?.length && !e.publisher) return false;
    const line = editionLine(e);
    if (seen.has(line)) return false;
    seen.add(line);
    return true;
  });
}

/** The only format names a page shows (Juno R3-50). */
export const EDITION_FORMATS = ['Hardcover', 'Paperback', 'Mass-market paperback', 'eBook', 'Audiobook', 'Audio CD', 'Audio cassette', 'CD-ROM', 'Large print'];
const FORMAT_RULES = [
  [/mass[\s-]*market/i, 'Mass-market paperback'],
  [/large\s*print/i, 'Large print'],
  [/cd-?rom/i, 'CD-ROM'],
  [/cassette/i, 'Audio cassette'],
  [/^(audio cd|mp3 cd|cd|audiobook on cd|cd audiobook|cd \(unabridged audiobook\))$/i, 'Audio CD'],
  [/audio|sound recording|listen/i, 'Audiobook'],
  [/e-?book|epub|kindle|electronic|elektronische|^digital$|web book|mobi/i, 'eBook'],
  [/^(hardcover|hardback|hard cover|library binding|school & library binding|leather bound|gebundene ausgabe)\b/i, 'Hardcover'],
  [/^(paperback|softcover|soft cover|pbk\.?|trade paperback|perfect paperback|premium paperback|pocket book|flexibound|taschenbuch|brochura|brossura|broché|tapa blanda|livro de bolso)(?![a-z])/i, 'Paperback'],
];
/**
 * One spelling per format (Juno R3-50): Open Library's free-text binding mapped onto EDITION_FORMATS. Anything that is
 * not one of them (Unknown Binding, Microform, Cards, a price) shows no format rather than an odd word.
 */
export function editionFormat(raw) {
  const f = String(raw || '').trim();
  if (!f || /;|\+|,.*,/.test(f)) return null; // two formats in one field says neither
  for (const [re, name] of FORMAT_RULES) if (re.test(f)) return name;
  return null;
}

/**
 * The publisher as a reader would write it (Vera B's VB-48): a library catalogue's brackets and notes come off
 * ("[Dell Pub. Co.]", "s.n.]", "; [etc.", "[priv. print.]"), and a placeholder ("None", "Unknown", "s.n.",
 * "Unknown Binding") shows no publisher rather than a word that isn't one.
 */
export function editionPublisher(raw) {
  let p = String(raw || '')
    .replace(/;\s*\[?etc\.?\]?\s*$/i, '')
    .replace(/\s*\[(?:priv\.?\s*print\.?|etc\.?|sic)\]/gi, '')
    .replace(/[\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s,;:/]+$/, '')
    .trim();
  if (/^(?:s\.?\s*n\.?|s\.?\s*l\.?|none|null|n\/?a|unknown(?: publisher| binding| imprint)?|(?:imprint|publisher) unknown|publisher not identified|\d{4})$/i.test(p)) return null;
  return p || null;
}

/**
 * One Editions row, the same order on every row (Juno on R3-30): "Publisher, year, Format", then the first ISBN-13 on a
 * muted line of its own that never wraps.
 */
export function editionLine(e) {
  const main = [e.publisher ? esc(e.publisher) : '', e.date ? esc(e.date.slice(0, 4)) : '', e.format ? esc(e.format) : ''].filter(Boolean).join(', ');
  const isbn = e.isbn13?.[0] ? `<span class="ed-isbn">ISBN ${esc(e.isbn13[0])}</span>` : '';
  return main + isbn;
}

export const DATES_NOTE = 'Works, not editions: dates are first publication.';
/** The same rule in reader words, for How we pick (Juno, #86). The Sources note keeps DATES_NOTE. */
export const DATES_READER = 'Dates show when a book first came out, where we know it, not the edition.';

// WS-4 (Atlas; Theo checks wording): no "not an algorithm" and no "no affiliate links". The sentence on
// Stoa's ranking and its How we rank link join this once that page and the ranking ship.
export function howWePick(catalog = false) {
  const who = catalog
    ? 'A person chooses every Stoa pick and says why. Every catalog book lists its sources.'
    : 'A person chooses every book here and says why.';
  return `<p class="how-we-pick" id="how-we-pick"><strong>How we pick.</strong> ${who} ${DATES_READER} No ads or paid placement.</p>`;
}

const accountLine = (catalog = false) => `<aside class="shelf-foot">
            <p>Save books, track what you read, and choose books with a club. Free.</p>
            <a class="button secondary" href="/start">Create an account</a>
          </aside>
        ${howWePick(catalog)}`;

/** Adds schema.org data to a page head (L2-F03), from BOOKS.md fields only. */
const withData = (headHtml, data) =>
  headHtml.replace('  </head>', `    <script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>\n  </head>`);

/** A book's own page: /books/<topic>/<id>. */
// A pick's page: /book/<id> on the Gallery site (IA.md §4, one canonical page per book), /books/<topic>/<id>
// on the old one. build() sets the mode before it writes anything.
let G_ON = false;
export const bookPath = (topic, book) => (G_ON ? `/book/${book.id}` : `/books/${topic.id}/${book.id}`);

/** The checked facts under a book: its sourced Start here fact, length, prizes and a free copy. */
function bookFacts(book, because, indent = '                ', withBecause = true) {
  const { prizes, free, lengthLabel } = bookNotes(book.notes);
  // A sourced fact says it better than a bare prize note, so a prize the fact names isn't repeated.
  const shown = because ? prizes.filter((p) => !because.text.includes(p.split(',')[0].trim())) : prizes;
  // One meta line per row (Juno, #146 nit 1): length, proof ↗, prizes, in ink-soft. The sourced fact
  // is the link itself, worded exactly as recorded; only a closing full stop is dropped mid-line.
  const bare = (t) => t.replace(/\.$/, '');
  const notes = [
    lengthLabel ? `<span class="book-note book-length">${esc(lengthLabel)}</span>` : '',
    because && withBecause
      ? `<a class="book-note book-proof" href="${esc(because.url)}">${esc(bare(because.text))}<span class="sr-only"> (source: ${esc(because.source)})</span><span aria-hidden="true">&nbsp;↗</span></a>`
      : '',
    ...shown.map((p) => `<span class="book-note">${esc(bare(p))}</span>`),
    free ? `<a class="book-note" href="${free}">Free to read online</a>` : '',
  ].join('');
  return notes ? `\n${indent}<p class="pick-notes">${notes}</p>` : '';
}

// Books from BOOKS-SITE.md aren't in the app yet, so its /save/ and /read/ pages can't find them
// (Sage, #66). Those books offer Keep on this device instead (PLAN v2 §10.10), never app links that
// would land on the app's home.
let appIds = null;
export const inApp = (book) => !appIds || appIds.has(book.id);
// Saving is wider than that: the app's /save/ also finds any book with a public page here, through its
// copy of site/app-books.json (web sprint G1), and every BOOKS-SITE.md book has one. So on the Gallery
// those books carry Save in Stoa like any pick; /read/ (start a club on it) still needs a BOOKS.md pick.
let saveIds = null;
export const canSave = (book) => !saveIds || saveIds.has(book.id);

/** The pair the book page leads with (Juno SPEC §2): Buy, filled, then Save, outlined; one line under both. */
export const PAIR_NOTE = 'Buying needs no account. Saving keeps a list across your devices.';
function buySave(work, path, indent) {
  const { a, note } = buyAnchor(work, BUY, { className: 'button buy' });
  const name = String(work.title).split(':')[0].trim();
  return `<p class="book-pair">
${indent}  ${a}
${indent}  <a class="button secondary book-save" href="${esc(appLink('save', work.id, path))}" aria-label="Want to read ${esc(name)}">${SAVE_ICON} Want to read</a>
${indent}</p>${note ? `\n${indent}<p class="buy-link">${note}</p>` : ''}
${indent}<p class="book-pair-note">${PAIR_NOTE}</p>
${indent}<p class="book-kept" data-kept-link hidden><a href="/kept">Kept books</a></p>`;
}

const bookActions = (book, indent, from, path) => !inApp(book) ? `<p class="pick-actions">${keepRowButton({ id: book.id, title: book.title, author: book.author, year: book.year, path, app: false })}</p>` : `<p class="pick-actions">
${indent}  <a class="pick-save" href="${esc(appLink('save', book.id, from))}" aria-label="Want to read ${esc(book.title)}">Want to read</a>
${indent}  <a class="pick-club" href="${esc(appLink('read', book.id, from))}" aria-label="Read with a club: ${esc(book.title)}">Read with a club</a>
${indent}</p>`;

function bookItem(topic, book, start = false, because = null) {
  return `<li class="pick${start ? ' pick-start' : ''}" id="${esc(book.id)}">
              ${cloth(book)}
              <div class="pick-body">
                <div class="pick-head">
                  ${start ? '<p class="pick-label">Start here</p>\n                  ' : ''}<h2 class="pick-title"><a href="${bookPath(topic, book)}">${esc(book.title)}</a></h2>
                  <p class="pick-by">${esc(book.author)}, ${esc(book.year)}</p>
                </div>
                <p class="pick-why">${esc(book.why)}</p>${bookFacts(book, because)}
                <p class="pick-talk"><a href="${bookPath(topic, book)}#talk-title">Questions to talk about</a></p>
                ${bookActions(book, '                ', `/books/${topic.id}`, bookPath(topic, book))}
              </div>
            </li>`;
}

/** The next topic in the list, so no shelf is a dead end (L2-04). */
const nextTopic = (topics, topic) => topics[(topics.indexOf(topic) + 1) % topics.length];

const nextShelf = (topics, topic) => {
  const next = nextTopic(topics, topic);
  return `<p class="next-shelf"><a href="/books/${next.id}"><span>Next shelf</span> <strong>${esc(next.label)} <i aria-hidden="true">→</i></strong></a></p>`;
};

/** One book (L2-01, Juno's spec of 2026-11-03): why to read it, what to talk about, what's next. */
/**
 * W3-9: said above the questions, only on pages that have them. True by QUESTIONS.md's rule (each
 * question needs only what the book is about), and grounded in RESEARCH.md R3: members who haven't
 * finished are a common friction, and letting them come helps. N-010: no "ending", since every
 * book on the site is now nonfiction (wording from Juno's review of #62).
 */
export const TALK_BEFORE = 'You don’t need to finish the book to talk about these.';

export function bookPage(topics, topic, book, { header, footer }, questions, ranking = null) {
  const start = book.id === topic.start;
  const because = start ? topic.startBecause : null;
  const path = bookPath(topic, book);
  const { pages } = bookLength(book.notes);
  // At most four more from the shelf, Start here first, never this book.
  const others = topic.books.filter((b) => b.id !== book.id).slice(0, 4);
  const moreTitle = `More on ${topic.about}`;
  const kind = `a good book on ${topic.about}`;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Book',
    name: book.title,
    author: personsOf(book.author),
    url: SITE + path,
    // The work's first publication, never an edition's (PLAN §7.12). "c. 180" or "399 BC" isn't an
    // ISO year, so those books simply carry no date rather than a made-up one.
    ...(/^\d{4}$/.test(String(book.year)) ? { datePublished: String(book.year) } : {}),
    ...(pages && /\bPages: \d+/.test(book.notes) ? { numberOfPages: pages } : {}),
  };
  const more = others
    .map(
      (b) => `<li>
                <a class="more-book" href="${bookPath(topic, b)}">
                  ${cloth(b)}
                  <span class="more-title">${esc(b.title)}</span>
                  <span class="more-by">${esc(b.author)}</span>
                </a>
              </li>`,
    )
    .join('\n              ');
  return `${withData(head({
    title: `${book.title} by ${book.author}, ${kind}`,
    description: book.why,
    path,
    // Until books get their own cards, a shared book shows its shelf's card (Juno's book-page spec).
    image: { src: `/img/og/${topic.id}.jpg`, alt: `${topic.label}: a shelf on Stoa.` },
  }).replace('  </head>', '    <script type="module" src="/keep.js"></script>\n  </head>'), data)}${header}    <main id="main">
      <article class="wrap book-page" data-path="${path}">
        <p class="book-back"><a href="/books/${topic.id}">${esc(topic.label)}</a></p>
        <div class="book-side">
          ${cloth(book).replace('class="cloth"', 'class="cloth book-cloth"')}
          <div class="book-act">
            ${buySave(book, path, '            ')}${inApp(book) ? `
            <p class="book-club"><a href="${esc(appLink('read', book.id, path))}">Read it with a club</a></p>` : ''}
            <p class="book-share" hidden><button type="button" class="link-button" data-share data-title="${esc(book.title)}">Share this book</button> <span class="book-share-status" role="status"></span></p>
          </div>
        </div>
        <header class="book-head">
          <h1 id="title">${esc(book.title)}</h1>
          <p class="book-by">${esc(book.author)}, ${esc(book.year)}</p>${bookFacts(book, because, '          ', false)}${rankArea(book.id, ranking, '          ')}
        </header>
        <div class="book-main">
          <p class="book-why">${esc(book.why)}</p>${
            because
              ? `
          <p class="book-start"><span class="pick-label">Start here on ${esc(topic.label)}</span> ${esc(because.text)} <a href="${esc(because.url)}">Source: ${esc(because.source)}<span aria-hidden="true"> ↗</span></a></p>`
              : ''
          }${
            questions?.length
              ? `
          <section class="talk" aria-labelledby="talk-title">
            <h2 id="talk-title">Talk about it</h2>
            <p class="talk-before">${TALK_BEFORE}</p>
            <ol class="talk-list">
              ${questions.map((q) => `<li>${esc(q)}</li>`).join('\n              ')}
            </ol>
            <p class="talk-note">Questions we wrote from what the book covers. <a href="/books#how-we-pick">How we pick</a>. For more, try our <a href="/guide#questions">questions for any book</a>.</p>
            <p class="talk-prep" hidden><button class="button secondary" type="button" data-copy-talk data-title="${esc(`${book.title} by ${book.author}`)}">Copy for your club</button> <button class="link-button" type="button" data-print>Print a discussion sheet</button> <span class="talk-prep-status" role="status"></span></p>
          </section>`
              : ''
          }
        </div>
        <section class="more-books" aria-labelledby="more-title">
          <h2 id="more-title">${esc(moreTitle)}</h2>
          <div class="more-row">
            <ul class="more-shelf" role="list">
              ${more}
            </ul>
          </div>
          <p class="more-links"><a href="/books/${topic.id}">All ${topic.books.length} books on ${esc(topic.about)} <span aria-hidden="true">→</span></a></p>
          ${nextShelf(topics, topic)}
        </section>
      </article>
    </main>
${footer}`;
}

// ---- Catalog tier (PLAN.md row 2, D-S2-1). Spec: squad/design/SPEC-2026-11-03-catalog-scale.md §B ----

/** Labels for the subjects the catalog adds (POLICY.md §2). The 12 site subjects keep SUBJECTS.md's. */
export const CATALOG_LABELS = { religion: 'Religion and belief', arts: 'Arts and culture', society: 'Society', travel: 'Travel and exploration', business: 'Business' };
/** Search-only aliases for those subjects (Theo's alias table, as for SUBJECTS.md); never shown. */
export const CATALOG_ALIASES = {
  religion: ['faith', 'belief', 'theology', 'spirituality'],
  arts: ['art', 'music', 'architecture', 'film', 'literature', 'food history'],
  society: ['sociology', 'anthropology', 'cities', 'crime', 'true crime', 'sport', 'education'],
  travel: ['travel writing', 'exploration', 'expeditions', 'journeys'],
  business: ['companies', 'management', 'leadership', 'startups', 'entrepreneurs', 'corporate history'], // WS-46
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sep 2026" when the month is known, else "2026". Always the WORK's first publication (SCHEMA.md). */
export function firstPublished(w) {
  const { year, date } = w.first_published;
  if (year == null) return ''; // needs_check: shown nowhere (catalog.mjs shownFirst)
  const m = /^\d{4}-(\d{2})/.exec(date || '');
  const y = year < 0 ? `${-year} BCE` : String(year);
  return m ? `${MONTHS[Number(m[1]) - 1]} ${y}` : y;
}

/**
 * PLAN row 5's exact wording: "Winner of the 2026 <prize>", "Shortlisted for the 2026 <prize> (as of Nov 2026)".
 * "as of" only while a list can still change: the prize year is the year we checked it, or the one
 * before. A 2006 shortlist is settled history and reads without it (Juno, #73).
 */
export function recognitionLine(r) {
  return defaultRecognitionLine(r);
}
export { pendingAsOf, houseDate };

/** Spec §B.4 order: winner, then shortlist or finalist, then longlist; newest first within each. */
const RECOG_RANK = { winner: 0, shortlist: 1, finalist: 1, longlist: 2 };
export const recognitionOrder = (list) => [...list].sort((a, b) => RECOG_RANK[a.status] - RECOG_RANK[b.status] || b.year - a.year);

/** A pick's byline ("A and B", "A, B and C") as schema.org Persons: one object for one author, a list for more. */
export function personsOf(byline) {
  const names = String(byline).split(/\s*,\s*|\s+and\s+|\s*&\s*/).map((n) => n.trim()).filter(Boolean);
  const people = names.map((name) => ({ '@type': 'Person', name }));
  return people.length === 1 ? people[0] : people;
}

/** Reader words for what a source supports (provenance.fields). */
const FIELD_WORDS = { title: 'title', subtitle: 'title', authors: 'author', first_published: 'dates', editions: 'editions', subjects: 'subject', cover: 'cover', ids: 'identifiers', languages: 'language', description: 'description', recognition: 'recognition' };
function sourceSupports(fields = []) {
  const words = [];
  for (const f of fields) {
    const w = FIELD_WORDS[f] || String(f).replace(/_/g, ' ');
    if (!words.includes(w)) words.push(w);
  }
  return words.join(', ');
}
// Readers see where a fact came from by its publisher's name, never our pipeline's step names
// ("openlibrary-dump", "title-fix"): a fix is named for the record it was checked against (Iris recon).
const SOURCE_NAMES = { openlibrary: 'Open Library', 'openlibrary-dump': 'Open Library', wikidata: 'Wikidata' };
export const HOST_NAMES = {
  'apps.npr.org': 'NPR Books We Love',
  'marginalrevolution.com': 'Marginal Revolution',
  'nytimes.com': 'The New York Times',
  'barnesandnoble.com': 'Barnes & Noble',
  'gutenberg.org': 'Project Gutenberg',
  'hodder.co.uk': 'Hodder & Stoughton',
  'openlibrary.org': 'Open Library',
  'fivebooks.com': 'Five Books',
  'acquired.fm': 'Acquired', // podcast; the re-keyed works (argmax #207) link episode pages
  'lccn.loc.gov': 'Library of Congress',
  'wikidata.org': 'Wikidata',
  'kirkusreviews.com': 'Kirkus Reviews',
  'nationalbook.org': 'National Book Foundation',
  'pulitzer.org': 'Pulitzer Prizes',
  'thebookerprizes.com': 'Booker Prizes',
  'bookcritics.org': 'National Book Critics Circle',
  'ala.org': 'American Library Association',
  'en.wikipedia.org': 'Wikipedia',
  'thebailliegiffordprize.co.uk': 'Baillie Gifford Prize',
  'search.worldcat.org': 'WorldCat',
  'press.uchicago.edu': 'University of Chicago Press',
  'bibliovault.org': 'University of Chicago Press (BiblioVault)',
  'hachette.co.uk': 'Hachette UK',
  'quarto.com': 'Quarto',
  'books.google.com': 'Google Books',
  'economist.com': 'The Economist',
  'publishersweekly.com': 'Publishers Weekly',
  'nieman.harvard.edu': 'Nieman Foundation',
  'biographersinternational.org': 'Biographers International',
  'manhattan.institute': 'Manhattan Institute',
  'link.library.waubonsee.edu': 'Waubonsee Community College Library',
  'arsenalpulp.com': 'Arsenal Pulp Press',
  'simonandschuster.net': 'Simon & Schuster',
  'simonandschuster.com': 'Simon & Schuster',
  'link.springer.com': 'Springer',
  'harpercollins.ca': 'HarperCollins Canada',
  'oreilly.com': "O'Reilly Media",
  'venturedeals.com': 'Venture Deals (the authors)',
  'hachettebookgroup.com': 'Hachette Book Group',
  'libs.uga.edu': 'University of Georgia Libraries',
  'culanth.org': 'Society for Cultural Anthropology',
  'sha.americananthro.org': 'Society for Humanistic Anthropology',
  'goldmansachs.com': 'Goldman Sachs',
  'press.princeton.edu': 'Princeton University Press',
  'englishpen.org': 'English PEN',
  'library.columbia.edu': 'Columbia University Libraries',
  'thenewpress.org': 'The New Press',
  'thelagosreview.ng': 'The Lagos Review',
  'publishinghistory.com': 'Publishing History',
  'penguinrandomhouse.com': 'Penguin Random House',
  'penguin.co.uk': 'Penguin Books UK',
  'store.hbr.org': 'Harvard Business Review Press',
  'harpercollins.co.uk': 'HarperCollins UK',
  'panmacmillan.com': 'Pan Macmillan',
  'wwnorton.com': 'W. W. Norton & Company',
  'canongate.co.uk': 'Canongate',
  'mheducation.com': 'McGraw Hill',
  'mheducation.co.uk': 'McGraw Hill UK',
  'cundillprize.com': 'Cundill History Prize',
  'gelber.munkschool.utoronto.ca': 'Lionel Gelber Prize',
  'orwellfoundation.com': 'Orwell Foundation',
  'pbk.org': 'Phi Beta Kappa',
  'penderynprize.com': 'Penderyn Music Book Prize',
  'royalsociety.org': 'Royal Society',
  'wainwrightprize.com': 'Wainwright Prize',
  'wolfsonhistoryprize.org.uk': 'Wolfson History Prize',
  'womensprize.com': "Women's Prize",
  'stella.org.au': 'Stella Prize',
};
const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
/** The link and the human name for one provenance entry. A record may list several URLs (" ; "): the first is linked. */
export function sourceLink(p) {
  const record = String(p.record || '').split(' ; ')[0].trim();
  const raw = /^https:\/\/\S+$/.test(record) ? record : /^openlibrary/.test(p.source) && /^\/(works\/OL\d+W|books\/OL\d+M)$/.test(record) ? `https://openlibrary.org${record}` : null;
  // A Google Books API record links the volume's reader page, not the API's JSON.
  const gb = raw?.match(/^https:\/\/(?:www\.)?googleapis\.com\/books\/v1\/volumes\/([\w-]+)/);
  const href = gb ? `https://books.google.com/books?id=${gb[1]}` : raw;
  const host = href ? hostOf(href) : '';
  const name = /^\/books\//.test(record) ? 'Open Library edition' : SOURCE_NAMES[p.source] || HOST_NAMES[host] || host || 'Catalog record';
  return { href, name };
}
/** "Nov 2026" from a YYYY-MM-DD date. */
const monthYear = (d) => (/^\d{4}-\d{2}/.test(d || '') ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : '');

const subjectLabel = (topics, id) => topics.find((t) => t.id === id)?.label || CATALOG_LABELS[id] || id;

/** Read next on a catalog page: only reasons that are plain facts (spec §B.9). Same author first. */
function catalogRelated(w, byAuthor) {
  const out = [];
  for (const a of w.authors) for (const o of byAuthor.get(a.name) || []) if (o.id !== w.id && !out.includes(o)) out.push(o);
  return out.slice(0, 3).map((o) => ({ work: o, reason: 'Same author' })); // PLAN v2 AC 15: at most 3 (Sage C2)
}

/** The strongest sourced proof for a work, as linked HTML, or '' (UX pass #1). */
export function proofLine(w, ev) {
  const r = recognitionOrder(w.recognition || [])[0];
  if (r) return `<a href="${esc(r.url)}">${esc(recognitionLine(r))}<span aria-hidden="true">&nbsp;↗</span></a>`;
  const rec = (ev?.byWork?.get(w.id) || []).filter((l) => RECOMMENDED[l.type] && l.published).sort((a, b) => String(b.published).localeCompare(String(a.published)))[0]; // undated: skipped (Vera, #141)
  if (rec?.show) return `<a href="${esc(rec.url)}">Recommended on ${esc(rec.show)}<span aria-hidden="true">&nbsp;↗</span></a>`;
  return '';
}

/** The Sources entry for a why line: who wrote it, where, and under what licence. */
export function whySource(why) {
  if (why.source === 'wikipedia') {
    const rev = why.revid ? `https://en.wikipedia.org/w/index.php?oldid=${encodeURIComponent(why.revid)}` : why.url;
    return `<li><a href="${esc(rev)}">Wikipedia, “${esc(why.title)}”<span aria-hidden="true">&nbsp;↗</span></a><span class="book-src-what">: the line under the title, copied from the article by Wikipedia contributors, <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></span></li>`;
  }
  return `<li><a href="${esc(why.url)}">Wikidata<span aria-hidden="true">&nbsp;↗</span></a><span class="book-src-what">: the line under the title, from its description (CC0)</span></li>`;
}

/**
 * A book page's title names the year only when another work has the same title and author (UX-11, Juno): the
 * page's own name is "<Title> by <Author>", and the year is there to tell two of them apart.
 */
export function sharesName(w, byAuthor) {
  const t = String(w.title || '').toLowerCase();
  return (w.authors || []).some((a) => (byAuthor?.get(a.name) || []).some((o) => o.id !== w.id && String(o.title || '').toLowerCase() === t));
}

export function catalogPage(topics, w, { header, footer }, byAuthor, ev = null, why = null, ranking = null) {
  const path = catalogPath(w);
  const home = w.subjects.home;
  const topic = topics.find((t) => t.id === home);
  const label = subjectLabel(topics, home);
  const by = authorLine(w);
  const when = firstPublished(w);
  const cover = coverUrl(w);
  const index = indexable(w);
  const editions = bookEditions(w);
  const related = catalogRelated(w, byAuthor);
  const start = topic?.books.find((b) => b.id === topic.start);
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Book',
    name: w.title,
    author: w.authors.map((a) => ({ '@type': 'Person', name: a.name })),
    // Only a work-level first publication. An edition-level date can be a reprint's, so search
    // shows none for it (#85) and neither does the structured data (Forge, row 10).
    // An unchecked date (needs_check) is left out too.
    // BCE years are left out too: schema.org dates are ISO 8601 and a negative year is a poor fit (Sage).
    ...(w.first_published.level !== 'work' || w.first_published.year == null || w.first_published.year < 0 ? {} : { datePublished: w.first_published.date || String(w.first_published.year) }),
    url: SITE + path,
    // No isbn: that is an edition fact, and this Book is the work (Forge, Sage N-025).
  };
  let html = withData(
    head({
      title: `${w.title} by ${by}${when && sharesName(w, byAuthor) ? ` (${firstPublished({ first_published: { year: w.first_published.year } })})` : ''}`,
      description: w.description?.text || `${w.title}${w.subtitle ? `: ${w.subtitle}` : ''}, by ${by}.${when ? ` First published ${when}.` : ''} Filed under ${label} on Stoa.`,
      path,
      image: topic ? { src: `/img/og/${topic.id}.jpg`, alt: `${topic.label}: a shelf on Stoa.` } : undefined,
    }),
    data,
  );
  // Thin pages stay out of search engines until they carry something a bare card doesn't (PLAN §3).
  if (!index) html = html.replace('  </head>', '    <meta name="robots" content="noindex" />\n  </head>');
  html = html.replace('  </head>', '    <script type="module" src="/keep.js"></script>\n  </head>'); // PLAN row 9 (Wren)
  const sources = (w.provenance || []).map((p) => {
    const { href, name } = sourceLink(p);
    const supports = sourceSupports(p.fields);
    return `<li>${href ? `<a href="${esc(href)}">${esc(name)}<span aria-hidden="true">&nbsp;↗</span></a>` : esc(name)}${supports ? `<span class="book-src-what">: ${esc(supports)}</span>` : ''}</li>`;
  });
  // The why line's own source (POLICY §7a): Wikipedia names the article, links the revision the
  // sentence was copied from and states the licence; Wikidata (CC0) links the item.
  if (why) sources.push(whySource(why));
  // When this record last changed here, not the source's modified date. It reads "Updated" until
  // Ledger writes a real last_checked date; then it becomes "Checked" (Sage, #79).
  const checked = monthYear(w.last_changed);
  // UX pass #1 (Juno): one sourced proof line under the head, the strongest we have: a prize, else a
  // recommendation. Nothing when neither exists; nothing is generated.
  const proof = proofLine(w, ev);
  // The prize the proof line shows is not listed again below (Juno, item 1 nit 1).
  const moreRecognition = recognitionOrder(w.recognition || []).slice(1);
  return `${html}${header}    <main id="main">
      <article class="wrap book-page catalog-page" data-path="${path}">
        <p class="book-back"><a href="/books/${home}">${esc(label)}</a></p>
        <div class="book-side">
          ${cover
            ? // The cloth sits under the photo: if Open Library has no image (404 with ?default=false), the cloth shows, no JS needed.
              `<span class="book-cover-wrap">${cloth({ title: w.title, author: by }).replace('class="cloth"', 'class="cloth book-cloth"')}<img class="book-cover" src="${esc(cover)}" alt="" width="200" height="300" loading="lazy" decoding="async" /></span>`
            : cloth({ title: w.title, author: by }).replace('class="cloth"', 'class="cloth book-cloth"')}
          <div class="book-act">
            ${buySave(w, path, '            ')}
          </div>
        </div>
        <header class="book-head">
          <h1 id="title">${esc(w.title)}</h1>${w.subtitle ? `\n          <p class="book-sub">${esc(w.subtitle)}</p>` : ''}
          <p class="book-by">${esc(by)}</p>
${when ? `          <p class="book-first">First published ${esc(when)}</p>
` : ''}          <p class="book-filed">Filed under <a href="/books/${home}">${esc(label)}</a></p>${!why && proof ? `
          <p class="book-proof">${proof}</p>` : ''}${rankArea(w.id, ranking, '          ')}
        </header>${
          why
            ? `
        <div class="book-lede">
          <p class="book-why" data-verbatim>${esc(why.sentence)}</p>${proof ? `
          <p class="book-proof">${proof}</p>` : ''}
        </div>`
            : ''
        }
        <div class="book-main">${
          w.description
            ? `
          <blockquote class="book-desc"><p>${esc(w.description.text)}</p></blockquote>
          <p class="book-desc-src">Description from <a href="${esc(w.description.url)}">${esc(w.description.source)}</a></p>`
            : ''
        }${
          moreRecognition.length
            ? `
          <section class="book-recog" aria-labelledby="recog-title">
            <h2 id="recog-title">Recognition</h2>
            <ul role="list">
              ${moreRecognition.map((r) => `<li><a href="${esc(r.url)}">${esc(recognitionLine(r))}<span aria-hidden="true">&nbsp;↗</span></a></li>`).join('\n              ')}
            </ul>
          </section>`
            : ''
        }${evidenceBlocks(ev, w.id)}
        </div>${
          related.length
            ? `
        <section class="more-books" aria-labelledby="more-title">
          <h2 id="more-title">Read next</h2>
          <ul class="read-next" role="list">
            ${related.map(({ work: o, reason }) => `<li><a href="${catalogPath(o)}">${esc(o.title)}</a> <span class="read-next-why">${esc(reason)}${firstPublished(o) ? `, ${esc(firstPublished(o))}` : ''}</span></li>`).join('\n            ')}
          </ul>
        </section>`
            : ''
        }
        <div class="book-extra">${
          start
            ? `
          <p class="book-start-line">New to ${esc(topic.label)}? Start with <a href="${bookPath(topic, start)}"><cite>${esc(start.title)}</cite></a> <span aria-hidden="true">→</span></p>`
            : ''
        }${
          editions.length
            ? `
          <details class="book-editions">
            <summary>Editions (${editions.length})</summary>
            <ul role="list">
              ${editions.map((e) => `<li>${editionLine(e)}</li>`).join('\n              ')}
            </ul>
          </details>`
            : ''
        }
        </div>
        <section class="book-sources" aria-labelledby="sources-title">
          <h2 id="sources-title">Sources</h2>
          <ul role="list">
            ${sources.join('\n            ')}
          </ul>
          <p class="book-sources-note">${checked ? `Updated ${esc(checked)}. ` : ''}Catalog details, not a Stoa pick. ${DATES_NOTE}</p>${cover ? `
          ${COVER_CREDIT}` : ''}
        </section>
      </article>
    </main>
${footer}`;
}

// ---- Gallery Book template (WS-19, DESIGN-C §3 Book). Built only with STOA_GALLERY=1 for now. ----

/** The ranking slot's words: what a ranked book was ranked on, "Not yet ranked", or nothing without an export. */
export function rankText(id, ranking) {
  if (!ranking) return '';
  const e = ranking.works[id];
  if (!isRanked(e)) return rankSlot(NOT_RANKED, false);
  const lines = basisLines(e.basis);
  return lines.length ? rankSlot(lines.map((l, i) => (i ? l[0].toLowerCase() + l.slice(1) : l)).join('; '), true) : '';
}

/**
 * "Why it's here" (SPEC-SHELL §3, DIRECTION §11): the counted evidence behind a ranked book, one item a line,
 * then How we rank. Nothing for a book without counted evidence: no "Not yet ranked" anywhere.
 */
/** A tile's proof line: the card's own words (trustLine), counted evidence only, else ''. */
const galleryProofText = (id, recognition, ranking) => {
  const t = trustLine({ recognition: recognition || [], basis: ranking?.works[id]?.basis || [], people: peopleFor(id) });
  return t?.ev ? t.text : '';
};

/** The same proof line in a book row (SPEC-SHELL §7.3): the brass dot and the words, no "Ranked on:" (Vera). */
const galleryProofRow = (id, recognition, ranking) => {
  const t = galleryProofText(id, recognition, ranking);
  return t ? `<p class="tr"><span>${esc(t)}</span></p>` : '';
};

/**
 * A ranked row's one proof line when it has no BOOKS.md why (Juno's B5 ruling on #733): the analysis' fuller line ("Recommended by
 * product leader Ken Norton (Bring the Donuts)"), plus " and N more" for the other verified recommenders. The short line
 * stays when the fuller one names anyone but the card's lead, runs past 110 characters, or is a method note ("Ranked on
 * its description alone…"). '' when the short line stands.
 */
export function richProof(short, why, people) {
  const names = [...new Set((people || []).filter(Boolean))];
  const lead = names[0];
  // "Ryan Holiday (Ryan Holiday)": a source that is the person's own name says nothing twice (Vera on #733).
  const w = String(why || '').trim().replace(/\.$/, '').replace(/ \(([^()]+)\)$/, (m, src) => (src.trim() === lead ? '' : m));
  if (!short || !names.length || !w.startsWith('Recommended by ') || !short.startsWith('Recommended by ')) return '';
  const named = w.slice('Recommended by '.length);
  // One person only: "A and B and C" would be counted wrong by " and N more" (Vera on #733).
  if (!named.includes(lead) || / and /.test(named.replace(/\([^()]*\)/g, '')) || names.slice(1).some((n) => named.includes(n))) return '';
  const line = names.length > 1 ? `${w} and ${names.length - 1} more` : w;
  return line.length <= 110 ? line : '';
}
const galleryProofRich = (id, recognition, ranking) => {
  const t = richProof(galleryProofText(id, recognition, ranking), analysisOf(id)?.why, peopleFor(id));
  return t ? `<p class="tr"><span>${esc(t)}</span></p>` : '';
};

const WHY_VERB = { winner: 'Won', finalist: 'Finalist for', shortlist: 'Shortlisted for', longlist: 'Longlisted for' };
export function whyHere(id, ranking, recognition = [], ev = null) {
  const e = ranking?.works[id];
  if (!isRanked(e)) return '';
  // A prize reads in the proof line's words (trustLine), so the two never disagree ("Finalist for", Juno #278).
  const said = new Map(
    (recognition || []).filter((r) => r && WHY_VERB[r.status] && r.prize && r.year).map((r) => [`${r.prize}|${r.year}`, `${WHY_VERB[r.status]} the ${r.prize}, ${r.year}`])
  );
  const lines = basisLines(e.basis.map((b) => (b?.kind === 'prize' && said.has(b.award_id) ? { kind: 'said', text: said.get(b.award_id) } : b)));
  if (!lines.length) return '';
  // Each counted recommender with a dated source is its own item; the rest stay on one "Recommended by" line.
  const names = [...new Set(e.basis.filter((b) => b?.kind === 'recommendation' && b.name).map((b) => b.name))];
  const sourced = recommendationItems(ev, id, names);
  const left = names.filter((n) => !sourced.some((x) => x.who === n));
  const items = lines.flatMap((l) =>
    l.startsWith('Recommended by ') && sourced.length ? [...sourced.map((x) => x.html), ...(left.length ? [esc(`Recommended by ${nameList(left)}`)] : [])] : [esc(l)]
  );
  return `
            <section class="why-here" aria-labelledby="why-here"><h2 id="why-here">Why it’s here</h2><ul class="why-l">${items.map((l) => `<li>${l}</li>`).join('')}</ul><p><a class="lnk" href="/about/ranking">How we rank</a></p></section>`;
}

/** Recommenders Why it's here lists with a source, left out of "Recommended on" under it. */
const whyNames = (id, ranking, ev) => {
  if (G_ANALYSIS) return new Set((analysisOf(id)?.picks || []).map((p) => p.name));
  const e = ranking?.works[id];
  if (!isRanked(e)) return new Set();
  const names = [...new Set(e.basis.filter((b) => b?.kind === 'recommendation' && b.name).map((b) => b.name))];
  return new Set(recommendationItems(ev, id, names).map((x) => x.who));
};

/** Gallery menus, footer and crumbs: Theo's 12 at /subject/<slug> (built with the flag on). */
const G_SUBJECTS = SUBJECTS_V2.map((x) => ({ ...x, href: `/subject/${x.slug}` }));
let G_GENRE_MAP = null;
/** Each Best of list's rows by its path, for Ways in's fans (set with setLists). */
let G_LIST_ROWS = new Map();
/** A retired subject (Nature, Design) has no page of its own (G3): its books link to their own genre, else its successor. */
const retiredLink = (slug, bookId) => {
  G_GENRE_MAP ??= readGenreMap();
  const own = bookId && GENRES.find((g) => g.id === G_GENRE_MAP.get(bookId)?.genre);
  const g = own || GENRES.find((x) => x.slug === RETIRED[slug]);
  return g ? { href: `/subject/${g.slug}`, label: g.label } : null;
};
/** A book's subject link, in the genre's tile name when it is one of the 19 genre pages (R3-2). */
const gSubject = (oldId, bookId) => {
  const x = G_SUBJECTS.find((g) => g.id === subjectOf(oldId));
  if (x && RETIRED[x.slug]) return shortLink(retiredLink(x.slug, bookId) || { href: x.href, label: x.label });
  return x ? shortLink({ href: x.href, label: x.label }) : { href: `/books/${oldId}`, label: oldId };
};

// Rhea's ranking analysis (data/rank/analysis.json), null without one: the book page's F.1 proof line and F.3/F.4 block.
let G_ANALYSIS = null;
const analysisOf = (id) => G_ANALYSIS?.works[id] || null;
/** The subject link on the rank line: the analysis names the subject by its v2 id. */
const anSubject = (e) => {
  const x = e?.subject?.id && G_SUBJECTS.find((g) => g.id === e.subject.id);
  if (x && RETIRED[x.slug]) return shortLink(retiredLink(x.slug));
  return x ? shortLink({ href: x.href, label: x.label }) : null;
};
/** True when the page lists at least one published recommendation for the work. */
const hasPicks = (ev, id) => (ev?.byWork?.get(id) || []).some((l) => RECOMMENDED[l.type]);
/**
 * The founders rail's proof (Juno, #693): a tech-group recommender leads, never the count while one can lead. First the
 * tech-group person whose line fits the tile's 3 lines; else the first tech-group name in 4 (this rail only, the
 * checked prizes' allowance; the rail's subgrid keeps every card's actions on one baseline); else the count.
 */
export function foundersProof(names, tech, used = new Set(), noLead = new Set()) {
  const lead = (t) => [t, ...names.filter((n) => n !== t)];
  const fits = (t, lines) => { const line = trustLine({ people: lead(t) }); return line && tileProofInfo(line.text, { lines }).text === line.text ? line : null; };
  // `names` is namesById's order (tech group first, then most verified picks), so the first that fits is the tie-break.
  // The lead rotates down the rail (Juno, #693): someone who hasn't led an earlier card first; a repeat only if no one else fits.
  // Rotation draws from Theo's lead:yes and unset tech names (Juno, Nov 24). A lead:no guest still qualifies the book (the
  // flag names, never qualifies); the line then leads with the best other name in namesById's tier order, any group.
  const techNames = names.filter((n) => tech.has(n) && !noLead.has(n));
  for (const lines of [3, 4]) {
    const ok = techNames.filter((t) => fits(t, lines));
    const t = ok.find((x) => !used.has(x)) || ok[0];
    if (t) { used.add(t); return { trust: fits(t, lines), ...(lines > 3 ? { proofLines: lines } : {}) }; }
  }
  return { trust: trustLine({ people: techNames.length ? lead(techNames[0]) : names }) };
}

/** "Why it's ranked" / "Not ranked yet" with the analysis; the older "Why it's here" without one. */
const rankedBlock = (id, ranking, recognition, ev, { shelf = false, picks = null } = {}) =>
  G_ANALYSIS ? analysisBlock(analysisOf(id), { subject: anSubject(analysisOf(id)), fallback: defaultUnranked(G_ANALYSIS), shelf, graded: Boolean(gradeOf(id)), picksPending: hasPicks(picks ?? ev, id), people: peopleFor(id) }) : whyHere(id, ranking, recognition, ev);
/** The header's proof line (F.1): the `why` line, verbatim, on a ranked book; none on an unranked one. */
const headerProof = (id, ranking) => {
  if (!G_ANALYSIS) return undefined;
  const w = whyLine(analysisOf(id));
  // R3-5 (Juno): a recommendation reads as the cards and Discover read it, "Recommended by Ken Norton" (every name,
  // no role or source); the role and the source link stay in the "Recommended by" section below.
  if (w && /^Recommended by /.test(w)) {
    const t = galleryProofText(id, [], ranking);
    if (/^Recommended by /.test(t)) return esc(t);
    // No verified recommender (People on): no name the Recommended by section can't back (Vera A, #687), so no line.
    if (G_NAMES) return '';
  }
  return w ? esc(w) : '';
};

const thousands = (s) => String(s).replace(/\d{4,}/g, (n) => Number(n).toLocaleString('en-US'));
const bare = (t) => String(t).replace(/\.$/, '');

/** Save for a book the app can save, or Keep on this device for one it can't (Sage, #66). */
function gallerySave(book, path, app = canSave(book)) {
  const name = String(book.title).split(':')[0].trim();
  if (!app) return keepRowButton({ id: book.id, title: book.title, author: book.author, year: book.year, path, app: false }).replace('class="link-button find-keep"', 'class="btn"');
  return `<a class="btn" href="${esc(appLink('save', book.id, path))}" aria-label="Want to read ${esc(name)}">${G_SAVE} Want to read</a>`;
}

/**
 * The book's one proof line (DESIGN-C §2, SPEC-SHELL §3): a prize, else the recommenders the ranking counts.
 * No counted evidence, no line.
 */
export function galleryProof(w, ev, ranking = null) {
  // The same words as the book's card on home and in rails (trustLine), as plain text on both (Juno #278);
  // Why it's here, under it, carries the links.
  const t = trustLine({ recognition: w.recognition || [], basis: ranking?.works[w.id]?.basis || [], people: peopleFor(w.id) });
  return t?.ev ? esc(t.text) : '';
}

// The book page's buy buttons (SPEC-SHELL §7.9, §7.9a): Read free first when the publisher gives the book away, then
// Buy on Amazon. A work in print only under a later title buys that edition and says so in one line.
export function galleryBuy(work, exceptions = readBuyExceptions(), config = BUY, { className = 'btn ghost' } = {}) {
  const ex = exceptions.get(work?.id) || {};
  const own = verifiedIsbn10(work);
  // A US-title row replaces the work's own (UK) buy; a successor only fills in when the work has none.
  const viaSuccessor = ex.successor && (!own || ex.successor.us) ? ex.successor : null;
  // The accessible name says which edition the link opens: "Paris 1919, the US edition of Peacemakers" (Juno #318).
  const short = (t) => String(t ?? '').split(':')[0].trim();
  const name = viaSuccessor ? `${short(viaSuccessor.title)}, the ${viaSuccessor.us ? 'US edition' : 'reissue'} of ${short(work.title)}` : '';
  const { a, note } = buyAnchor(viaSuccessor ? { ...work, buy: successorBuy(work, ex.successor) } : work, config, { className, name });
  const free = ex.free ? freeAnchor(work, ex.free, { className }) : '';
  return { buy: free + a, buyNote: a ? note : '', buySuccessor: a && viaSuccessor ? successorLine(ex.successor) : '', buyPrint: ex.print ? printLine(ex.print) : '' };
}

/** A pick's page in the Gallery look: /books/<topic>/<id>. Same facts as bookPage(), nothing new. */
export function galleryBookPage(topics, topic, book, questions, ranking = null, picks = {}, ev = null) {
  const start = book.id === topic.start;
  const because = start ? topic.startBecause : null;
  const path = bookPath(topic, book);
  const { prizes, free, lengthLabel, pages } = bookNotes(book.notes);
  const rec = picks[book.id];
  const coverOf = (b, size) => (picks[b.id] ? coverUrl(picks[b.id], size) : null);
  // One proof line, the same words as the book's card (SPEC-SHELL §3): the ranking's evidence first.
  // One proof line, the same words as the book's card (SPEC-SHELL §3): counted evidence only, else none.
  const proof = galleryProof({ id: book.id, recognition: rec?.recognition || [] }, null, ranking);
  const otherPrizes = because ? prizes.filter((p) => !because.text.includes(p.split(',')[0].trim())) : prizes.slice(1);
  const line = [G_PEOPLE ? G_PEOPLE.byline(book.id) || esc(book.author) : esc(book.author), esc(book.year)].filter(Boolean).join(', '); // "Author, year" everywhere; Length is in the details (Juno #278)
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Book',
    name: book.title,
    author: personsOf(book.author),
    url: SITE + path,
    ...(/^\d{4}$/.test(String(book.year)) ? { datePublished: String(book.year) } : {}),
    ...(pages && /\bPages: \d+/.test(book.notes) ? { numberOfPages: pages } : {}),
  };
  const others = topic.books.filter((b) => b.id !== book.id);
  const head = galleryHead({
    title: `${book.title} by ${book.author}, a good book on ${topic.about}`,
    description: book.why,
    path,
    image: { src: `/img/og/${topic.id}.jpg`, alt: `${topic.label}: a shelf on Stoa.` },
    data,
    extra: '\n    <script type="module" src="/keep.js"></script>',
  });
  const cover = coverOf(book, 'hero');
  const main = bookMain({
    id: book.id,
    desc: descriptionLine(G_DESC.get(book.id)),
    path,
    title: book.title,
    line,
    by: book.author ?? book.authors, // the surname on the title block when there's no cover (DIRECTION §4)
    coverSrc: cover,
    crumbs: [{ href: '/discover#genres', label: 'Genres' }, gSubject(topic.id, book.id)],
    botm: botmBadge(book.id),
    proof,
    proofLine: headerProof(book.id, ranking),
    reason: book.why,
    save: gallerySave(book, path),
    ...galleryBuy({ ...book, buy: rec?.buy }),
    facts: [
      ['Length', lengthLabel ? esc(thousands(lengthLabel)) : ''],
      ['Prize', otherPrizes.map((p) => esc(bare(p))).join('<br />')],
      ['Free copy', free ? `<a href="${free}">Free to read online</a>` : ''],
    ],
    questions,
    club: inApp(book) ? appLink('read', book.id, path) : null,
    body: `${rankedBlock(book.id, ranking, rec?.recognition, undefined, { shelf: true, picks: ev })}${recBlock(ev, book.id, whyNames(book.id, ranking, ev))}${cover ? `\n            ${COVER_CREDIT}` : ''}`,
    more: others.map((b) => ({ id: b.id, href: bookPath(topic, b), title: b.title, by: b.author, coverSrc: coverOf(b), saveHref: canSave(b) ? appLink('save', b.id, bookPath(topic, b)) : null, proof: galleryProofText(b.id, picks[b.id]?.recognition, ranking) })),
    similar: similarCards(book.id, book.author),
    moreTitle: `More in ${gSubject(topic.id).label}`,
    moreHref: gSubject(topic.id).href,
    moreLabel: 'See all',
  });
  return linkRecommenders(`${head}${galleryHeader(G_SUBJECTS)}${main}${galleryFooter(G_SUBJECTS)}`);
}

/** The descriptions.jsonl row a Gallery book page shows as About this book, or null when it shows none. */
const shownQuote = (id) => (G_DESC.has(id) && descriptionLine(G_DESC.get(id)) ? G_DESC.get(id) : null);
/**
 * Whether a Gallery book page carries Stoa's own content, beyond a quote (Atlas, Nov 13): genre reasons (the ranking's
 * why line), evidence (a Recommended on list), or a like-list (the similar-books rail). Each is what the page draws.
 */
// What the page draws (#687): the header's why line (none for a recommendation with no verified name) and the
// Recommended by section as built (verified people with People on).
const ownContent = (id, by, ev, ranking) => Boolean(headerProof(id, ranking) || recBlock(ev, id) || similarCards(id, by).length);

/** A catalog work's page in the Gallery look: /book/<id>. Every line is sourced, as in catalogPage(). */
export function galleryCatalogPage(topics, w, byAuthor, ev = null, why = null, ranking = null) {
  const path = catalogPath(w);
  const home = w.subjects.home;
  const topic = topics.find((t) => t.id === home);
  const label = subjectLabel(topics, home);
  const by = authorLine(w);
  const when = firstPublished(w);
  const cover = coverUrl(w, 'hero');
  const editions = bookEditions(w);
  const related = catalogRelated(w, byAuthor).map(({ work: o }) => o);
  const start = topic?.books.find((b) => b.id === topic.start);
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Book',
    name: w.title,
    author: w.authors.map((a) => ({ '@type': 'Person', name: a.name })),
    ...(w.first_published.level !== 'work' || w.first_published.year == null || w.first_published.year < 0 ? {} : { datePublished: w.first_published.date || String(w.first_published.year) }),
    url: SITE + path,
  };
  const noindex = indexable(w, { quote: shownQuote(w.id), own: ownContent(w.id, by, ev, ranking) }) ? '' : '\n    <meta name="robots" content="noindex" />';
  const head = galleryHead({
    title: `${w.title} by ${by}${when && sharesName(w, byAuthor) ? ` (${firstPublished({ first_published: { year: w.first_published.year } })})` : ''}`,
    description: w.description?.text || `${w.title}${w.subtitle ? `: ${w.subtitle}` : ''}, by ${by}.${when ? ` First published ${when}.` : ''} Filed under ${label} on Stoa.`,
    path,
    image: topic ? { src: `/img/og/${topic.id}.jpg`, alt: `${topic.label}: a shelf on Stoa.` } : GENERIC_IMAGE,
    data,
    extra: `${noindex}\n    <script type="module" src="/keep.js"></script>`,
  });
  const sources = (w.provenance || []).map((p) => {
    const { href, name } = sourceLink(p);
    const supports = sourceSupports(p.fields);
    return `<li>${href ? `<a href="${esc(href)}">${esc(name)}<span aria-hidden="true">&nbsp;↗</span></a>` : esc(name)}${supports ? `<span class="note">: ${esc(supports)}</span>` : ''}</li>`;
  });
  if (why) sources.push(whySource(why).replaceAll('book-src-what', 'note'));
  const tr = TRANSLATORS.get(w.key);
  if (tr) {
    const { href, name } = sourceLink({ record: tr.source_url });
    sources.push(`<li><a href="${esc(href)}">${esc(name)}<span aria-hidden="true">&nbsp;↗</span></a><span class="note">: translator</span></li>`);
  }
  const checked = monthYear(w.last_changed);
  // Prizes the ranking block already lists (F.3) aren't listed again under Recognition.
  const listed = new Set((analysisOf(w.id)?.prizes || []).map((p) => `${p.name}|${p.year}`));
  const moreRecognition = recognitionOrder(w.recognition || []).slice(1).filter((r) => !listed.has(`${r.prize}|${r.year}`));
  const body = `${
    G_DESC.has(w.id)
      ? descriptionLine(G_DESC.get(w.id))
      : ''
  }${rankedBlock(w.id, ranking, w.recognition, ev, { shelf: w.shelf !== false })}${
    moreRecognition.length
      ? `
            <section aria-labelledby="recog-title"><h2 class="sh" id="recog-title">Recognition</h2><ul role="list">${moreRecognition.map((r) => `<li><a href="${esc(r.url)}">${esc(recognitionLine(r))}<span aria-hidden="true">&nbsp;↗</span></a></li>`).join('')}</ul></section>`
      : ''
  }${recBlock(ev, w.id, whyNames(w.id, ranking, ev))}${
    start
      ? `
            <p>New to ${esc(topic.label)}? Start with <a class="lnk" href="${bookPath(topic, start)}"><cite>${esc(start.title)}</cite></a></p>`
      : ''
  }${
    editions.length
      ? `
            <details class="eds"><summary>Editions (${editions.length})</summary><ul role="list">${editions
              .map((e) => `<li>${editionLine(e)}</li>`)
              .join('')}</ul></details>`
      : ''
  }
            <section class="srcs" aria-labelledby="sources-title"><h2 id="sources-title">Sources</h2><ul role="list">${sources.join('')}</ul>
            <p class="note">${checked ? `Updated ${esc(checked)}. ` : ''}${DATES_NOTE}</p>${cover ? COVER_CREDIT : ''}</section>`;
  const main = bookMain({
    id: w.id,
    path,
    title: w.title,
    subtitle: w.subtitle,
    // The byline carries the year only; the month stays on the First published row (Juno R3-77).
    line: [(G_PEOPLE && G_PEOPLE.byline(w.id)) || esc(by), when ? esc(firstPublished({ first_published: { year: w.first_published.year } })) : ''].filter(Boolean).join(', '),
    translator: TRANSLATORS.get(w.key)?.name || '',
    by, // the surname on the title block when there's no cover (DIRECTION §4)
    coverSrc: cover,
    crumbs: [{ href: '/discover#genres', label: 'Genres' }, gSubject(home, w.id)],
    botm: botmBadge(w.id),
    proof: galleryProof(w, ev, ranking),
    proofLine: headerProof(w.id, ranking),
    reason: why?.sentence || '',
    reasonVerbatim: Boolean(why),
    save: gallerySave({ id: w.id, title: w.title }, path, true), // as catalogPage(): every catalog work saves in the app
    ...galleryBuy(w),
    facts: [
      // WS-56: the original title shows only here, in its own language; every card and row keeps the English title.
      ['Original title', w.original_title ? originalTitle(w) : ''],
      ['First published', when ? esc(when) : ''],
      ['Length', w.pages ? `about ${thousands(w.pages)} pages` : ''],
    ],
    body,
    more: related.map((o) => ({ id: o.id, href: catalogPath(o), title: o.title, by: authorLine(o), coverSrc: coverUrl(o), saveHref: appLink('save', o.id, catalogPath(o)), proof: galleryProofText(o.id, o.recognition, ranking) })),
    similar: similarCards(w.id, by),
    moreTitle: 'Read next',
  });
  return linkRecommenders(`${head}${galleryHeader(G_SUBJECTS)}${main}${galleryFooter(G_SUBJECTS)}`);
}

// ISO 639-2 (Open Library's languages) to the BCP 47 tag for lang="", for the languages our originals are in.
const LANG_TAG = { fre: 'fr', ger: 'de', spa: 'es', ita: 'it', por: 'pt', rus: 'ru', lat: 'la', grc: 'grc', gre: 'el', dut: 'nl', swe: 'sv', dan: 'da', nor: 'no', pol: 'pl', jpn: 'ja', chi: 'zh', ara: 'ar', heb: 'he', tur: 'tr', kor: 'ko' };
function originalTitle(w) {
  const tags = (w.languages || []).filter((l) => l !== 'eng').map((l) => LANG_TAG[l]).filter(Boolean);
  return tags.length === 1 ? `<span lang="${tags[0]}">${esc(w.original_title)}</span>` : esc(w.original_title);
}

/**
 * Theo's 12 subject pages in the Gallery look (/subject/<slug>, every refine state and page). Picks and
 * shelved catalog works, each listed once per subject. Shelves only show books with a verified cover
 * (DESIGN-C §2 Cover tile); the rest stay on their book page and in search.
 */
/**
 * data/catalog/typeset-ok.tsv (Juno, Nov 8): ranked books with no checkable print jacket, shelved with the
 * standard typeset tile in their home-subject tone. Ranked books only; everyone else still needs a jacket.
 */
/**
 * Translators of the edition we list and sell (Theo; data/catalog/translators.tsv): work key -> { name, source_url }.
 * The book page shows "Translated by <name>" under the byline (Juno); the translator is never in the byline or on tiles.
 */
export function readTranslators(url = new URL('../data/catalog/translators.tsv', import.meta.url)) {
  if (!existsSync(url)) return new Map();
  const rows = readFileSync(url, 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.split('\t'));
  return new Map(rows.slice(1).filter((r) => r[0] && r[1] && r[2]).map((r) => [r[0].trim(), { name: r[1].trim(), source_url: r[2].trim().split(/\s+/)[0] }]));
}
const TRANSLATORS = readTranslators();

export function readTypesetOk(url = new URL('../data/catalog/typeset-ok.tsv', import.meta.url)) {
  if (!existsSync(url)) return new Set();
  const rows = readFileSync(url, 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.split('\t'));
  return new Set(rows.slice(1).filter((r) => r[0] && r[1] && r[2]).map((r) => r[0].trim()));
}

/** A catalog work as a listing row (subject and genre pages). */
function galleryWorkRow(w, order, ranking, typesetOk) {
  return {
    id: w.id, title: w.title, by: authorLine(w), year: w.first_published?.year ?? null, month: w.first_published?.date?.slice(5, 7) * 1 || 0, pages: w.pages || null,
    pick: false, coverSrc: coverUrl(w), ...(typesetOk.has(w.id) && !coverUrl(w) ? { typeset: true, subject: w.subjects.home } : {}), path: catalogPath(w), order: order(w.id), rank: galleryProofRow(w.id, w.recognition, ranking), rich: galleryProofRich(w.id, w.recognition, ranking), saveHref: appLink('save', w.id, catalogPath(w)), recognition: w.recognition, proof: galleryProofText(w.id, w.recognition, ranking),
  };
}

/**
 * The engine's "More in <genre>" lists (ranking.json genre_more, argmax engine 33) as listing rows: the genre's
 * search-only books, ranked ones first in Stoa's overall order, then newest first, in the order given. A book needs
 * a cover we can show (a real one, or the typeset cover Theo checked) and a catalog record kept off the shelf.
 */
export function genreMoreRows(ranking, works, typesetOk = readTypesetOk()) {
  const out = {};
  const byId = new Map(works.filter((w) => w.shelf === false).map((w) => [w.id, w]));
  const order = (id) => (ranking && isRanked(ranking.works[id]) ? ranking.works[id].order : 0);
  for (const [genre, m] of Object.entries(ranking?.genre_more || {}))
    out[genre] = [...(m.ranked || []), ...(m.newest || [])]
      .map((id) => byId.get(id))
      .filter((w) => w && (coverUrl(w) || typesetOk.has(w.id)))
      .map((w) => ({ ...galleryWorkRow(w, order, ranking, typesetOk), rank: '', rich: '', proof: '', ranked: (m.ranked || []).includes(w.id) }));
  return out;
}

/**
 * /related-topics.json for search results (shared/discover/related-topics.js): `subs`, each sub-genre's neighbours as
 * "genre/sub" keys from data/related-topics.json (Rhea's table, most picks first), keeping only those with a page; and
 * `pages`, every sub-genre page: its address, name, genre's name and count of Stoa's picks (what the page itself counts, Vera on #458). A name that
 * can't stand alone outside its genre page takes its genre (Juno on #458; Theo's LIKE-REASON-NAMES-theo.tsv).
 */
export const STANDALONE_SUB_NAMES = {
  'history/ancient': 'Ancient history',
  'history/medieval': 'Medieval history',
  'history/military': 'Military history',
  'history/modern': 'Modern history',
  'history/world': 'World history',
};
export function relatedTopicsJson(table, pages) {
  const out = { v: 1, source: table.source || '', subs: {}, pages: {} };
  for (const p of pages) {
    const k = `${p.genre}/${p.sub}`;
    const n = p.rows.filter((r) => !r.more).length;
    // A page with none of Stoa's picks yet (only "More in") is never offered: "0 books" leads nowhere.
    if (p.sub && n) out.pages[k] = { href: `/subject/${p.slug}`, label: STANDALONE_SUB_NAMES[k] || p.label, parent: p.parent.label, n };
  }
  for (const [k, list] of Object.entries(table.subs || {})) {
    const keep = list.map((x) => x.sub).filter((s) => out.pages[s] && s !== k);
    if (keep.length) out.subs[k] = keep;
  }
  return `${JSON.stringify(out)}\n`;
}

/**
 * Genre and sub-genre pages (SPEC-GENRES-SWITCH §3, §3.1). `rows` are the shelf's rows as the subject pages list
 * them: Stoa's picks. `more` is genreMoreRows(): what follows them under "More in <genre>".
 */
export function galleryGenrePages(rows, { more = {}, ranking = null, cfg = readGenres(), map = readGenreMap(), kept } = {}) {
  const files = pageStore();
  const pages = genrePlan(cfg.genres, map, rows, { more, ...(kept ? { kept } : {}) });
  // Stoa's picks in the engine's genre order (ranking.json works[id].genre, and .sub on a sub-genre page; Rhea, #435).
  const placeIn = (id, p) => {
    const g = ranking?.works?.[id]?.genre;
    const x = g?.id !== p.genre ? null : p.sub ? (g.sub?.id === p.sub ? g.sub : null) : g;
    return Number.isInteger(x?.order) && x.order >= 1 ? x.order : 0;
  };
  for (const p of pages) {
    const picks = p.rows.filter((r) => !r.more).map((r) => ({ ...r, order: placeIn(r.id, p) }));
    const extra = p.rows.filter((r) => r.more);
    const states = subjectStates(picks);
    const plain = states.get(subjectPath('_', {})) || { state: {}, rows: [] };
    const has = (state) => states.has(subjectPath('_', state));
    // Stoa's picks draw as rows at every width (UX-08, Juno): the same rows as "More in" under them, with Want to read
    // and I've read it on one line, never a two-column tile grid whose actions stack.
    // A genre's lede is the old subject's at the same address until Juno approves Theo's new ones (GENRES-COPY.md §3).
    // The genre's own lede once it is in genres.json (Theo's set, Juno approved Nov 12); until then the old subject's.
    const gloss = p.parent ? '' : cfg.genres.find((x) => x.id === p.genre)?.lede || SUBJECTS_V2.find((x) => x.slug === p.slug)?.gloss || '';
    const s = { id: p.slug, slug: p.slug, label: p.label, gloss, parent: p.parent, subs: p.subs, fewAt: FEW_AT, listHead: PICKS_HEAD, othersLabel: 'Other genres', more: extra, listView: 'list' };
    // The spotlight: the best-placed pick with a cover, with its sourced proof line and no line of praise (sourced copy
    // only, Atlas, Nov 12). Only with the filter row (FEW_AT picks or more); below that it repeats the first pick (Juno, §3.1).
    const top = picks.length >= FEW_AT ? plain.rows.find((r) => r.coverSrc) : null;
    const lead = top ? { ...top, why: '' } : null;
    const recent = recentStandouts(picks, { recommenders: (id) => ranking?.works?.[id]?.recommenders || 0, skip: lead?.id });
    // Under FEW_AT picks a page has no filter row and no paging (§3.1): only its plain state is built.
    for (const listing of picks.length < FEW_AT ? [plain] : states.values()) {
      const n = Math.max(1, Math.ceil(listing.rows.length / G_PER_PAGE));
      const refined = Object.values(listing.state).some(Boolean);
      for (let page = 1; page <= n; page++) {
        const path = subjectPath(p.slug, listing.state, page);
        const head = galleryHead({
          title: `${p.label} books${p.parent ? `, ${p.parent.label}` : ''}${page > 1 ? ` (page ${page} of ${n})` : ''}`,
          description: `${p.label}${p.parent ? `, in ${p.parent.label}` : ''}. ${p.rows.length} nonfiction books on Stoa.`,
          path,
          image: GENERIC_IMAGE,
          extra: refined ? '\n    <meta name="robots" content="noindex" />' : '',
        });
        files[`site${path}/index.html`] = `${head}${galleryHeader(G_SUBJECTS)}${subjectMain({ s, all: plain.rows, listing, page, has, spot: lead || null, others: p.others, recent })}${galleryFooter(G_SUBJECTS)}`;
      }
    }
  }
  return { files, pages };
}

export function gallerySubjectPages(topics, shelved, picks, ranking, typesetOk = readTypesetOk()) {
  const files = pageStore();
  const rowsBy = new Map(G_SUBJECTS.map((x) => [x.id, new Map()]));
  const coverless = new Set();
  const order = (id) => (ranking && isRanked(ranking.works[id]) ? ranking.works[id].order : 0);
  const put = (subject, r) => {
    const m = rowsBy.get(subjectOf(subject));
    if (!m || m.has(r.id)) return;
    if (!r.coverSrc && !(r.typeset && order(r.id) > 0)) return coverless.add(r.id);
    m.set(r.id, r);
  };
  // A subject with no shelf in SUBJECTS.md (Business, WS-46) takes a pick whose catalog record carries it in
  // home or also: works.jsonl is the one source for those shelves (Theo and Rhea, Nov 8; The Box).
  const curated = new Set(topics.map((t) => subjectOf(t.id)));
  for (const t of topics)
    for (const b of t.books) {
      const y = /^\d{1,4}$/.test(String(b.year)) ? Number(b.year) : null;
      const row = {
        id: b.id, title: b.title, by: b.author, year: y ?? b.year, pages: bookLength(b.notes).pages, pick: true, why: b.why,
        coverSrc: picks[b.id] ? coverUrl(picks[b.id]) : null, path: bookPath(t, b), order: order(b.id), rank: galleryProofRow(b.id, picks[b.id]?.recognition, ranking), rich: b.why ? '' : galleryProofRich(b.id, picks[b.id]?.recognition, ranking), proof: galleryProofText(b.id, picks[b.id]?.recognition, ranking),
        saveHref: canSave(b) ? appLink('save', b.id, bookPath(t, b)) : null,
      };
      put(t.id, row);
      const w = picks[b.id];
      if (w?.subjects && w.shelf !== false) for (const sub of [w.subjects.home, ...(w.subjects.also || [])]) if (!curated.has(subjectOf(sub))) put(sub, row);
    }
  for (const w of shelved)
    for (const sub of new Set([w.subjects.home, ...(w.subjects.also || [])]))
      put(sub, galleryWorkRow(w, order, ranking, typesetOk));
  for (const x of G_SUBJECTS) {
    const all = [...rowsBy.get(x.id).values()];
    if (!all.length || RETIRED[x.slug]) continue; // a retired subject's genre page has its books (G3)
    const states = subjectStates(all);
    const best = states.get(subjectPath('_', {})).rows;
    // The spotlight: a Start here pick from one of the shelves this subject takes in, with a cover.
    const startPick = topics.filter((t) => subjectOf(t.id) === x.id).map((t) => t.books.find((b) => b.id === t.start)).find((b) => b && picks[b.id]?.cover);
    // Its proof line is the book's own (trustLine), as on home's lead card and its page; no "picked" wording (WS-29).
    const spotProof = startPick ? trustLine({ recognition: picks[startPick.id]?.recognition || [], basis: ranking?.works[startPick.id]?.basis || [], people: peopleFor(startPick.id) }) : null;
    const spot = startPick ? { ...best.find((r) => r.id === startPick.id), why: startPick.why, proof: spotProof?.ev ? spotProof.text : '' } : null;
    const has = (state) => states.has(subjectPath('_', state));
    const others = G_SUBJECTS.filter((o) => o.id !== x.id && rowsBy.get(o.id).size);
    for (const listing of states.values()) {
      const pages = Math.ceil(listing.rows.length / G_PER_PAGE);
      const refined = Object.values(listing.state).some(Boolean);
      for (let page = 1; page <= pages; page++) {
        const path = subjectPath(x.slug, listing.state, page);
        const head = galleryHead({
          title: `${x.label} books${page > 1 ? ` (page ${page} of ${pages})` : ''}`,
          description: `${x.gloss} ${all.length} nonfiction books on Stoa.`,
          path,
          image: GENERIC_IMAGE,
          extra: refined ? '\n    <meta name="robots" content="noindex" />' : '',
        });
        files[`site${path}/index.html`] = `${head}${galleryHeader(G_SUBJECTS)}${subjectMain({ s: x, all: best, listing, page, has, spot: spot?.path ? spot : null, others })}${galleryFooter(G_SUBJECTS)}`;
      }
    }
  }
  const rows = new Map();
  for (const m of rowsBy.values()) for (const r of m.values()) if (!rows.has(r.id)) rows.set(r.id, r);
  return { files, coverless: coverless.size, counts: Object.fromEntries([...rowsBy].map(([id, m]) => [id, m.size])), rows: [...rows.values()], order };
}

function topicPage(topics, topic, { header, footer }, all = null, fresh = '') {
  // With catalog books on the page, only the Picks are hand-picked (Sage, #93), as in How we pick.
  const title = all ? `Good books on ${topic.about}: Stoa picks and more nonfiction` : `Good books on ${topic.about}, picked by hand`;
  const description = all
    ? `${topic.gloss} ${topic.books.length} Stoa picks, each with a line on why, and more books from the catalog with their sources. No account needed.`
    : `${topic.gloss} ${topic.books.length} books, each with a line on why. No account needed.`;
  const list = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: topic.title,
    itemListElement: topic.books.map((b, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + bookPath(topic, b), name: b.title })),
  };
  return `${withData(head({
      title,
      description,
      path: `/books/${topic.id}`,
      image: { src: `/img/og/${topic.id}.jpg`, alt: `${topic.label}: a shelf on Stoa.` },
    }), list).replace('  </head>', all || !topic.books.every(inApp) ? '    <script type="module" src="/keep.js"></script>\n  </head>' : '  </head>')}${header}    <main id="main">
      <header class="page-head books-head">
        <div class="wrap">
          <p class="kicker"><a href="/books">Books</a></p>
          <h1 id="title">${esc(topic.title)}</h1>
          <p class="lede">${esc(topic.gloss)}</p>
          ${topic.books.some(inApp) ? `<p class="books-account">${ACCOUNT_NOTE}</p>` : ""}
        </div>
      </header>
      <div class="wrap books-body">
        ${topicNav(topics, topic.id)}
        <ol class="picks" role="list">
            ${topic.books.map((b) => bookItem(topic, b, b.id === topic.start, b.id === topic.start ? topic.startBecause : null)).join('\n            ')}
        </ol>${fresh ? `
        ${fresh}` : ''}${all ? `
        ${all.html}` : ''}
        ${nextShelf(topics, topic)}
        ${accountLine(Boolean(all))}
      </div>
    </main>
${footer}`;
}

/** A pick's year as a number for filters and sorting: "c. 399 BC (written later)" is -399. */
export function pickYear(year = '') {
  const m = /(\d{1,4})\s*(BC)?/.exec(year);
  return m ? (m[2] ? -Number(m[1]) : Number(m[1])) : null;
}

/**
 * Independent agreement on a year-only first publication (PLAN v2 §10.1, Sage's #86 review): distinct
 * sources that give first_published, plus editions in that year beyond the first, since a work's year
 * usually comes from its one edition and the two are not independent.
 */
export function yearSources(w, y, editionDates) {
  const sources = new Set((w.provenance || []).filter((p) => (p.fields || []).includes('first_published')).map((p) => p.source));
  return sources.size + Math.max(0, editionDates.filter((d) => d.startsWith(y)).length - 1);
}

/**
 * When a catalog work was first published, as within() reads it (PLAN v2 §10.1, AC 13). The subject
 * filter and /books/new (scripts/new.mjs) both use this, so "new" is one rule on every page.
 */
export function timeRow(w) {
  const m = /^\d{4}-(\d{2})(?:-(\d{2}))?/.exec(w.first_published.date || '');
  const y = String(w.first_published.year);
  const editionDates = (w.editions || []).map((e) => e.date).filter(Boolean);
  return {
    year: w.first_published.year,
    month: m ? Number(m[1]) : null,
    day: m?.[2] ? Number(m[2]) : null,
    // How many independent sources agree on the year, and the edition dates. A date at level 'edition'
    // can be a reprint's, so it never counts as recent (#85 review).
    needsCheck: Boolean(w.first_published.needs_check) || w.first_published.level === 'edition',
    yearSources: yearSources(w, y, editionDates),
    editionDates,
  };
}

/** Picks and catalog works as one kind of row for the "All <subject> books" list (spec §A). */
function subjectRows(topic, works) {
  const picks = (topic?.books || []).map((b) => ({
    id: b.id, title: b.title, author: b.author, year: pickYear(b.year), month: null, when: b.year,
    path: bookPath(topic, b), pick: true, why: b.why, cover: null, tone: tone(b.title), inApp: inApp(b),
  }));
  const cat = works.map((w) => {
    const top = w.recognition?.length ? recognitionOrder(w.recognition)[0] : null;
    return {
      id: w.id, title: w.title, author: authorLine(w), ...timeRow(w),
      when: firstPublished(w), path: catalogPath(w), pick: false, why: top ? recognitionLine(top) : null,
      cover: coverUrl(w), tone: tone(w.title),
    };
  });
  return [...picks, ...cat];
}

const rowAction = {
  keepRowButton: (r) => keepRowButton({ id: r.id, title: r.title, author: r.author, year: r.when, path: r.path, app: false }),
  saveLink: (r) => (r.inApp ? `<a class="find-save" href="${appLink('save', r.id, r.path)}" aria-label="Want to read ${esc(r.title)}">Want to read</a>` : ''),
};

/** A listing page past page 1, or with filters: /books/<s>/page/<n>, /books/<s>/f/... */
function listingPage(subject, label, section, path, { header, footer }, subjectHome = false, fresh = '', { gloss = '', start = null } = {}) {
  let page = head({
    title: `${label} books${section.titleSuffix}`,
    description: `Nonfiction on ${label.toLowerCase()} on Stoa: picks and catalog books, newest first. No account needed.`,
    path,
  });
  if (section.noindex) page = page.replace('  </head>', '    <meta name="robots" content="noindex" />\n  </head>');
  page = page.replace('  </head>', '    <script type="module" src="/keep.js"></script>\n  </head>');
  return `${page}${header}    <main id="main">
      <header class="page-head books-head">
        <div class="wrap">
          <p class="kicker"><a href="${subjectHome ? '/books' : `/books/${subject}`}">${esc(subjectHome ? 'Books' : label)}</a></p>
          <h1 id="title">${esc(label)}${subjectHome ? '' : ' books'}</h1>${subjectHome ? `
          <p class="lede">${esc(gloss || `Catalog books filed under ${label}. Each page lists its sources.`)}</p>` : ''}${start ? `
          <p class="book-start"><span class="pick-label">Start here</span> <a href="${catalogPath(start.work)}"><cite>${esc(start.work.title)}</cite></a>. ${esc(start.text)} <a href="${esc(start.url)}">Source: ${esc(start.source)}<span aria-hidden="true"> ↗</span></a></p>` : ''}
        </div>
      </header>
      <div class="wrap books-body">${fresh ? `
        ${fresh}` : ''}
        ${section.html}
        ${howWePick(true)}
      </div>
    </main>
${footer}`;
}

/**
 * Every listing file for one subject, as { path: html }, plus the page-1 section for the subject
 * page. Nothing at all when the subject has no catalog works: the curated page stays as it was.
 */
export function subjectListing(topics, subject, works, asOf, parts) {
  if (!works.length) return { files: {}, first: null };
  const topic = topics.find((t) => t.id === subject);
  const label = subjectLabel(topics, subject);
  const all = listings(subjectRows(topic, works), asOf);
  const counts = new Set();
  for (const l of all) for (let n = 1; n <= l.pages; n++) counts.add(listPath(subject, l.state, n));
  const row = (r) => rowHtml(r, rowAction);
  const files = {};
  let first = null;
  for (const l of all) {
    for (let n = 1; n <= l.pages; n++) {
      const path = listPath(subject, l.state, n);
      const section = allSection({ subject, label, listing: l, page: n, counts, row });
      if (path === `/books/${subject}`) first = section;
      else files[`site${path}/index.html`] = listingPage(subject, label, section, path, parts);
    }
  }
  return { files, first };
}

// A subject the catalog adds gets a card once it holds this many works (smaller ones keep their page).
export const CARD_MIN = 10;
const CATALOG_GLOSS = { society: 'How people live together: cities, crime, schools and sport.', religion: 'What people have believed, and how belief has shaped the world.', arts: 'Art, music and the people who made them.', travel: 'Journeys, places and the people who went.', business: 'How companies are built, run and brought down.' };
// Start here on a catalog-only subject (Juno and Theo, #157): one shelved work and one checked fact,
// with the prize body's own page as its source, in the (Name: https://...) form BOOKS.md uses.
const CATALOG_START = {
  religion: { id: 'gnostic-gospels-pagels', text: 'Won the National Book Award and the National Book Critics Circle Award.', source: 'National Book Foundation', url: 'https://www.nationalbook.org/books/the-gnostic-gospels/' },
};

/**
 * The subject cards. A card counts every book a reader finds behind it: the hand-picked shelf plus
 * the catalog works filed under that subject ("9 books" once hid 600 history books).
 */
function indexPage(topics, { header, footer }, { hasNew = false, bySubject = new Map() } = {}) {
  const cardOf = ({ id, label, gloss, picks, works }) => {
    const total = picks.length + works.length;
    const spines = [...picks, ...works].slice(0, 4).map((b) => `<i data-tone="${tone(b.title)}"></i>`).join('');
    // Just the total: "602 books, 9 picked by hand" crowded the title on phones.
    const count = `${total.toLocaleString('en-US')} books`;
    return `<li>
              <a class="topic-card" href="/books/${id}">
                <span class="topic-spines" aria-hidden="true">${spines}</span>
                <span class="topic-name">${esc(label)}</span>
                <span class="topic-gloss">${esc(gloss)}</span>
                <span class="topic-count">${count}</span>
              </a>
            </li>`;
  };
  const subjects = [
    ...topics.map((t) => ({ id: t.id, label: t.label, gloss: t.gloss, picks: t.books, works: bySubject.get(t.id) || [] })),
    ...[...bySubject]
      .filter(([id, works]) => !topics.some((t) => t.id === id) && works.length >= CARD_MIN && CATALOG_GLOSS[id])
      .map(([id, works]) => ({ id, label: subjectLabel(topics, id), gloss: CATALOG_GLOSS[id], picks: [], works })),
  ];
  // A book filed under two subjects counts once here.
  const cards = subjects.map(cardOf).join('\n            ');
  const starts = subjects.every((x) => x.picks.length) ? 'Every shelf starts' : 'Most shelves start';
  return `${head({
    title: 'Find a good book',
    description: `Nonfiction worth your time, by subject. ${starts} with hand-picked books and a line on why each matters, then the wider catalog, with sources. No account needed.`,
    path: '/books',
  })}${header}    <main id="main">
      <header class="page-head books-head">
        <div class="wrap">
          <h1 id="title">Find a good book.</h1>
          <p class="lede">Nonfiction worth your time, by subject. ${starts} with hand-picked books and a line on why each matters, then the wider catalog, with sources. No account needed.</p>
        </div>
      </header>
      <div class="wrap books-body">
        ${SEARCH_FORM}
        ${ASK}${hasNew ? `
        <p class="new-link"><a href="/books/new"><span class="new-link-title">New nonfiction</span> <span class="new-link-note">First published in the last 12 months</span></a></p>` : ''}
        <ul class="topics" role="list">
            ${cards}
        </ul>
        ${accountLine(bySubject.size > 0)}
      </div>
    </main>
${footer}`;
}

// The old home page's main (scripts/home.mjs), between two markers in pages/home.html; the head, header
// and footer around it are written by hand there (not in site/, which the Gallery build overwrites).
function homePage(topics, opts = {}) {
  const page = readFileSync(join(root, 'pages/home.html'), 'utf8');
  const a = page.indexOf(HOME_START);
  const b = page.indexOf(HOME_END);
  if (a < 0 || b < a) throw new Error('pages/home.html needs the books:home markers');
  return page.slice(0, a) + homeMain(topics, { recognitionLine, ...opts }) + page.slice(b + HOME_END.length);
}

// The guide's "Under 300 pages" row (L2-03): the shortest books with a sourced length, between two
// markers in pages/guide.html. The rest of the guide is written by hand there.
const SHORT_START = '<!-- books:short -->';
const SHORT_END = '<!-- /books:short -->';

export function shortBooks(topics, max = 6) {
  const seen = new Set();
  const short = [];
  for (const t of topics)
    for (const b of t.books) {
      const { pages, lengthLabel } = bookLength(b.notes);
      if (pages && pages < 300 && !seen.has(b.id)) {
        seen.add(b.id);
        short.push({ t, b, pages, words: lengthLabel.includes('under') ? `under ${pages} pages` : `about ${pages} pages` });
      }
    }
  return short.sort((x, y) => x.pages - y.pages).slice(0, max);
}

function guidePage(topics) {
  const page = readFileSync(join(root, 'pages/guide.html'), 'utf8');
  const a = page.indexOf(SHORT_START);
  const b = page.indexOf(SHORT_END);
  if (a < 0 || b < a) throw new Error('pages/guide.html needs the books:short markers');
  const items = shortBooks(topics)
    .map(
      ({ t, b: book, words }) => `<li><a href="${bookPath(t, book)}"><strong>${esc(book.title)}</strong> <span>${esc(book.author)}, ${words}</span></a></li>`,
    )
    .join('\n              ');
  const row = `${SHORT_START}
            <div class="guide-short">
              <h3 id="short-title">Under 300 pages</h3>
              <ul class="guide-books" role="list" aria-labelledby="short-title">
              ${items}
              </ul>
            </div>
            ${SHORT_END}`;
  return page.slice(0, a) + row + page.slice(b + SHORT_END.length);
}

/**
 * Theo's sourced descriptions (data/catalog/descriptions.jsonl, WS-23 §3.6): the publisher's back-cover copy, whole
 * sentences of at most 120 words, or a prize body's or Open Library's, with its page. Keyed by book id. A row without a source page, or
 * that isn't a quote, is left out: the page then shows no description, never a made-up one.
 */
export function readDescriptions(file = join(root, 'data', 'catalog', 'descriptions.jsonl')) {
  const map = new Map();
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    // Whole sentences only (Nt4-J1): a cut quote would need an ellipsis, which the house style never shows.
    if (r.partial || /…|\.\.\./.test(String(r.text || ''))) throw new Error(`descriptions.jsonl: ${r.id} is a cut-off quote; re-excerpt it to whole sentences or drop it (Nt4-J1)`);
    // Hardcover rows (a stopgap until publisher copy is backfilled) carry no
    // label: they fill gaps uncredited until publisher copy replaces them (backfill: true).
    if (r.kind === 'quote' && r.id && String(r.text || '').trim() && /^https:\/\//.test(r.url || '') && (/^(?:From |Excerpt from )/.test(r.label || '') || r.source === 'apple' || (r.source === 'hardcover' && r.backfill === true && !hardcoverScreen(r.text)))) map.set(r.id, { ...r, text: shownText(r.text) }); // a cataloguer's credit tail is not shown (Vera B, #660)
  }
  return map;
}

/**
 * A book page's About this book block (SPEC-PRE-SPRINT F.2): the sourced description in a <blockquote cite>, with no
 * drawn quotation marks (the block and the attribution make it a quote), then its source, linked. Quotes are whole
 * sentences (readDescriptions refuses a cut one, Nt4-J1), so no ellipsis is ever drawn. Nothing sourced, no section.
 */
export function aboutBlock({ text, url, label, license = null, after = '' }) {
  const body = String(text || '').trim();
  if (!body) return '';
  // A licensed source (Wikipedia, CC BY-SA) names its licence after the credit, linked (Juno, Nov 16), after a comma (Juno on #635).
  const lic = license?.name && /^https:\/\//.test(license.url || '') ? `, <a href="${esc(license.url)}" rel="noopener license">${esc(license.name)}</a>` : '';
  const src = (url ? `<a href="${esc(url)}" rel="noopener">${esc(label)}<span aria-hidden="true">&nbsp;↗</span></a>` : esc(label)) + lic;
  return `
            <section class="about" aria-labelledby="about-title"><h2 class="sh" id="about-title">About this book</h2><blockquote class="desc"${url ? ` cite="${esc(url)}"` : ''}>${body.split(/\n\s*\n/).map((para) => para.trim()).filter(Boolean).map((para) => `<p>${esc(para)}</p>`).join('')}</blockquote>${label ? `<p class="about-src">${src}</p>` : ''}${after}</section>`;
}

/** The sources a book page quotes in About this book, in the order a book's one row is chosen (descriptions.jsonl keeps one). */
// Hardcover text is reader-entered, so jacket matter slips in: quoted blurbs with attributions, praise headers,
// edition and translation notes, contents listings (Vera A, #673). A row that matches is not shown.
const HARDCOVER_SCREEN = /praise for|this edition|new translation|table of contents|\([^()]{0,60}(?:author of|bestselling author)[^()]*\)|["“][^"”]{3,120}["”]\s*(?:—|–|-|\()\s*[A-Z]/i;
// Round 2 (Vera A): UK-style single-quoted blurbs followed by a name, caps or "Times" bestseller headers, prize headers.
const HARDCOVER_SCREEN_2 = [
  /[‘'][^’']{4,200}[’']\s+(?:[A-Z][A-Za-z.]+ ){1,3}[A-Z][A-Za-z]+(?=\s*(?:,|[‘']|$|[A-Z]{3}))/,
  /\bBESTSELLER\b|\bTimes Bestseller\b/,
  /^(?:Winner|Finalist|Shortlisted|Longlisted)\b|Prize Finalist|\bWinner[,•:]/m,
];
export const hardcoverScreen = (text) => { const t = String(text || ''); return HARDCOVER_SCREEN.test(t) || HARDCOVER_SCREEN_2.some((re) => re.test(t)); };

export const SHOWN_SOURCES = new Set(['publisher', 'loc', 'wikipedia', 'openlibrary', 'googlebooks', 'hardcover']);

/**
 * Apple Books (iTunes Search API): Apple's terms let its text be shown only to
 * promote the book on Apple Books, beside Apple's official badge. So an apple row shows only with the badge, and the badge
 * only with an apple row: under the description, after its credit, linking to the book's Apple Books page, never in the
 * buy band (Juno). The artwork is Apple's own SVG, unaltered (identity guidelines 1.1, 1.5.3), self-hosted from the Apple
 * Books Toolbox (badge-2, en-us, SHA-256 bf5f9d50…2405); with no file in site/img the apple rows don't show at all. Black
 * in both themes (black backgrounds are allowed and the gray border is part of the artwork). Height 100 px, Apple's
 * digital minimum (1.5.1), with clear space of 0.25x; on a phone narrower than the badge it scales to the column, proportions kept (width 352px, max-width 100%, height auto),
 * so at 320 it is about 80 px tall: an accepted exception to 1.5.1 (Juno on #675), since overflowing the gutter fails
 * our overflow gate. Do not "fix" it by fixing the height. No tag.
 */
export const APPLE_BADGE = '/img/apple-books-badge-black.svg';
export const appleBadgeReady = (dir = join(root, 'site')) => existsSync(join(dir, APPLE_BADGE));
const APPLE_URL = /^https:\/\/books\.apple\.com\/[a-z]{2}\/(?:book|audiobook)\/[^?#\s]*\/id(\d+)$/;
export function appleBadge(r) {
  const m = APPLE_URL.exec(String(r?.url || ''));
  if (!m || String(r.apple_id) !== m[1]) return '';
  return `<p class="apple-b"><a href="${esc(r.url)}" rel="noopener"><img src="${APPLE_BADGE}" alt="Get it on Apple Books" width="352" height="100" loading="lazy" decoding="async" /></a></p>`;
}
let APPLE_READY = false;
export const setAppleReady = (on) => (APPLE_READY = Boolean(on));
/** Theo's sourced quote (descriptions.jsonl) as About this book. */
export function descriptionLine(r) {
  // The publisher's own description, else the Library of Congress's catalogue summary (Juno, Nov 21), else Wikipedia's
  // lead, else Open Library's, one per book (Juno, Nov 16).
  // Google Books shows its own description credited "From Google Books", linked to the volume.
  // Prize citations stay in the data.
  if (r?.source === 'apple') {
    const badge = APPLE_READY ? appleBadge(r) : '';
    return badge ? aboutBlock({ text: r.text, url: r.url, label: 'Description from Apple Books', after: badge }) : '';
  }
  if (!r || !SHOWN_SOURCES.has(r.source)) return '';
  // Open Library rows cite the work's JSON record: readers get the same work's page.
  const url = String(r.url).replace(/^(https:\/\/openlibrary\.org\/works\/OL\d+W)\.json$/, '$1');
  const license = r.source === 'wikipedia' ? { name: r.license, url: r.license_url } : null;
  if (r.source === 'wikipedia' && !(license.name && license.url)) return ''; // CC BY-SA text never shows without its licence
  // Hardcover: no credit line and no cite link while it fills a gap; publisher copy replaces it later.
  if (r.source === 'hardcover') return r.backfill === true ? aboutBlock({ text: r.text, url: null, label: '' }) : '';
  return aboutBlock({ text: r.text, url, label: r.label, license });
}
let G_DESC = new Map();
// "If this one appeals" (A8): { sim, work } while the Gallery is built, null without data/similar.json.
let G_SIMILAR = null;
// More like this (engine 58): { ml, work, names, labels } while the Gallery is built, null without data/more-like.json.
let G_MORELIKE = null;
// The like lists (SPEC-LIST-PAGES §2.4): { like, rowOf } while the list pages are built, else null.
let G_LIKE = null;
/** A like reason on a tile: its tile line, or none when no form fits (a long prize with no short name on file yet). */
const tileReason = (reason) => {
  try {
    return tileProofInfo(reason).text ? reason : '';
  } catch {
    return '';
  }
};
/** A book page's similar-books tiles (SPEC-SIMILAR-BOOKS, sprint-3 update): the one rail tile, with its proof. */
function similarCards(id, by) {
  // More like this: engine 58's neighbours come first, each the one card with its counted proof and,
  // under it, its own why line from real data (none for a judged pair). Fewer than 3 that can show, and the older lists below take over.
  if (G_MORELIKE) {
    const rows = moreLikeRows(id, G_MORELIKE.ml, G_MORELIKE.work, { by, names: G_MORELIKE.names, surnames: G_MORELIKE.surnames, labels: G_MORELIKE.labels, fits: G_MORELIKE.fits });
    if (rows.length)
      return rows.map((r) => ({ id: r.id, href: r.path, title: r.title, by: r.by, coverSrc: r.coverSrc, saveHref: r.saveHref, why: r.why, proof: r.trust?.ev ? r.trust.text : '', moreLike: true })); // one card: proof in its slot, the why under it (Juno on #736)
  }
  // §2.4: a book with a like list shows its six, the same as its like page: a counted proof with its dot, else the
  // stored reason as a plain line (Juno, #501).
  const liked = G_LIKE ? likePicks(G_LIKE.like, id, G_LIKE.rowOf) : [];
  if (liked.length)
    return liked.map(({ row: r, reason }) => ({ id: r.id, href: r.path, title: r.title, by: r.by, coverSrc: r.coverSrc, saveHref: r.saveHref, proof: r.trust?.ev ? r.trust.text : '', reason: r.trust?.ev ? '' : tileReason(reason) })); // a real proof keeps its dot and stands alone (Juno, #501)
  if (!G_SIMILAR) return [];
  return similarRows(id, G_SIMILAR.sim, G_SIMILAR.work, { by }).map((r) => ({
    id: r.id, href: r.path, title: r.title, by: r.by, coverSrc: r.coverSrc, saveHref: r.saveHref, proof: r.trust?.ev ? r.trust.text : '', // counted evidence only: a length is not proof (Juno)
  }));
}

/** The site-only files (D-N3), each optional: see scripts/site-data.mjs. */
export function readOverlay(dir = join(root, 'data')) {
  const opt = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '');
  const ed = join(dir, 'editorial');
  const editorial = existsSync(ed)
    ? Object.fromEntries(
        readdirSync(ed)
          .filter((f) => f.endsWith('.md') && f !== 'README.md')
          .map((f) => [f.slice(0, -3), readFileSync(join(ed, f), 'utf8')]),
      )
    : {};
  return { subjects: opt('SUBJECTS.md'), books: opt('BOOKS-SITE.md'), questions: opt('QUESTIONS-SITE.md'), editorial, catalog: readCatalog(join(dir, 'catalog')), pickCovers: readPickCovers(join(dir, 'catalog')), asOf: readAsOf(join(dir, 'catalog')), lastRun: readLastRun(join(dir, 'catalog')), evidence: readEvidence(join(dir, 'evidence', 'published')), why: readWhyLines(join(dir, 'catalog', 'why-lines.jsonl')), descriptions: readDescriptions(join(dir, 'catalog', 'descriptions.jsonl')) };
}

/** Every file this script owns, as { path: contents }. */
/**
 * In a Book page's ranking slot, each recommender named in "Ranked on: recommended by ..." links to their
 * page, so every /by/ page is reachable and no named recommender is a dead end (Vera, #193).
 */
function linkRecommenders(html) {
  if (!G_PEOPLE?.names.size) return html;
  return html.replace(/<ul class="why-l">[\s\S]*?<\/ul>/, (slot) => {
    for (const [name, slug] of G_PEOPLE.names) {
      const n = esc(name);
      slot = slot.replace(new RegExp(`(?<![\\w>])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w|<\\/a>)`), `<a href="${personHref(slug)}">${n}</a>`);
    }
    return slot;
  }).replace(/<span class="ev-who">([^<]+)<\/span>/g, (m, n) => {
    const slug = G_PEOPLE.names.get(n.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')); // esc()'d names: O&#39;Kelley
    return slug ? `<a class="ev-who" href="${personHref(slug)}">${n}</a>` : m;
  });
}

/** Gallery Author and Recommender pages, set by build() for the bylines and proof lines (null when off). */
let G_PEOPLE = null;
// Each book's verified recommenders (people.mjs namesById), the names its card's proof line counts; null with People off.
let G_NAMES = null;
// Each book's recommenders by Theo's group (people.mjs namesByGroup), for the role lists (best-lists.mjs ROLE_LISTS).
let G_GROUPS = null;
/** Theo's lead:no names (one-off guests): the founders rail never rotates to them while anyone else fits. */
let G_NO_LEAD = new Set();
/** Name → [lead tier, -picks] (people.mjs leadTier): a role list's names from several groups, merged in one tier order. */
let G_LEAD_RANK = new Map();
const byLeadTier = (names) => [...names].sort((a, b) => { const x = G_LEAD_RANK.get(a) || [2, 0], y = G_LEAD_RANK.get(b) || [2, 0]; return x[0] - y[0] || x[1] - y[1] || a.localeCompare(b, 'en'); });
// null with People off (the ranking's basis names stand in); with People on, only verified people, possibly none.
const peopleFor = (id) => (G_NAMES ? G_NAMES.get(id) || [] : null);
// People (people.mjs): every recommender with a page on Stoa, and the book page's Recommended by when the switch is 'on'.
let G_PEOPLE_LIST = [];
let G_RECBY = null;
let G_PEOPLE_MODE = 'off';
// The slugs with a People page (switch 'on'): their /by/ page gives way to /people/<slug> (catalog-redirects.mjs).
let PEOPLE_PAGES = new Set();
const personHref = (slug) => (PEOPLE_PAGES.has(slug) ? peoplePath(slug) : `/by/${slug}`);
/** A book page's recommendations: Recommended by N people (people.mjs, switch 'on'), else Recommended on. */
const recBlock = (ev, id, skip) => (G_RECBY ? recommendedBy(id, G_RECBY, { elsewhere: (slug) => (G_PEOPLE?.by.has(slug) ? `/by/${slug}` : null) }) : evidenceBlocks(ev, id, skip));

/**
 * R3-3 (Juno): an author or prize page with this many books or fewer closes with the book page's "More in <genre>" rail
 * for the books' lead genre, so it doesn't end in blank page. Only catalog rows and their sourced proof lines; no copy.
 */
export const SHORT_LIST = 3;
/** The rail for a short page's book ids, '' when there is none. Set by galleryPeople; a no-op until then. */
let G_MORE = () => '';
const andList = (names) => (names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
function moreInRail(all, { picks, works, ranking }) {
  G_GENRE_MAP ??= readGenreMap();
  const recog = new Map(works.map((w) => [w.id, w.recognition]));
  const genreOf = (id) => G_GENRE_MAP.get(id)?.genre || ranking?.works?.[id]?.genre?.id || null;
  // In a genre, Stoa's picks first in the engine's genre order, then the rest by overall rank (as the genre page lists).
  const place = (r, g) => {
    const x = ranking?.works?.[r.id]?.genre;
    return x?.id === g && Number.isInteger(x.order) && x.order >= 1 ? x.order : Infinity;
  };
  const byGenre = new Map();
  for (const r of all) {
    const g = genreOf(r.id);
    if (!g || !r.coverSrc) continue;
    if (!byGenre.has(g)) byGenre.set(g, []);
    byGenre.get(g).push(r);
  }
  for (const [g, list] of byGenre) list.sort((a, b) => b.pick - a.pick || place(a, g) - place(b, g) || (a.order || Infinity) - (b.order || Infinity) || a.title.localeCompare(b.title));
  return (ids) => {
    const n = new Map();
    for (const id of ids) {
      const g = genreOf(id);
      if (g) n.set(g, (n.get(g) || 0) + 1);
    }
    const lead = [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
    const G = lead && GENRES.find((x) => x.id === lead);
    if (!G) return '';
    const taken = new Set(ids);
    const cards = (byGenre.get(lead) || []).filter((r) => !taken.has(r.id)).slice(0, 8);
    if (cards.length < 3) return '';
    const li = cards
      .map((r) => bookCard({ id: r.id, href: r.path, title: r.title, by: andList((r.authors || []).map((a) => a.name)), coverSrc: r.coverSrc, saveHref: r.saveHref, proof: galleryProofText(r.id, picks[r.id]?.recognition || recog.get(r.id), ranking) }))
      .join('');
    return `<section class="sec more-in" aria-labelledby="more-title"${cards.length > 5 ? ' data-rail' : ''}><div class="sec-h"><h2 id="more-title">More in ${esc(G.short)}</h2><a class="lnk" href="${esc(G.href)}">See all</a></div><ul class="rail${cards.length <= 5 ? ' few' : ''}" role="list">${li}</ul></section>`;
  };
}

/** Split a pick's byline ("A and B", "A, B and C") into authors, for picks with no catalog record. */
const bylineAuthors = (s) => String(s || '').split(/,\s*|\s+and\s+/).map((name) => ({ name: name.trim() })).filter((a) => a.name);

/**
 * Author pages (/author/<slug>) and Recommender pages (/by/<slug>), DESIGN-C §4.3 and §4.4. Every pick
 * and every catalog work, shelved or search-only, since each has a page of its own.
 */
export function galleryPeople(topics, { picks, works, ev, ranking }) {
  const files = pageStore();
  const order = (id) => (ranking && isRanked(ranking.works[id]) ? ranking.works[id].order : 0);
  const yearOf = (y) => (/^\d{1,4}$/.test(String(y)) ? Number(y) : y);
  const rows = new Map();
  for (const t of topics)
    for (const b of t.books) {
      if (rows.has(b.id)) continue;
      const rec = picks[b.id];
      rows.set(b.id, {
        id: b.id, title: b.title, authors: rec?.authors?.length ? rec.authors : bylineAuthors(b.author), year: yearOf(b.year), pick: true,
        coverSrc: rec ? coverUrl(rec) : null, path: bookPath(t, b), order: order(b.id), rank: galleryProofRow(b.id, rec?.recognition, ranking), saveHref: canSave(b) ? appLink('save', b.id, bookPath(t, b)) : null,
      });
    }
  for (const w of works)
    rows.set(w.id, {
      id: w.id, title: w.title, authors: w.authors, year: w.first_published?.year ?? null, pick: false, coverSrc: coverUrl(w), path: catalogPath(w),
      order: order(w.id), rank: galleryProofRow(w.id, w.recognition, ranking), saveHref: appLink('save', w.id, catalogPath(w)),
    });
  const all = [...rows.values()];
  const { people, slugFor } = authorsOf(all);
  G_MORE = moreInRail(all, { picks, works, ranking });
  const head = (title, description, path) => galleryHead({ title, description, path, image: GENERIC_IMAGE });
  const page = (h, main) => `${h}${galleryHeader(G_SUBJECTS, '')}${main}${galleryFooter(G_SUBJECTS)}`;
  for (const p of people) {
    const pages = Math.ceil(p.rows.length / P_PER_PAGE);
    for (let n = 1; n <= pages; n++) {
      const path = `/author/${p.slug}${n > 1 ? `/page/${n}` : ''}`;
      files[`site${path}/index.html`] = page(head(`Books by ${p.name}${n > 1 ? ` (page ${n} of ${pages})` : ''}`, `${p.rows.length} ${p.rows.length === 1 ? 'book' : 'books'} by ${p.name} on Stoa.`, path), authorMain({ p, slugFor, page: n, more: p.rows.length <= SHORT_LIST ? G_MORE(p.rows.map((r) => r.id)) : '' }));
    }
  }
  const recs = recommendersOf(all, ev, RECOMMENDED);
  for (const p of recs) {
    // One person, one page: a recommender with a People page has no /by/ page (its address 301s there).
    if (PEOPLE_PAGES.has(p.slug)) continue;
    const pages = Math.ceil(p.rows.length / P_PER_PAGE);
    for (let n = 1; n <= pages; n++) {
      const path = `/by/${p.slug}${n > 1 ? `/page/${n}` : ''}`;
      files[`site${path}/index.html`] = page(head(`Books recommended by ${p.name}${n > 1 ? ` (page ${n} of ${pages})` : ''}`, `${p.rows.length} ${p.rows.length === 1 ? 'book' : 'books'} ${p.name} recommended, each with its source.`, path), recommenderMain({ p, slugFor, page: n }));
    }
  }
  G_PEOPLE = { by: new Set(recs.filter((p) => !PEOPLE_PAGES.has(p.slug)).map((p) => p.slug)), names: new Map(recs.map((p) => [p.name, p.slug])), byline: (id) => (rows.has(id) ? linkedBy(rows.get(id), slugFor) : '') };
  return files;
}

/**
 * List pages (SPEC-LIST-PAGES): every person with a page, and a like page for every shelf book (the honest state when it
 * has no list, never linked). Returns { files, discover: { people, liked } } for Discover's two parts (§3).
 */
/** A list page's book row (SPEC-LIST-PAGES): the shelf row with its cover when there is one, else its page with the
 * typeset cover. null: no page on Stoa. The like pages and the book page's rail (§2.4) share it. */
function listRowOf(topics, { works, picks, ranking }) {
  const room = roomRows(topics, { shelved: works, picks, ranking });
  const byId = new Map(works.map((w) => [w.id, w]));
  const pickBook = new Map(topics.flatMap((t) => t.books.map((b) => [b.id, { t, b }])));
  const cache = new Map();
  return (id) => {
    if (cache.has(id)) return cache.get(id);
    let r = room.work(id);
    const p = pickBook.get(id);
    const w = byId.get(id);
    if (!r && p) r = { id, title: p.b.title, by: p.b.author, year: p.b.year ?? null, why: '', coverSrc: null, path: bookPath(p.t, p.b), saveHref: canSave(p.b) ? appLink('save', id, bookPath(p.t, p.b)) : null };
    if (!r && w) r = { id, title: w.title, by: authorLine(w), year: w.first_published?.year ?? null, why: '', coverSrc: coverUrl(w), path: catalogPath(w), saveHref: appLink('save', id, catalogPath(w)) };
    cache.set(id, r || null);
    return r || null;
  };
}

export function buildListPages(topics, { works, shelved, picks, ranking, genrePages = [], dir = join(root, 'data') }) {
  const files = pageStore();
  const rowOf = listRowOf(topics, { works, picks, ranking });
  const pickBook = new Map(topics.flatMap((t) => t.books.map((b) => [b.id, { t, b }])));
  // A list row carries no proof line: a person's row shows only the person's own list, a like row one stored reason.
  const json = (r, extra) => jsonRow({ ...r, trust: null, rank: null }, { why: null, ...extra });
  const head = (title, description, path, noindex = false) =>
    readingRoomHead({ title, description, path, image: GENERIC_IMAGE, extra: noindex ? '\n    <meta name="robots" content="noindex" />' : '' });
  const page = (h, main) => `${h}${readingRoomHeader({ current: 'list' })}${main}${readingRoomFooter()}`;
  const people = personPages(readPeople(join(dir, 'lists', 'people.tsv')), { rowOf, json, held: readHeld(join(dir, 'lists', 'held.tsv')) });
  for (const p of people.pages) {
    const path = SC.personPath(p.slug);
    files[`site${path}/rows.json`] = rowsJson(p);
    files[`site${path}/index.html`] = page(head(`Books recommended by ${p.name}`, `${p.facts}. ${p.groups.length === 1 ? 'The list links to its source.' : 'Each list links to its source.'}`, path), SC.personMain(p, COM_PARTS));
  }
  // More in {genre} (§2.3): the book's genre page, Stoa's picks first, without the books already on the page.
  const genreOf = (id) => genrePages.find((g) => !g.parent && g.genre === ranking?.works?.[id]?.genre?.id) || null;
  const moreOf = (id, taken, want) => {
    const g = genreOf(id);
    if (!g || want <= 0) return null;
    const rows = [...g.rows.filter((r) => !r.more), ...g.rows.filter((r) => r.more)].filter((r) => !taken.has(r.id)).map((r) => rowOf(r.id)).filter(Boolean).slice(0, Math.max(want, 3));
    return { label: `More in ${shortLink({ href: `/subject/${g.slug}`, label: g.label }).label}`, href: `/subject/${g.slug}`, rows: rows.map((r) => json(r, {})) };
  };
  const like = readLike(join(dir, 'like.json'));
  const likes = likePages(like, shelved.map((w) => w.id).concat([...pickBook.keys()]).filter((id, i, a) => a.indexOf(id) === i), { rowOf, json, moreOf });
  for (const l of likes) {
    const path = SC.likePath(l.id);
    const t = String(l.page.seed.title).split(/:\s/)[0].trim();
    files[`site${path}/rows.json`] = rowsJson(l.page);
    files[`site${path}/index.html`] = page(head(`If you liked ${t}`, l.listed ? `${l.page.rows.length} books to read after ${t}, each with the reason it is here.` : `Books to read after ${t}.`, path, !l.listed), SC.likeMain(l.page, COM_PARTS));
  }
  // Reading paths (Nov 29): Theo's paths.json, each step a shelf row with its counted proof; a person links to their page.
  // Names come from the register (people.jsonl), which every counted pick's person is in; G_PEOPLE's map only holds
  // people with pages. A person links only when they have a page.
  const pathSlug = new Map([...(G_PEOPLE?.names || new Map())].map(([name, slug]) => [slug, name]));
  const register = join(dir, 'evidence', 'published', 'people.jsonl');
  if (existsSync(register))
    for (const line of readFileSync(register, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const r = JSON.parse(line);
      if (r.slug && r.name && !pathSlug.has(r.slug)) pathSlug.set(r.slug, r.name);
    }
  // A step's note and a path's dek are Theo's editorial lines (approved as Stoa's notes).
  // A row with no year takes the catalog's first publication.
  const workOf = new Map((works || []).map((w) => [w.id, w]));
  const paths = pathsFrom(readPaths(join(dir, 'lists', 'paths.json')), {
    rowOf: (id) => {
      const r = rowOf(id);
      const y = workOf.get(id)?.first_published?.year;
      return r && r.year == null && y ? { ...r, year: y } : r;
    },
    person: (slug) => (pathSlug.has(slug) ? { name: pathSlug.get(slug), href: PEOPLE_PAGES.has(slug) || G_PEOPLE?.by.has(slug) ? personHref(slug) : '' } : null),
  });
  if (paths.length) {
    const ptHead = (title, description, path) => readingRoomHead({ title, description, path, image: GENERIC_IMAGE, extra: PATHS_EXTRA });
    files[`site${PATHS_PATH}/index.html`] = page(ptHead('Reading paths', 'Where to start on a subject and what to read next: short sequences of books, each recommended by people Stoa can cite.', PATHS_PATH), pathsIndexMain(paths));
    for (const p of paths)
      files[`site${pathPath(p.slug)}/index.html`] = page(ptHead(p.title, p.dek || `${p.steps.length} books, in order, each recommended by people Stoa can cite.`, pathPath(p.slug)), pathMain(p, { others: paths.filter((o) => o !== p) }));
  }
  // Discover's If you liked (§3): three widely read books with a list, the first-five grid's first (SPEC-FIRST-FIVE §7).
  const listed = new Set(likes.filter((l) => l.listed).map((l) => l.id));
  // What the "A book you liked" field and the search sheet's Lists group read (§3): the books with a list, and the people.
  files['site/lists/liked.json'] = `${JSON.stringify({ v: 1, ids: [...listed].sort() })}\n`;
  // People (PEOPLE-AND-LISTS §1, §2): the index and a page per recommender. 'preview' builds them noindex and unlinked.
  // F1 (UX audit Nov 28, Juno): the people search finds, with their first picks in Stoa's order. Only with the switch 'on'.
  let findPeople = [];
  if (G_PEOPLE_MODE !== 'off' && G_PEOPLE_LIST.length) {
    const hidden = G_PEOPLE_MODE !== 'on';
    // The rows' titles are Public Sans 600: preloaded, as on the subject pages, so a title's wrap never moves once the
    // face loads (Vera B, VB-71: 24 px at 375 on /people/drew-gilpin-faust).
    const pHead = (title, description, path) =>
      readingRoomHead({
        title, description, path, image: GENERIC_IMAGE,
        extra: `\n    <link rel="preload" href="/fonts/public-sans-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin />${hidden ? '\n    <meta name="robots" content="noindex" />' : ''}`,
      });
    const order = (id) => (ranking && isRanked(ranking.works[id]) ? ranking.works[id].order : Infinity);
    const built = [];
    for (const p of G_PEOPLE_LIST) {
      const rows = p.books
        .map((b) => ({ r: rowOf(b.id), b }))
        .filter((x) => x.r)
        .sort((x, y) => order(x.b.id) - order(y.b.id) || x.r.title.localeCompare(y.r.title, 'en'))
        .map(({ r, b }) => ({ id: b.id, row: json(r, {}), cite: citeLink(b.cites[0]) }));
      if (!hasPage(p)) continue;
      built.push(p);
      if (!hidden) findPeople.push({ p, n: rows.length, picks: rows.slice(0, FIND_PICKS).map((x) => x.id) });
      // A long list goes over pages (PEOPLE_PER), so no page passes 100 KB; Sources sits on the first.
      const pages = Math.max(1, Math.ceil(rows.length / PEOPLE_PER));
      for (let n = 1; n <= pages; n++) {
        const path = `${peoplePath(p.slug)}${n > 1 ? `/page/${n}` : ''}`;
        files[`site${path}/index.html`] = page(
          pHead(`Books recommended by ${p.name}${n > 1 ? ` (page ${n} of ${pages})` : ''}`, `${rows.length} ${rows.length === 1 ? 'book' : 'books'} ${p.name} recommended, each with its source.`, path),
          personPageMain(p, rows, COM_PARTS, { page: n }),
        );
      }
    }
    const shown = indexPeople(built);
    const at = new Map(shown.map((p, k) => [p, k]));
    findPeople.sort((a, b) => at.get(a.p) - at.get(b.p));
    const iPages = Math.ceil(shown.length / INDEX_PER);
    for (let n = 1; n <= iPages; n++)
      files[`site/people${n > 1 ? `/page/${n}` : ''}/index.html`] = page(
        pHead(`People${n > 1 ? ` (page ${n} of ${iPages})` : ''}`, 'The books they recommend, with where they said it.', `/people${n > 1 ? `/page/${n}` : ''}`),
        // Featured lists (People 2b): the role lists first, then the Best of lists, on the first page only.
        peopleIndexMain(shown, COM_PARTS, { page: n, featured: n === 1 ? featuredLists(getLists()) : [] }),
      );
  }
  // The search sheet's and /browse's people (search-sheet.js peopleIn): the people's lists, then every person with a page
  // (kind 'person'), tech practitioners first as on /people, each with their role and first picks (F1).
  // `group` is Theo's register group, Browse's People Role filter (browse-people.mjs).
  const persons = findPeople.map(({ p, n, picks }) => ({ href: peoplePath(p.slug), name: p.name, kind: 'person', ...(shortRole(p) ? { role: shortRole(p) } : {}), ...(p.group ? { group: p.group } : {}), n, picks }));
  // One row per person (Juno on #728): a list by someone with a person page is found through that page, not twice.
  const named = new Set(persons.map((x) => x.name.toLowerCase()));
  const listCards = people.cards.filter((c) => !named.has(c.name.toLowerCase())).map((c) => ({ href: SC.personPath(c.slug), name: c.name, n: c.n }));
  files['site/lists/people.json'] = `${JSON.stringify({ v: 1, people: [...listCards, ...persons] })}\n`;
  // Browse's People view: everyone with a person page, filtered in place. Only with People 'on'.
  if (persons.length)
    files[`site${PEOPLE_PATH}/index.html`] = `${readingRoomHead({
      title: 'Browse people',
      description: 'Everyone whose book recommendations Stoa can cite: founders, operators, engineers, investors, writers and more.',
      path: PEOPLE_PATH,
      image: GENERIC_IMAGE,
      extra: '\n    <meta name="robots" content="noindex" />\n    <link rel="preload" href="/lists/people.json" as="fetch" crossorigin />\n    <script type="module" src="/browse-people.js"></script>',
    })}${readingRoomHeader({ current: 'browse' })}${browsePeopleMain(persons)}${readingRoomFooter()}`;
  const grid = readGridIds(join(dir, 'onboarding', 'first-five-grid.tsv'));
  const order = (id) => (ranking && isRanked(ranking.works[id]) ? ranking.works[id].order : Infinity);
  const ranked = [...listed].sort((a, b) => order(a) - order(b));
  const liked = [...new Set([...grid.filter((id) => listed.has(id)), ...ranked])].slice(0, 3).map((id) => ({ id, title: rowOf(id).title }));
  return { files, discover: people.cards.length || liked.length ? { people: people.cards, liked } : null, listed, paths };
}

/** The first-five grid's ids in Rhea's order (data/onboarding/first-five-grid.tsv), or []. */
function readGridIds(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').filter((l) => l && !l.startsWith('#') && !l.startsWith('order\t')).map((l) => l.split('\t')[1]?.trim()).filter(Boolean);
}

/** Each Gallery subject's shelf count, read back from its built page so Home and the page never disagree. */
function gallerySubjectCounts(files) {
  const out = {};
  for (const x of G_SUBJECTS) {
    const m = files[`site/subject/${x.slug}/index.html`]?.match(/<p class="count(?:-l)?"[^>]*>([\d,]+) books?/);
    if (m) out[x.id] = Number(m[1].replace(/,/g, ''));
  }
  return out;
}

/** The proof line a pick's own page shows: its Start here reason with the source, else its first prize. */
function pickProof(topic, book) {
  const because = book.id === topic.start ? topic.startBecause : null;
  if (because) return `<a href="${esc(because.url)}">${esc(bare(because.text))}<span class="vh"> (source: ${esc(because.source)})</span><span aria-hidden="true">&nbsp;↗</span></a>`;
  const p = bookNotes(book.notes).prizes[0];
  return p ? esc(bare(p)) : '';
}

/**
 * Every pick with a verified cover, each once, round by round through the shelves in data order (each
 * shelf's first pick, then each one's second), so a list spans subjects. Fixed by the data, never shuffled.
 */
export function galleryPickRows(topics, picks, ranking = null) {
  const seen = new Set();
  const rows = [];
  const deepest = Math.max(0, ...topics.map((t) => t.books.length));
  for (let i = 0; i < deepest; i++)
    for (const t of topics) {
      const b = t.books[i];
      if (!b || seen.has(b.id) || !picks[b.id]) continue;
      const coverSrc = coverUrl(picks[b.id]);
      if (!coverSrc) continue;
      seen.add(b.id);
      rows.push({
        id: b.id, title: b.title, by: b.author, year: b.year, why: b.why, proof: pickProof(t, b), subject: gSubject(t.id).label, topic: t.id, coverSrc, path: bookPath(t, b),
        rank: galleryProofRow(b.id, picks[b.id]?.recognition, ranking), saveHref: canSave(b) ? appLink('save', b.id, bookPath(t, b)) : null,
      });
    }
  return rows;
}

/** A hand collection's book ids from data/COLLECTIONS.md (its Books line, Start here first), or null. */
export function collectionBooks(id, text = existsSync(join(root, 'data/COLLECTIONS.md')) ? readFileSync(join(root, 'data/COLLECTIONS.md'), 'utf8') : '') {
  const block = text.split(/^## /m).find((b) => b.startsWith(`${id} |`));
  const line = block && /^Books:\s*(.+)$/m.exec(block);
  if (!line) return null;
  const ids = line[1].split(',').map((x) => x.trim()).filter(Boolean);
  const start = /^Start here:\s*(\S+)/m.exec(block)?.[1];
  return start && ids.includes(start) ? [start, ...ids.filter((x) => x !== start)] : ids;
}

/** A path collection's stages from data/COLLECTIONS.md ("Stage: name | line | ids") and its own why lines
 *  ("Why: id | line", for a member that isn't a pick), or null. */
export function collectionStages(id, text = existsSync(join(root, 'data/COLLECTIONS.md')) ? readFileSync(join(root, 'data/COLLECTIONS.md'), 'utf8') : '') {
  const block = text.split(/^## /m).find((b) => b.startsWith(`${id} |`));
  if (!block) return null;
  const stages = [...block.matchAll(/^Stage:\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+)$/gm)].map((m) => ({ name: m[1], line: m[2], ids: m[3].split(',').map((x) => x.trim()).filter(Boolean) }));
  const whys = Object.fromEntries([...block.matchAll(/^Why:\s*(\S+)\s*\|\s*(.+)$/gm)].map((m) => [m[1], m[2].trim()]));
  return stages.length ? { stages, whys } : null;
}

/**
 * The collections and the prize pages (DESIGN-C §4.2, §4.5). Returns { files, cards } where cards
 * are the Home's collection cards, only for collections with books.
 */
export function galleryCollections(topics, { picks, ranking, subjectRows, works }) {
  const files = pageStore();
  const cards = [];
  const pickRows = galleryPickRows(topics, picks, ranking);
  const byId = new Map(pickRows.map((r) => [r.id, r]));
  const startRows = G_SUBJECTS.map((x) => {
    const b = topics.filter((t) => subjectOf(t.id) === x.id).map((t) => t.books.find((k) => k.id === t.start)).find((k) => k && byId.has(k.id));
    return b ? { ...byId.get(b.id), kicker: x.label } : null; // each row names its subject (Juno, #193)
  }).filter(Boolean);
  // The Stoics: the books data/COLLECTIONS.md lists, in its order (subjects v2), else the old Stoics shelf.
  const stoicIds = collectionBooks('the-stoics') || topics.filter((t) => t.id === 'stoics').flatMap((t) => t.books.map((b) => b.id));
  const stoicRows = stoicIds.map((id) => byId.get(id)).filter(Boolean);
  const longRows = subjectRows.filter((r) => r.pages > LONG_PAGES && r.coverSrc);
  const prizeRows = subjectRows.filter((r) => r.coverSrc && (r.recognition || []).some((x) => SHORTLISTED.has(x.status) && x.url));
  // Prize pages: every catalog work with a recognition row, shelved or search-only (reference pages).
  const order = (id) => (ranking && isRanked(ranking.works[id]) ? ranking.works[id].order : 0);
  const prizes = prizesOf(
    works
      .filter((w) => w.recognition?.length)
      .map((w) => {
        return {
          id: w.id, title: w.title, by: authorLine(w), year: w.first_published?.year ?? null, coverSrc: coverUrl(w), path: catalogPath(w), order: order(w.id),
          rank: galleryProofRow(w.id, w.recognition, ranking), rich: galleryProofRich(w.id, w.recognition, ranking), saveHref: appLink('save', w.id, catalogPath(w)), recognition: w.recognition,
        };
      }),
  );
  const head = (title, description, path, noindex = false) =>
    galleryHead({ title, description, path, image: GENERIC_IMAGE, extra: noindex ? '\n    <meta name="robots" content="noindex" />' : '' });
  const page = (h, main) => `${h}${galleryHeader(G_SUBJECTS, 'collections')}${main}${galleryFooter(G_SUBJECTS)}`;
  for (const c of COLLECTIONS) {
    if (c.kind === 'path') {
      // A path never ships with a gap (DESIGN-C §4.2a): every step a pick or a shelved catalog book with a
      // verified cover and a why line, or the whole collection is held.
      const data = collectionStages(c.id);
      if (!data) continue;
      const shelfRow = (id) => {
        const r = subjectRows.find((x) => x.id === id);
        return r && data.whys[id] ? { ...r, why: data.whys[id] } : null;
      };
      const stages = data.stages.map((st) => ({ ...st, rows: st.ids.map((id) => byId.get(id) || shelfRow(id)) }));
      const gaps = stages.flatMap((st) => st.ids.filter((id, i) => !st.rows[i]?.coverSrc || !st.rows[i]?.why));
      if (gaps.length) {
        console.warn(`${c.id}: held, no verified cover or why line for ${gaps.join(', ')}`);
        continue;
      }
      const rows = stages.flatMap((st) => st.rows);
      const base = collectionPath(c.id);
      cards.push({ id: c.id, n: rows.length, href: base, title: c.label, reason: c.reason, covers: rows.slice(0, 3).map((r) => ({ src: r.coverSrc, title: r.title, by: r.by || '', subject: r.subject || null, row: r })) });
      const json = { v: 1, kind: 'path', id: c.id, label: c.label, reason: c.reason, stages: stages.map((st) => ({ name: st.name, line: st.line, rows: st.rows.map((r) => jsonRow(r, { why: r.why || null })) })) };
      files[`site${base}/rows.json`] = rowsJson(json);
      files[`site${base}/index.html`] = page(head(`${c.label}: nonfiction on Stoa`, `${c.reason} ${rows.length} books in ${stages.length} stages.`, base), SC.pathMain(json, COM_PARTS));
      continue;
    }
    const rows = { picks: pickRows, 'start-here': startRows, 'the-stoics': stoicRows, 'long-reads': longRows, prizes: prizeRows }[c.id];
    if (!rows.length) continue; // an empty collection is never built, linked or shown (DESIGN-C §4.2)
    const base = collectionPath(c.id);
    cards.push({ id: c.id, n: rows.length, href: base, title: c.label, reason: c.reason, covers: rows.slice(0, 3).map((r) => ({ src: r.coverSrc, title: r.title, by: r.by || '', subject: r.subject || null, row: r })) });
    if (c.kind === 'hand') {
      const json = { v: 1, kind: 'hand', id: c.id, label: c.label, reason: c.reason, rows: rows.map((r) => jsonRow(r, { why: r.why || null, kicker: r.kicker || null })) };
      files[`site${base}/rows.json`] = rowsJson(json);
      const pages = Math.ceil(rows.length / C_PER_PAGE);
      for (let n = 1; n <= pages; n++) {
        const path = n > 1 ? `${base}/page/${n}` : base;
        files[`site${path}/index.html`] = page(head(`${c.label}${n > 1 ? ` (page ${n} of ${pages})` : ''}: nonfiction on Stoa`, `${c.reason} ${rows.length} books.`, path), SC.handMain(json, COM_PARTS, n));
      }
      continue;
    }
    // Rule collections: the Subject listing under /collection/<slug>, with its refine states.
    const s = { id: base, label: c.label, gloss: c.reason, rule: c.id === 'long-reads' ? `Books of more than ${LONG_PAGES} pages.` : '', crumb: { href: '/#collections', label: 'Collections' } };
    const states = subjectStates(rows);
    const best = states.get(subjectPath('_', {})).rows;
    const has = (state) => states.has(subjectPath('_', state));
    for (const listing of states.values()) {
      const pages = Math.ceil(listing.rows.length / G_PER_PAGE);
      const refined = Object.values(listing.state).some(Boolean);
      for (let n = 1; n <= pages; n++) {
        const path = subjectPath(base, listing.state, n);
        let main = subjectMain({ s, all: best, listing, page: n, has, spot: null, others: [] });
        if (c.id === 'prizes' && !refined && n === 1) main = main.replace('<p class="cover-credit">', `${prizeMenu(prizes)}\n        <p class="cover-credit">`);
        files[`site${path}/index.html`] = page(head(`${c.label}${n > 1 ? ` (page ${n} of ${pages})` : ''}: nonfiction on Stoa`, `${c.reason} ${rows.length} books.`, path, refined), main);
      }
    }
  }
  for (const p of prizes) {
    const fam = familyOf(p.name);
    const others = fam ? prizes.filter((o) => o !== p && familyOf(o.name) === fam) : [];
    const json = { v: 1, kind: 'prize', name: p.name, slug: p.slug, n: p.n, years: p.years.map((y) => ({ year: y.year, url: y.url || null, rows: y.rows.map((r) => jsonRow(r, { status: r.status })) })), others: others.map((o) => ({ name: o.name, slug: o.slug })) };
    files[`site${prizePath(p.name)}/rows.json`] = rowsJson(json);
    // Whole years to a page, newest first (Juno, page-size fix): NBCC Nonfiction alone was 128 KB with part 2.
    const groups = SC.prizePages(json.years);
    groups.forEach((ys, i) => {
      const n = i + 1;
      const path = n > 1 ? `${prizePath(p.name)}/page/${n}` : prizePath(p.name);
      const span = groups.length > 1 ? ` (${SC.yearSpan(ys)})` : '';
      files[`site${path}/index.html`] = page(head(`${p.name}${span}: books on Stoa`, `${p.n} ${p.n === 1 ? 'book' : 'books'} on Stoa that won or were listed for the ${p.name}.`, path), SC.prizeMain(p.n <= SHORT_LIST ? { ...json, more: G_MORE(p.years.flatMap((y) => y.rows.map((r) => r.id))) } : json, COM_PARTS, n));
    });
  }
  // Every host a prize page links its official list to, for the app's allowlist (Forge, #356). Kept with the
  // shared module so the app vendors it beside collections.mjs; test/collections.test.mjs keeps it in step.
  if (prizes.length) files['shared/collections/prize-hosts.json'] = prizeHostsJson(prizes.flatMap((p) => p.years.map((y) => y.url)));
  return { files, cards, prizes };
}

/**
 * The Gallery Home (DESIGN-C §4.1). Picks in data order, each once, only with a verified cover; New is the
 * newest shelved works with covers. The Spotlight changes once a day (UTC), by the build date.
 */
export function galleryHome(topics, { shelved, picks, ranking, asOf, count, counts, collections = [], day = new Date().toISOString().slice(0, 10) }) {
  const rows = galleryPickRows(topics, picks);
  // Newest first by first publication, out by the as-of date (the same rule as /books/new).
  const when = (w) => {
    const f = w.first_published || {};
    return f.date || (f.year ? `${String(f.year).padStart(4, '0')}-${String(f.month || 1).padStart(2, '0')}` : '');
  };
  const fresh = asOf
    ? shelved
        .filter((w) => coverUrl(w) && when(w) && when(w) <= asOf)
        .sort((a, b) => when(b).localeCompare(when(a)) || a.title.localeCompare(b.title))
        .slice(0, 12)
        .map((w) => ({ title: w.title, by: authorLine(w), coverSrc: coverUrl(w), path: catalogPath(w) }))
    : [];
  const head = galleryHead({
    title: 'Stoa: where great minds meet',
    description: 'Good nonfiction, each pick with a reason to read it. Search by title or author, or browse by subject.',
    path: '/',
    image: GENERIC_IMAGE,
    extra: '\n    <script type="module" src="/keep.js"></script>',
  });
  const main = galleryHomeMain({ count, picks: rows, subjects: G_SUBJECTS.map((x) => ({ ...x, n: counts[x.id] || 0 })), fresh, day, collections, picksHref: collections.some((c) => c.href === collectionPath('picks')) ? collectionPath('picks') : '' });
  return `${head}${galleryHeader(G_SUBJECTS, '')}${main}${galleryFooter(G_SUBJECTS)}`;
}

/**
 * Discover in the Reading Room look (SPEC-READING-ROOM.md §5, IA.md §3), built with STOA_READING_ROOM=1. Every
 * card is a pick or a shelved catalog book with a verified cover; its one trust line comes from cited data
 * (trustLine). A search-only book never shows here, and discoverMain() keeps any book from showing twice.
 */
/**
 * The Reading Room's rows for picks and shelved catalog books ({ id, title, by, year, why, coverSrc, path, trust, saveHref }),
 * shared by Discover and the Stoa Society preview. work(id) is a book's row, or null when it isn't a pick or a shelved
 * book with a verified cover.
 */
function roomRows(topics, { shelved, picks, ranking }) {
  const basis = (id) => ranking?.works[id]?.basis || [];
  const pickRows = galleryPickRows(topics, picks);
  const pickBook = new Map(topics.flatMap((t) => t.books.map((b) => [b.id, b])));
  const rows = new Map();
  for (const r of pickRows) {
    const rec = picks[r.id] || {};
    const b = pickBook.get(r.id);
    const pages = bookLength(b?.notes).pages || rec.pages || null;
    const { a, note } = buyAnchor({ ...b, buy: rec.buy }, BUY, { className: 'buy' });
    rows.set(r.id, { id: r.id, title: r.title, by: r.by, year: r.year, why: r.why, coverSrc: r.coverSrc, path: r.path, saveHref: r.saveHref, topic: r.topic,
      trust: trustLine({ recognition: rec.recognition || [], basis: basis(r.id), pick: true, pages, people: peopleFor(r.id) }), buy: a, buyNote: note });
  }
  const shelf = new Map(shelved.map((w) => [w.id, w]));
  const work = (id) => {
    if (rows.has(id)) return rows.get(id);
    const w = shelf.get(id);
    if (!w || !coverUrl(w)) return null;
    const r = { id: w.id, title: w.title, by: authorLine(w), year: w.first_published?.year ?? null, why: '', coverSrc: coverUrl(w), path: catalogPath(w),
      saveHref: appLink('save', w.id, catalogPath(w)), trust: trustLine({ recognition: w.recognition || [], basis: basis(w.id), pages: w.pages, people: peopleFor(w.id) }), recognition: w.recognition || [] };
    rows.set(id, r);
    return r;
  };
  return { rows, work, pickRows };
}

/**
 * Best of the year (DIRECTION §16): every book first published in a year that the export ranks with at least one counted
 * item, in argmax's order, whatever its cover (the §4 fallback draws the rest). Returns [{ year, rows }], newest first;
 * the current year always, an earlier year only with OTHER_YEAR_MIN books or more. Picks and catalog works alike.
 */
/** The most books a Best of the year page lists (100 KB page budget, about 2 KB a row). */
export const BEST_YEAR_MAX = 40;

export function bestYears(topics, { works, picks, ranking, analysis = G_ANALYSIS }) {
  if (!ranking) return [];
  const now = Number(String(ranking.as_of || '').slice(0, 4));
  const out = new Map();
  for (const row of evidencedRows(topics, { works, picks, ranking, analysis })) out.set(row.year, [...(out.get(row.year) || []), row]);
  return [...out.entries()]
    .map(([year, rows]) => ({ year, rows }))
    .filter((y) => y.year === now || (y.year < now && y.rows.length >= OTHER_YEAR_MIN))
    // v8 (Rhea, Nov 22): with 5,600 ranked books a year can hold 60+; the page shows its best BEST_YEAR_MAX, in order,
    // so it stays under the 100 KB page budget. The title keeps its rule (count is what clears the bar, capped).
    .map((y) => ({ ...y, rows: y.rows.slice(0, BEST_YEAR_MAX) }))
    .sort((a, b) => b.year - a.year);
}

/**
 * Every ranked book with a first-published year and a counted proof line, as a Best of row, in argmax's order: what
 * Best of the year and the Best of lists (best-lists.mjs) choose from. Picks and catalog works alike.
 */
export function evidencedRows(topics, { works, picks, ranking, analysis = null }) {
  if (!ranking) return [];
  const pickBook = new Map(topics.flatMap((t) => t.books.map((b) => [b.id, { t, b }])));
  const byId = new Map(works.map((w) => [w.id, w]));
  const out = [];
  for (const [id, e] of Object.entries(ranking.works)) {
    if (!isRanked(e)) continue;
    const p = pickBook.get(id);
    const w = byId.get(id) || picks[id];
    // A year some records carry as a string ("2011") counts as that year, not as a year of its own.
    const y0 = w?.first_published?.year ?? p?.b.year ?? null;
    const year = /^\d{4}$/.test(String(y0 ?? '')) ? Number(y0) : y0;
    if (!year || !w) continue;
    // Year-end picks (engine 57) for this book's own year: a cited proof line on its Best of the year page only, so a
    // book still in its launch window (picks not yet counted) can stand on them there (Theo's bar, 23:13 UTC Nov 23).
    // Only for the year now being chosen (Vera A on #705): the as_of year, and last year's through January, while the
    // year-end lists come out. An old book's in-window pick never lifts it onto a past year's page.
    const ye = yearEndSeason(year, ranking.as_of) ? yearEndFor(analysis?.works?.[id]?.year_end, year) : [];
    if (!(e.basis || []).length && !ye.length) continue;
    const recognition = w.recognition || picks[id]?.recognition || [];
    const counted = (e.basis || []).length ? trustLine({ recognition, basis: e.basis, people: peopleFor(id) }) : null;
    const yearEndOnly = !counted?.ev && ye.length > 0;
    const trust = yearEndOnly ? { text: yearEndLine(ye, year), ev: true, cited: true } : counted;
    if (!trust?.ev) continue;
    // "and N more": the counted items behind the one shown (a prize shows one; recommenders are named in the line).
    // A prize line shows the strongest prize; a recommenders line names every recommender. The rest are "more".
    const shownKinds = /^Recommended by/.test(trust.text) ? ['recommendation'] : null;
    const basisAll = e.basis || [];
    const rest = yearEndOnly ? [] : shownKinds ? basisAll.filter((x) => x.kind !== 'recommendation').map((x) => x.kind) : basisAll.map((x) => x.kind).slice(1);
    const path = p ? bookPath(p.t, p.b) : catalogPath(w);
    const row = {
      id, title: p?.b.title || w.title, by: p?.b.author || authorLine(w), year, why: p?.b.why || '', coverSrc: coverUrl(picks[id] || w) || '', path,
      saveHref: p ? (canSave(p.b) ? appLink('save', id, path) : null) : appLink('save', id, path), trust: withMore(trust, rest), order: e.order,
      // The people and their lists, linked on the page (collection-rows.mjs ye); only when they are the proof.
      ...(yearEndOnly ? { yearEnd: ye.map((x) => ({ name: x.name.trim(), url: x.url })) } : {}),
    };
    // What the Best of lists filter on: counted recommenders, and a page count only where the site shows one.
    const pages = [w.pages, p?.b.pages].find((x) => Number.isInteger(x) && x > 0) ?? null;
    // Tech picks (Stoa is aimed at readers in the tech industry): the recommenders cited
    // from the founder and investor podcasts and the personal reading lists (mention ids podcast: and list:), not Five Books.
    const tech = new Set(basisAll.filter((x) => x.kind === 'recommendation' && (x.mention_ids || []).some((m) => /^(?:podcast|list):/.test(m))).map((x) => x.person_id || x.name)).size;
    // On a tech list the proof names the tech recommenders first, and never leads with a prize.
    const isTech = (x) => x.kind === 'recommendation' && (x.mention_ids || []).some((m) => /^(?:podcast|list):/.test(m));
    // The same verified people the book page counts (Vera A, #687), tech-sourced names first; the basis only with People off.
    const verified = peopleFor(id);
    const techNames = new Set(basisAll.filter(isTech).map((x) => x.name));
    const techTrust = !tech ? null
      : verified ? trustLine({ people: [...verified.filter((n) => techNames.has(n)), ...verified.filter((n) => !techNames.has(n))] })
      : trustLine({ basis: [...basisAll.filter(isTech), ...basisAll.filter((x) => !isTech(x))] });
    // The lists show the line alone, without "and N more" (a list row's tile has two lines; the book page lists them all).
    out.push({ ...row, recommenders: Number(e.recommenders) || 0, tech, techTrust, plainTrust: trust, pages, shelf: Boolean(p) || w.shelf !== false, yearEndOnly, roles: G_GROUPS?.get(id) || null });
  }
  return out.sort((a, b) => a.order - b.order);
}

/**
 * The Stoa Society preview at /society (SPEC-SOCIETY.md §3) and its editions as data for the app. Without an edition
 * yet: the heading, the lead and the join panel.
 */
export function readingRoomSociety(topics, { shelved, picks, ranking, editions = readEditions(), day = new Date().toISOString().slice(0, 10), weeks = false }) {
  const { work } = roomRows(topics, { shelved, picks, ranking });
  const { editions: rows, dropped } = editionRows(editions, work);
  for (const d of dropped) console.warn(`Stoa Society: edition ${d.n}${d.id ? `, ${d.id}` : ''} left out (${d.why})`);
  // This week's edition, not the last one exported: Rhea's export runs weeks ahead (Vera, #262).
  const built = releasedEditions(rows, day);
  const current = built.at(-1) || null;
  const head = (ed) => readingRoomHead({ title: 'The Stoa Society', description: leadFor(ed?.picks.length), path: '/society', image: GENERIC_IMAGE });
  const render = (ed, members = false) => `${head(ed)}${readingRoomHeader({ current: 'society' })}${societyMain(ed, { members })}${readingRoomFooter()}`;
  return {
    page: render(current),
    // weeks: one page per edition, by its week, for worker/site.js to serve the current one at request time.
    pages: weeks ? rows.map((ed) => [ed.week, render(ed)]) : [],
    // R3-49: each edition whole, for members only. The Worker serves it at /society to a signed-in member, private and
    // never cached; its own address is never served (/_society/* is a 404), and no public page holds picks past two.
    members: weeks ? rows.map((ed) => [ed.week, render(ed, true)]) : [],
    // Every edition, later weeks too: the app picks this week's at request time and hides the rest, so it moves on
    // each Monday without a sync. The page above shows only this week's, as of the build.
    feed: `${JSON.stringify(editionsFeed(rows, { asOf: editions?.as_of || '', engine: editions?.engine || '' }))}\n`,
    current,
  };
}

/** How many homes the build renders: one per Today's book candidate (the top 30 ranked, else the picks). */
export function discoverLeadCount(topics, { shelved, picks, ranking }) {
  const { work, pickRows } = roomRows(topics, { shelved, picks, ranking });
  const ranked = ranking ? Object.entries(ranking.works).filter(([, e]) => isRanked(e) && e.top).map(([id]) => work(id)).filter(Boolean) : [];
  return Math.min(ranked.length, 30) || pickRows.length;
}

/**
 * SPEC-HOME §4 and §5: the covers on the Ways in cards and Subjects tiles, shared by the home and /discover. Each card
 * fans its way's first three books; each subject tile shows its #1 ranked book, or its Start here pick when nothing in
 * it is ranked yet, so no tile is left without a cover.
 */
function discoverCovers({ ranked, work, steps, starts, ranking, asOf, cards }) {
  const asOfYear = Number(String(ranking?.as_of || asOf || '').slice(0, 4)) || null;
  const cardRows = (href) => (cards.find((c) => c.href === href)?.covers || []).map((c) => c.row || { title: c.title, by: c.by || '', coverSrc: c.src || '', subject: c.subject || null });
  const bestLink = getBest();
  const bestYear = bestLink?.year || null;
  const fans = new Map([
    ['/discover?ranked=1', ranked.slice(0, 12)],
    ['/discover?published=5y', asOfYear ? ranked.filter((r) => Number(r.year) > asOfYear - 5).slice(0, 12) : []],
    [collectionPath('prizes'), cardRows(collectionPath('prizes'))],
    ...(bestLink && bestYear ? [[bestLink.href, ranked.filter((r) => Number(r.year) === bestYear).slice(0, 12)]] : []),
    [collectionPath('modern-stoic-path'), steps.map((x) => x.row).filter(Boolean).slice(0, 12)],
    [collectionPath('long-reads'), cardRows(collectionPath('long-reads'))],
    ...[...G_LIST_ROWS].map(([href, rows]) => [href, rows.slice(0, 24)]),
  ]);
  // Juno on #679: no cover twice across the Ways in tiles. In tile order, each way's first three covered books that no
  // earlier tile fans move to its front, so covers.json (the app's first three) and wayCards draw the same fresh fan.
  const used = new Set();
  const hasCover = (r) => Boolean(r?.coverSrc || r?.cover);
  const key = (r) => r.path || r.id || r.title;
  for (const w of [...waysItems(), ...topicItems()]) {
    const rows = fans.get(w.href);
    if (!rows?.length) continue;
    const fresh = rows.filter((r) => hasCover(r) && !used.has(key(r))).slice(0, 3);
    if (!fresh.length) continue;
    for (const r of fresh) used.add(key(r));
    fans.set(w.href, [...fresh, ...rows.filter((r) => !fresh.includes(r))]);
  }
  const best = new Map();
  if (ranking)
    for (const [id, e] of Object.entries(ranking.works)) {
      if (!isRanked(e)) continue;
      for (const [sid, x] of Object.entries(e.subjects || {})) {
        const r = work(id);
        if (!r || (best.has(sid) && best.get(sid).order <= x.order)) continue;
        best.set(sid, { order: x.order, r });
      }
    }
  const tops = new Map([...best].map(([sid, t]) => [sid, t.r]));
  for (const [sid, r] of starts) if (r && !tops.has(sid)) tops.set(sid, r);
  // Genres (SPEC-GENRES-SWITCH §2): each tile is fronted by the shelved book Theo chose (GENRES-COPY.md §4).
  const genreTops = new Map(GENRES.map((g) => [g.id, work(g.tile)]).filter(([, r]) => r));
  // R3-47 (Juno): Discover's 20th tile, All books, fronted by the top book in Stoa's best that has a real cover.
  const allTop = ranked.find((r) => r.coverSrc) || null;
  return { fans, tops, genreTops, allTop };
}

/** discoverCovers for /discover, which has no home around it: the same rows, ranked order, path and Start here picks. */
function discoverCoversFor(topics, { shelved, picks, ranking, asOf, cards }) {
  const { rows, work } = roomRows(topics, { shelved, picks, ranking });
  const ranked = ranking ? Object.entries(ranking.works).filter(([, e]) => isRanked(e)).sort((a, b) => a[1].order - b[1].order).map(([id]) => work(id)).filter(Boolean) : [];
  const steps = (collectionStages('modern-stoic-path')?.stages || []).map((st) => ({ stage: st.name, row: work(st.ids[0]) }));
  const starts = new Map(G_SUBJECTS.map((x) => [x.id, topics.filter((t) => subjectOf(t.id) === x.id).map((t) => t.books.find((k) => k.id === t.start)).find((k) => k && rows.has(k.id))]).map(([id, b]) => [id, b ? rows.get(b.id) : null]));
  return discoverCovers({ ranked, work, steps, starts, ranking, asOf, cards });
}

/** The token browse-first.mjs fills with New and worth reading's count, from the built search index. */
export const DZ_RECENT = '<!--dz-n:5y-->';

/**
 * Discover's Ways in beyond the six (DZ-1, DZ-6, Juno): The Stoics and Start here as tiles, a lone person's list as a
 * tile, then the Stoa Society last; and every tile's count (D5), from the same rows its page lists. The Society fans
 * only the two picks its own preview shows signed out, never a members-only cover (R3-45: no typeset card after them).
 */
/** The Stoa Society is parked: its pages still build, but no page links to it. */
export const SOCIETY_LINKED = false;
/** Discover's Today's book tile: /today is the UTC day's book, always from the top tier of Stoa's best. */
export const TODAY_WAY = Object.freeze({ href: '/today', label: 'Today’s book', gloss: 'One of Stoa’s best, a new one each day.', count: 'New each day' });
/** The empty fan the build leaves in Discover's Today's book tile, and the marks around the one it puts there. */
export const TODAY_FAN_EMPTY = `<a class="dh-way" href="/today" aria-description="${TODAY_WAY.gloss}"><span class="dh-fan" aria-hidden="true"></span>`;
/**
 * The Today's book tile's fan for every day of the cycle (Juno): that day's book in front, the next two behind it, in
 * the same order as site/_home/today.txt. A fan's last cover is drawn on top, so today's comes last.
 */
export function todayFans(hr, parts) {
  const leads = hr.homes.map((h) => hr.rows[h.lead]).filter(Boolean);
  return leads.map((_, i) => {
    const rows = [2, 1, 0].map((k) => leads[(i + k) % leads.length]);
    const li = wayCards(new Map(), parts, { extra: [{ ...TODAY_WAY, rows }], counts: new Map() });
    return li.match(/href="\/today"[^>]*><span class="dh-fan" aria-hidden="true">([\s\S]*?)<\/span><span class="dh-wl">/)[1];
  });
}
function discoverWays(topics, { shelved, picks, ranking, asOf, cards, people = [], best = null, day = new Date().toISOString().slice(0, 10), botm = readBotm(), works = [] }) {
  const { work } = roomRows(topics, { shelved, picks, ranking });
  // Stoa’s book of the month (§3b): its row above Ways in. No Ways in tile (Juno, 14:28): the row links Past months.
  const bm = botmRow(botm, { work, shelved, works });
  const card = (href) => cards.find((c) => c.href === href);
  const fanOf = (c) => (c?.covers || []).map((x) => x.row || { title: x.title, by: x.by || '', coverSrc: x.src || '', subject: x.subject || null });
  const extra = [];
  // With the Best of lists on, Ways in already holds eight (the Stoic path among them): the two collections step out so
  // the grid stays ten, two rows of five. They stay one tap away in the search sheet's lists.
  for (const id of getLists().length ? [] : ['the-stoics', 'start-here']) {
    const c = card(collectionPath(id));
    if (c?.n) extra.push({ href: c.href, label: c.title, gloss: c.reason, rows: fanOf(c), count: booksCount(c.n) });
  }
  // One person list fills the tenth tile. With several (The Economist's 2026 list joined Ken Norton's, Dec 5), the
  // longest one does, so the grid stays ten; the rest stay in Discover's lists.
  if (people.length) {
    const [p] = people;
    extra.push({ href: SC.personPath(p.slug), label: p.name, gloss: 'Their recommendations, each with its source.', rows: p.covers, count: booksCount(p.n) });
  }
  // The Stoa Society is parked: no tile and no link, until it comes back as a newsletter.
  if (SOCIETY_LINKED) {
    const { editions } = editionRows(readEditions(), work);
    const shown = (releasedEditions(editions, day).at(-1)?.picks || []).slice(0, PREVIEW_MAX);
    extra.push({ href: '/society', label: SOCIETY_NAME, gloss: SOCIETY_WAY.gloss, rows: shown, count: `${SOCIETY_PICKS} books a week` });
  }
  // Today's book takes the Society's place, last (Juno): ten tiles again. Its fan is drawn after the
  // home rows exist, from the same list as /today (todayFans), and worker/site.js swaps in the UTC day's.
  else extra.push({ ...TODAY_WAY, rows: [] });
  // Stoa's best counts the ranked books its view lists. New and worth reading counts what its view lists from the
  // search index, which is built after this page: browse-first.mjs fills the token from that index (DZ-1).
  const ranked = ranking ? Object.values(ranking.works).filter(isRanked).length : 0;
  const counts = new Map([
    ['/discover?ranked=1', booksCount(ranked)],
    ['/discover?published=5y', DZ_RECENT],
    ...['prizes', 'modern-stoic-path', 'long-reads'].map((id) => [collectionPath(id), booksCount(card(collectionPath(id))?.n)]),
    ...(best ? [[best.href, booksCount(best.n)]] : []),
    ...getLists().map((l) => [l.href, booksCount(l.n)]),
  ]);
  return { extra, counts, botm: bm };
}

/**
 * Stoa’s book of the month as a row (SPEC-BOOK-OF-MONTH): this month's entry, resolved in the catalog, or null. Editorial
 * only, never a ranking input. A book not yet published carries the publisher's own date (`out`) and no other date
 * claim; Buy shows only from the book's own verified record (galleryBuy). An id missing from the catalog fails the build.
 */
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function botmRow(entries, { work, shelved, works = [], now = botmNow() }) {
  const e = currentBotm(entries, now);
  if (!e) return null;
  // Any catalog book with a page can be the pick: it needn't be on Stoa's shelf, which takes counted evidence (Theo).
  const w = shelved.find((x) => x.id === e.book) || works.find((x) => x.id === e.book);
  let r = work(e.book);
  if (!r && !w) return null; // test/botm.test.mjs fails when a real entry isn't in the catalog
  // A forthcoming book may have no cover yet: the typeset cover box stands in (never empty).
  if (!r) r = { id: w.id, title: w.title, by: authorLine(w), year: w.first_published?.year ?? null, why: '', coverSrc: coverUrl(w), path: catalogPath(w), saveHref: appLink('save', w.id, catalogPath(w)), trust: null };
  const date = w?.first_published?.date || '';
  const today = nyDay(now);
  const out = /^\d{4}-\d{2}-\d{2}$/.test(date) && date > today ? `Out ${MONTH_NAMES[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8, 10))}, ${date.slice(0, 4)}` : '';
  // Buy only once verified for the edition sold first (§0, Juno): a pin alone isn't enough. Then the disclosure goes
  // with Today's book's Buy, as before.
  if (!botmBuyReady(e.book)) return { ...r, ...(out ? { out, trust: null } : {}), buy: '', buyNote: '', month: e.month };
  const buy = !r.buy && w ? galleryBuy(w, undefined, undefined, { className: 'buy' }) : null;
  return { ...r, ...(out ? { out, trust: null } : {}), ...(buy ? { buy: buy.buy, buyNote: buy.buyNote } : {}), month: e.month };
}
/** The day in America/New_York, "YYYY-MM-DD" (the book of the month's clock). */
const nyDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

const PRIZE_SHORT = readShortNames();
export function readingRoomDiscover(topics, { shelved, picks, ranking, asOf, prizes = [], cards = [], count, day = new Date().toISOString().slice(0, 10), leadAt = null, asData = false, asTopics = false, wayCounts = null, botm = readBotm(), works = [] }) {
  const { rows, work, pickRows } = roomRows(topics, { shelved, picks, ranking });
  const bm = botmRow(botm, { work, shelved, works });
  // Highly ranked: argmax's order, as exported (data/rank/ranking.json). The site never computes it.
  const ranked = ranking
    ? Object.entries(ranking.works).filter(([, e]) => isRanked(e)).sort((a, b) => a[1].order - b[1].order).map(([id]) => work(id)).filter(Boolean)
    : [];
  // Today's book (SPEC-SHELL §3): a ranked book, so it always carries its proof line, by the UTC day over the top 30
  // of Stoa's best with a cover, until the engine's todaysBook lands (argmax #68). A pick only without an export.
  // Only top-tier books (Today's book comes from our highest-ranked books): a ranked book
  // outside the top tier never leads the home.
  const topTier = new Set(ranking ? Object.entries(ranking.works).filter(([, e]) => isRanked(e) && e.top).map(([id]) => id) : []);
  // The same book never shows twice on Home (SPEC-BOOK-OF-MONTH §3a): the book of the month leaves Today's book's
  // candidates for its month, and the next top-tier book takes its day.
  const top = ranked.filter((w) => topTier.has(w.id) && w.id !== bm?.id).slice(0, 30);
  // leadAt: the build renders one home per candidate and the Worker serves the UTC day's (discoverLeadCount).
  const at = (n) => (leadAt == null ? spotlightIndex(day, n) : ((leadAt % n) + n) % n);
  const lead = top.length ? top[at(top.length)] : pickRows.length ? rows.get(pickRows[at(pickRows.length)].id) : null;
  // A modern Stoic path: each stage's first book, only when every stage has one.
  const stages = collectionStages('modern-stoic-path')?.stages || [];
  // Each stage keeps its other books in order (alts), so the home can step past one an earlier section already shows.
  const steps = stages.map((st) => { const alts = st.ids.map((id) => work(id)).filter(Boolean); return { stage: st.name, row: alts[0] || null, alts }; });
  const pathCard = cards.find((c) => c.href === collectionPath('modern-stoic-path'));
  const path = pathCard && steps.length && steps.every((s) => s.row) ? { href: pathCard.href, line: pathCard.reason, steps } : null;
  // Start here: each subject's Start here pick, in the subjects' order.
  const starts = new Map(G_SUBJECTS.map((x) => [x.id, topics.filter((t) => subjectOf(t.id) === x.id).map((t) => t.books.find((k) => k.id === t.start)).find((k) => k && rows.has(k.id))]).map(([id, b]) => [id, b ? rows.get(b.id) : null]));
  const start = [...starts.values()].filter(Boolean);
  // Recently published: first publication, newest first, never date added, up to the catalog's as-of date.
  const when = (w) => {
    const f = w.first_published || {};
    return f.date || (f.year ? `${String(f.year).padStart(4, '0')}-${String(f.month || 1).padStart(2, '0')}` : '');
  };
  const recent = asOf ? shelved.filter((w) => when(w) && when(w) <= asOf).sort((a, b) => when(b).localeCompare(when(a)) || a.title.localeCompare(b.title)).map((w) => work(w.id)).filter(Boolean) : [];
  // Award winners: books that won a prize we cite, in argmax order, then newest win.
  const won = (r) => (r.recognition || picks[r.id]?.recognition || []).filter((x) => x.status === 'winner' && x.url);
  const order = (id) => (ranking && isRanked(ranking.works[id]) ? ranking.works[id].order : Infinity);
  const awards = [...new Set([...rows.keys(), ...shelved.map((w) => w.id)])]
    .map((id) => work(id))
    .filter((r) => r && won(r).length)
    .sort((a, b) => order(a.id) - order(b.id) || Math.max(...won(b).map((x) => x.year)) - Math.max(...won(a).map((x) => x.year)));
  const chips = [...prizes].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 6).map((p) => ({ name: PRIZE_SHORT.get(p.name) || p.name, full: p.name, href: prizePath(p.name), n: p.n }));
  // A tile takes Theo's short name (PL10), unless two prizes share it. The FT award under its sponsors then reads
  // "FT and McKinsey" (Juno); any other pair keeps full names, so no two tiles read alike. The full name stays in the label.
  const sponsor = (full) => full.match(/^Financial Times and (.+?) Business Book of the Year$/)?.[1];
  for (const c of chips) if (chips.filter((o) => o.name === c.name).length > 1) c.dup = true;
  for (const c of chips) if (c.dup) (c.name = sponsor(c.full) ? `FT and ${sponsor(c.full)}` : c.full), delete c.dup;
  const has = (href) => cards.some((c) => c.href === href);
  // Buy on every book we show (WS-61): a shelved lead takes its book page's buy, as a text link.
  const shelfLead = lead && !lead.buy ? shelved.find((w) => w.id === lead.id) : null;
  const leadBuy = shelfLead ? galleryBuy(shelfLead, undefined, undefined, { className: 'buy' }) : null;
  const { fans, tops, genreTops } = discoverCovers({ ranked, work, steps, starts, ranking, asOf, cards });
  const input = {
    fans,
    tops,
    genreTops,
    lead: leadBuy ? { ...lead, buy: leadBuy.buy, buyNote: leadBuy.buyNote } : lead,
    topics: G_SUBJECTS.map((x) => ({ label: x.label, href: x.href })),
    ranked,
    path,
    start,
    recent,
    awards,
    prizes: chips,
    // Home's Ways in tiles carry Discover's counts (R3-6, Juno): the same Map discoverWays builds for Discover.
    wayCounts,
    // Stoa's best's See all opens the top list once it exists: a short list, not every ranked book.
    links: { ranked: getLists().find((l) => l.href === bestListPath('top'))?.href || '/discover?ranked=1', topics: '/browse', recent: '/browse?sort=new', start: has(collectionPath('start-here')) ? collectionPath('start-here') : '', awards: has(collectionPath('prizes')) ? collectionPath('prizes') : '' },
  };
  // site/home-rows.json takes the same input, so the app's home draws exactly these books (homeRowsJson). The app's home
  // has no book of the month, so its rails keep every book.
  if (asData) return input;
  // Home v2 (STOA_HOME_V2=on, site only): the Recommended in tech list's books lead the page as its first rail,
  // the tech picks rail (HOME-DISCOVER-V2 §v2.2). The app's home-rows.json is unchanged.
  const techHref = bestListPath('tech-picks');
  if (homeV2() && G_LIST_ROWS.has(techHref)) {
    // Juno (#693): every book needs a verified recommender in a tech group (people.mjs TECH_GROUPS), and that person
    // leads its line (foundersProof). The rest stay in Stoa's best.
    const techBy = new Map();
    for (const p of G_PEOPLE_LIST.filter(isTech)) for (const b of p.books) (techBy.get(b.id) || techBy.set(b.id, new Set()).get(b.id)).add(p.name);
    const techRows = G_LIST_ROWS.get(techHref).filter((l) => techBy.has(l.id));
    // Each rail rotates its own leads (no repeat lead while another person fits), so a topic's rail does too.
    const foundersOf = (list) => {
      const led = new Set();
      return list.map((l) => { const r = work(l.id); return r ? { ...r, ...foundersProof(peopleFor(l.id), techBy.get(l.id), led, G_NO_LEAD) } : null; }).filter((r) => r?.trust?.ev);
    };
    const founders = foundersOf(techRows);
    // Topic chips (v2.2): only about 50 books have a tech recommender yet, so a topic puts its own books first in the tech
    // rail (the rest follow in the list's order) and Best in {topic} is Stoa's best cut to the topic's genres. A topic
    // whose Best in row would hold fewer than TOPIC_MIN books once the tech rail's are left out is not offered. All is
    // the page as it was.
    const gOf = (id) => G_GENRE_MAP?.get(id)?.genre || ranking?.works?.[id]?.genre?.id || null;
    const sOf = (id) => G_GENRE_MAP?.get(id)?.sub || ranking?.works?.[id]?.genre?.sub?.id || null;
    const inTopic = (t) => (id) => !t.scope || t.scope.some(([g, sub]) => gOf(id) === g && (!sub || sOf(id) === sub));
    const homeTopics = HOME_TOPICS.map((t) => {
      if (!t.scope) return { ...t, founders, ranked };
      const mine = inTopic(t);
      return { ...t, founders: foundersOf([...techRows.filter((l) => mine(l.id)), ...techRows.filter((l) => !mine(l.id))]), ranked: ranked.filter((r) => mine(r.id)) };
    }).filter((t) => {
      const shown = new Set(t.founders.slice(0, HOME_RAIL_MAX).map((r) => r.id));
      return t.ranked.filter((r) => !shown.has(r.id)).length >= TOPIC_MIN;
    });
    Object.assign(input, { v2: true, founders, homeTopics, links: { ...input.links, founders: techHref } });
    if (asTopics) return input;
  }
  // Amazon's disclosure once per page: the book of the month's row comes first and carries it, so Today's book drops its own.
  if (bm) Object.assign(input, { botm: bm, botmMonth: bm.month, ...(bm.buyNote && input.lead?.buyNote ? { lead: { ...input.lead, buyNote: '' } } : {}) });
  const main = discoverMain(input);
  const head = readingRoomHead({
    title: 'Stoa: where great minds meet',
    description: 'Good nonfiction, each pick with a reason to read it. Search by title or author, or browse by subject.',
    path: '/',
    image: GENERIC_IMAGE,
    botm: bm?.month || '',
  });
  return `${head}${readingRoomHeader({ tab: 'home' })}${main}${readingRoomFooter()}`;
}

export function build(
  md = readFileSync(join(root, 'data/BOOKS.md'), 'utf8'),
  qmd = readFileSync(join(root, 'data/QUESTIONS.md'), 'utf8'),
  overlay = readOverlay(),
  { gallery = galleryOn(), readingRoom = gallery && readingRoomOn() } = {},
) {
  // BOOKS.md (shared with the app) plus the site's own files (D-N3). Questions are checked against
  // every book, fiction too, so QUESTIONS.md stays valid for the app; pages are nonfiction only.
  G_ON = gallery;
  const base = parseBooks(md);
  appIds = new Set(base.flatMap((t) => t.books.map((b) => b.id)));
  const extra = parseSiteBooks(overlay.books);
  saveIds = new Set([...appIds, ...extra.map((b) => b.id)]);
  const questions = parseQuestions(`${qmd}\n${overlay.questions || ''}`, [...base, { books: extra }]);
  const editorial = Object.fromEntries(Object.entries(overlay.editorial || {}).map(([id, text]) => [id, parseEditorial(id, text)]));
  const topics = siteTopics(applySite(base, { subjects: parseSubjects(overlay.subjects), books: extra, editorial }, FICTION_TOPICS));
  const parts = chrome();
  const ranking = readRanking();
  G_ANALYSIS = readAnalysis(ranking);
  const files = pageStore({ 'site/books/index.html': indexPage(topics, parts), 'site/index.html': homePage(topics, {}), 'site/guide/index.html': guidePage(topics) });
  // Catalog tier: ingested works at /book/<id>. A bad line is set aside, never fatal (catalog.mjs).
  const pickIds = new Set(topics.flatMap((t) => t.books.map((b) => b.id)));
  const catalog = parseCatalog(overlay.catalog || '', pickIds);
  // Gallery pages also take covers from pick-covers.tsv for picks with no catalog cover (Theo).
  // Picks whose catalog record has no verified buy edition take the pick-covers.tsv edition (#296).
  const pickTitle = new Map(topics.flatMap((t) => t.books.map((b) => [b.id, b.title])));
  const bPicks = withPickBuys(catalog.picks, overlay.pickCovers || '', (id) => pickTitle.get(id));
  const gPicks = withPickCovers(bPicks, parsePickCovers(overlay.pickCovers || ''));
  {
    // People (people.mjs): built with the Reading Room only, before the book pages and the Best of rows so
    // they carry the same Recommended by (one build never reads the last build's names).
    G_PEOPLE_MODE = readingRoom ? peopleMode() : 'off';
    const byW = new Map(catalog.works.map((w) => [w.id, w]));
    const pickBy = new Map(topics.flatMap((t) => t.books.map((b) => [b.id, b])));
    const authors = (id) => (byW.get(id)?.authors || []).map((a) => a.name).concat(pickBy.get(id)?.author ? [pickBy.get(id).author] : []);
    G_PEOPLE_LIST = G_PEOPLE_MODE === 'off' ? [] : peopleOf(overlay.evidence, { has: (id) => byW.has(id) || pickBy.has(id), authors });
    G_RECBY = G_PEOPLE_MODE === 'on' ? byPersonIndex(G_PEOPLE_LIST) : null;
    G_NAMES = G_PEOPLE_MODE === 'on' ? namesById(G_PEOPLE_LIST) : null;
    G_GROUPS = G_PEOPLE_MODE === 'on' ? namesByGroup(G_PEOPLE_LIST) : null;
    G_NO_LEAD = new Set(G_PEOPLE_LIST.filter((p) => p.lead === 'no').map((p) => p.name));
    G_LEAD_RANK = new Map(G_PEOPLE_LIST.map((p) => [p.name, [leadTier(p), -p.books.length]]));
    PEOPLE_PAGES = new Set(G_PEOPLE_MODE === 'on' ? G_PEOPLE_LIST.filter(hasPage).map((p) => p.slug) : []);
    // The Discover menus' People link (§6), only with the switch 'on' and someone to show.
    setPeopleWay(G_PEOPLE_MODE === 'on' && G_PEOPLE_LIST.some(hasPage));
  }
  // The Discover menu's "Best of {year}" line, set before any header is drawn (DIRECTION §16: only with 5 or more books).
  const bestNow = readingRoom && ranking ? bestYears(topics, { works: catalog.works, picks: gPicks, ranking }).find((y) => y.year === Number(String(ranking.as_of).slice(0, 4))) : null;
  setBestLink(bestNow ? { href: bestPath(bestNow.year), label: `Best of ${bestNow.year}`, year: bestNow.year, n: bestNow.rows.length } : null);
  setHomeFeature(readingRoom ? readHomeFeature() : null, getBest(), bestNow?.rows || []); // Best of the year up front (data/home-feature.json), its own page's rows
  // The Best of lists: Ways in's short ranked lists, set before any header is drawn.
  G_GENRE_MAP ??= readGenreMap();
  const lists = readingRoom && ranking ? bestLists(evidencedRows(topics, { works: catalog.works, picks: gPicks, ranking }).filter((r) => !r.yearEndOnly), { genreOf: (id) => G_GENRE_MAP.get(id)?.genre || ranking.works[id]?.genre?.id || null, subOf: (id) => G_GENRE_MAP.get(id)?.sub || ranking.works[id]?.genre?.sub?.id || null, peopleTrust: G_GROUPS ? (names) => trustLine({ people: byLeadTier(names) }) : null }) : [];
  for (const l of lists) if (l.group === 'people') console.log(`Role list ${l.slug}: ${l.n} books`);
  setLists(lists);
  G_LIST_ROWS = new Map(lists.map((l) => [bestListPath(l.slug), l.rows]));
  // Author and Recommender pages come first, so every Gallery byline and proof line can link to them.
  G_PEOPLE = null;
  G_MORE = () => '';
  G_DESC = overlay.descriptions || new Map();
  setAppleReady(appleBadgeReady());
  {
    const sim = gallery ? readSimilar() : null;
    G_SIMILAR = sim ? { sim, work: roomRows(topics, { shelved: catalog.works.filter((w) => w.shelf !== false), picks: gPicks, ranking }).work } : null;
  }
  {
    const ml = gallery ? readMoreLike() : null;
    const people = new Map(G_PEOPLE_LIST.map((p) => [p.slug, p.name]));
    G_MORELIKE = ml
      ? { ml, work: roomRows(topics, { shelved: catalog.works.filter((w) => w.shelf !== false), picks: gPicks, ranking }).work, names: (slug) => people.get(slug) || '', surnames: readSurnames(), labels: genreLabels(readGenres()), fits: (l) => fitsTile(l) }
      : null;
    // A card links to "More like this" only where the book page's block renders (Juno, Nov 29).
    const has = new Map();
    setMoreLike(
      G_MORELIKE
        ? (id) => {
            if (!has.has(id)) has.set(id, moreLikeRows(id, G_MORELIKE.ml, G_MORELIKE.work, { by: G_MORELIKE.work(id)?.by || '', names: G_MORELIKE.names, surnames: G_MORELIKE.surnames, labels: G_MORELIKE.labels, fits: G_MORELIKE.fits }).length > 0);
            return has.get(id);
          }
        : null,
    );
    // Read next (Nov 29): each shelved book's More like this rows with a real why line, in engine order, filed in
    // site/read-next/<k>.json for the status sheet (scripts/read-next.mjs; Rhea's rules). Only books whose block renders.
    if (G_MORELIKE) {
      const ids = catalog.works.filter((w) => w.shelf !== false && !w.hidden).map((w) => w.id);
      const shards = readNextShards(ids, {
        rowsOf: (id) => moreLikeRows(id, G_MORELIKE.ml, G_MORELIKE.work, { by: G_MORELIKE.work(id)?.by || '', names: G_MORELIKE.names, surnames: G_MORELIKE.surnames, labels: G_MORELIKE.labels, fits: G_MORELIKE.fits, show: 8 }),
        gradeOf,
      });
      for (const [k, f] of shards) files[`site/read-next/${k}.json`] = `${JSON.stringify(f)}\n`;
    }
  }
  {
    const like = readingRoom ? readLike(join(root, 'data', 'like.json')) : null;
    G_LIKE = like ? { like, rowOf: listRowOf(topics, { works: catalog.works, picks: gPicks, ranking }) } : null;
  }
  if (gallery) absorb(files, galleryPeople(topics, { picks: gPicks, works: catalog.works, ev: overlay.evidence, ranking }));
  // A pick's buy link uses its catalog record's chosen edition, when it has one (Ledger).
  for (const t of topics)
    for (const b of t.books)
      files[`site${bookPath(t, b)}/index.html`] = gallery
        ? galleryBookPage(topics, t, b, questions[b.id], ranking, gPicks, overlay.evidence)
        : bookPage(topics, t, { ...b, buy: bPicks[b.id]?.buy }, compact(parts), questions[b.id], ranking);
  files['site/kept/index.html'] = keptPage({ ...parts, head }); // PLAN row 9 (Wren)
  files['site/kept/shared/index.html'] = keptSharedPage({ ...parts, head }); // K4 (Juno's spec)
  const byAuthor = new Map();
  for (const w of catalog.works) for (const a of w.authors) byAuthor.set(a.name, [...(byAuthor.get(a.name) || []), w]);
  for (const w of catalog.works)
    files[`site/book/${w.id}/index.html`] = gallery
      ? galleryCatalogPage(topics, w, byAuthor, overlay.evidence, overlay.why?.get(w.id), ranking)
      : catalogPage(topics, w, compact(parts), byAuthor, overlay.evidence, overlay.why?.get(w.id), ranking);
  // Subject pages (row 6): each subject's own page, plus its "All books" listing pages once it has
  // catalog works. A work is listed under its home subject and any `also` subjects.
  const bySubject = new Map();
  // `shelf: false` (a search-only verdict): the work keeps its page and its search row, but no
  // subject listing, New in or Recent page lists it (Theo's gate, web sprint).
  const shelved = catalog.works.filter((w) => w.shelf !== false);
  // /discover is drawn once the collections are built: its Ways in cards fan their books (SPEC-HOME §8).
  let discoverPage = null;
  for (const w of shelved) for (const s of new Set([w.subjects.home, ...(w.subjects.also || [])])) bySubject.set(s, [...(bySubject.get(s) || []), w]);
  const asOf = overlay.asOf || null;
  // "New in <subject>" (spec §C.5) sits under Start here, on the same within() rule as /books/new.
  const newOpts = { labelOf: (id) => subjectLabel(topics, id), recognitionLine, canSave: inApp, timeRow, bookPath };
  for (const t of topics) {
    const { files: more, first } = subjectListing(topics, t.id, bySubject.get(t.id) || [], asOf, parts);
    files[`site/books/${t.id}/index.html`] = topicPage(topics, t, parts, first, newIn(t, shelved, asOf, newOpts));
    absorb(files, more);
  }
  // Subjects the catalog adds (religion, arts, society, travel) get a page once they hold works.
  for (const [s, works] of bySubject) {
    if (topics.some((t) => t.id === s)) continue;
    const { files: more, first } = subjectListing(topics, s, works, asOf, parts);
    // No Picks here, so the page leads with New in (spec §C.5: a subject without a path skips Start here).
    const fresh = newIn({ id: s, label: subjectLabel(topics, s), books: [] }, shelved, asOf, newOpts);
    const st = CATALOG_START[s];
    const startWork = st && works.find((w) => w.id === st.id);
    // A fixture or a smaller catalog may not hold the work: then the subject has no Start here.
    files[`site/books/${s}/index.html`] = listingPage(s, subjectLabel(topics, s), first, `/books/${s}`, parts, true, fresh, { gloss: CATALOG_GLOSS[s], start: startWork ? { work: startWork, ...st } : null });
    absorb(files, more);
  }
  let gRows = [];
  let gCounts = {};
  // The search sheet's Try lines and Browse counts, filled into every page's sheet at the end (fillSheet).
  let sheetLines = [];
  let sheetCounts = {};
  let sheetLists = {};
  let listPages = null;
  if (gallery) {
    const g = gallerySubjectPages(topics, shelved, gPicks, ranking);
    absorb(files, g.files);
    gRows = g.rows;
    gCounts = g.counts;
    // Genres v2 (SPEC-GENRES-SWITCH §3): every genre's page and every sub-genre's. A genre at an old subject's address
    // takes that page over in place (same address, its filter and page paths with it); the two old subjects with no
    // heir at their address (nature, design) keep their pages until their 301s land.
    const genreSlugs = new Set(GENRES.map((x) => x.slug));
    for (const f of Object.keys(files)) if (f.startsWith('site/subject/') && genreSlugs.has(f.split('/')[2])) delete files[f];
    const gg = galleryGenrePages(g.rows, { more: genreMoreRows(ranking, catalog.works), ranking, kept: new Set() });
    absorb(files, gg.files);
    // Related topics in search results (SPEC-SEARCH-BAR §13): Rhea's neighbour table, and every sub-genre page with
    // what its own sub-genre line counts. Only pages that exist are named, so no link is a dead end.
    files['site/related-topics.json'] = relatedTopicsJson(JSON.parse(readFileSync(new URL('../data/related-topics.json', import.meta.url), 'utf8')), gg.pages);
    // List pages (SPEC-LIST-PAGES): a person's list at /list/<person> and If you liked at /like/<book>, from the same
    // rows.json the app reads. Built with the Reading Room only; Discover links them (discoverPage below).
    if (readingRoom) {
      listPages = buildListPages(topics, { works: catalog.works, shelved, picks: gPicks, ranking, genrePages: gg.pages });
      setPathsWay(listPages?.paths?.length || 0);
      absorb(files, listPages.files);
      // Each reading path's genre page links to it, under its header (Juno, Nov 29).
      for (const p of listPages.paths || []) {
        const f = p.topic && `site/subject/${p.topic}/index.html`;
        if (f && files[f]) files[f] = withPathLink(files[f], p);
      }
    }
    // An old subject's address now shows its genre: lists that count it count what that page lists (Stoa's picks).
    const genreN = new Map(gg.pages.filter((p) => !p.parent).map((p) => [p.slug, p.rows.filter((r) => !r.more).length]));
    // Browse's counts are what each genre page's own sub-genre line calls All: its picks and its More in (gallery-genre.mjs).
    sheetCounts = Object.fromEntries(gg.pages.filter((p) => !p.parent).map((p) => [p.slug, p.rows.length]));
    for (const x of G_SUBJECTS) if (genreN.has(x.slug)) gCounts = { ...gCounts, [x.id]: genreN.get(x.slug) };
    // /browse (DESIGN-C §2): search over every book, the same count as /search; subjects with their shelf counts.
    const count = new Set([...pickIds, ...catalog.works.map((w) => w.id)]).size;
    const browseHead = {
      title: 'Search and browse nonfiction books',
      description: 'Search nonfiction books by title, author or subject, or browse by subject.',
      path: '/browse',
      image: GENERIC_IMAGE,
      // Every module search.js imports, and the ask box's prompts (loaded on the first screen), fetched at once rather
      // than a layer per round trip (Search speed, SEARCH-DIAGNOSIS.md fix 1).
      extra: `\n    <meta name="robots" content="noindex" />\n    <script src="/browse-q.js"></script>\n    <script type="module" src="/search.js"></script>${modulePreloads(['/search.js', '/rec-web/prompts.js']).replace('\n    <link rel="modulepreload" href="/search.js" />', '')}`,
    };
    const browseSubjects = G_SUBJECTS.map((x) => ({ ...x, n: gCounts[x.id] || 0 }));
    // Reading Room (SPEC-RR-SEARCH.md): the search page in the home page's look.
    if (readingRoom) files['site/browse/index.html'] = `${readingRoomHead(browseHead)}${readingRoomHeader({ current: 'browse', tab: 'browse' })}${roomBrowseMain({ count, subjects: browseSubjects, map: SUBJECT_OF })}${readingRoomFooter()}`;
    // Discover (DIRECTION §3, first slice): the same search and filters with quick starts and subjects first. /browse stays
    // until the flip (WS-57: nothing goes before its replacement is live).
    if (readingRoom) {
      // Discover's signed-in rows (For you, "Your club is reading") load by dynamic import from site.js, so the browser only
      // found them once site.js's whole graph had run, then waited one more round trip before their API calls could start
      // (Discover first-visit watch, Dec 23). Preloading them, minus what search.js and site.js already pull in, takes that trip off.
      const known = new Set(moduleGraph(['/search.js', '/rec-web/prompts.js', '/site.js']));
      const signedInRows = moduleGraph(['/my-clubs.js', '/discover-for-you.js'])
        .filter((p) => !known.has(p))
        .map((p) => `\n    <link rel="modulepreload" href="${p}" />`)
        .join('');
      const discoverHead = { ...browseHead, extra: browseHead.extra + signedInRows, title: 'Discover nonfiction books', description: 'Find the best nonfiction books by subject, recency or prize, or search by title and author.', path: '/discover', botm: currentBotm(readBotm(), botmNow())?.month || '' };
      discoverPage = (cards, asks = []) => `${readingRoomHead(discoverHead)}${readingRoomHeader({ current: 'list' })}${roomBrowseMain({ count, subjects: browseSubjects, map: SUBJECT_OF, discover: true, asks, home: { ...((c) => ({ ...c, feature: featureHtml(c.fans, homeParts()).replace('class="w sec dh-best dh-feat"', 'class="dz-s dh-sec dh-best dh-feat"') }))(discoverCoversFor(topics, { shelved, picks: gPicks, ranking, asOf, cards })), parts: homeParts(), forYouBest: readingRoomDiscover(topics, { shelved, picks: gPicks, ranking, asOf, asData: true }).ranked.slice(0, 10), lists: listPages?.discover || null, ways: discoverWays(topics, { shelved, works: catalog.works, picks: gPicks, ranking, asOf, cards, people: listPages?.discover?.people || [], best: bestNow && bestNow.rows.length >= 5 ? { href: bestPath(bestNow.year), n: bestNow.rows.length } : null }) }, best: bestNow && bestNow.rows.length >= 5 ? { href: bestPath(bestNow.year), label: bestTitle(bestNow.year, bestNow.rows.length, ranking.as_of) } : null })}${readingRoomFooter()}`;
    }
    else files['site/browse/index.html'] = `${galleryHead(browseHead)}${galleryHeader(G_SUBJECTS, '')}${browseMain({ count, subjects: browseSubjects, map: SUBJECT_OF })}${galleryFooter(G_SUBJECTS)}`;
    // My Shelf (SPEC-LIBRARY L4; renamed from My books, SPEC-MY-SHELF-AND-CLUBS §1): the shared library module, on this site, for a member signed in here.
    if (readingRoom && signinOn()) {
      // Build report (Juno, #381): long catalog surnames with no hyphen and no syllable break on file. A spine sets them
      // with hyphens:auto as the last resort; Theo adds a break for each.
      const loose = [...new Set((catalog?.works || []).map((w) => spineSurname((w.authors || []).map((a) => a.name))).filter((n) => n.length >= LONG_SURNAME && !/-/.test(n) && !SURNAME_BREAKS.has(n)))].sort();
      if (loose.length) console.log(`shelf: ${loose.length} long surname(s) with no break on file: ${loose.join(', ')}`);
      const myHead = {
        title: 'My Shelf',
        description: 'Your reading: what you are reading now, what is next, and what you have read.',
        path: '/me/shelf',
        image: GENERIC_IMAGE,
        extra: '\n    <meta name="robots" content="noindex" />\n    <link rel="stylesheet" href="/onboarding/onboarding.css" />\n    <link rel="stylesheet" href="/library/library.css" />\n    <link rel="stylesheet" href="/library/shelf/shelf.css" />',
      };
      files['site/me/shelf/index.html'] = `${readingRoomHead(myHead)}${readingRoomHeader({ current: 'mybooks' })}${myBooksMain([...readShortTitles()].filter(([, v]) => v.checked).map(([t]) => t).sort(), readingRoomDiscover(topics, { shelved, picks: gPicks, ranking, asOf, asData: true }).ranked)}${readingRoomFooter()}`;
      // Your taste (SPEC-MYBOOKS-M §M3): rating, subjects and the dials on one page, for a member signed in here.
      const tasteHead = {
        title: 'Your taste',
        description: 'Rate what you have read, choose subjects and tune how Stoa ranks books for you.',
        path: '/taste',
        image: GENERIC_IMAGE,
        extra: '\n    <meta name="robots" content="noindex" />\n    <link rel="stylesheet" href="/onboarding/onboarding.css" />\n    <link rel="stylesheet" href="/taste/taste.css" />',
      };
      files['site/taste/index.html'] = `${readingRoomHead(tasteHead)}${readingRoomHeader({ current: 'taste' })}${tasteMain()}${readingRoomFooter()}`;
    }
  }
  // /books/new, its subject and year pages (PLAN row 4). Dated by the data (asOf), never the build day.
  const fresh = newPages(topics, { asOf: overlay.asOf, catalog: shelved, labelOf: (id) => subjectLabel(topics, id), recognitionLine, canSave: inApp, timeRow, bookPath, head, note: howWePick(true), ...onNew(parts) });
  Object.assign(files, fresh);
  files['site/books/index.html'] = indexPage(topics, parts, { hasNew: !!fresh['site/books/new/index.html'], bySubject });
  // Home shows shelved books only: a search-only work never reaches Recent, the prize slot or the count (Sage, #161).
  const visibleIds = new Set([...pickIds, ...shelved.map((w) => w.id)]);
  files['site/index.html'] = homePage(topics, { catalog: shelved, asOf, labelOf: (id) => subjectLabel(topics, id), canSave: inApp, visibleIds, total: visibleIds.size, ranking });
  if (gallery) {
    const coll = galleryCollections(topics, { picks: gPicks, ranking, subjectRows: gRows, works: catalog.works });
    absorb(files, coll.files);
    // The lists search's Go to can name, with how many books each holds (SHEET_LISTS).
    sheetLists = Object.fromEntries(coll.cards.map((c) => [c.id, c.n]));
    if (discoverPage) {
      // The ask box's bank and stored answers, from the books that have a page in this build; the page carries the
      // new-reader set so the box is drawn once at its final height (Juno, Nov 12).
      const prompts = promptsData({ books: liveBooks({ ranking, hasPage: (id) => files[`site/book/${id}/index.html`] != null }) }).data;
      files['site/prompts.json'] = `${JSON.stringify(prompts)}\n`;
      const asks = defaultPrompts(prompts);
      files['site/discover/index.html'] = discoverPage(coll.cards, asks);
      // Try in the search sheet: the same new-reader set after the ask box's own hint line (SPEC-SEARCH-BAR §3).
      sheetLines = asks.slice(1, 4).map((l) => ({ id: l.id, text: curl(l.text) }));
      // The same covers for the app's Discover (App builder on #369): it draws them from this file, never from a second
      // copy of the ranking.
      files['site/discover/covers.json'] = coversJson(discoverCoversFor(topics, { shelved, picks: gPicks, ranking, asOf, cards: coll.cards }));
    }
    // About (DESIGN-C §4.7). Clubs left .com in WS-23: /clubs 301s to the app (catalog-redirects.mjs). /start stays:
    // it is the account sign-up page the app's "Create a free account" and Save links open (?save=, ?read=, ?kept=).
    // Privacy and Terms keep today's words in the Gallery look.
    const nBooks = new Set([...pickIds, ...catalog.works.map((w) => w.id)]).size;
    // Public Sans 600 is preloaded only where a page sets it (Forge on #497). About, ranking and the legal pages set only 400
    // and 700 (a legal page's <strong> is 700, Vera on #497), so none of them preloads it.
    const gPage = (title, description, path, main, semibold = false) =>
      `${galleryHead({ title, description, path, image: GENERIC_IMAGE, semibold })}${galleryHeader(G_SUBJECTS, 'about')}${main}${galleryFooter(G_SUBJECTS)}`;
    files['site/about/index.html'] = gPage('About Stoa', 'What Stoa is, what makes a book a pick, and where covers and data come from.', '/about', aboutMain());
    if (gradesOn()) files['site/how-stoa-grades/index.html'] = gPage('How Stoa grades books', 'What Stoa’s five grades mean, where they come from, and what never changes them.', '/how-stoa-grades', gradesMain());
    // Compare books (Nov 29): one static page; site/compare.js fills it from the two books' own pages.
    files['site/compare/index.html'] = `${galleryHead({ title: COMPARE_TITLE, description: COMPARE_DESCRIPTION, path: COMPARE_PATH, image: GENERIC_IMAGE, extra: COMPARE_EXTRA })}${galleryHeader(G_SUBJECTS, '')}${compareMain()}${galleryFooter(G_SUBJECTS)}`;
    files['site/about/ranking/index.html'] = gPage('How we rank', 'What counts as evidence for a book on Stoa, what never counts, and what a ranking means.', '/about/ranking', rankingMain());
    // 404: no canonical or og:url (it answers for every unknown address), and never indexed.
    const notFoundHead = { title: 'Page not found, StoaReads', description: 'This page has moved or doesn’t exist.', path: '/404', image: GENERIC_IMAGE };
    files['site/404.html'] = (readingRoom
      ? `${readingRoomHead(notFoundHead)}${readingRoomHeader({ current: 'nf' })}${notFoundRoomMain({ genreTops: discoverCoversFor(topics, { shelved, picks: gPicks, ranking, asOf, cards: coll.cards }).genreTops, parts: homeParts(), icon: I_SEARCH })}${readingRoomFooter()}`
      : `${galleryHead({ title: 'Page not found, StoaReads', description: 'This page has moved or doesn’t exist.', path: '/404', image: GENERIC_IMAGE })}${galleryHeader(G_SUBJECTS, '')}${notFoundMain({ count: nBooks, subjects: G_SUBJECTS.filter((x) => !RETIRED[x.slug]).map((x) => ({ ...x, n: gCounts[x.id] || 0 })) })}${galleryFooter(G_SUBJECTS)}`)
      .replace(/\n    <meta property="og:url"[^\n]*/, '')
      .replace(/\n    <link rel="canonical"[^\n]*/, '\n    <meta name="robots" content="noindex" />');
    for (const [path, title] of [['/privacy', 'Privacy Policy'], ['/terms', 'Terms of Service'], ['/sms', 'Text messages']])
      files[`site${path}/index.html`] = gPage(title, `StoaReads ${title.toLowerCase()}.`, path, legalMain(legalSource(path)));
    files['site/index.html'] = galleryHome(topics, { shelved, picks: gPicks, ranking, asOf, count: new Set([...pickIds, ...catalog.works.map((w) => w.id)]).size, counts: gallerySubjectCounts(files), collections: coll.cards });
    // Reading Room (Juno's spec): Discover replaces the Gallery Home at / only with the flag on. Off is today's Home.
    if (readingRoom) {
      // This week's edition turns over each Monday without a deploy, as Today's book does (Atlas, WS-45/52): one page
      // per edition under /_society/ (weeks.txt lists their weeks) and worker/site.js serves the week's at /society.
      // The build never reads the clock: site/society/index.html is the first edition, the fallback.
      const society = readingRoomSociety(topics, { shelved, picks: gPicks, ranking, day: '0000-00-00', weeks: true });
      files['site/society/index.html'] = society.page;
      // Stoa’s book of the month's archive (§3d), once there is a month to list.
      const bmPast = pastBotm(readBotm());
      if (bmPast.length) {
        const { work } = roomRows(topics, { shelved, picks: gPicks, ranking });
        const items = bmPast.map((e) => {
          const w = catalog.works.find((x) => x.id === e.book);
          const row = work(e.book) || (w ? { id: w.id, title: w.title, by: authorLine(w), year: w.first_published?.year ?? null, coverSrc: coverUrl(w), path: catalogPath(w), saveHref: appLink('save', w.id, catalogPath(w)) } : null);
          return row ? { row, label: monthLabel(e.month) } : null;
        }).filter(Boolean);
        if (items.length) files['site/book-of-the-month/index.html'] = `${readingRoomHead({ title: BOTM_LABEL, description: `${BOTM_LABEL}: one book each month.`, path: BOTM_PATH, image: GENERIC_IMAGE })}${readingRoomHeader()}${botmArchiveMain(items)}${readingRoomFooter()}`;
      }
      for (const [week, page] of society.pages) files[`site/_society/${week}.txt`] = page;
      for (const [week, page] of society.members) files[`site/_society/m-${week}.txt`] = page;
      files['site/_society/weeks.txt'] = society.pages.map(([week]) => `${week}\n`).join('');
      // A log line only, so the output never depends on the clock: say when the export is running out of weeks.
      const left = weeksAfter(society.pages.map(([week]) => ({ week })), new Date().toISOString().slice(0, 10));
      if (left < SOCIETY_WEEKS_AHEAD) console.warn(`Stoa Society: only ${left} week(s) of editions left; /society stays on the last edition after that. Re-run the export (Rhea).`);
      // Not served: the full edition is for members, so the app vendors this file and shows it only signed in.
      files['data/society/feed.json'] = society.feed;
      // Best of the year (DIRECTION §16): public and rebuilt with the weekly run.
      const years = bestYears(topics, { works: catalog.works, picks: gPicks, ranking });
      const others = years.map((y) => ({ year: y.year, n: y.rows.length }));
      for (const y of years) {
        const title = bestTitle(y.year, y.rows.length, ranking.as_of);
        const head = readingRoomHead({ title: `${title}: nonfiction, ranked`, description: `The best nonfiction first published in ${y.year}, ranked on evidence we can cite. ${y.rows.length} books.`, path: bestPath(y.year), image: GENERIC_IMAGE });
        const json = { v: 1, kind: 'best', year: y.year, title, as_of: ranking.as_of, rows: y.rows.map((r) => bestJsonRow(r)), others };
        files[`site${bestPath(y.year)}/rows.json`] = rowsJson(json);
        files[`site${bestPath(y.year)}/index.html`] = `${head}${readingRoomHeader({ current: 'list' })}${SC.bestMain(json, COM_PARTS)}${readingRoomFooter()}`;
      }
      // The Best of lists (best-lists.mjs): one page each, drawn as the year pages are, linking each other and the years.
      const listLinks = lists.map((l) => ({ slug: l.slug, label: l.label }));
      for (const l of lists) {
        const head = readingRoomHead({ title: `${l.title}: nonfiction, ranked`, description: `${l.lede} ${l.n} books.`, path: bestListPath(l.slug), image: GENERIC_IMAGE });
        const json = { v: 1, kind: 'best', slug: l.slug, title: l.title, lede: l.lede, how: l.how, as_of: ranking.as_of, rows: l.rows.map((r) => bestJsonRow(r)), others, lists: listLinks };
        files[`site${bestListPath(l.slug)}/rows.json`] = rowsJson(json);
        files[`site${bestListPath(l.slug)}/index.html`] = `${head}${readingRoomHeader({ current: 'list' })}${SC.bestMain(json, COM_PARTS)}${readingRoomFooter()}`;
      }
      // Every list on one page (Juno, Nov 23), once a topic list ships: Ways in's lists, By topic, and the years.
      if (lists.some((l) => l.group === 'topic')) {
        const groups = [
          { title: 'Ways in', items: lists.filter((l) => l.group === 'main').map((l) => ({ href: bestListPath(l.slug), label: l.label, gloss: l.gloss, n: l.n })) },
          { title: 'By people', items: lists.filter((l) => l.group === 'people').map((l) => ({ href: bestListPath(l.slug), label: l.label, gloss: l.gloss, n: l.n })) },
          { title: 'By topic', items: lists.filter((l) => l.group === 'topic').map((l) => ({ href: bestListPath(l.slug), label: l.label, gloss: l.gloss, n: l.n })) },
          { title: 'Reading paths', items: (listPages?.paths || []).map((p) => ({ href: pathPath(p.slug), label: p.title, gloss: p.dek || '', n: p.steps.length })) },
          { title: 'By year', items: years.filter((y) => y.rows.length >= SC.OTHER_YEAR_MIN).sort((a, b) => b.year - a.year).map((y) => ({ href: bestPath(y.year), label: `Best of ${y.year}`, short: String(y.year), n: y.rows.length })) },
        ].filter((g) => g.items.length);
        const head = readingRoomHead({ title: 'All Best of lists: nonfiction, ranked', description: 'All of Stoa’s Best of lists in one place: the lists, the topics and the years, each ranked on evidence we can cite.', path: BEST_INDEX_PATH, image: GENERIC_IMAGE });
        files['site/best/index.html'] = `${head}${readingRoomHeader({ current: 'list' })}${SC.bestIndexMain(groups)}${readingRoomFooter()}`;
      }
    }
    if (readingRoom) {
      // Today's book turns over at 00:00 UTC without a deploy (Atlas, WS-45/52): the build renders every candidate's
      // home under /_home/ and worker/site.js serves the UTC day's one at /. The build never reads the clock, so
      // a rebuild on either side of midnight is identical; site/index.html is candidate 0, the fallback.
      const args = { shelved, works: catalog.works, picks: gPicks, ranking, asOf, prizes: coll.prizes, cards: coll.cards, count: new Set([...pickIds, ...catalog.works.map((w) => w.id)]).size, wayCounts: discoverWays(topics, { shelved, picks: gPicks, ranking, asOf, cards: coll.cards, best: bestNow && bestNow.rows.length >= 5 ? { href: bestPath(bestNow.year), n: bestNow.rows.length } : null }).counts };
      const n = discoverLeadCount(topics, args);
      files['site/index.html'] = readingRoomDiscover(topics, { ...args, leadAt: 0 });
      for (let i = 0; i < n; i++) files[`site/_home/${String(i).padStart(2, '0')}.txt`] = i ? readingRoomDiscover(topics, { ...args, leadAt: i }) : files['site/index.html'];
      files['site/_home/n.txt'] = `${n}\n`;
      // Home's topic chips (v2.2): every topic's two rails, one file each, for the in-place swap (site/home-topics.js).
      const tv = readingRoomDiscover(topics, { ...args, leadAt: 0, asTopics: true });
      if (tv?.homeTopics?.length > 1) Object.assign(files, homeTopicFiles(tv));
      // The app's home (App builder, audit P0-3): every candidate's rows, picked the same way as /_home/NN.txt.
      files['site/home-rows.json'] = homeRowsJson(Array.from({ length: n }, (_, i) => readingRoomDiscover(topics, { ...args, leadAt: i, asData: true })), { asOf: ranking?.as_of || asOf || null });
      // The header's "Today's book" (in the Society's place): /today goes to the UTC day's book, line i
      // here for candidate i, picked by the same day number as / (worker/site.js todaysBook).
      const hr = JSON.parse(files['site/home-rows.json']);
      files['site/_home/today.txt'] = `${hr.homes.map((h) => hr.rows[h.lead]?.path || '/').join('\n')}\n`;
      // The signed-out landing page: one per candidate, the same day's book as Home.
      Object.assign(files, landingFiles({ homeRows: hr, botm: currentBotm(readBotm()), count: args.count, image: GENERIC_IMAGE }));
      // Discover's Today's book tile, from the same list: day 0's fan in the page between <!--tf--> marks, every day's
      // in _home/dfan.json, line i for candidate i; worker/site.js swaps in the UTC day's (Juno: never disagreeing).
      const fans = todayFans(hr, homeParts());
      const dz = files['site/discover/index.html'];
      if (dz && fans.length === hr.homes.length && dz.includes(TODAY_FAN_EMPTY)) {
        files['site/discover/index.html'] = dz.replace(TODAY_FAN_EMPTY, TODAY_FAN_EMPTY.replace('></span>', `><!--tf-->${fans[0]}<!--/tf--></span>`));
        files['site/_home/dfan.json'] = `${JSON.stringify(fans)}\n`;
      }
    }
  }
  files['site/search/index.html'] = searchPage(topics, { ...noSearch(parts), head, tone, bookNotes, inApp, catalog: catalog.works, labelOf: (id) => subjectLabel(topics, id) }); // N-013 (Mason)
  // The same list as data, for the app and anyone else (no personal data in it).
  files['site/books.json'] =
    JSON.stringify(
      {
        source: 'https://github.com/stoa-reads/stoa/blob/main/data/BOOKS.md',
        topics: topics.map((t) => ({ ...t, books: t.books.map((b) => ({ ...b, ...bookNotes(b.notes), path: bookPath(t, b), questions: questions[b.id] })) })),
      },
      null,
      2,
    ) + '\n';
  // The Gallery site has no old shelf, Guide or Search pages: their addresses 301 (site/_redirects, written by
  // scripts/catalog-redirects.mjs for the same switch), and the main script removes the old files.
  if (gallery) for (const name of Object.keys(files)) if (/^site\/(books|guide|search)\//.test(name)) delete files[name];
  // /search?q= keeps working: a static redirect can't be trusted to carry the query string, so a tiny page
  // sends the reader on to /browse with it (IA.md §4). Not indexed; canonical is /browse.
  if (gallery) files['site/search/index.html'] = SEARCH_HOP;
  // Open Library asks for a courtesy link wherever its covers show, and we name Google Books wherever its
  // jackets show (scripts/covers.mjs). Listing pages (shelves, filters, pages, New) show catalog covers
  // too, so every page that shows one gets the line, naming exactly the sources it shows.
  // The Worker's homes (site/_home/NN.txt) are whole pages: every pass below treats them as any .html.
  const page = (name) => name.endsWith('.html') || /^site\/_home\/\d+\.txt$/.test(name) || /^site\/_society\/(m-)?\d{4}-\d\d-\d\d\.txt$/.test(name);
  // Every pass below runs on one page at a time, in the order the passes were written (cover credit, the
  // Reading Room shell, the preload, curled quotes, the kept pages' old shell, the search sheet), so only one
  // page is ever inflated from the store (scripts/page-store.mjs). Files added after these passes (the legal
  // pages, sign-in, join, the hand-written pages) take only the search sheet, as before.
  const sheet = (html) => fillSheet(html, { lines: sheetLines, counts: sheetCounts, lists: sheetLists, icon: I_SEARCH });
  const KEPT = new Set(['site/kept/index.html', 'site/kept/shared/index.html']);
  for (const name of Object.keys(files)) {
    if (!page(name)) continue;
    let html = files[name];
    // Open Library asks for a courtesy link wherever its covers show, and we name Google Books wherever its
    // jackets show (scripts/covers.mjs).
    const shown = [html.includes(`${COVER_HOST}/b/id/`) && `${COVER_HOST}/`, html.includes(`${GB_HOST}/books/content?id=`) && `${GB_HOST}/`];
    const line = creditFor(shown);
    if (line)
      html = /<p class="cover-credit">/.test(html)
        ? html.replace(/<p class="cover-credit">[\s\S]*?<\/p>/g, line)
        : html.replace('    </main>', `      <div class="wrap">${line}</div>\n    </main>`);
    // Gallery: the one high-priority cover (the LCP on a phone) is also preloaded from <head> (Juno, #201).
    // One header and footer on every template (WS-52a): Gallery pages take the Reading Room shell.
    if (readingRoom && html.includes('href="/css/gallery.css"')) html = roomShell(html, name);
    if (gallery) html = preloadPriority(html);
    // Curled apostrophes and quotes in what a reader sees (UX pass #2, Juno): America's reads America’s.
    html = curlHtml(html);
    if (readingRoom && KEPT.has(name)) html = oldShell(html);
    // Every page's search sheet: Try's lines and Browse's counts (SPEC-SEARCH-BAR §3).
    files[name] = sheet(html);
  }
  const late = (name, body) => {
    files[name] = page(name) ? sheet(body) : body;
  };
  // Privacy and Terms are written by hand in pages/ (never edited in site/): the old site serves them as
  // they are (byte for byte, after the curl pass), the Gallery wraps the same words in its look. So either build can follow the other.
  if (!gallery) for (const path of ['/privacy', '/terms', '/sms']) late(`site${path}/index.html`, legalSource(path));
  // The old site's 404 is written by hand in pages/404.html too, and served as it is.
  if (!gallery) late('site/404.html', readFileSync(join(root, 'pages/404.html'), 'utf8'));
  // The light sign-in page and its two files, the same in either build (SPEC-LIGHT-SIGN-IN; scripts/sign-in.mjs).
  for (const [name, body] of Object.entries(signInFiles())) late(name, body);
  for (const [name, body] of Object.entries(joinFiles())) late(name, body); // the light club invite page (SPEC-LIGHT-JOIN)
  for (const [name, body] of Object.entries(inviteFiles())) late(name, body); // a member's Stoa invite (invite-only Stoa)
  // Hand-written pages: as written on the first site, in the Reading Room shell otherwise (WS-52a).
  // /open-source left the Reading Room (Atlas, N1-6): the repos are private, so it 301s to /about (catalog-redirects.mjs).
  for (const p of readingRoom ? ['start', 'changelog'] : ['start', 'changelog', 'open-source']) {
    const html = readFileSync(join(root, `pages/${p}.html`), 'utf8');
    // Create free account is a way in with one job: no bottom bar on it, as on /login (site-header.mjs tabBar).
    const shelled = readingRoom ? oldShell(html) : html;
    late(`site/${p}/index.html`, p === 'start' ? shelled.replace(/    <nav class="nb"[\s\S]*?<\/nav>\n/, '') : shelled);
  }
  // Freshness stamp (AC J17 c2): one small file the deploy can be checked against.
  files['site/catalog-freshness.json'] = `${JSON.stringify(freshness([...catalog.works, ...Object.values(catalog.picks)], overlay.lastRun || null), null, 1)}\n`;
  return { topics, files, catalog, asOf: overlay.asOf || null };
}

const SEARCH_HOP = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>Search, StoaReads</title>
    <link rel="canonical" href="https://stoareads.com/browse" />
    <script src="/search-hop.js"></script>
    <noscript><meta http-equiv="refresh" content="0; url=/browse" /></noscript>
  </head>
  <body>
    <p>Search has moved to <a href="/browse">Browse</a>.</p>
  </body>
</html>
`;

/** The hand-written Privacy or Terms page (pages/privacy.html, pages/terms.html). */
const legalSource = (path) => readFileSync(join(root, `pages${path}.html`), 'utf8');

/** Every index.html under these folders (repo-relative) that `files` doesn't build. */
export function staleUnder(tops, files, base = root) {
  const out = [];
  const walk = (rel) => {
    const full = join(base, rel);
    if (!existsSync(full)) return;
    for (const e of readdirSync(full, { withFileTypes: true })) {
      const p = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (e.name === 'index.html' && !(p in files)) out.push(p);
    }
  };
  for (const t of tops) walk(t);
  return out;
}

/** Removes empty folders under `dir` (not `dir` itself). */
function pruneEmpty(dir) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const sub = join(dir, e.name);
    pruneEmpty(sub);
    if (!readdirSync(sub).length) rmSync(sub, { recursive: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { files, catalog } = build();
  const check = process.argv.includes('--check');
  let stale = 0;
  if (catalog.works.length || catalog.rejected.length) {
    const reasons = {};
    for (const r of catalog.rejected) reasons[r.reason] = (reasons[r.reason] || 0) + 1;
    console.log(`catalog: ${catalog.works.length} works built, ${Object.keys(catalog.picks).length} matched to picks, ${catalog.rejected.length} set aside ${JSON.stringify(reasons)}`);
    const f = JSON.parse(files['site/catalog-freshness.json']);
    console.log(`catalog freshness: last ingest ${f.last_ingest ? `${f.last_ingest.date} (${f.last_ingest.run})` : 'none'}, last change ${f.last_change}; since ${f.since}: ${f.added} added, ${f.changed} changed`);
    if (process.argv.includes('--report')) for (const r of catalog.rejected) console.log(`  line ${r.line} ${r.id || '-'}: ${r.reason}`);
  }
  // Pages this build no longer makes go away: any index.html under site/books or site/book that
  // isn't in `files` (a book that left or moved, a work that left, a page number past the end).
  // A folder goes only once nothing built is left under it, so paged folders (/page/2, /f/...) stay.
  // The folders either site writes, so a build after the switch flips removes the other site's pages.
  const tops = ['site/books', 'site/book', 'site/guide', 'site/search', 'site/subject', 'site/collection', 'site/prize', 'site/author', 'site/by', 'site/people', 'site/browse', 'site/clubs', 'site/about', 'site/society', 'site/open-source'];
  for (const path of staleUnder(tops, files)) {
    stale++;
    if (check) console.error(`stale: ${path}`);
    else rmSync(join(root, path));
  }
  // A list or like page that went (a held person, a book that left) goes, rows.json too. Only a build that makes
  // list pages prunes them: the rollback build (no Reading Room) leaves them as they are.
  for (const dir of ['site/list', 'site/like'])
    if (existsSync(join(root, dir)) && Object.keys(files).some((f) => f.startsWith(`${dir}/`)))
      for (const name of readdirSync(join(root, dir))) {
        if (files[`${dir}/${name}/index.html`] != null) continue;
        stale++;
        if (check) console.error(`stale: ${dir}/${name}`);
        else rmSync(join(root, dir, name), { recursive: true });
      }
  // The Worker's homes and Society weeks (site/_home, site/_society): only this build's. With the Reading Room off
  // there are none, and n.txt says 0, weeks.txt lists none.
  if (!files['site/_home/n.txt']) files['site/_home/n.txt'] = '0\n';
  if (!files['site/_society/weeks.txt']) files['site/_society/weeks.txt'] = '';
  for (const dir of ['site/_home', 'site/_society', 'site/si'])
    if (existsSync(join(root, dir)))
      for (const name of readdirSync(join(root, dir))) {
        if (files[`${dir}/${name}`] != null) continue;
        stale++;
        if (check) console.error(`stale: ${dir}/${name}`);
        else rmSync(join(root, dir, name));
      }
  if (!check)
    for (const top of tops) {
      pruneEmpty(join(root, top));
      if (existsSync(join(root, top)) && !readdirSync(join(root, top)).length) rmSync(join(root, top), { recursive: true });
    }
  // No card a tech reader sees first leads with an unflagged one-pick person (Juno, Nov 24): Theo flags them lead:yes
  // or lead:no in people.jsonl, and the build stops until he does.
  if (G_PEOPLE_LIST.length) {
    const bad = oneOffLeads(entriesOf(files).filter(([p]) => LEAD_CHECKED(p)), G_PEOPLE_LIST);
    if (bad.length) throw new Error(`One-pick card leads need Theo's lead flag (people.jsonl lead: "yes" or "no"):\n${[...new Map(bad.map((b) => [b.name, b])).values()].map((b) => `  ${b.name} (${b.path})`).join('\n')}`);
  }
  for (const [path, body] of entriesOf(files)) {
    const full = join(root, path);
    if (existsSync(full) && readFileSync(full, 'utf8') === body) continue;
    stale++;
    if (check) console.error(`out of date: ${path}`);
    else {
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, body);
    }
  }
  if (check && stale) {
    console.error('Run: node scripts/books.mjs');
    process.exit(1);
  }
  console.log(check ? 'book pages are up to date' : `wrote ${stale} file(s)`);
}
