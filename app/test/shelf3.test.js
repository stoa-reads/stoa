import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ALL,
  INK_DARK,
  INK_LIGHT,
  PIGMENTS,
  bookSize,
  carving,
  contrast,
  dims,
  fitted,
  pigment,
  plan,
  topPlan,
  spineColour,
  shade,
  spineTitle,
  surname,
  LEAN,
  LEAST,
} from '../public/library/shelf3/layout.js';
import { SERIF, SANS, SANS_BOLD, textWidth } from '../public/library/shelf3/widths.js';

// The v3 shelf (sprint-4/SPEC-SHELF-v3.md, slice 2): the arithmetic that says which books stand where. The drawing
// itself is checked in a browser from test/shelf3/measure.html.

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const PHONE = 327; // a 375 px phone, less the page's own margins
const WIDE = 1286; // a 1366 px screen

// Every book in the catalog, with its real title, author and page count: 2,346 of them.
const catalog = JSON.parse(read('../public/search/books.json'))
  .chunks.flat()
  .map((r) => ({ id: r[0], title: r[1], authors: [r[2]], pages: r[10] }));

/** n books over `years` years, newest first, taken round and round the catalog. */
function shelfOf(n, years = 16) {
  const books = Array.from({ length: n }, (_, i) => ({
    ...catalog[i % catalog.length],
    id: `${catalog[i % catalog.length].id}-${i}`,
  }));
  const per = Math.ceil(n / years) || 1;
  const groups = [];
  books.forEach((b, i) => {
    const y = String(2026 - Math.floor(i / per));
    (groups.find((g) => g.label === y) || groups[groups.push({ label: y, books: [] }) - 1]).books.push(b);
  });
  return { books, groups };
}
const all = (p) => p.shelves.flatMap((s) => s.items);
const cover = () => true;

test('sizes are the spec’s (§2): shelf 178 and 226, spines 13 to 37 and 16 to 46 by page count, three heights', () => {
  assert.deepEqual([dims(PHONE).H, dims(WIDE).H, dims(599).phone, dims(600).phone], [178, 226, true, false]);
  for (const [width, lo, hi] of [
    [PHONE, 13, 37],
    [WIDE, 16, 46],
  ]) {
    const d = dims(width);
    assert.equal(bookSize({ id: 'a', pages: 90 }, d).w, lo);
    assert.equal(bookSize({ id: 'a', pages: 2000 }, d).w, hi);
    const mid = bookSize({ id: 'a' }, d).w;
    assert.ok(mid > lo && mid < hi, 'no page count: a middling book');
    const heights = new Set(catalog.slice(0, 200).map((b) => bookSize(b, d).hh));
    assert.deepEqual(
      [...heights].sort((a, b) => a - b),
      [0.86, 0.93, 1].map((k) => Math.round(d.H * k)),
    );
    for (const b of catalog) {
      const f = fitted(b, d);
      assert.ok(f.w >= lo && f.w <= hi, `${b.title}: ${f.w}`);
    }
  }
  // A book is the same book every time it is drawn.
  assert.deepEqual(bookSize(catalog[7], dims(WIDE)), bookSize({ ...catalog[7] }, dims(WIDE)));
});

test('colour (§6, §8a): a stored colour or the pigment by id, the ink with more contrast, 4.5 to 1 on the shaded spine', () => {
  assert.equal(PIGMENTS.length, 13);
  assert.equal(pigment('ab'), PIGMENTS[(97 + 98) % 13]);
  const dark = (hex, k) => shade(hex, 1 - k);
  const light = (hex, k) =>
    `#${[1, 3, 5]
      .map((i) =>
        Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k) + 255 * k)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`;
  /** The ink against the spine's base colour and against its most shaded part on the ink's weak side. */
  const reads = (got) => {
    assert.ok(contrast(got.c, got.f) >= 4.5, `${got.c} base`);
    const weakest = got.f === INK_LIGHT ? light(got.c, got.hi) : dark(got.c, got.edge);
    assert.ok(contrast(weakest, got.f) >= 4.5, `${got.c} shaded to ${weakest}`);
    assert.ok(contrast(got.c, got.f) >= contrast(got.c, got.f === INK_LIGHT ? INK_DARK : INK_LIGHT), 'the better ink');
  };
  for (const c of PIGMENTS) reads(spineColour({ id: 'x' }, c));
  const white = spineColour({ id: 'x' }, '#FFFFFF');
  assert.deepEqual([white.c, white.f], ['#ffffff', INK_DARK], 'a white cover keeps a white spine');
  assert.deepEqual([spineColour({ id: 'x' }, '#101010').c, spineColour({ id: 'x' }, '#101010').f], ['#101010', INK_LIGHT]);
  // Vera's two (FINDINGS 2): light ink on these was 3.0 and 3.2 to 1. Dark ink is the better one, and it is used.
  for (const c of ['#d87140', '#88897a']) {
    const got = spineColour({ id: 'x' }, c);
    assert.deepEqual([got.c, got.f], [c, INK_DARK]);
    reads(got);
  }
  // Whatever colour is stored, the spine that is drawn reads: a colour neither ink reaches 4.5 on gives way to the pigment.
  for (let v = 0; v < 4096; v += 7) {
    const c = `#${[(v >> 8) & 15, (v >> 4) & 15, v & 15].map((n) => (n * 17).toString(16).padStart(2, '0')).join('')}`;
    const got = spineColour({ id: 'ab' }, c);
    reads(got);
    assert.ok(got.c === c || got.c === pigment('ab'), `${c} -> ${got.c}`);
  }
  // Anything that is not a colour is never trusted into a style: the pigment is used.
  for (const bad of [null, '', 'red', '#12', '#12345g', 'url(x)', '#fff;background:url(x)'])
    assert.equal(spineColour({ id: 'ab' }, bad).c, pigment('ab'));
});

test('titles and surnames for a spine', () => {
  assert.equal(spineTitle('The Power Broker: Robert Moses and the Fall of New York'), 'The Power Broker');
  assert.equal(spineTitle('Meditations (Penguin Classics)'), 'Meditations');
  assert.equal(surname(['Martin Luther King Jr.', 'Someone Else']), 'King');
  assert.equal(surname('Mary Beard'), 'Beard');
  assert.equal(surname([]), '');
});

test('lettering (§4, §8a, §12): no title in the catalog is cut or set under 10 px, and every line fits by the measured widths', () => {
  for (const width of [PHONE, WIDE]) {
    const d = dims(width);
    let withName = 0;
    for (const b of catalog) {
      const f = fitted(b, d);
      assert.equal(f.cut, false, `${b.title} at ${width}`);
      assert.equal(f.lines.join(' '), spineTitle(b.title).split(/\s+/).join(' '), 'the whole main title, in order');
      assert.ok(f.fs >= LEAST && f.fs <= 15, `${b.title}: ${f.fs} px`);
      assert.ok(f.w <= (width === PHONE ? 37 : 46));
      const table = f.sans ? SANS_BOLD : SERIF;
      const room = f.hh - 12 - f.foot;
      for (const line of f.lines) assert.ok(textWidth(table, line, f.fs, f.sans ? 0.02 : 0) <= room, `${b.title}: "${line}"`);
      assert.ok(f.lines.length * f.fs * 1.05 <= f.w, `${b.title}: ${f.lines.length} lines in ${f.w} px`);
      if (f.author) {
        withName++;
        assert.ok(textWidth(SANS, f.author, f.afs, 0.05) <= f.foot - 26);
      }
    }
    assert.ok(withName / catalog.length > 0.8, `most spines carry the surname (${withName} of ${catalog.length} at ${width})`);
  }
  // Lines are evened out: a two-line title does not leave one short word alone when the words allow better.
  for (const width of [PHONE, WIDE]) {
    const f = fitted({ id: 'm1k919', title: 'Thinking, Fast and Slow', authors: ['Daniel Kahneman'], pages: 297 }, dims(width));
    if (f.lines.length === 2) assert.ok(f.lines[1].split(' ').length > 1, f.lines.join(' / '));
  }
  // The same answer for the same book object, without working it out twice.
  const d = dims(WIDE);
  assert.equal(fitted(catalog[3], d), fitted(catalog[3], d));
});

test('a carved block holds a year, a genre or a rating in one or two lines', () => {
  for (const width of [PHONE, WIDE]) {
    const d = dims(width);
    for (const label of [
      '2026',
      'History',
      'Biography and memoir',
      'Startups and entrepreneurship',
      '5★',
      'Not rated',
      'Other',
    ]) {
      const c = carving(label, d);
      assert.equal(c.lines.join(' '), label);
      assert.ok(c.lines.length <= 2 && c.fs >= 9, `${label}: ${JSON.stringify(c)}`);
      assert.ok(c.lines.length * c.fs * 1.1 <= d.block - 4);
    }
  }
});

test('placing (§2): nothing overlaps, nothing leaves the shelf, books keep their order', () => {
  for (const width of [PHONE, WIDE, 320, 768, 1024])
    for (const n of [2, 10, 300, 2000]) {
      const { groups, books } = shelfOf(n);
      for (const p of [plan({ groups, width, hasCover: cover }), plan({ books, width, hasCover: cover })]) {
        const d = dims(width);
        for (const s of p.shelves) {
          let edge = d.pad;
          for (const it of s.items) {
            assert.ok(it.x >= edge, `${it.kind} at ${it.x} starts before ${edge} (${n} books, ${width})`);
            edge = it.x + it.w;
          }
          assert.ok(edge <= width - d.pad, `a shelf ends at ${edge} of ${width - d.pad}`);
        }
        const ids = all(p)
          .filter((it) => it.book)
          .map((it) => it.book.id);
        assert.equal(new Set(ids).size, ids.length, 'no book twice');
        assert.equal(p.drawn, ids.length);
        assert.equal(p.total, n);
      }
    }
});

test('folding (§2): the first group gets up to 3 shelves, the second 2, later ones 1, behind an "All n" tablet', () => {
  const { groups } = shelfOf(2000);
  for (const width of [PHONE, WIDE]) {
    const p = plan({ groups, width, hasCover: cover });
    const shelvesOf = (key) => p.shelves.filter((s) => s.key === key);
    assert.equal(shelvesOf('2026').length, 3);
    assert.equal(shelvesOf('2025').length, 2);
    for (const g of groups.slice(2)) assert.equal(shelvesOf(g.label).length, 1, g.label);
    for (const g of groups) {
      const mine = shelvesOf(g.label);
      const tablets = mine.flatMap((s) => s.items).filter((it) => it.kind === 'tablet');
      assert.deepEqual(
        tablets.map((t) => [t.action, t.key, t.count]),
        [['open', g.label, g.books.length]],
      );
      assert.equal(mine[mine.length - 1].items.at(-1).kind, 'tablet', 'the tablet ends the group’s last shelf');
      assert.equal(mine[0].items[0].kind, 'block');
      // The year is said once, on its first shelf's lip; the shelves after stay plain, and its bookend stands plain
      // (Juno, slice 5 and #437).
      assert.equal(mine[0].label, `${g.label}, ${g.books.length}\u00a0books`);
      for (const sh of mine.slice(1)) assert.equal(sh.label, '');
      assert.equal(mine[0].items[0].plain, true);
    }
    // The hidden books are not in the plan at all.
    assert.ok(p.drawn < 2000 / 3);
  }
});

test('the budgets a plan can answer (§7): books in the page and page length at 2,000 books', () => {
  const { groups } = shelfOf(2000);
  // The page holds the shelves on screen and one screen each side (shelf3.js fills and empties them as the reader
  // moves), so "books in the page" is the fullest run of shelves three screens tall, plus one for a part shelf.
  const inPage = (p, screen) => {
    const span = Math.ceil((3 * screen) / p.d.bay) + 1;
    const counts = p.shelves.map((s) => s.items.filter((it) => it.book).length);
    let most = 0;
    for (let i = 0; i < counts.length; i++)
      most = Math.max(
        most,
        counts.slice(i, i + span).reduce((a, b) => a + b, 0),
      );
    return most;
  };
  const phone = plan({ groups, width: PHONE, hasCover: cover });
  const wide = plan({ groups, width: WIDE, hasCover: cover });
  assert.ok(inPage(phone, 800) <= 200, `phone holds ${inPage(phone, 800)}`);
  assert.ok(inPage(wide, 900) <= 600, `desktop holds ${inPage(wide, 900)}`);
  assert.ok((phone.shelves.length * phone.d.bay) / 800 <= 9, 'phone: 9 screens or fewer');
  assert.ok((wide.shelves.length * wide.d.bay) / 900 <= 8, 'desktop: 8 screens or fewer');
  // Even a reader who opens the longest year keeps the page that small.
  const open = plan({ groups, width: WIDE, open: new Set(['2026']), hasCover: cover });
  assert.ok(inPage(open, 900) <= 600);
});

test('opening a group shows all of it in place and ends it with "Fold"; the others stay folded', () => {
  const { groups } = shelfOf(2000);
  const p = plan({ groups, width: WIDE, open: new Set(['2019']), hasCover: cover });
  const items = all(p);
  const mine = items.filter((it) => it.book && groups.find((g) => g.label === '2019').books.includes(it.book));
  assert.equal(mine.length, 125);
  const fold = items.filter((it) => it.kind === 'tablet' && it.action === 'fold');
  assert.deepEqual(
    fold.map((t) => t.key),
    ['2019'],
  );
  assert.equal(items.filter((it) => it.kind === 'tablet' && it.action === 'open').length, groups.length - 1);
  assert.equal(items.filter((it) => it.kind === 'block' && it.label === '2019').length, 1);
});

test('a reader with few books sees full shelves in one run, with no tablet (§2)', () => {
  const { groups } = shelfOf(40, 4);
  const p = plan({ groups, width: WIDE, hasCover: cover });
  assert.equal(all(p).filter((it) => it.kind === 'tablet').length, 0);
  assert.equal(p.drawn, 40);
  // Two shelves or fewer carry no carved blocks: the label on the shelf's edge names the years (Juno, PR 298).
  assert.equal(all(p).filter((it) => it.kind === 'block').length, 0);
  assert.ok(p.shelves.length <= 2, 'not one thin shelf a year');
  for (const width of [PHONE, WIDE]) {
    const ten = plan({ groups: shelfOf(10, 5).groups, width, hasCover: cover });
    assert.equal(all(ten).filter((it) => it.kind === 'block').length, 0);
    assert.equal(ten.drawn, 10);
    // §8a 6 (Juno, PR 298): ten books are one shelf at 1366 and up to two on a phone; a cover never gives way to
    // save a shelf.
    const oneYear = plan({ groups: shelfOf(10, 1).groups, width, hasCover: cover });
    for (const q of [ten, oneYear]) {
      assert.ok(q.shelves.length <= (width === WIDE ? 1 : 2), `${q.shelves.length} shelves at ${width}`);
      assert.ok(
        all(q).some((it) => it.kind === 'face'),
        'a short shelf keeps its cover',
      );
    }
    assert.match(ten.shelves[0].label, /^2026/);
    // Longer than two shelves, every year has its block again.
    const many = plan({ groups: shelfOf(300, 8).groups, width, hasCover: cover });
    assert.ok(many.shelves.length > 2);
    assert.equal(all(many).filter((it) => it.kind === 'block').length, 8);
  }
  assert.match(p.shelves[0].label, /^2026 to 20\d\d, \d+\u00a0books$/);
  // The last book of the last shelf leans when there is room.
  const last = p.shelves.at(-1).items.at(-1);
  assert.equal(last.kind === 'spine' ? last.lean : true, true);
});

test('Recent has no groups: one run, three shelves, then "All n" (§2)', () => {
  const { books } = shelfOf(412);
  const p = plan({ books, width: WIDE, hasCover: cover });
  assert.equal(p.shelves.length, 3);
  assert.equal(all(p).filter((it) => it.kind === 'block').length, 0);
  assert.deepEqual(
    all(p)
      .filter((it) => it.kind === 'tablet')
      .map((t) => [t.action, t.key, t.count]),
    [['open', ALL, 412]],
  );
  assert.ok(p.shelves.every((s) => s.label === ''));
  const open = plan({ books, width: WIDE, open: new Set([ALL]), hasCover: cover });
  assert.equal(open.drawn, 412);
  // Opened, the run ends with the way back ("Show fewer").
  const end = open.shelves.at(-1).items.at(-1);
  assert.deepEqual([end.kind, end.action, end.key], ['tablet', 'fold', ALL]);
  assert.equal(all(open).filter((it) => it.kind === 'tablet').length, 1);
});

test('face-out books (§2): about one in six on phones and one in nine on desktop, only with a cover, only where it fits', () => {
  const { groups } = shelfOf(60, 2);
  for (const [width, every] of [
    [PHONE, 6],
    [WIDE, 9],
  ]) {
    const p = plan({ groups, width, open: new Set(['2026', '2025']), hasCover: cover });
    const faces = all(p).filter((it) => it.kind === 'face').length;
    assert.ok(faces >= 60 / every / 2 && faces <= 60 / every + 2, `${faces} of 60 at ${width}`);
    const none = plan({ groups, width, hasCover: () => false });
    assert.equal(all(none).filter((it) => it.kind === 'face').length, 0);
  }
});

test('empty and one (§2): no books is no shelf to plan; one book faces out', () => {
  assert.deepEqual(plan({ books: [], width: WIDE }).shelves, []);
  assert.equal(plan({ groups: [{ label: '2026', books: [] }], width: WIDE }).total, 0);
  const one = plan({ groups: [{ label: '2026', books: [catalog[0]] }], width: PHONE, hasCover: () => false });
  assert.deepEqual(
    one.shelves[0].items.map((it) => it.kind),
    ['face'],
    'no carved block beside one book',
  );
  assert.equal(one.shelves[0].label, '2026, 1\u00a0book');
  assert.equal(one.shelves[0].items[0].typeset, true, 'with no cover it is set in type');
});

test('flat tops and sides (§4): every spine has a top, a side only where it shows, and they stay near the book', () => {
  const { groups } = shelfOf(300);
  const pts = (str) => str.split(' ').map((p) => p.split(',').map(Number));
  for (const width of [PHONE, WIDE]) {
    const p = plan({ groups, width, hasCover: cover });
    const d = dims(width);
    for (const it of all(p).filter((x) => x.kind === 'spine')) {
      assert.match(it.top, /^(-?[\d.]+,-?[\d.]+ ?){4}$/);
      const top = pts(it.top);
      // The top starts on the spine's own top edge and goes back and up from it, never far.
      assert.deepEqual(top.slice(0, 2), [
        [it.x, d.H - it.hh],
        [it.x + it.w, d.H - it.hh],
      ]);
      for (const [x, y] of top.slice(2)) {
        assert.ok(y <= d.H - it.hh && y > d.H - it.hh - d.H * 0.4, `${y}`);
        assert.ok(x >= it.x - 30 && x <= it.x + it.w + 30);
      }
      if (it.side) for (const [x, y] of pts(it.side)) assert.ok(x >= it.x - 30 && x <= it.x + it.w + 30 && y <= d.H, `${x},${y}`);
      assert.ok(it.far >= 0);
    }
  }
});

test('a leaning book stands clear of its neighbour (§8a 1): its top never swings over the book before it', () => {
  let leans = 0;
  for (const width of [PHONE, WIDE, 768])
    for (const n of [2, 7, 10, 40, 300]) {
      const { groups, books } = shelfOf(n, 3);
      for (const p of [plan({ groups, width, hasCover: cover }), plan({ books, width, hasCover: cover })])
        for (const s of p.shelves) {
          s.items.forEach((it, i) => {
            if (!it.lean) return;
            leans++;
            const before = s.items[i - 1];
            const swing = it.hh * Math.sin((LEAN * Math.PI) / 180);
            assert.ok(it.x - swing >= before.x + before.w, `${it.x} - ${swing} over ${before.x + before.w}`);
            // Its foot, and its top right corner as it leans, stay on the shelf.
            assert.ok(it.x + it.w <= width - dims(width).pad);
            assert.equal(i, s.items.length - 1);
          });
        }
    }
  assert.ok(leans > 5, `${leans} leaning books checked`);
});

test('the drawing code keeps §4’s promises: it asks the page nothing per book, and imports only its own files', () => {
  const js = read('../public/library/shelf3/shelf3.js');
  const layout = read('../public/library/shelf3/layout.js');
  // One measurement is allowed, of the shelf itself and never of a book: drawTo on a shelf not yet measured.
  const once = 'const w = Math.round(root.getBoundingClientRect().width);';
  assert.equal(js.split('getBoundingClientRect').length - 1, 1);
  assert.ok(js.includes(`if (!width && root.isConnected) {\n      ${once}`));
  // And one read of the page's display font token (displayFamily), so a cover title's words can be measured (#546) in
  // the face once it has loaded (faceLoaded, site #653). The other two mentions only guard that the page has one.
  const font = [
    "const displayFamily = () => getComputedStyle(document.documentElement).getPropertyValue('--lib-display').trim() || 'Georgia, serif';",
    "if (!ctx || typeof getComputedStyle !== 'function') return (pen = estimate);",
    "if (typeof fonts?.load !== 'function' || typeof getComputedStyle !== 'function') return Promise.resolve();",
  ];
  assert.equal(js.split('getComputedStyle(').length - 1, 1);
  assert.equal(js.split('getComputedStyle').length - 1, 3);
  assert.ok(font.every((line) => js.includes(line)));
  assert.doesNotMatch(
    font.reduce((src, line) => src.replace(line, ''), js.replace(once, '')),
    /getBoundingClientRect|offsetWidth|offsetLeft|offsetHeight|clientWidth|scrollHeight|getComputedStyle/,
  );
  assert.doesNotMatch(layout, /document|window|getComputedStyle/);
  for (const [src, allowed] of [
    [js, ['./layout.js']],
    [layout, ['./widths.js']],
    [read('../public/library/shelf3/widths.js'), []],
  ])
    assert.deepEqual(
      [...src.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]),
      allowed,
    );
  // The sites' CSP: no markup strings and no style attributes; styles go through the CSSOM.
  assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|setAttribute\('style'/);
  // A spine is a button holding its title and surname; its top and side are two shapes in the shelf's one drawing.
  // No image ever goes on a spine.
  const spine = js.slice(js.indexOf('function spineEl('), js.indexOf('function faceEl('));
  assert.equal((spine.match(/b\.append\(/g) || []).length, 2);
  assert.equal((spine.match(/svg\('polygon'/g) || []).length, 2);
  assert.doesNotMatch(spine, /img|background-image|url\(/);
  // One shelf ahead is made before it is seen, and a shelf off screen costs nothing.
  assert.match(js, /rootMargin: '100% 0px'/);
  // A shelf that leaves is emptied; shelves that arrive are made one a frame.
  assert.match(
    js,
    /if \(x\.isIntersecting\) queue\.add\(x\.target\);\s*else \{\s*queue\.delete\(x\.target\);\s*empty\(x\.target\);/,
  );
  const css = read('../public/library/shelf3/shelf3.css');
  assert.match(css, /\.s3-bay \{[^}]*content-visibility: auto;[^}]*contain-intrinsic-size: auto var\(--bay\);/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.doesNotMatch(css, /url\(/, 'the shelf loads no file of its own');
  // Nothing on a shelf is positioned or clipped (each would be a layer of its own to paint and to hit-test).
  assert.doesNotMatch(css, /\.s3-row > \* \{[^}]*position/);
  assert.doesNotMatch(js, /clip-path|clipPath/);
  // §8a 3: the focus ring is the page's ink, 2 px, 2 px off the book, with the page's ground inside it.
  assert.match(css, /\.s3-bk:focus-visible,[^{]*\{[^}]*outline: 2px solid var\(--lib-ink, CanvasText\);\s*outline-offset: 2px;/);
  // The carved lettering reads at 4.5 to 1 on the darkest stone under it, in light and in dark.
  const token = (name, nth) => [...css.matchAll(new RegExp(`${name}: (#[0-9a-f]{6});`, 'g'))][nth][1];
  assert.ok(contrast(token('--s3-carve', 0), token('--s3-stone-dk', 0)) >= 4.5, 'light');
  assert.ok(contrast(token('--s3-carve', 1), token('--s3-stone', 1)) >= 4.5, 'dark');
  // A book's rise and fall is eased only under .s3-mv, and only without reduced motion: a transition declared at rest on
  // every book cost desktop WebKit each scrolled frame (Vera B on #420).
  const eased = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference)'));
  assert.match(
    eased,
    /^@media \(prefers-reduced-motion: no-preference\) \{\s*\.s3-bk\.s3-mv,\s*\.s3-flat polygon\.s3-mv \{\s*transition: transform 0\.14s;\s*\}\s*\.s3-fo\.s3-mv \{\s*transition: transform 0\.2s;/,
  );
  for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    if (/transition:\s*(?!none)/.test(body)) assert.match(sel, /\.s3-mv|\.s3-dragging|\.s3-pull/, sel.trim());
  assert.match(js, /moving\(b, \.\.\.flat\);/);
  // Finished stays one tap on the top shelf (§11, WS-57): a ✓ beside each Reading now cover, only when the page passes onFinish.
  const top = readFileSync(new URL('../public/library/shelf3/top.js', import.meta.url), 'utf8');
  assert.match(
    top,
    /if \(it\.part === 'reading' && onFinish\) \{\s*f\.classList\.add\('s3-fin'\);\s*row\.append\(doneEl\(it\)\);/,
  );
  assert.match(css, /\.s3-fin \.s3-ty i \{\s*padding-inline-end: 30px;/);
  assert.match(top, /setAttribute\('aria-label', `Mark \$\{it\.book\.title\} as finished`\)/);
  assert.match(css, /\.s3-done \{[^}]*width: 44px;\s*height: 44px;/);
  // While the page scrolls the books take no pointer, so a still mouse lifts nothing (Vera B on #420).
  assert.match(css, /\.s3-still \.s3-bk,\s*\.s3-still \.s3-fo \{\s*pointer-events: none;/);
  assert.match(js, /const root = el\('div', 's3'\);\n {2}stillWhileScrolling\(root\);/);
  assert.match(js, /document\.addEventListener\('scroll', on, opts\)/);
  // §8a 5: forced colours draw outlined boxes, the shelf as one line, the ring in Highlight.
  const forced = css.slice(css.indexOf('@media (forced-colors: active)'));
  assert.match(forced, /outline: 1px solid CanvasText/);
  assert.match(forced, /\.s3-lip \{[^}]*border-top: 1px solid CanvasText/);
  assert.match(forced, /outline: 2px solid Highlight/);
});

test('copy (§10): the shelf’s own strings', () => {
  const js = read('../public/library/shelf3/shelf3.js');
  assert.match(js, /`All \$\{it\.count\.toLocaleString\('en'\)\}`/);
  assert.match(js, /`Fold \$\{group\}`/);
  assert.match(js, /'Show fewer'/);
});

test('the page can ask for the shelf whole down to a place (drawTo), and Tab finds the next shelf made', () => {
  const js = read('../public/library/shelf3/shelf3.js');
  assert.match(js, /root\.drawTo = \(y\) => \{/);
  assert.match(js, /root\.addEventListener\('focusin'/);
  // A tablet is its own tab stop; the arrow keys move along the books only.
  assert.match(js, /it\.kind !== 'tablet'\) e\.tabIndex = -1/);
  assert.match(js, /const BOOKS = ':scope > button:not\(\.s3-more\)';/);
  assert.match(js, /'Add the first book you’ve read\.'/);
});

test('§8a pale spines: lightness over 0.8 marks a spine pale, with no floor and no darkening', async () => {
  const { pale } = await import('../public/library/shelf3/layout.js');
  assert.equal(pale('#ffffff'), true);
  assert.equal(pale('#dddfd4'), true); // a tinted cream stays as read, and is pale
  assert.equal(pale('#cccccc'), false); // exactly 0.8 is not over it
  assert.equal(pale('#22304f'), false);
  const white = spineColour({ id: 'x' }, '#f6f5f0');
  assert.equal(white.c, '#f6f5f0'); // drawn as read
  assert.equal(white.f, INK_DARK);
  assert.equal(white.pale, true);
  assert.equal(spineColour({ id: 'x' }, '#22304f').pale, false);
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../public/library/shelf3/shelf3.css', import.meta.url), 'utf8');
  // 1 px inside the two long sides and the foot; black at 18 percent on the light wall, 30 on the dark.
  assert.match(
    css,
    /\.s3-bk\.s3-pale \{\s*box-shadow:\s*inset 1px 0 0 var\(--s3-pale\),\s*inset -1px 0 0 var\(--s3-pale\),\s*inset 0 -1px 0 var\(--s3-pale\);/,
  );
  assert.equal(css.match(/--s3-pale: rgb\(0 0 0 \/ 0\.18\);/g)?.length, 1);
  assert.equal(css.match(/--s3-pale: rgb\(0 0 0 \/ 0\.3\);/g)?.length, 2);
  const js = readFileSync(new URL('../public/library/shelf3/shelf3.js', import.meta.url), 'utf8');
  assert.match(js, /\$\{colour\.pale \? ' s3-pale' : ''\}/);
});

test('SHELF3: the new shelf is mounted only when the server says so or this browser opted in; off is today’s shelf', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const reading = read('public/reading.js');
  assert.match(reading, /const shelf = shelf3On\(config\) \? await loadShelf3\(\)\.catch\(\(\) => null\) : null;/);
  assert.match(
    reading,
    /\.\.\.\(shelf\s*\? \{\s*shelf3: \(opts\) => shelf\.shelf3\(opts\),\s*(?:\/\/[^\n]*\s*)?shelf3Top: \(opts\) => shelf\.topShelf\(opts\),\s*coverOf: \(b\) => coverAddress\(b, 'M'\),\s*(?:\/\/[^\n]*\s*)?colourOf: \(b\) => storedColour\(shelf\.colours\[subjects\.get\(b\.id\)\?\.catalog\]\),\s*\}\s*: \{\}\)/,
  );
  // The flag's own rule, without a browser.
  const fn = reading.slice(reading.indexOf('export function shelf3On'), reading.indexOf("/** The shelf's own files"));
  const shelf3On = new Function(`${fn.replace('export function', 'return function')}`)();
  const store = (v) => ({ getItem: () => v });
  assert.equal(shelf3On({ shelf3: true }, store(null)), true);
  assert.equal(shelf3On({}, store('1')), true);
  assert.equal(shelf3On({}, store(null)), false);
  assert.equal(shelf3On({}, store('0')), false);
  assert.equal(
    shelf3On(
      {},
      {
        getItem: () => {
          throw new Error('off');
        },
      },
    ),
    false,
  );
  assert.match(read('src/api.js'), /shelf3: env\.SHELF3 === 'on',/);
  assert.match(read('wrangler.toml'), /^SHELF3 = "off"$/m);
  // Its files are kept for offline use with the rest of the shell, and the colours come from stoareads.com's file.
  const sw = read('public/sw.js');
  for (const f of [
    '/library/shelf3/shelf3.js',
    '/library/shelf3/top.js',
    '/library/shelf3/shelf3.css',
    '/library/shelf3/layout.js',
    '/library/shelf3/widths.js',
    '/library/spine-colours.json',
  ])
    assert.ok(sw.includes(`'${f}'`), f);
  assert.match(read('scripts/discover-sync.js'), /'spine-colours\.json': 'site\/spine-colours\.json',/);
});

test('drawTo measures a shelf the page has only just put in the document, so Back lands on the place', () => {
  const js = readFileSync(new URL('../public/library/shelf3/shelf3.js', import.meta.url), 'utf8');
  const body = js.slice(js.indexOf('root.drawTo = (y) => {'));
  assert.match(
    body.slice(0, 400),
    /if \(!width && root\.isConnected\) \{\s*const w = Math\.round\(root\.getBoundingClientRect\(\)\.width\);/,
  );
  assert.ok(body.indexOf('draw();') < body.indexOf("querySelectorAll('.s3-bay')"), 'drawn before the shelves are counted');
});

test('a stored colour marked pale (p) is not drawn: the book takes its pigment; an accent mark (a) changes nothing', () => {
  const reading = readFileSync(new URL('../public/reading.js', import.meta.url), 'utf8');
  const src = reading.match(/export const storedColour = (\(entry\) => \(entry\?\.c && !entry\.p \? entry\.c : null\));/);
  assert.ok(src, 'storedColour as written');
  const storedColour = new Function(`return ${src[1]}`)();
  assert.equal(storedColour({ c: '#f4f1ea', src: 'cover', k: 1, p: 1 }), null);
  assert.equal(storedColour({ c: '#c8102e', src: 'cover', k: 1, a: 1 }), '#c8102e');
  assert.equal(storedColour({ c: '#1f3a5f' }), '#1f3a5f');
  assert.equal(storedColour(undefined), null);
  assert.equal(storedColour({}), null);
});

test('opening a fold is a "show more": focus goes to the first new book with no jump, it is announced, and Fold returns to the tablet (Juno, #309)', () => {
  const js = readFileSync(new URL('../public/library/shelf3/shelf3.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/library/shelf3/shelf3.css', import.meta.url), 'utf8');
  const body = js.slice(js.indexOf('const toggle = (act, key) => {'), js.indexOf("root.addEventListener('click'"));
  // The place is found on the shelves as planned, before and after the redraw, never by measuring.
  assert.match(body, /else if \(!fold && it\.book\) before = it\.book;/);
  assert.match(body, /if \(act === 'fold'\) return isFold\(it\);/);
  assert.match(body, /to\?\.focus\(\{ preventScroll: true \}\);\s*to\?\.scrollIntoView\(\{ block: 'nearest' \}\);/);
  assert.doesNotMatch(body, /block: 'start'/);
  assert.match(
    body,
    /said\.textContent = act === 'open' && fold \? `Showing all \$\{fold\.count\.toLocaleString\('en'\)\} books\$\{group\}` : '';/,
  );
  // One polite live region, kept through every redraw and out of sight.
  assert.match(js, /said\.setAttribute\('aria-live', 'polite'\);/);
  assert.equal(js.split('root.replaceChildren(defs, said, ').length - 1, 2);
  assert.match(css, /\.s3-said,\n\.s3-vh \{[^}]*position: absolute;[^}]*clip-path: inset\(50%\);/);
});

test('the colours file is read as an object whatever it holds (Forge, #309)', () => {
  const reading = readFileSync(new URL('../public/reading.js', import.meta.url), 'utf8');
  assert.match(reading, /return \{ shelf3, topShelf, colours: colours && typeof colours === 'object' \? colours : \{\} \};/);
});

test('a fold the reader opened stays open for the visit, per shelf and order, so Back returns to a book deep in it', () => {
  const js = readFileSync(new URL('../public/library/shelf3/shelf3.js', import.meta.url), 'utf8');
  assert.match(js, /const OPENED = 'stoa\.shelf3\.open';/);
  assert.match(js, /const kept = opened\(\)\[sort\];\s*const open = new Set\(Array\.isArray\(kept\) \? kept : \[\]\);/);
  // Focus the shelf moves stops clear of the page's pinned bars (Vera, #311).
  assert.match(
    readFileSync(new URL('../public/library/shelf3/shelf3.css', import.meta.url), 'utf8'),
    /\.s3-row > button \{\s*scroll-margin-top: 30vh;\s*\}/,
  );
  assert.match(js, /sessionStorage\.setItem\(OPENED, JSON\.stringify\(\{ \.\.\.opened\(\), \[sort\]: \[\.\.\.open\] \}\)\);/);
  // Storage that is off, or holds something else, never breaks the shelf.
  const read = js.slice(js.indexOf('function opened() {'), js.indexOf('function blockEl'));
  assert.match(read, /try \{[\s\S]*sessionStorage\.getItem\(OPENED\)[\s\S]*\} catch \{\s*return \{\};/);
  assert.doesNotMatch(js, /localStorage/);
});

test('slice 3: a tapped spine turns out to its cover, a picture only, and never under reduced motion', () => {
  const js = read('../public/library/shelf3/shelf3.js');
  const css = read('../public/library/shelf3/shelf3.css');
  assert.match(js, /const back = pull\(b, book\);/);
  assert.match(js, /onOpen\(book, b, \(\) => \{\s*back\(\);/, 'the turn goes back when the sheet closes');
  assert.match(js, /matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches/);
  assert.match(js, /card\.setAttribute\('aria-hidden', 'true'\)/);
  assert.match(css, /\.s3-pull \{[^}]*pointer-events: none;/);
  assert.match(css, /\.s3-pull \{[^}]*transition:\s*transform 0\.32s/, '320 ms (§3)');
  assert.match(css, /prefers-reduced-motion: reduce\) \{[^@]*\.s3-pull \{\s*display: none;/);
});

test('slice 3: the pull-out stays on the shelf at a row end, turning from the spine (Juno, Nov 12)', () => {
  const js = readFileSync(new URL('../public/library/shelf3/shelf3.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/library/shelf3/shelf3.css', import.meta.url), 'utf8');
  assert.match(js, /Math\.max\(0, Math\.min\(mid - cw \/ 2, width - cw\)\)/);
  assert.match(js, /--ox:\$\{Math\.round\(mid - left\)\}px/);
  assert.match(css, /\.s3-pull \{[^}]*transform-origin: var\(--ox, 50%\) 100%;/);
  assert.match(js, /if \(still \|\| !it \|\| !src \|\| !b\.parentNode\) return \(\) => \{\};/, 'no cover, no card');
  assert.match(js, /\.decode\(\)[\s\S]*\.catch\(\(\) => card\.remove\(\)\)/, 'a failed cover takes the card away');
  assert.match(js, /setTimeout\(\(\) => done \|\| card\.remove\(\), 300\)/, 'a slow cover never turns late');
  assert.match(js, /root\.addEventListener\('pointerdown', warm\)/, 'the cover starts loading on press');
  assert.match(js, /if \(src\) new Image\(\)\.src = src;/, 'one spine, once');
});

test('slice 4, the top shelf (§1, §2): one shelf on desktop, two on phones; nothing overlaps; Reading now is never cut', () => {
  const books = (n, at = 0) => catalog.slice(at, at + n);
  for (const width of [288, PHONE, 600, WIDE]) {
    for (const [r, n] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [2, 7],
      [3, 30],
      [6, 2],
    ]) {
      const p = topPlan({ reading: books(r), next: books(n, 50), width });
      const at = `${width} px, ${r} reading, ${n} next`;
      if (width === WIDE && r <= 3) assert.equal(p.shelves.length, 1, `one shelf on desktop: ${at}`);
      if (p.d.phone) assert.equal(p.shelves[p.shelves.length - 1].part, 'next', at);
      // Every book being read stands somewhere, in order; Next up keeps its order and says how many it left off.
      const faces = p.shelves.flatMap((s) => s.items).filter((it) => it.kind === 'face');
      assert.deepEqual(
        faces.filter((it) => it.part === 'reading').map((it) => it.book.id),
        books(r).map((b) => b.id),
        at,
      );
      const nx = faces.filter((it) => it.part === 'next');
      assert.deepEqual(
        nx.map((it) => it.index),
        nx.map((_, i) => i),
        at,
      );
      assert.equal(nx.length + p.more, n, at);
      // A phone shows at least two Next up books when there are two (§8a, "and {n} more" for the rest).
      if (p.d.phone && n >= 2) assert.ok(nx.length >= 2, at);
      for (const s of p.shelves) {
        // In a line from the left, inside the shelf, no two overlapping; exactly one lit place for Next up.
        let edge = 0;
        for (const it of s.items) {
          assert.ok(it.x >= edge, `${at}: overlap`);
          assert.equal(it.gap, it.x - edge);
          edge = it.x + it.w;
        }
        assert.ok(edge <= width - p.d.pad + 1, `${at}: off the shelf (${edge})`);
      }
      const slots = p.shelves.flatMap((s) => s.items).filter((it) => it.kind === 'slot');
      assert.equal(slots.filter((it) => it.part === 'next').length, 1, at);
      // Reading now empty: its own lit place, wide enough for its line (§8a 6).
      assert.equal(slots.filter((it) => it.empty).length, r ? 0 : 1, at);
      // One heading each for Reading now and Next up.
      const heads = p.shelves.flatMap((s) => Object.keys(s.heads));
      assert.deepEqual(heads.sort(), ['next', 'reading'], at);
    }
  }
  // Opened ("and {n} more"): every Next up book, in order, on as many shelves as it takes, the lit place last.
  for (const width of [PHONE, WIDE]) {
    const p = topPlan({ reading: books(1), next: books(30, 50), width, all: true });
    const nx = p.shelves.flatMap((s) => s.items).filter((it) => it.part === 'next');
    assert.equal(p.more, 0);
    assert.deepEqual(
      nx.filter((it) => it.kind === 'face').map((it) => it.index),
      [...Array(30).keys()],
    );
    assert.equal(nx[nx.length - 1].kind, 'slot');
  }
});

test('slice 4, the top shelf in the page: covers are buttons named by title and author, Next up moves by keys and drag, and the words are the spec’s', () => {
  const js = read('../public/library/shelf3/top.js');
  // Imports only the shelf's own files; asks the page nothing per book (one read of the row's own box is in drawTo).
  assert.deepEqual(
    [...js.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]),
    ['./layout.js', './shelf3.js'],
  );
  assert.equal(js.split('getBoundingClientRect').length - 1, 1);
  assert.doesNotMatch(js, /offsetWidth|offsetLeft|clientWidth|getComputedStyle|innerHTML/);
  // §3: a hold of 260 ms on touch lifts a cover; a touch that moves first is a scroll; a hold with no move is a tap.
  assert.match(js, /const HOLD_MS = 260;/);
  assert.match(js, /if \(far > STILL_PX\) \{\s*clearTimeout\(press\.timer\);\s*press = null; \/\/ the reader is scrolling/);
  assert.match(js, /if \(to !== from\) onMove\?\.\(it\.book, to\);\s*else dragged = false;/);
  assert.match(js, /\{ ArrowLeft: -1, ArrowRight: 1 \}\[e\.key\]/);
  // §10's words.
  for (const s of [
    "'Add a book'",
    "'Nothing on the go.'",
    '`Started ${when}`',
    "`and ${hidden.toLocaleString('en')} more`",
    "'Show fewer'",
    "'Reading now'",
    "'Next up'",
  ])
    assert.ok(js.includes(s), s);
  // Juno's tip (#420), once, under the last shelf Next up stands on.
  assert.ok(js.includes("'Press and hold a book, then drag to reorder.'") && js.includes("'Drag a book to reorder.'"));
  assert.match(js, /if \(i === lastNext && next\.length > 1 && onMove\) \{/);
  // A cover keeps its book id, so the page keeps focus on it through a redraw (a move by the keys).
  assert.match(js, /f\.dataset\.book = it\.book\.id;/);
  const css = read('../public/library/shelf3/shelf3.css');
  // Next up covers let the page scroll under a finger until one is held; no motion under reduced motion.
  assert.match(css, /\.s3-nx \{\s*touch-action: pan-y;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.s3-drop \{\s*animation: none;/);
});

test('slice 4: the book just finished drops onto Read once, and a redraw mid-drop carries the drop on', () => {
  const js = read('../public/library/shelf3/shelf3.js');
  assert.match(js, /if \(fresh && it\.book\?\.id === \(fresh\.id \?\? fresh\)\) \{/);
  assert.match(
    js,
    /if \(fresh\.at\) e\.style\.animationDelay = `\$\{-Math\.max\(0, Date\.now\(\) - fresh\.at\)\}ms`;\s*fresh = null;/,
  );
});

test('slice 5, Find on my shelf (§2, §8a 7): an index made once, 150 ms after the last key, matches in one run of at most 3 shelves, the field never redrawn', () => {
  const js = read('../public/library/shelf3/shelf3.js');
  assert.match(js, /if \(find && total >= 10\) \{/);
  assert.match(js, /lab\.textContent = 'Find on my shelf';/);
  assert.match(js, /input\.placeholder = 'Title or author';/);
  assert.match(js, /wait = setTimeout\(run, 150\);/);
  // The index is built once, on the first search, and never per keystroke.
  assert.match(
    js,
    /index \|\|= new Map\(all\.map\(\(b\) => \[b, `\$\{b\.title \|\| ''\} \$\{names\(b\)\}`\.toLowerCase\(\)\]\)\);/,
  );
  // Matches draw as Recent does: no blocks, 3 shelves, then "All n" (open state of its own, not kept for the visit).
  assert.match(js, /plan\(\{ books: found, groups: null, width, open: foundOpen,/);
  // The count and the no-match line are in a status region; counts are singular at 1.
  assert.match(js, /status\.setAttribute\('role', 'status'\);/);
  assert.match(js, /`\$\{found\.length\.toLocaleString\('en'\)\} of \$\{countOf\(total\)\}`/);
  assert.match(js, /'No book on your shelf matches that\.'/);
  // With no match, a link on to the site's search for the words as typed, when the host gives one.
  assert.match(js, /const nothing = Boolean\(found && !found\.length && searchHref && typedAs\);/);
  assert.match(js, /a\.href = searchHref\(typedAs\);\n {6}a\.textContent = `Search Stoa for “\$\{typedAs\}”`;/);
  assert.match(js, /const countOf = \(n\) => `\$\{n\.toLocaleString\('en'\)\} \$\{n === 1 \? 'book' : 'books'\}`;/);
  // A redraw changes only the shelves' box, so typing keeps its focus.
  assert.match(
    js,
    /if \(tools\.parentNode !== root \|\| shelves\.parentNode !== root\) root\.replaceChildren\(defs, said, tools, shelves\);/,
  );
  // The plan for a find is the same arithmetic as Recent's.
  const books = catalog.slice(0, 1000);
  const p = plan({ books: books.filter((b) => /th/i.test(b.title)), groups: null, width: WIDE });
  assert.ok(p.shelves.length <= 3);
});

test('slice 5, year links (§2): with 3 or more year groups each with its block, each scrolls to its year and focuses its first book', () => {
  const js = read('../public/library/shelf3/shelf3.js');
  assert.match(
    js,
    /const show = keys\.length >= 3 && keys\.every\(\(k\) => \/\^\\d\{4\}\$\/\.test\(k\)\) && keys\.every\(\(k\) => blocks\.has\(k\)\);/,
  );
  assert.match(js, /years\.setAttribute\('aria-label', 'Jump to a year'\);/);
  assert.match(js, /bay\.scrollIntoView\(\{ block: 'start', behavior: still \? 'auto' : 'smooth' \}\);/);
  assert.match(js, /first\.focus\(\{ preventScroll: true \}\);/);
  // 44 px targets.
  const css = read('../public/library/shelf3/shelf3.css');
  assert.match(css, /\.s3-yl \{\s*min-width: 44px;\s*min-height: 44px;/);
  assert.match(css, /\.s3-find \{[^}]*height: 44px;/);
});

test('slice 5 nits: a face-out book shows its typeset title until its cover arrives, and if the cover fails', () => {
  const js = read('../public/library/shelf3/shelf3.js');
  const face = js.slice(js.indexOf('export function faceEl'), js.indexOf('const OPENED'));
  assert.match(face, /b\.append\(typeset\(\)\);\n {2}if \(src && !it\.typeset\) \{/);
  assert.match(face, /img\.addEventListener\('error', \(\) => img\.remove\(\), \{ once: true \}\);/);
  const css = read('../public/library/shelf3/shelf3.css');
  assert.match(css, /\.s3-fo img \{\n {2}position: relative;\n {2}z-index: 1;/);
  // A plain bookend carries no words.
  assert.match(js, /if \(!it\.plain\) s\.textContent = lines\.join\('\\n'\);/);
});

test('shelf v3 comes from stoareads.com: the synced copy, pinned by hash, and no hand-kept one (Forge, sync after #534)', async () => {
  const { createHash } = await import('node:crypto');
  const { existsSync } = await import('node:fs');
  const manifest = JSON.parse(read('../public/library/MANIFEST.json'));
  const files = ['layout.js', 'widths.js', 'shelf3.js', 'top.js', 'shelf3.css'];
  for (const f of files) {
    const entry = manifest.files[`shelf3/${f}`];
    assert.ok(entry, f);
    assert.equal(entry.from, `shared/library/shelf3/${f}`, f);
    const sha = createHash('sha256')
      .update(readFileSync(new URL(`../public/library/shelf3/${f}`, import.meta.url)))
      .digest('hex');
    assert.equal(sha, entry.sha256, `${f} was edited by hand: run discover-sync`);
  }
  // The old hand-kept folder is gone, and the page loads only the synced copy.
  assert.equal(existsSync(new URL('../public/shelf3/', import.meta.url)), false);
  const reading = read('../public/reading.js');
  assert.match(reading, /import\('\.\/library\/shelf3\/shelf3\.js'\)/);
  assert.match(reading, /import\('\.\/library\/shelf3\/top\.js'\)/);
  assert.match(reading, /href: '\/library\/shelf3\/shelf3\.css'/);
  assert.doesNotMatch(reading, /'\.\/shelf3\/|'\/shelf3\//);
});
