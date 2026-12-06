// Links to a book on Amazon. A member can paste one; otherwise Stoa builds one from the ISBN
// (a product page) or from the title and author (a search in Books).
//
// Optional settings, as environment variables (wrangler.toml [vars], or the Node server's env):
//   AMAZON_AFFILIATE_TAG   an Amazon Associates tag such as "stoareads-20", on every link shown
//   AMAZON_DOMAIN          the store to link to, such as "www.amazon.co.uk" (default www.amazon.com)
// Neither is needed, and neither is a secret: the tag shows in every link it is added to.

import { ValidationError } from './validate.js';

const DEFAULT_DOMAIN = 'www.amazon.com';
const STORE =
  /^(www\.)?amazon\.(com|ca|com\.mx|com\.br|co\.uk|de|fr|it|es|nl|se|pl|com\.be|ie|in|co\.jp|com\.au|sg|ae|sa|com\.tr|eg)$/;
const SHORT = /^(amzn\.to|amzn\.eu|a\.co)$/;
const TAG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** The deployment's Amazon settings. Bad values are ignored rather than breaking every link. */
export function amazonSettings(env = {}) {
  const domain = String(env.AMAZON_DOMAIN || '')
    .trim()
    .toLowerCase();
  const tag = String(env.AMAZON_AFFILIATE_TAG || '').trim();
  return {
    domain: STORE.test(domain) ? domain : DEFAULT_DOMAIN,
    tag: TAG.test(tag) ? tag : null,
  };
}

/** Digits (and a final X) of an ISBN-10 or ISBN-13 with a valid check digit, or null. */
export function normalizeIsbn(value) {
  const s = String(value || '')
    .replace(/[\s-]/g, '')
    .toUpperCase();
  if (/^\d{9}[\dX]$/.test(s)) {
    const sum = [...s].reduce((acc, c, i) => acc + (c === 'X' ? 10 : Number(c)) * (10 - i), 0);
    return sum % 11 === 0 ? s : null;
  }
  if (/^\d{13}$/.test(s)) {
    const sum = [...s].reduce((acc, c, i) => acc + Number(c) * (i % 2 ? 3 : 1), 0);
    return sum % 10 === 0 ? s : null;
  }
  return null;
}

/** ISBN-10 for an ISBN-13 starting 978 (the form Amazon uses in /dp/ links), or null. */
export function isbn10(isbn) {
  if (isbn.length === 10) return isbn;
  if (!isbn.startsWith('978')) return null;
  const core = isbn.slice(3, 12);
  const sum = [...core].reduce((acc, c, i) => acc + Number(c) * (10 - i), 0);
  const check = (11 - (sum % 11)) % 11;
  return core + (check === 10 ? 'X' : String(check));
}

/** Checks a pasted Amazon link. Returns it cleaned, null for blank, or throws a ValidationError. */
export function cleanAmazonUrl(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > 500) throw new ValidationError('That Amazon link is too long');
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ValidationError('That Amazon link does not look right');
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !(STORE.test(host) || SHORT.test(host)))
    throw new ValidationError('Paste a link to the book on an Amazon store (https://www.amazon.com/...)');
  return url.toString();
}

// The parts of a link that say whose Associates account it credits. With a tag set, Stoa's replaces them.
const AFFILIATE_PARAMS = ['tag', 'ascsubtag', 'linkCode', 'linkId', 'creative', 'creativeASIN', 'camp'];

/**
 * The link to show for a book: the pasted one if there is one, else a product page from the ISBN,
 * else a search for the title and first author. With an affiliate tag set, every link carries it, so
 * the disclosure beside it is always true: a pasted store link has any other tag swapped for ours,
 * and a pasted short link (amzn.to), which can't carry one, gives way to the built link.
 */
export function amazonUrl(book, settings = amazonSettings()) {
  let url;
  const pasted = book.amazonLink ? new URL(book.amazonLink) : null;
  if (pasted && !(settings.tag && SHORT.test(pasted.hostname))) {
    url = pasted;
  } else {
    const isbn = normalizeIsbn(book.isbn);
    const ten = isbn && isbn10(isbn);
    if (ten) {
      url = new URL(`https://${settings.domain}/dp/${ten}`);
    } else {
      url = new URL(`https://${settings.domain}/s`);
      url.searchParams.set('k', isbn || [book.title, (book.authors || [])[0]].filter(Boolean).join(' '));
      url.searchParams.set('i', 'stripbooks');
    }
  }
  if (settings.tag && STORE.test(url.hostname)) {
    for (const p of AFFILIATE_PARAMS) url.searchParams.delete(p);
    url.searchParams.set('tag', settings.tag);
  }
  return url.toString();
}
