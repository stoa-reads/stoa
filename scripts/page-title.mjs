// One page-title pattern for stoareads.com (UX-11, Juno): "<Page>, StoaReads", where Page is the page's own name.
// The home page is the one exception on purpose: the brand's search result says what Stoa is.

export const BRAND = 'StoaReads';
export const HOME_TITLE = 'StoaReads: Where great minds meet'; // the tagline; a colon like every other title (Juno, R3-101)

/** A page's <title> (and og:title, twitter:title) from its own name, whatever ending it was written with. */
export function brandTitle(title) {
  let t = String(title || '').trim();
  if (!t || t === HOME_TITLE || t === 'StoaReads · Where great minds meet' || t === 'Stoa: where great minds meet' || t === 'StoaReads: nonfiction worth your time' || t === 'Stoa: nonfiction worth your time') return HOME_TITLE;
  // Old endings: ": books on Stoa", ": nonfiction on Stoa", " | Stoa", ", Stoa", ", StoaReads".
  t = t.replace(/:\s*(?:books|nonfiction) on Stoa$/, '').replace(/\s*(?:[|,]|:)\s*Stoa(?:Reads)?$/, '');
  if (t === 'About Stoa') t = 'About'; // never the brand twice (Juno)
  return /\bStoaReads$/.test(t) ? t : `${t}, ${BRAND}`;
}
