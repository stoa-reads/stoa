// Best of lists: /best/<slug> (HOME-DISCOVER-V2 v2.1: "be smarter with our lists", "stoa's best
// includes 5,000+ books which feels intimidating"). Short, digestible ways in, each generated from the one ranking:
// argmax's order within a scope, never hand-picked. A row qualifies only with a counted proof line (books.mjs
// evidencedRows, the Best of the year's bar) and only from Stoa's shelf. Each list is capped at BEST_LIST_MAX and ships
// only when it clears its own minimum, so a thin list never shows.
// Tech and business first (Stoa is aimed at readers in the tech industry; Atlas: fill
// the void goodbooks.io left). The whole set, not one list, so every list puts tech readers' picks first
// (squad/MISSION.md, Audience). The bar doesn't move: tech only orders books that already qualify. The page is drawn by shared/collections/collections.mjs bestMain from its rows.json.

/** The most books a list shows: short enough to read in one sitting, under the 100 KB page budget (about 2.3 KB a row). */
export const BEST_LIST_MAX = 40;

/** The business genres (genres.json): what "Best of business" draws from. */
export const BUSINESS_GENRES = new Set(['startups', 'strategy', 'leadership', 'product-and-design']);

/** "Short" as Discover's Length filter says it (site/refine.js lengthOf): under 250 pages. */
export const SHORT_PAGES = 250;

/** The fewest recommenders that make a book "most recommended". */
export const MOST_RECOMMENDED_MIN = 3;

/** Tech picks first, each group in argmax's order: the tilt a general list takes toward what tech readers pick. */
const techFirst = (a, b) => Number(b.tech >= 1) - Number(a.tech >= 1) || a.order - b.order;

/**
 * The lists. `pick(row, ctx)` says whether a row belongs; `sort`, when given, reorders the chosen rows (else argmax's
 * order). `min` is the fewest books the list needs to ship. `label` is the tile; `title` the page's h1. `proof: 'tech'`
 * shows the tech recommenders' line (row.techTrust) in place of the book's usual one.
 */
export const LISTS = [
  {
    slug: 'tech-picks',
    label: 'Recommended in tech',
    title: 'The books tech recommends',
    gloss: 'Picks from founders, investors and operators.',
    lede: 'The books founders, investors and operators recommend, each pick traced to its source.',
    how: 'books picked on the founder and investor podcasts and the personal reading lists we cite, by how many people picked them, then Stoa score.',
    min: 12,
    pick: (r) => r.tech >= 1,
    sort: (a, b) => b.tech - a.tech || a.order - b.order,
    proof: 'tech',
  },
  {
    slug: 'business',
    label: 'Best of business',
    title: 'The best business books',
    gloss: 'Startups, strategy, leadership and product.',
    lede: 'The best books on startups, strategy, leadership and product, ranked on evidence we can cite.',
    how: 'books in Startups, Business and strategy, Leadership and Product and design; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.',
    min: 12,
    pick: (r, { genreOf }) => BUSINESS_GENRES.has(genreOf(r.id)),
    sort: techFirst,
  },
  {
    slug: 'technology',
    label: 'Technology and AI',
    title: 'The best books on technology and AI',
    gloss: 'Computing, AI and what they do to us.',
    lede: 'The best books on computing, AI and engineering, ranked on evidence we can cite.',
    how: 'books in AI and computing; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.',
    min: 12,
    // Not Corporate and tech histories: it also holds buyout and media books (Barbarians at the Gate, DisneyWar; Vera on #679).
    pick: (r, { genreOf }) => genreOf(r.id) === 'ai-and-computing',
    sort: techFirst,
  },
  {
    slug: 'investing',
    label: 'Investing and markets',
    title: 'The best books on investing and markets',
    gloss: 'Markets, money and the people who move them.',
    lede: 'The best books on investing, markets and money, ranked on evidence we can cite.',
    how: 'books in Investing and markets and in Money and central banks; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.',
    min: 12,
    pick: (r, { subOf }) => ['investing-and-markets', 'money-and-central-banks'].includes(subOf(r.id)),
    sort: techFirst,
  },
  {
    slug: 'top',
    label: 'Stoa’s top 40',
    title: 'Stoa’s top 40',
    gloss: 'The forty books to read first, across every genre.',
    lede: 'The forty nonfiction books to read first, across every genre, with the ones tech readers pick at the front.',
    how: 'every book on Stoa’s shelf; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.',
    min: 20,
    pick: () => true,
    sort: techFirst,
  },
  {
    slug: '2020s',
    label: 'Best of the 2020s',
    title: 'The best books of the 2020s',
    gloss: 'The decade’s best so far.',
    lede: 'The best nonfiction first published since 2020, the books tech readers pick first.',
    how: 'books first published in 2020 or later; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.',
    min: 20,
    pick: (r) => Number(r.year) >= 2020 && Number(r.year) <= 2029,
    sort: techFirst,
  },
  {
    slug: 'short-reads',
    label: 'Short and essential',
    title: 'Short and essential',
    gloss: `The best books under ${SHORT_PAGES} pages.`,
    lede: `The best nonfiction under ${SHORT_PAGES} pages: big ideas you can finish in a weekend.`,
    how: `books under ${SHORT_PAGES} pages in their print editions; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.`,
    min: 12,
    pick: (r) => Number.isInteger(r.pages) && r.pages > 0 && r.pages < SHORT_PAGES,
    sort: techFirst,
  },
  {
    slug: 'most-recommended',
    label: 'Most recommended',
    title: 'The most recommended books',
    gloss: 'The books the most people we cite recommend.',
    lede: `The books that ${MOST_RECOMMENDED_MIN} or more of the people we cite recommend, most recommended first.`,
    how: `books with ${MOST_RECOMMENDED_MIN} or more verified recommenders, by how many, then how many of them are founders, investors and operators, then Stoa score.`,
    min: 12,
    pick: (r) => r.recommenders >= MOST_RECOMMENDED_MIN,
    sort: (a, b) => b.recommenders - a.recommenders || b.tech - a.tech || a.order - b.order,
  },
];

/**
 * Topic lists ("more Ways in with creative and cool topics relevant to specific things, like best
 * for negotiation… get specific, and its fine if these are duplicative within the Genres"; Juno: names a tech reader
 * would search for, a "By topic" group under Discover's Ways in, all on /best). Same bar as the lists above (shelf,
 * counted proof, argmax order, tech picks first); shorter: at least TOPIC_MIN books, at most TOPIC_MAX. A topic too thin
 * today (Negotiation, Hard conversations) ships on its own once it reaches the minimum, and leaves its parent then.
 */
export const TOPIC_MIN = 8;
export const TOPIC_MAX = 20;
const bySub = (subs) => (r, { subOf }) => subs.includes(subOf(r.id));
const topic = (t) => ({ group: 'topic', min: TOPIC_MIN, max: TOPIC_MAX, sort: techFirst, ...t });
export const TOPIC_LISTS = [
  topic({
    slug: 'building-a-company',
    label: 'Building a company',
    title: 'The best books on building a company',
    gloss: 'Founders, startups and venture capital.',
    lede: 'The best books on starting and building a company, and the money behind it, ranked on evidence we can cite.',
    how: 'books in Founders and startups and in Venture capital; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.',
    pick: bySub(['founders-and-startups', 'venture-capital']),
  }),
  topic({
    slug: 'leading-and-persuading',
    label: 'Leading and persuading',
    title: 'The best books on leading and persuading',
    gloss: 'Managing people, negotiating, hard conversations.',
    lede: 'The best books on managing people, negotiating and the conversations that decide things, ranked on evidence we can cite.',
    how: 'books in Leading and managing, Negotiation and Communication; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.',
    pick: bySub(['leading-and-managing', 'negotiation', 'communication']),
  }),
  topic({
    slug: 'negotiation',
    label: 'Negotiation',
    title: 'The best books on negotiation',
    gloss: 'Getting to a deal, and a better one.',
    lede: 'The best books on negotiating, ranked on evidence we can cite.',
    how: 'books in Negotiation; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.',
    pick: bySub(['negotiation']),
  }),
  topic({
    slug: 'hard-conversations',
    label: 'Hard conversations',
    title: 'The best books on hard conversations',
    gloss: 'Saying the difficult thing well.',
    lede: 'The best books on communication and the conversations people avoid, ranked on evidence we can cite.',
    how: 'books in Communication; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.',
    pick: bySub(['communication']),
  }),
  topic({
    slug: 'product-and-design',
    label: 'Product and design',
    title: 'The best books on product and design',
    gloss: 'Making things people want and can use.',
    lede: 'The best books on building products and designing them well, ranked on evidence we can cite.',
    how: 'books in Product and innovation and in Design; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.',
    pick: bySub(['product-and-innovation', 'design']),
  }),
  topic({
    slug: 'decisions-and-judgment',
    label: 'Decisions and judgment',
    title: 'The best books on decisions and judgment',
    gloss: 'Thinking clearly under uncertainty.',
    lede: 'The best books on how people decide, and how to decide better, ranked on evidence we can cite.',
    how: 'books in Behavioral science, Behavioral economics and Mental models; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.',
    pick: bySub(['behavioral-science', 'behavioral-economics', 'mental-models']),
  }),
  topic({
    slug: 'mental-models',
    label: 'Mental models',
    title: 'The best books on mental models',
    gloss: 'Big ideas from many fields, used as tools.',
    lede: 'The best books on mental models and the tools of clear thinking, ranked on evidence we can cite.',
    how: 'books in Mental models and decisions; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.',
    pick: bySub(['mental-models']),
  }),
  topic({
    slug: 'focus-and-habits',
    label: 'Focus and habits',
    title: 'The best books on focus and habits',
    gloss: 'Deep work, attention and time.',
    lede: 'The best books on focus, habits and how to spend your time, ranked on evidence we can cite.',
    how: 'books in Habits and productivity; those picked on the founder and investor podcasts and reading lists we cite come first, then the rest, each in Stoa score order.',
    pick: bySub(['habits-and-productivity']),
  }),
];
/**
 * Role lists (People 2b, scope ruling 02:27Z Nov 24): what founders, investors, and engineers and product people
 * recommend, from their verified first-party picks (people.mjs namesByGroup on Theo's `group`). Same bar as every list
 * (shelf, counted proof, argmax order within a count); each needs ROLE_MIN books from people of its role, else it doesn't
 * ship. The proof line names that role's recommenders. Linked from /people's Featured lists, never Home's tiles.
 */
export const ROLE_MIN = 8;
/** A list says what a role recommends, not what one person does: one recommender's solo picks fill at most this many rows. */
export const ROLE_PER_PERSON = 3;
export const roleNames = (r, groups) => groups.flatMap((g) => r.roles?.[g] || []);
const role = (t) => ({
  group: 'people',
  min: ROLE_MIN,
  max: TOPIC_MAX,
  proof: 'role',
  pick: (r) => roleNames(r, t.groups).length > 0,
  sort: (a, b) => roleNames(b, t.groups).length - roleNames(a, t.groups).length || a.order - b.order,
  trim: (rows) => {
    const solo = new Map();
    return rows.filter((r) => {
      const names = roleNames(r, t.groups);
      if (names.length > 1) return true;
      const n = (solo.get(names[0]) || 0) + 1;
      solo.set(names[0], n);
      return n <= ROLE_PER_PERSON;
    });
  },
  ...t,
});
export const ROLE_LISTS = [
  role({
    slug: 'founders-recommend',
    label: 'What founders recommend',
    title: 'What founders recommend',
    gloss: 'Picks from people who built companies.',
    lede: 'Each pick traced to where a founder said it.',
    how: 'books the founders we cite recommend, by how many of them picked it, then Stoa score.',
    groups: ['founder'],
  }),
  role({
    slug: 'investors-recommend',
    label: 'What investors recommend',
    title: 'What investors recommend',
    gloss: 'Picks from people who back companies.',
    lede: 'Each pick traced to where an investor said it.',
    how: 'books the investors we cite recommend, by how many of them picked it, then Stoa score.',
    groups: ['investor'],
  }),
  role({
    slug: 'builders-recommend',
    label: 'What engineers and product people recommend',
    title: 'What engineers and product people recommend',
    gloss: 'Picks from people who build the product.',
    lede: 'Each pick traced to where an engineer or product leader said it.',
    how: 'books the engineers and product leaders we cite recommend, by how many of them picked it, then Stoa score.',
    groups: ['engineer', 'product'],
  }),
];
/** A topic that ships on its own leaves the broader list it came from, so one book never fills two tiles side by side. */
const SPLITS = { negotiation: 'leading-and-persuading', 'hard-conversations': 'leading-and-persuading' };

export const bestListPath = (slug) => `/best/${slug}`;
/** Every Best of list, on one page (Juno, Nov 23): Discover's "All lists" and Home's link go here. */
export const BEST_INDEX_PATH = '/best';

/**
 * The lists that clear their minimum, each with its rows: [{ ...list, rows, n }]. `rows` is evidencedRows' output (argmax
 * order); `genreOf(id)` and `subOf(id)` are the book's genre and sub-genre ids, or null.
 */
export function bestLists(rows, { genreOf = () => null, subOf = () => null, peopleTrust = null } = {}) {
  const ctx = { genreOf, subOf };
  // Shelf books only: the lists are Stoa's own recommendations, so they take the books that passed the shelf's gates
  // (POLICY: no how-to, fables, textbooks or held books; a description long enough to judge). Search-only books stay
  // findable on their genre pages and in search.
  const shelved = rows.filter((r) => r.shelf);
  const built = [...LISTS, ...TOPIC_LISTS, ...(peopleTrust ? ROLE_LISTS : [])].map((l) => {
    const chosen = shelved.filter((r) => l.pick(r, ctx));
    const ordered = l.sort ? [...chosen].sort(l.sort) : chosen;
    const sorted = (l.trim ? l.trim(ordered) : ordered).slice(0, l.max || BEST_LIST_MAX);
    const proofOf = (r) => {
      if (l.proof === 'role') {
        const t = peopleTrust(roleNames(r, l.groups));
        if (t?.ev) return t;
      }
      return (l.proof === 'tech' && r.techTrust?.ev ? r.techTrust : r.plainTrust) || r.trust;
    };
    const shown = sorted.map((r) => ({ ...r, trust: proofOf(r) }));
    return { group: 'main', ...l, rows: shown, n: shown.length };
  }).filter((l) => l.n >= l.min);
  // A split topic that shipped takes its books out of its parent; the parent ships only if it still clears its minimum.
  const shipped = new Set(built.map((l) => l.slug));
  const out = built.map((l) => {
    const kids = built.filter((k) => SPLITS[k.slug] === l.slug);
    if (!kids.length) return l;
    const gone = new Set(kids.flatMap((k) => k.rows.map((r) => r.id)));
    const rows = l.rows.filter((r) => !gone.has(r.id));
    return { ...l, rows, n: rows.length };
  });
  return out.filter((l) => shipped.has(l.slug) && l.n >= l.min);
}
