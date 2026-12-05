// Paging for long lists (Juno's catalog-scale spec §C, the GOV.UK pattern): real links, no infinite
// scroll, no "Load more". Shared by /books/new and the subject pages, so there's one paging nav.
//
// Page 1 lives at `base` itself; later pages at `${base}/page/<n>`.

export const PER_PAGE = 25;

/** The address of page n of a list that starts at base. */
export const pageHref = (base, n) => (n <= 1 ? base : `${base}/page/${n}`);

/** Which page numbers to show: first, last, current and its neighbours, with null for a gap ("…"). */
export function pageNumbers(page, pages, around = 1) {
  const keep = new Set([1, pages]);
  for (let n = page - around; n <= page + around; n++) if (n >= 1 && n <= pages) keep.add(n);
  const out = [];
  let last = 0;
  for (const n of [...keep].sort((a, b) => a - b)) {
    if (n - last > 1) out.push(null);
    out.push(n);
    last = n;
  }
  return out;
}

/**
 * The paging nav, or '' for a single page. Phones show first, previous, current, next and last; wider
 * screens one more on each side. They're two lists, and CSS shows one (the other is display: none,
 * so screen readers meet one list too).
 */
export function paging({ base, page, pages, hash = '' }) {
  if (pages <= 1) return '';
  const list = (around, cls) =>
    `<ul class="${cls}" role="list">
            ${pageNumbers(page, pages, around)
              .map((n) =>
                n === null
                  ? '<li class="paging-gap" aria-hidden="true">…</li>'
                  : `<li><a href="${pageHref(base, n)}${hash}" aria-label="Page ${n}"${n === page ? ' aria-current="page"' : ''}>${n}</a></li>`,
              )
              .join('\n            ')}
          </ul>`;
  const prev = page > 1 ? `<a class="paging-prev" href="${pageHref(base, page - 1)}${hash}" rel="prev">Previous page</a>` : '';
  const next = page < pages ? `<a class="paging-next" href="${pageHref(base, page + 1)}${hash}" rel="next">Next page</a>` : '';
  return `<nav class="paging" aria-label="Pagination">
          ${prev}
          ${list(1, 'paging-narrow')}
          ${list(2, 'paging-wide')}
          ${next}
        </nav>`;
}

/** Splits a list into pages of PER_PAGE: [[...25], [...25], ...]; an empty list is one empty page. */
export function pagesOf(list, per = PER_PAGE) {
  const out = [];
  for (let i = 0; i < list.length; i += per) out.push(list.slice(i, i + per));
  return out.length ? out : [[]];
}
