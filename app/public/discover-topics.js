// Old Discover topics as subjects (item 7): pure, so Node tests import it.

/**
 * Stoa's 9 hand-picked shelves, each as the nearest of the 13 subjects (item 7, Juno 21:43 Nov 9): on stoareads.app the
 * 13 subjects are Discover's only filter, so an old /discover?topic= link lands on its subject.
 */
export const SHELF_SUBJECT = {
  history: 'history',
  science: 'science',
  biography: 'lives',
  philosophy: 'philosophy',
  stoics: 'philosophy',
  character: 'philosophy',
  thinking: 'mind',
  craft: 'arts',
  nature: 'nature',
};
/** The old fiction shelves, which have no subject: their links land on Discover. */
export const FICTION_SHELVES = ['novels', 'short', 'mysteries', 'imagined'];
/** Where a shelf's link goes: its subject, or Discover itself for a shelf with none. */
export const shelfHref = (id) => (SHELF_SUBJECT[id] ? `/discover?subject=${SHELF_SUBJECT[id]}` : '/discover');
/**
 * An old ?topic= (or #topic) address as its subject's, or null when there's nothing to move. A topic with no subject
 * (the old fiction shelves) lands on Discover itself; a subject already in the address wins.
 */
export function subjectAddress(href) {
  const u = new URL(href, 'https://x.invalid');
  const hash = u.hash.slice(1);
  const topic = u.searchParams.get('topic') || (SHELF_SUBJECT[hash] || FICTION_SHELVES.includes(hash) ? hash : '');
  if (!topic) return null;
  u.searchParams.delete('topic');
  if (SHELF_SUBJECT[topic] && !u.searchParams.get('subject')) u.searchParams.set('subject', SHELF_SUBJECT[topic]);
  const q = String(u.searchParams);
  return `${u.pathname}${q ? `?${q}` : ''}`;
}
