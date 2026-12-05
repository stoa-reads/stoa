// The one place stoareads.com makes an Amazon link (web sprint, buy path; research in
// stoa-research/reports/web-sprint/buy/RESEARCH.md). Templates call buyLink() or buyLinkHtml()
// and never build an Amazon URL themselves.
//
// Rules:
// - A direct /dp/ link only when the work's `buy` field (chosen at build time by the catalog
//   pipeline: an English print edition) holds a valid 978- ISBN-13 and the ISBN-10 it converts to.
//   Anything else is a title-and-author search. Both read "Buy on Amazon"; the accessible name
//   of the search says it opens Amazon's search, so a screen reader is told the truth.
// - We never invent an ASIN, a price, stock or a format. The one ASIN path is a hand pin (data/catalog/buy-pins.tsv) for
//   a work with no 978- print edition, read off the untagged amazon.com product page it cites (verifiedAsin).
// - The tag is stoareads-20 (buy.config.json). A tag without the disclosure switched on is a build
//   error (Associates Operating Agreement; FTC: the disclosure sits next to the link).
// - Links go straight to Amazon: no redirect through our domain, no shortener (Program Policies v, w).
// - Nothing here reads rankings, and nothing in ranking reads this: commissions never order books.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { amazonQueryHref } from '../site/amazon-search.js';

/** Amazon's required wording, verbatim. Placement is ours; the words are not. */
export const DISCLOSURE = 'As an Amazon Associate I earn from qualifying purchases.';

const MARKETPLACES = new Set(['www.amazon.com']);
const TAG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const NOT_PRINT = /audio|cassette|\bcd\b|mp3|e-?book|kindle|digital|electronic|online|epub|pdf/i;

/** Checks and fills in the config. Throws on anything that would put a bad link on every page. */
export function buyConfig(raw = {}) {
  const marketplace = raw.marketplace ?? 'www.amazon.com';
  if (!MARKETPLACES.has(marketplace)) throw new Error(`buy config: marketplace ${JSON.stringify(marketplace)} is not supported`);
  const tag = String(raw.tag ?? '').trim();
  if (tag && !TAG.test(tag)) throw new Error('buy config: tag is not a valid Associates tag');
  const disclosureEnabled = raw.disclosureEnabled === true;
  if (tag && !disclosureEnabled) throw new Error('buy config: a tag needs disclosureEnabled: true (Amazon and FTC require the disclosure)');
  return Object.freeze({ marketplace, tag, disclosureEnabled, disclosure: DISCLOSURE });
}

/** The site's config, from scripts/buy.config.json. */
export function readBuyConfig(file = join(dirname(fileURLToPath(import.meta.url)), 'buy.config.json')) {
  return buyConfig(JSON.parse(readFileSync(file, 'utf8')));
}

/** A hyphen-free ISBN-13 with a valid check digit, or null. */
export function isbn13(value) {
  const s = String(value ?? '').replace(/[\s-]/g, '');
  if (!/^97[89]\d{10}$/.test(s)) return null;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(s[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(s[12]) ? s : null;
}

/** The ISBN-10 of a 978- ISBN-13; null for 979- (they have none) or anything invalid. */
export function isbn10(value) {
  const s = isbn13(value);
  if (!s || !s.startsWith('978')) return null;
  const core = s.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(core[i]) * (10 - i);
  const check = (11 - (sum % 11)) % 11;
  return core + (check === 10 ? 'X' : String(check));
}

/** Lowercase letters and digits only, '&' read as 'and', a leading article (or 'On the', for Darwin) dropped. */
export const normTitle = (s) =>
  String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/^\s*(on\s+the|the|a|an)\s+/, '').replace(/[^a-z0-9]/g, '');

/**
 * True when the edition's own title starts with the work's main title (before any colon), or the
 * other way round. Catches an edition of another book merged into the work (the Tate "William
 * Blake" catalogue under Ackroyd's Blake, buy/SAMPLE-30-cooper.md). No edition title: not verified.
 */
export function titleMatches(work, editionTitle) {
  const w = normTitle(String(work?.title ?? '').split(':')[0]);
  const e = normTitle(editionTitle);
  return Boolean(w && e) && (e.startsWith(w) || w.startsWith(e));
}

/**
 * The verified ISBN-10 for a direct link, or null. Verified means: the catalog chose a print
 * edition for this work, its title matches the work's (Sage on #153: direct only when the book and
 * edition match is verified), its ISBN-13 is valid and 978-, and its stored ISBN-10 matches.
 */
export function verifiedIsbn10(work) {
  const b = work?.buy;
  if (!b || typeof b !== 'object' || b.search) return null;
  if (!b.isbn13 || (b.format && NOT_PRINT.test(b.format))) return null;
  if (!titleMatches(work, b.title)) return null;
  const ten = isbn10(b.isbn13);
  if (!ten || String(b.isbn10 ?? '').toUpperCase() !== ten) return null;
  return ten;
}

const ASIN = /^B0[0-9A-Z]{8}$/;

/**
 * A hand-pinned ASIN, or null (WS-61, Atlas, Nov 9: every book gets a direct link). Only for a work with no 978- print
 * edition (979- only, or no ISBN): a print edition unless kindleOnly (no print edition exists). The ASIN is read off the untagged amazon.com product page, and that page is stored
 * as asinSource. Verified means: the edition's title matches the work's, the ASIN has Amazon's B0 form, and asinSource
 * is an amazon.com page (www. or us.) for that ASIN with no query (never a tagged link). We never invent an ASIN.
 */
export function verifiedAsin(work) {
  const b = work?.buy;
  if (!b || typeof b !== 'object' || b.search || !titleMatches(work, b.title)) return null;
  const asin = String(b.asin ?? '');
  if (!ASIN.test(asin)) return null;
  // A print edition, unless the pin says the book has no print edition at all (kindle_only, Iris on #306).
  if (!b.kindleOnly && (!b.format || NOT_PRINT.test(b.format))) return null;
  let u;
  try {
    u = new URL(String(b.asinSource ?? ''));
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || !/^(?:www|us)\.amazon\.com$/.test(u.hostname) || u.search || !u.pathname.split('/').includes(asin)) return null;
  return asin;
}

/** The /dp/ id for a direct link: the verified ISBN-10, else a verified pinned ASIN, else null. */
export function directId(work) {
  return verifiedIsbn10(work) || verifiedAsin(work);
}

/** Title (without subtitle) and first author, for the search fallback. */
export function searchText(work) {
  const title = String(work?.title ?? '').split(':')[0].trim();
  const author = String(work?.authors?.[0]?.name ?? work?.author ?? '').trim();
  return [title, author].filter(Boolean).join(' ');
}

/**
 * The buy link for a work: { kind, href, label, rel, disclosure }. kind is 'direct' or 'search'.
 * disclosure is the text to show next to the link, or null when no tag is set.
 */
export function buyLink(work, config = buyConfig()) {
  const ten = directId(work);
  const url = new URL(`https://${config.marketplace}/`);
  if (ten) {
    url.pathname = `/dp/${ten}`;
  } else {
    url.pathname = '/s';
    url.searchParams.set('k', searchText(work));
    url.searchParams.set('i', 'stripbooks');
  }
  if (config.tag) url.searchParams.set('tag', config.tag);
  return {
    kind: ten ? 'direct' : 'search',
    href: url.toString(),
    label: 'Buy on Amazon',
    rel: config.tag ? 'sponsored noopener' : 'noopener',
    disclosure: config.tag && config.disclosureEnabled ? config.disclosure : null,
  };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The markup for the link and, when a tag is set, its disclosure. A plain <a> (keyboard reachable,
 * focus from the site's styles), opening Amazon in a new tab; the accessible name starts with the
 * visible words (Forge on #153). Iris and Juno own the styling.
 */
export function buyAnchor(work, config = buyConfig(), { className = 'button secondary buy', name: named = '' } = {}) {
  const l = buyLink(work, config);
  // "Buy on Amazon" opens the book itself, never a search: a book with no verified
  // edition shows no button until one is found. buyLink still gives the search for other callers.
  if (l.kind !== 'direct') return { a: '', note: '' };
  // `name` overrides the title when the link opens another edition (a successor or US title, Juno #318).
  const name = named || String(work?.title ?? '').split(':')[0].trim();
  const opens = l.kind === 'direct' ? 'opens Amazon in a new tab' : 'opens a search on Amazon in a new tab';
  const label = name ? `${l.label}: ${name} (${opens})` : `${l.label} (${opens})`;
  const a = `<a class="${esc(className)}" href="${esc(l.href)}" target="_blank" rel="${l.rel}" aria-label="${esc(label)}" data-buy="${l.kind}">${l.label} <span aria-hidden="true">↗</span></a>`;
  return { a, note: l.disclosure ? `<span class="buy-note">${esc(l.disclosure)}</span>` : '' };
}

/**
 * "Not here? Search Amazon for …" under search results (WS-28): an empty, hidden block the build puts on
 * the search page when a tag is set. site/search.js fills in the reader's words with amazonQueryHref
 * (site/amazon-search.js), the same builder as here. The disclosure is Amazon's words, on its own line.
 */
export function searchFallbackHtml(config = buyConfig()) {
  if (!config.tag || !config.disclosureEnabled) return '';
  return `<div class="find-amazon" data-tag="${esc(config.tag)}" data-market="${esc(config.marketplace)}" hidden><p><span class="find-amazon-q">Not here? </span><a target="_blank" rel="nofollow sponsored noopener"></a></p><p class="find-amazon-note">${esc(config.disclosure)}</p></div>`;
}

/** The fallback's link for a query, as the browser builds it: only k, i and the tag. */
export const searchFallbackHref = (query, config = buyConfig()) => amazonQueryHref(query, config.tag, config.marketplace);

export function buyLinkHtml(work, config = buyConfig(), opts = {}) {
  const { a, note } = buyAnchor(work, config, opts);
  return a ? `<p class="buy-link">${a}${note}</p>` : '';
}
