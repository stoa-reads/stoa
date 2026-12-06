// The words at the top of Your page (me.js), kept apart so they can be tested without a browser.

const monthYear = (t) => new Date(t).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

/** "Member since November 2026, 3 books read": since your first membership, from your own books. */
export function sinceLine(joined, readCount) {
  const parts = [];
  if (joined) parts.push(`Member since ${monthYear(joined)}`);
  if (readCount) parts.push(`${readCount} ${readCount === 1 ? 'book' : 'books'} read`);
  return parts.join(', ');
}

/** Counts per shelf, in My books order. */
export function shelfCounts(books) {
  const n = (shelf) => books.filter((b) => b.shelf === shelf).length;
  return [
    ['Reading now', n('reading')],
    ['Next up', n('want')],
    ['Read', n('read')],
  ];
}
