// The measuring page for the v3 shelf (SPEC-SHELF-v3 §7). Not shipped: it lives under test/ and is served only by a
// local static server. ?n=2000 books, ?sort=year|recent, ?years=16, ?t=dark|light, ?covers=0 for no face-out covers.
// The books are made up here (titles from a fixed list, steady page counts), so a run is the same every time.

import { shelf3 } from '/public/library/shelf3/shelf3.js';

const q = new URLSearchParams(location.search);
const n = Number(q.get('n') ?? 300);
const years = Number(q.get('years') ?? (n >= 600 ? 16 : n ? 8 : 3));
if (q.get('t')) document.documentElement.dataset.theme = q.get('t');

const TITLES = [
  ['The Beginning of Infinity: Explanations That Transform the World', 'David Deutsch'],
  ['Thinking, Fast and Slow', 'Daniel Kahneman'],
  ['SPQR: A History of Ancient Rome', 'Mary Beard'],
  ['The Making of the Atomic Bomb', 'Richard Rhodes'],
  ['Gödel, Escher, Bach: An Eternal Golden Braid', 'Douglas R. Hofstadter'],
  ['A Short History of Nearly Everything', 'Bill Bryson'],
  ['The Power Broker: Robert Moses and the Fall of New York', 'Robert A. Caro'],
  ['Meditations', 'Marcus Aurelius'],
  ['An Inquiry into the Nature and Causes of the Wealth of Nations', 'Adam Smith'],
  ['The Structure of Scientific Revolutions', 'Thomas S. Kuhn'],
  ['Why Nations Fail', 'Daron Acemoglu'],
  ['Extraordinary Popular Delusions and the Madness of Crowds', 'Charles Mackay'],
  ['High Output Management', 'Andrew S. Grove'],
  ['The Innovator’s Dilemma', 'Clayton M. Christensen'],
  ['Seeing Like a State', 'James C. Scott'],
  ['The Dream Machine', 'M. Mitchell Waldrop'],
  ['Antifragile: Things That Gain from Disorder', 'Nassim Nicholas Taleb'],
  ['Zero to One', 'Peter Thiel'],
  ['The Emperor of All Maladies', 'Siddhartha Mukherjee'],
  ['Endurance', 'Alfred Lansing'],
  ['On Liberty', 'John Stuart Mill'],
  ['The Selfish Gene', 'Richard Dawkins'],
  ['Poor Charlie’s Almanack', 'Charles T. Munger'],
];
const books = Array.from({ length: n }, (_, i) => {
  const [title, author] = TITLES[i % TITLES.length];
  return { id: `m${i.toString(36)}k${(i * 7919) % 1000}`, title, authors: [author], pages: 160 + ((i * 137) % 620), n: i };
});
const per = Math.ceil(n / years) || 1;
const groups = [];
books.forEach((b, i) => {
  const y = String(2026 - Math.floor(i / per));
  (groups.find((g) => g.label === y) || groups[groups.push({ label: y, books: [] }) - 1]).books.push(b);
});

// A cover with no network: a small picture made here, so face-out books cost what a real image costs to draw.
const cover = (b) => {
  if (q.get('covers') === '0' || b.n % 7 === 3) return null;
  const hue = (b.n * 47) % 360;
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="hsl(${hue} 35% 30%)"/><rect x="20" y="40" width="160" height="6" fill="hsl(${hue} 30% 80%)"/><rect x="20" y="60" width="110" height="6" fill="hsl(${hue} 30% 80%)"/></svg>`,
  )}`;
};

// Script time of the shelf's own drawing: its ResizeObserver callback is where it plans and makes the shelves, so
// time spent inside it (and inside the call that makes the shelf) is the "first draw" and "open a year" script time.
window.__script = 0;
window.__shift = 0;
const RO = window.ResizeObserver;
window.ResizeObserver = class extends RO {
  constructor(fn) {
    super((...a) => {
      const t = performance.now();
      fn(...a);
      window.__script += performance.now() - t;
    });
  }
};
new PerformanceObserver((list) => {
  // Only the shelf's own movement counts: this page's heading moves a few px when its font arrives.
  for (const e of list.getEntries())
    if (!e.hadRecentInput && e.sources.some((s) => s.node && (s.node.parentElement || s.node).closest?.('.s3')))
      window.__shift += e.value;
}).observe({ type: 'layout-shift', buffered: true });

// ?io=0: every shelf made at once and none emptied, to tell the cost of drawing from the cost of making.
if (q.get('io') === '0') window.IntersectionObserver = undefined;

const opened = [];
const t0 = performance.now();
const el = shelf3({
  books,
  groups: q.get('sort') === 'recent' ? null : groups,
  label: 'Read',
  coverOf: cover,
  onOpen: (book, spine, settle) => {
    opened.push(book.id);
    window.__opened = { id: book.id, at: performance.now() };
    setTimeout(settle, 600);
  },
  onAdd: () => (window.__add = true),
  find: q.get('find') === '1',
});
window.__script += performance.now() - t0;
document.getElementById('shelf').append(el);
// No count with no books (§2).
document.getElementById('count').textContent = n ? `${n.toLocaleString('en')} ${n === 1 ? 'book' : 'books'}` : '';
// The shelf draws in the same frame it is given its width; two frames later it is on screen.
requestAnimationFrame(() =>
  requestAnimationFrame(() => {
    window.__draw = performance.now() - t0;
    document.body.dataset.ready = '1';
  }),
);
