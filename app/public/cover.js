// A book's cloth cover, byline and Amazon link, on their own so pages that show a cover (save, read, finished, the device shelf)
// don't load the club shelf with them (first-visit weight, speed audit). shelf.js re-exports all of it.
import { h, AFFILIATE_NOTE, authorList } from './ui.js';
import { doorHeld } from './door-hold.js';
import { fitWhenShown } from './cover-fit.js';

/**
 * A book's cover. The plain cloth cover is drawn first and the real art fades in over it once it
 * loads, so a slow or missing image never leaves a gap. Stoa serves the art itself (book.cover,
 * see src/covers.js) and looks one up for books that don't have one yet; search results that
 * aren't saved yet show Open Library's or Google's image directly (book.coverUrl).
 */
/** A title or line as typed, with its straight apostrophes curled for display (Juno: "Poor Charlie's Almanack"). */
export const curly = (t) => (typeof t === 'string' ? t.replace(/'/g, '’') : t);

/**
 * A book page's h1 (Vera A on #658): the title shrinks so its longest word fits the hero at 320 (styles.css reads
 * --hero-run, that word's letters), down to the section size. A word of 12 letters or more also gets a soft hyphen
 * at every point with 3 letters either side, as the typeset cover does, so past that size it breaks with a real
 * hyphen ("Neocon-/servatism") instead of mid-word or with an orphaned letter. A word that fits never breaks.
 */
export function heroTitle(title) {
  const text = String(curly(title) ?? '');
  const run = Math.max(0, ...(text.match(/[\p{L}\p{N}’'.]+/gu) || []).map((w) => [...w].length));
  const soft = text.replace(/\p{L}{12,}/gu, (w) =>
    [...w].map((c, i, ch) => (i >= 3 && i <= ch.length - 3 ? `­${c}` : c)).join(''),
  );
  const el = h('h1', {}, soft);
  if (run >= 8) el.style.setProperty('--hero-run', String(run));
  return el;
}

export function cover(book, size = 'M') {
  const cls = `cover cover-${size}`;
  const blank = h(
    'span',
    // C15: shelf v3 pigment (layout.js).
    {
      class: `${cls} cover-blank`,
      'data-tone': tone(book.title),
      'data-p': book.id ? pig(book.id) : null,
      'aria-hidden': 'true',
    },
    // The fit (cover-fit.js) waits on a club's own address with the rest of P2 12 (door-hold.js).
    (doorHeld() ? (el) => el : fitWhenShown)(coverTitleEl(book.title)),
    book.authors?.length ? h('span', { class: 'cover-author' }, book.authors[0]) : null,
  );
  const src = coverSrc(book, size);
  if (!src) return blank;
  const art = h('img', {
    class: 'cover-art',
    src,
    alt: '',
    loading: 'lazy',
    decoding: 'async',
    onload: () => {
      if (art.naturalWidth > 1) blank.classList.add('has-art');
      else art.remove();
    },
    onerror: () => art.remove(),
  });
  blank.append(art);
  if (art.complete && art.naturalWidth > 1) blank.classList.add('has-art');
  return blank;
}

// The spines' breaks (library/shelf/shelf.js TITLE_BREAKS, synced from stoareads.com), copied so the club pages don't
// load the shelf; test/cover-title.test.js keeps the two equal.
export const COVER_BREAKS = new Map(
  [
    'Super|Freakonomics',
    'Super|communicators',
    'Macro|economics',
    'Super|forecasting',
    'Inter|dependence',
    'Entre|pre|neur|ship',
    'Conver|sation|alist',
    'Super|intelligence',
    'Un|account|ability',
    'Bodhi|carya|vatara',
    'Micro|cosmo|graphia',
    'Post|modern|ization',
    'Philanthro|capitalism',
    'Radical|isation',
    'Environ|mentalist',
    'Neo|conservatism',
    'Neo|conservatives',
  ].map((s) => [s.replaceAll('|', ''), s.replaceAll('|', '\u00AD')]),
);
/**
 * The cover's title span. A title with a break on file is set with hyphens: manual (.on-file), so Chrome's own
 * dictionary can't add its breaks over ours ("Superintel-ligence"; Vera A on #625). Any other title keeps hyphens: auto.
 */
export function coverTitleEl(title = '') {
  const text = coverTitle(curly(title));
  return h('span', { class: text.includes('\u00AD') && !doorHeld() ? 'cover-title on-file' : 'cover-title' }, text);
}
export const coverTitle = (title = '') =>
  doorHeld() ? heldCoverTitle(title) : String(title).replace(/\p{L}+/gu, (w) => COVER_BREAKS.get(w) || w);

/** The club door's cloth title while P2 12 is held there (door-hold.js): a soft hyphen at every point in a long word. */
function heldCoverTitle(title) {
  return String(title).replace(/\p{L}{10,}/gu, (word) => {
    const ch = [...word];
    return ch.map((c, i) => (i >= 3 && i <= ch.length - 3 ? `\u00AD${c}` : c)).join('');
  });
}

export function coverSrc(book, size) {
  if (book.cover) return `${book.cover}&s=${size}`;
  if (!book.coverUrl) return null;
  return size === 'L' ? book.coverUrl.replace(/-M\.jpg$/, '-L.jpg') : book.coverUrl;
}

/** A book with no cover gets a cloth binding in one of four pigments, the same one every time. */
const pig = (id) => [...String(id)].reduce((n, c) => n + c.charCodeAt(0), 0) % 13;

function tone(title = '') {
  let n = 0;
  for (const ch of title) n = (n * 31 + ch.codePointAt(0)) >>> 0;
  return String(n % 4);
}

/** "Year" for a book: 2021, c. 180 CE for antiquity, 350 BCE before it. */
export function bookYear(year) {
  if (year === null || year === undefined || year === '') return '';
  const n = Number(year);
  if (!Number.isFinite(n)) return String(year);
  if (n < 0) return `${-n} BCE`;
  if (n < 1000) return `c. ${n} CE`;
  return String(n);
}

/** Authors, then the year, separated by a comma: "David Grann, 2023". */
export const byline = (book) => [authorList(book.authors, ', '), bookYear(book.year)].filter(Boolean).join(', ');

/** The disclosure as its own line, under a list of Amazon links; null when links carry no tag. */
export const affiliateNote = (config = {}, cls = 'muted small affiliate-note') =>
  config.amazonAffiliate ? h('p', { class: cls }, AFFILIATE_NOTE) : null;

/** "Find it on Amazon", with the affiliate note when this Stoa adds a tag to its links. */
export function amazonLinkFor(book, config = {}, { note = true } = {}) {
  return h(
    'span',
    { class: 'amazon' },
    h(
      'a',
      { href: book.amazonUrl, rel: `noopener noreferrer${config.amazonAffiliate ? ' sponsored' : ''}`, target: '_blank' },
      'Find it on Amazon',
    ),
    // Its own muted line under the link, as in the Discover panel (Juno, #201).
    note && config.amazonAffiliate ? h('span', { class: 'muted small amazon-note' }, AFFILIATE_NOTE) : null,
  );
}
