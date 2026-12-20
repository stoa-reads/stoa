// The club's year in review (the owner, 15:33Z Dec 20 2026), at /club/year (/clubs/<id>/year on stoareads.com): the books the
// club read that year, its favourite, the book that divided it most, how often it met and who suggested its reads. The
// member's own Year in review on My Shelf (library/year-review.js) is the model: the same window on Home, the same
// share sheet, and an image drawn here on a canvas that leaves the browser only when the member shares or saves it.
//
// Privacy: the page shows only what the club's pages already show members (GET /api/club/year holds back a sealed
// book's average, and a sealed book is never the favourite or the split). The image names no member and no rating:
// the club's name, the year, how many books and meetings, and the favourite's title only if the member ticks it.
// No inline styles (CSP style-src 'self').

import { h, api } from './ui.js';
import { cover, byline } from './cover.js';
import { clubLaurels } from './talk.js';

const n = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
/** "Zero to One" from "Zero to One: Notes on Startups". */
const short = (t) =>
  String(t || '')
    .split(':')[0]
    .trim();
const laurels = (v) => `${v} ${v === 1 ? 'laurel' : 'laurels'}`;
/** A club average to one decimal everywhere: "4.0", not "4" (Juno, #26). */
const one = (v) => Number(v).toFixed(1);
/** "History, Business and Psychology". */
const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** The year the porch's card offers, as the member's own review counts it: this year in December, last until Jan 15. */
export function reviewYear(now = new Date()) {
  const m = now.getMonth();
  if (m === 11) return now.getFullYear();
  if (m === 0 && now.getDate() <= 15) return now.getFullYear() - 1;
  return null;
}

/** The porch's card, from December 1 to January 15 once the club has read a book: one line and the way in. */
export function clubYearCard(books, now = new Date()) {
  const year = reviewYear(now);
  if (!year || !books.some((b) => b.status === 'read')) return null;
  return h(
    'section',
    { class: 'card cy-card' },
    h('h2', {}, `Our ${year} in books`),
    h('p', { class: 'muted' }, 'What we read, our favourite and the book that divided us most.'),
    h('a', { href: '/club/year', 'data-link': true, class: 'button secondary small' }, 'See our year'),
  );
}

// ---- The image -------------------------------------------------------------------------------------------------------
const W = 1080;
const H = 1350;

function wrap(ctx, text, max) {
  const out = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= max || !line) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out;
}

/** The plain lines the image says, in order (also its text for a screen reader). */
export function imageLines(r, { withFavourite = false } = {}) {
  const fav = withFavourite && r.favourite ? r.books.find((b) => b.id === r.favourite.bookId) : null;
  return {
    club: r.club.name,
    title: `Our ${r.year} in books`,
    count: r.count,
    meetings: r.meetings ? n(r.meetings, 'meeting') : '',
    favourite: fav ? short(fav.title) : '',
    favouriteBy: fav ? fav.authors?.[0] || '' : '',
  };
}

/**
 * Draws the year on a 1080 by 1350 canvas: the wordmark, the club, the year, how many books and meetings and, if
 * chosen, the favourite's title. Ink on paper whatever the page's theme, and no covers (they'd taint the canvas).
 */
export async function drawClubYear(canvas, r, { withFavourite = false } = {}) {
  const L = imageLines(r, { withFavourite });
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const serif = 'Newsreader, "Newsreader Fallback", Georgia, serif';
  const sans = '"Public Sans", "Public Sans Fallback", Arial, sans-serif';
  try {
    await Promise.all([document.fonts.load('500 120px Newsreader'), document.fonts.load('400 40px "Public Sans"')]);
  } catch {}
  const ink = '#15171c';
  const mut = '#5a606b';
  const rule = '#d9d9d2';
  ctx.fillStyle = '#fbfbf9';
  ctx.fillRect(0, 0, W, H);
  const x = 96;
  const max = W - x * 2;
  ctx.fillStyle = ink;
  ctx.font = `500 44px ${serif}`;
  ctx.fillText('StoaReads', x, 140);
  ctx.fillStyle = rule;
  ctx.fillRect(x, 186, max, 2);

  let y = 330;
  ctx.fillStyle = ink;
  ctx.font = `500 64px ${serif}`;
  const name = wrap(ctx, L.club, max);
  if (name.length > 2) name[1] = `${name[1].replace(/\s+\S*$/, '')}…`;
  name.slice(0, 2).forEach((line, i) => {
    if (i) y += 76;
    ctx.fillText(line, x, y);
  });
  y += 72;
  ctx.fillStyle = mut;
  ctx.font = `400 44px ${sans}`;
  ctx.fillText(L.title, x, y);
  y += 200;
  ctx.fillStyle = ink;
  ctx.font = `500 172px ${serif}`;
  ctx.fillText(String(L.count), x, y);
  const nW = ctx.measureText(String(L.count)).width;
  ctx.font = `400 56px ${sans}`;
  ctx.fillText(L.count === 1 ? 'book read' : 'books read', x + nW + 28, y);
  if (L.meetings) {
    y += 84;
    ctx.fillStyle = mut;
    ctx.font = `400 44px ${sans}`;
    ctx.fillText(`Over ${L.meetings}`, x, y);
  }
  if (L.favourite) {
    y += 56;
    ctx.fillStyle = rule;
    ctx.fillRect(x, y, max, 2);
    y += 88;
    ctx.fillStyle = mut;
    ctx.font = `400 40px ${sans}`;
    ctx.fillText('Club favourite', x, y);
    y += 96;
    ctx.fillStyle = ink;
    ctx.font = `500 76px ${serif}`;
    const t = wrap(ctx, L.favourite, max);
    if (t.length > 2) t[1] = `${t[1].replace(/[\s,;:]+\S*$/, '')}…`;
    t.slice(0, 2).forEach((line, i) => {
      if (i) y += 86;
      ctx.fillText(line, x, y);
    });
    if (L.favouriteBy) {
      y += 70;
      ctx.fillStyle = mut;
      ctx.font = `400 40px ${sans}`;
      ctx.fillText(L.favouriteBy, x, y);
    }
  }
  ctx.fillStyle = mut;
  ctx.font = `400 36px ${sans}`;
  ctx.fillText('stoareads.com', x, H - 96);
  return canvas;
}

function shareSheet(r, opener) {
  let withFavourite = false;
  const canvas = h('canvas', { class: 'lib-yr-img', role: 'img', 'aria-label': '' });
  const status = h('p', { class: 'lib-gs-status', role: 'status', 'aria-live': 'polite' });
  const label = () => {
    const L = imageLines(r, { withFavourite });
    canvas.setAttribute(
      'aria-label',
      [
        `${L.club}: ${L.title}. ${n(L.count, 'book')} read.`,
        L.meetings ? `Over ${L.meetings}.` : '',
        L.favourite ? `Club favourite: ${L.favourite}.` : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
  };
  const redraw = () => drawClubYear(canvas, r, { withFavourite }).then(label);
  const tick = h('input', { type: 'checkbox', id: 'cy-fav', class: 'lib-yr-cb' });
  tick.addEventListener('change', () => {
    withFavourite = tick.checked;
    redraw();
  });
  const blob = () => new Promise((res) => canvas.toBlob(res, 'image/png'));
  const file = `stoa-club-${r.year}-in-books.png`;
  const save = (b) => {
    const url = URL.createObjectURL(b);
    const a = h('a', { href: url, download: file });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    status.textContent = 'Image saved.';
  };
  const go = h('button', { type: 'button', class: 'lib-gs-go' }, 'Share image');
  go.addEventListener('click', async () => {
    status.textContent = '';
    const b = await blob();
    if (!b) return (status.textContent = 'Couldn’t make the image. Try again.');
    const f = new File([b], file, { type: 'image/png' });
    if (navigator.canShare?.({ files: [f] })) {
      try {
        await navigator.share({ files: [f], title: `${r.club.name}: our ${r.year} in books` });
        status.textContent = 'Shared.';
      } catch (e) {
        if (e?.name !== 'AbortError') status.textContent = 'Couldn’t open sharing. Save the image instead.';
      }
      return;
    }
    save(b);
  });
  const saveBtn = h('button', { type: 'button', class: 'lib-text lib-yr-save' }, 'Save image');
  saveBtn.addEventListener('click', async () => {
    const b = await blob();
    if (b) save(b);
  });
  const dialog = h(
    'dialog',
    { class: 'lib-sheet lib-gs lib-yr-sheet', 'aria-labelledby': 'cy-sh' },
    h('span', { class: 'lib-gs-grab', 'aria-hidden': 'true' }),
    h('h2', { class: 'lib-gs-h', id: 'cy-sh' }, `Share our ${r.year}`),
    h('p', { class: 'lib-gs-sub' }, 'An image with the club’s name and how much you read. No one’s name or rating is on it.'),
    canvas,
    r.favourite
      ? h(
          'label',
          { class: 'lib-yr-opt', for: 'cy-fav' },
          tick,
          h('span', {}, 'Include our favourite', h('small', {}, 'Only the title is added, never the ratings.')),
        )
      : null,
    status,
    h('div', { class: 'lib-yr-acts' }, go, saveBtn),
  );
  dialog.addEventListener('click', (e) => e.target === dialog && dialog.close());
  dialog.addEventListener('close', () => {
    dialog.remove();
    opener?.focus?.();
  });
  document.body.append(dialog);
  dialog.showModal();
  redraw();
  go.focus();
}

// ---- The page --------------------------------------------------------------------------------------------------------

/** One book as a row: its cover, title and author, and a line under them. */
function bookRow(b, ...lines) {
  return h(
    'a',
    { href: `/books/${b.id}`, 'data-link': true, class: 'cy-book' },
    cover(b, 'M'),
    h('span', { class: 'cy-book-text' }, h('strong', {}, b.title), h('span', { class: 'muted' }, byline(b)), ...lines),
  );
}

const monthOf = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'long' });

export async function clubYearPage(me, { render }) {
  const asked = new URLSearchParams(location.search).get('year');
  const r = await api('GET', `/api/club/year${asked && /^\d{4}$/.test(asked) ? `?year=${asked}` : ''}`);
  const byId = new Map(r.books.map((b) => [b.id, b]));
  const others = r.years.filter((y) => y !== r.year);
  const years = others.length
    ? h(
        'p',
        { class: 'cy-years muted' },
        'Other years: ',
        others.flatMap((y, i) => [i ? ', ' : null, h('a', { href: `/club/year?year=${y}`, 'data-link': true }, String(y))]),
      )
    : null;

  if (!r.count) {
    render(
      h(
        'section',
        { class: 'narrow cy' },
        h('h1', {}, `Our ${r.year} in books`),
        h(
          'p',
          { class: 'lede' },
          `The club hasn’t finished a book in ${r.year} yet. Each one the club reads and meets about shows here.`,
        ),
        h('p', {}, h('a', { href: '/shelf', 'data-link': true, class: 'button secondary' }, 'See our shelf')),
        years,
      ),
    );
    return;
  }

  const share = h('button', { type: 'button', class: 'button secondary small cy-share' }, 'Share');
  share.addEventListener('click', () => shareSheet(r, share));

  const facts = [
    [String(r.count), r.count === 1 ? 'book read' : 'books read'],
    r.meetings ? [String(r.meetings), r.meetings === 1 ? 'meeting' : 'meetings'] : null,
    r.turnout ? [String(r.turnout.average), 'at a typical meeting'] : null,
    r.pages ? [r.pages.toLocaleString('en-US'), 'pages'] : null,
    r.joined ? [String(r.joined), r.joined === 1 ? 'new member' : 'new members'] : null,
  ].filter(Boolean);

  const fav = r.favourite && byId.get(r.favourite.bookId);
  const split = r.split && byId.get(r.split.bookId);

  render(
    h(
      'section',
      { class: 'cy' },
      h('div', { class: 'cy-top' }, h('h1', {}, `Our ${r.year} in books`), share),
      h(
        'dl',
        { class: 'cy-facts' },
        facts.map(([v, k]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))),
      ),
      h(
        'div',
        { class: 'cy-grid' },
        fav
          ? h(
              'section',
              { class: 'card cy-pick' },
              h('h2', {}, 'Club favourite'),
              bookRow(
                fav,
                clubLaurels(r.favourite.average, `Club average ${one(r.favourite.average)} out of 5 laurels`),
                h('span', { class: 'muted' }, `${one(r.favourite.average)} from ${n(r.favourite.ratings, 'rating')}`),
              ),
            )
          : null,
        split
          ? h(
              'section',
              { class: 'card cy-pick' },
              h('h2', {}, 'Most divided'),
              bookRow(split, h('span', { class: 'muted' }, `Ratings ran from ${laurels(r.split.low)} to ${r.split.high}`)),
            )
          : null,
        r.suggesters.length
          ? h(
              'section',
              { class: 'card cy-who' },
              h('h2', {}, 'Who suggested them'),
              h(
                'ul',
                {},
                r.suggesters.map((s) =>
                  h(
                    'li',
                    {},
                    h('strong', {}, s.name),
                    ' ',
                    h(
                      'span',
                      { class: 'muted' },
                      `${n(s.bookIds.length, 'book')}: `,
                      andList(s.bookIds.map((id) => short(byId.get(id)?.title))),
                    ),
                  ),
                ),
              ),
            )
          : null,
      ),
      h(
        'section',
        { class: 'cy-all' },
        h('h2', {}, 'Every book we read'),
        h(
          'ol',
          { class: 'cy-list' },
          r.books.map((b) =>
            h(
              'li',
              {},
              bookRow(
                b,
                h('span', { class: 'muted' }, `Read in ${monthOf(b.readAt)}`),
                b.ratingsSealed
                  ? h('span', { class: 'muted' }, 'Ratings sealed until the reveal')
                  : b.average !== null
                    ? h('span', { class: 'muted' }, `Club average ${one(b.average)}`)
                    : null,
              ),
            ),
          ),
        ),
        r.sealed
          ? h(
              'p',
              { class: 'muted cy-note' },
              r.sealed === 1
                ? 'One book’s ratings are still sealed. It can be the favourite once an organizer reveals them.'
                : `${r.sealed} books’ ratings are still sealed. They can be the favourite once an organizer reveals them.`,
            )
          : null,
      ),
      years,
    ),
  );
}
