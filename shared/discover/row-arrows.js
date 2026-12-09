// Previous and Next for the sideways rows (UX-AUDIT-2 PL15), canonical for stoareads.com and the app. At 900 px and
// up, with a pointer that hovers, every row that scrolls sideways gets two 44 px round icon buttons in its head, right
// of "See all". Each moves by the whole tiles that fit and is disabled at its end; both are hidden while the row
// fits. On touch nothing is added: swiping with snap stays. The styles are in menu.css (.row-arrows).
// A row is a section's .sec-h and the first list under that section that scrolls sideways (overflow-x auto or scroll).
// Rows that already draw their own arrows (the Gallery's .rail-arrows) are left alone.

export const ROW_ARROWS_MEDIA = '(min-width: 900px) and (hover: hover)';

const CHEVRON = (d) =>
  `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const PREV = CHEVRON('M12.5 4.5 7 10l5.5 5.5');
const NEXT = CHEVRON('M7.5 4.5 13 10l-5.5 5.5');

const scrolls = (el) => /^(auto|scroll)$/.test(getComputedStyle(el).overflowX);

/** The sideways list a row head belongs to, or null. */
export function rowOf(head) {
  const sec = head.closest('section');
  if (!sec || sec.querySelector('.rail-arrows')) return null;
  for (const el of sec.querySelectorAll('ul, ol')) if (!head.contains(el) && scrolls(el)) return el;
  return null;
}

/** Adds the buttons to one row head; returns a function that removes them again. */
export function addArrows(head, row, win = globalThis) {
  const name = (head.querySelector('h2, h3')?.textContent || '').trim();
  const box = head.ownerDocument.createElement('span');
  box.className = 'row-arrows';
  box.hidden = true;
  box.innerHTML = `<button type="button" class="row-arrow" data-dir="-1">${PREV}</button><button type="button" class="row-arrow" data-dir="1">${NEXT}</button>`;
  const [prev, next] = box.querySelectorAll('button');
  prev.setAttribute('aria-label', name ? `Previous: ${name}` : 'Previous');
  next.setAttribute('aria-label', name ? `Next: ${name}` : 'Next');
  const update = () => {
    const max = row.scrollWidth - row.clientWidth;
    box.hidden = max <= 1;
    prev.disabled = row.scrollLeft <= 1;
    next.disabled = row.scrollLeft >= max - 1;
    // While there's more to the right, the row's edge fades on a wide screen (rails.css), so the part-shown tile reads
    // as more to come and not as a tile cut off (UX audit Dec 9).
    row.toggleAttribute?.('data-more', max > 1 && row.scrollLeft < max - 1);
  };
  const still = () => win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // A press moves by the whole tiles that fit (tile plus gap), so it lands with a tile's start on the left edge (Juno).
  // Only the last press to the end may leave part of a tile at the left.
  const step = (e) => {
    const dir = Number(e.currentTarget.dataset.dir);
    const behavior = still() ? 'auto' : 'smooth';
    const [a, b] = row.children || [];
    const pitch = a && b ? b.offsetLeft - a.offsetLeft : 0;
    if (pitch <= 0) return row.scrollBy({ left: dir * row.clientWidth, behavior });
    const n = Math.max(1, Math.floor((row.clientWidth + 1) / pitch));
    const at = dir > 0 ? Math.floor((row.scrollLeft + 1) / pitch) : Math.ceil((row.scrollLeft - 1) / pitch);
    const max = row.scrollWidth - row.clientWidth;
    row.scrollTo({ left: Math.max(0, Math.min(max, (at + dir * n) * pitch)), behavior });
  };
  prev.addEventListener('click', step);
  next.addEventListener('click', step);
  row.addEventListener('scroll', update, { passive: true });
  const ro = win.ResizeObserver ? new win.ResizeObserver(update) : null;
  ro?.observe(row);
  head.append(box);
  head.classList.add('has-arrows');
  update();
  return () => {
    ro?.disconnect();
    row.removeEventListener('scroll', update);
    box.remove();
    head.classList.remove('has-arrows');
  };
}

/** Wires every row head under `root`, and follows the media query: on at desktop with hover, off otherwise. */
export function wireRowArrows(root = document, win = globalThis) {
  const mq = win.matchMedia?.(ROW_ARROWS_MEDIA);
  if (!mq) return;
  let undo = [];
  const on = () => {
    for (const head of root.querySelectorAll('.sec-h')) {
      if (head.querySelector('.row-arrows')) continue;
      const row = rowOf(head);
      if (row) undo.push(addArrows(head, row, win));
    }
  };
  const off = () => {
    for (const u of undo) u();
    undo = [];
  };
  const sync = () => (mq.matches ? on() : off());
  mq.addEventListener?.('change', sync);
  sync();
  // Rows drawn later (Discover draws some in the browser) get theirs once they arrive.
  let queued = false;
  const later = () => {
    if (queued || !mq.matches) return;
    queued = true;
    win.requestAnimationFrame(() => {
      queued = false;
      on();
    });
  };
  if (win.MutationObserver) new win.MutationObserver(later).observe(root.body || root, { childList: true, subtree: true });
}
