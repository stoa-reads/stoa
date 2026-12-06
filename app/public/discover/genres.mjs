// Genres v2 (Seph, Nov 10 and 12; Sport science added Nov 30): the 20 genres in Discover order, canonical for stoareads.com and the app.
// The taxonomy itself (sub-genres, rules) is data/catalog/genres.json; this file carries only what pages draw:
// the address, the full name (a genre page's heading), the short name (tiles, menus and the search sheet, so no
// tile label wraps at 320; SPEC-GENRES-SWITCH §1) and the book that fronts its tile (Theo, GENRES-COPY.md §4).
// test/genres-shared.test.mjs keeps the ids, order and names in step with genres.json.
export const GENRES = [
  { id: 'startups', label: 'Startups and entrepreneurship', short: 'Startups', tile: 'bad-blood-carreyrou' },
  { id: 'strategy', slug: 'business', label: 'Business and strategy', short: 'Business', tile: 'good-strategy-bad-strategy-rumelt' },
  { id: 'leadership', label: 'Leadership and management', short: 'Leadership', tile: 'no-rules-rules-hastings' },
  { id: 'product-and-design', label: 'Product and design', short: 'Product', tile: 'the-design-of-everyday-things' },
  { id: 'ai-and-computing', slug: 'technology', label: 'AI and computing', short: 'AI', tile: 'the-soul-of-a-new-machine' },
  { id: 'economics', label: 'Economics and finance', short: 'Economics', tile: 'poor-economics' },
  { id: 'personal-growth', label: 'Productivity and personal growth', short: 'Productivity', tile: 'deep-work' },
  { id: 'health', label: 'Health and longevity', short: 'Health', tile: 'emperor-of-all-maladies' },
  { id: 'sport-science', label: 'Sport science and human performance', short: 'Sports', tile: 'sports-gene-epstein' },
  { id: 'psychology', label: 'Psychology and behavior', short: 'Psychology', tile: 'thinking-fast-and-slow' },
  { id: 'philosophy', label: 'Philosophy', short: 'Philosophy', tile: 'meditations' },
  { id: 'history', label: 'History', short: 'History', tile: 'spqr' },
  { id: 'biography-and-memoir', label: 'Biography and memoir', short: 'Biography', tile: 'frederick-douglass-prophet-of-freedom' },
  { id: 'politics', label: 'Politics and power', short: 'Politics', tile: 'the-prince' },
  { id: 'science', label: 'Science and nature', short: 'Science', tile: 'cosmos' },
  { id: 'adventure', label: 'Adventure and endurance', short: 'Adventure', tile: 'endurance' },
  { id: 'true-crime', label: 'True crime and journalism', short: 'True crime', tile: 'london-falling-keefe' },
  { id: 'society', label: 'Society and culture', short: 'Society', tile: 'guns-germs-and-steel-diamond' },
  { id: 'arts-and-literature', label: 'Arts and literature', short: 'Arts', tile: 'leonardo-da-vinci' },
  { id: 'religion', label: 'Religion and spirituality', short: 'Religion', tile: 'gnostic-gospels-pagels' },
].map((g) => ({ ...g, slug: g.slug || g.id, href: `/subject/${g.slug || g.id}` }));

/**
 * The 13 subjects of before Genres v2, as the genres that hold their books (R3-53, Juno): an old /browse?subject=
 * link (lives, mind, nature…) still filters, now by genre. A value that is a genre's own id or slug is that genre.
 */
export const SUBJECT_GENRES = {
  history: ['history'],
  lives: ['biography-and-memoir'],
  politics: ['politics'],
  economics: ['economics'],
  science: ['science'],
  technology: ['ai-and-computing'],
  health: ['health'],
  mind: ['psychology'],
  philosophy: ['philosophy', 'religion'],
  nature: ['science', 'adventure'],
  arts: ['arts-and-literature', 'product-and-design'],
  business: ['strategy', 'startups', 'leadership'],
  society: ['society'],
};

/**
 * Every value a Topic filter link may carry, as the genre ids it means: each genre's id and slug, then the old subjects
 * by id, slug and alias (aliases: { oldValue: subjectId }, subjects: [{ id, slug }]). Genres win a shared word.
 */
export function genreFrom({ subjects = [], aliases = {} } = {}) {
  const out = {};
  const put = (v, ids) => v && ids?.length && !Object.hasOwn(out, v) && (out[v] = ids);
  for (const g of GENRES) put(g.id, [g.id]), put(g.slug, [g.id]);
  for (const s of subjects) put(s.id, SUBJECT_GENRES[s.id]), put(s.slug, SUBJECT_GENRES[s.id]);
  for (const [v, id] of Object.entries(aliases)) put(v, SUBJECT_GENRES[id]);
  return out;
}

/** The lead eight (Seph, Nov 10): home's tiles and the first eight everywhere. */
export const LEAD = GENRES.slice(0, 8);
/** The rest: plain text links under "More genres" on Discover. */
export const MORE = GENRES.slice(8);

/** Where "All 19 genres" goes: Discover's Genres block. */
export const ALL_GENRES_HREF = '/discover#genres';
export const ALL_GENRES_LABEL = `All ${GENRES.length} genres`;

/** A genre's address from its id, and the id at an address. */
export const genreHref = (id) => GENRES.find((g) => g.id === id)?.href || null;
export const genreAt = (slug) => GENRES.find((g) => g.slug === slug) || null;

/**
 * A link to a genre says the genre's tile name (Juno, UX-AUDIT-2 R3-2): "Startups", "AI", "Health". Only the genre
 * page's own heading uses the full name. `link` is { href, label }; a link to anything but one of the 19 genre pages
 * (a sub-genre, a list, a book) comes back as it was.
 */
export const shortLink = (link) => {
  const g = link && GENRES.find((x) => x.href === link.href);
  return g ? { ...link, label: g.short } : link;
};
