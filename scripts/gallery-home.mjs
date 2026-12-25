// The Gallery Home at / (DESIGN-C §4.1; WS-19, Iris). Built only with STOA_GALLERY=1. Six sections in
// order: hero, Picks, Browse by subject, Collections, New in the catalogue, Spotlight. A section
// with nothing to show is left out (the rail rule), and no book is ever shown without a verified cover.

import { COVER_CREDIT } from './covers.mjs';
import { coverHtml } from './gallery.mjs';
import { heroSearch } from './gallery-browse.mjs';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const books = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'book' : 'books'}`;

export const PICKS_MAX = 12;
export const NEW_MAX = 12;
export const H1 = 'Where great minds meet.';
export const LEDE = 'Every pick comes with a reason to read it, and the prize or expert behind it.';

/** Which pick the Spotlight shows: one per UTC day, the same for every visit and cache on that day. */
export function spotlightIndex(day, n) {
  if (!n) return -1;
  const d = Math.floor(Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`) / 86400000);
  return Number.isFinite(d) ? ((d % n) + n) % n : 0;
}

const tile = (r, why = false, first = false) =>
  `<li class="tile"><a class="tile-a" href="${esc(r.path)}">${coverHtml({ src: r.coverSrc, title: r.title, by: r.by, priority: first })}<h3>${esc(r.title)}</h3><p class="by">${esc(r.by)}</p>${
    why && r.why ? `<p class="why">${esc(r.why)}</p>` : ''
  }</a></li>`;

function rail({ id, title, rows, why = false, href = '', label = '', priority = false }) {
  if (!rows.length) return '';
  const many = rows.length > 5;
  const arrows = many
    ? `<div class="rail-arrows"><button type="button" aria-label="Scroll ${esc(title)} back"><span aria-hidden="true">←</span></button><button type="button" aria-label="Scroll ${esc(title)} on"><span aria-hidden="true">→</span></button></div>`
    : '';
  const link = href ? `<a class="lnk" href="${esc(href)}">${esc(label)}</a>` : '';
  return `
        <section class="w sec" aria-labelledby="${id}-title"${many ? ' data-rail' : ''}>
          <div class="sec-h"><h2 id="${id}-title">${esc(title)}</h2>${link || arrows ? `<div class="sec-tools">${link}${arrows}</div>` : ''}</div>
          <ul class="rail${many ? '' : ' few'}${why ? ' rail-why' : ''}" role="list">${rows.map((r, i) => tile(r, why, priority && i === 0)).join('')}</ul>
        </section>`;
}

/**
 * The page's <main>.
 * - `count`: every searchable book (the same number as /browse).
 * - `picks`: picks with a verified cover, in data order: { id, title, by, year, why, proof, subject, coverSrc, path }.
 * - `subjects`: the 12 with their shelf counts ([{ id, label, n }]).
 * - `collections`: cards ({ href, title, reason, covers: [{ src, title }] }); none until those pages exist.
 * - `fresh`: the newest shelved books with covers ({ title, by, coverSrc, path }).
 * - `day`: the build's UTC date, which picks the Spotlight.
 * - `picksHref`: the "All picks" link, once /collection/picks exists.
 */
export function homeMain({ count, picks = [], subjects = [], collections = [], fresh = [], day, picksHref = '' }) {
  const withCover = picks.filter((p) => p.coverSrc);
  const fan = withCover.slice(0, 3);
  const shown = subjects.filter((s) => s.n > 0);
  // The Spotlight's why line is shown whole: one that speaks of clubs would break WS-23 (no clubs on .com's Home).
  const spotPool = withCover.filter((p) => !/club/i.test(p.why || ''));
  const spot = spotPool[spotlightIndex(day, spotPool.length)];
  const fresher = fresh.filter((r) => r.coverSrc).slice(0, NEW_MAX);
  return `    <main id="main" class="home">
      <section class="band"><div class="w hero">
        <div class="hero-t"><h1 id="title">${H1}</h1><p class="lede">${LEDE}</p>
        ${heroSearch({ count, id: 'home-q' })}</div>${
          fan.length === 3
            ? `
        <div class="fan" aria-hidden="true">${fan.map((p, i) => `<a class="fan-i f${i}" href="${esc(p.path)}" tabindex="-1">${coverHtml({ src: p.coverSrc, title: p.title, by: p.by, width: 220 }).replace(/alt="[^"]*"/, 'alt=""')}</a>`).join('')}</div>`
            : ''
        }
      </div></section>${rail({ id: 'picks', title: 'Picks', rows: withCover.slice(0, PICKS_MAX), why: true, href: picksHref, label: 'All picks', priority: true })}${
        shown.length
          ? `
        <section class="w sec" aria-labelledby="subjects-title">
          <div class="sec-h"><h2 id="subjects-title">Browse by subject</h2></div>
          <ul class="subj subj-n" role="list">${shown.map((s) => `<li><a href="/subject/${esc(s.slug || s.id)}">${esc(s.label)}<span>${books(s.n)}</span></a></li>`).join('')}</ul>
        </section>`
          : ''
      }${
        collections.length
          ? `
        <section class="w sec" id="collections" aria-labelledby="colls-title">
          <div class="sec-h"><h2 id="colls-title">Collections</h2></div>
          <ul class="colls" role="list">${collections
            .map(
              (c) =>
                `<li><a class="coll" href="${esc(c.href)}"><span class="coll-s" aria-hidden="true">${c.covers
                  .filter((x) => x.src)
                  .slice(0, 3)
                  .map((x) => coverHtml({ src: x.src, title: x.title, by: x.by, width: 56 }).replace(/alt="[^"]*"/, 'alt=""'))
                  .join('')}</span><span class="coll-t">${esc(c.title)}</span><span class="coll-r">${esc(c.reason)}</span></a></li>`,
            )
            .join('')}</ul>
        </section>`
          : ''
      }${rail({ id: 'new', title: 'New in the catalogue', rows: fresher, href: '/browse?sort=new', label: 'Browse all' })}${
        spot
          ? `
        <section class="w sec" aria-labelledby="spot-title">
          <div class="spot spot-home">${coverHtml({ src: spot.coverSrc, title: spot.title, by: spot.by, width: 240 })}<div><p class="kick">From ${esc(spot.subject)}</p><h2 id="spot-title">${esc(spot.title)}</h2><p class="by">${esc([spot.by, spot.year].filter(Boolean).join(', '))}</p><p class="why">${esc(spot.why)}</p>${
            spot.proof ? `<p class="proof">${spot.proof}</p>` : ''
          }<a class="btn" href="${esc(spot.path)}">See the book</a></div></div>
        </section>`
          : ''
      }
        <div class="w">${COVER_CREDIT}</div>
    </main>
`;
}
