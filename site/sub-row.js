// The sub-genre row on genre pages (Juno, #658). A classic script, not a module: the page loads it right after the
// opener that holds the row (scripts/gallery-subject.mjs), so the row is placed before it first paints instead of jumping sideways once
// the deferred modules run (Vera B, VB-65). No dependencies, nothing global; same file on every page.
(() => {
  /** The sub-genre row is one scroller on phones (Juno, #658). On load the current genre or sub-genre is scrolled into
      view, with no animation and without moving the page, and a link straddles the right edge as the peek that says
      the row scrolls: 16 px showing and 16 px cut is the target, 8 and 8 the floor. Every position tried starts a link
      at the left gutter, where the snap points are, so snapping never moves the row afterwards. The gap between links
      is one value for the whole row, 16 px first, then the nearest from 12 to 24 px that gives a peek. */
  function subRow(root = document) {
    const cur = root.querySelector('.g-subs [aria-current]');
    const ul = cur && cur.closest('ul');
    if (!ul) return;
    if (!matchMedia('(max-width: 599px)').matches) {
      ul.dataset.placed = '';
      return;
    }
    let moved = false;
    for (const e of ['pointerdown', 'touchstart', 'wheel', 'keydown']) ul.addEventListener(e, () => { moved = true; }, { once: true, passive: true });
    // Measuring the row starts the loads of the faces it uses. If they are still on their way, wait for them: placed
    // in the fallback face, the row would shift when they swap in (Vera B, VB-67). The row stays unseen meanwhile,
    // for 1 s at most (gallery.css).
    void ul.scrollWidth;
    if (document.fonts && document.fonts.status !== 'loaded') {
      document.fonts.ready.then(() => {
        if (moved || ul.scrollLeft !== 0) ul.dataset.placed = '';
        else go(ul, cur, () => moved);
      });
      return;
    }
    go(ul, cur, () => moved);
  }

  function go(ul, cur, isMoved) {
    // This runs as the parser reaches it, before the row first paints (Vera B, VB-65), and a classic script there waits
    // for the stylesheets, so the row normally scrolls already (VB-63, VB-64). If it doesn't yet, try again each frame,
    // and at load as a last resort, unless the reader has moved the row by then.
    if (ul.scrollWidth > ul.clientWidth || document.readyState === 'complete') {
      place(ul, cur);
      ul.dataset.placed = '';
      return;
    }
    let done = false;
    const retry = (last) => {
      if (done || isMoved() || ul.scrollLeft !== 0) return;
      if (ul.scrollWidth > ul.clientWidth || last) {
        done = true;
        place(ul, cur);
        ul.dataset.placed = '';
      }
    };
    let frames = 0;
    const tick = () => {
      retry(false);
      if (!done && ++frames < 120) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    addEventListener('load', () => { retry(true); ul.dataset.placed = ''; }, { once: true });
  }

  /** Juno (after #733): scroll only as far as it takes to bring the current link fully into view, so the links before
      it stay as visible as they can ("All 39" was scrolled away on Design at 375). When the row starts scrolled, its
      leading edge fades (data-back, gallery.css) to say there is more to the left. */
  function place(ul, cur) {
    if (ul.scrollWidth <= ul.clientWidth) return;
    const gut = parseFloat(getComputedStyle(ul).paddingInlineStart) || 0;
    const items = [...ul.children];
    const at = items.indexOf(cur.closest('li'));
    const last = items[items.length - 1];
    const back = () => ul.toggleAttribute('data-back', ul.scrollLeft > 1);
    ul.addEventListener('scroll', back, { passive: true });
    ul.scrollLeft = 0;
    const box = ul.getBoundingClientRect();
    const end = box.right - gut;
    // Only a few pixels short: a gap down to 12 px brings the current link in without scrolling at all.
    for (const g of [16, 15, 14, 13, 12]) {
      ul.style.columnGap = `${g}px`;
      if (cur.getBoundingClientRect().right <= end + 1) break;
    }
    if (cur.getBoundingClientRect().right > end + 1) ul.style.columnGap = '';
    const fitGap = ul.style.columnGap;
    const curRight = cur.getBoundingClientRect().right;
    if (curRight <= end + 1) {
      // In view as it is: no scroll. Try a gap from 12 to 24 px, then up to 40, that makes a link peek at the right
      // edge, 16 px showing and 16 cut, 8 and 8 the floor, so the row reads as one that scrolls (Juno, #658).
      const peeks = (min) => {
        const r = ul.getBoundingClientRect();
        return items.some((x) => { const q = x.getBoundingClientRect(); return q.left <= r.right - min && q.right >= r.right + min; });
      };
      const fitsIn = () => cur.getBoundingClientRect().right <= end + 1;
      for (const min of [16, 8])
        for (const g of [16, 15, 17, 14, 18, 13, 19, 12, 20, 21, 22, 23, 24, ...(min === 8 ? [25, 26, 28, 30, 32, 36, 40] : [])]) {
          ul.style.columnGap = `${g}px`;
          if (fitsIn() && peeks(min)) return back();
        }
      ul.style.columnGap = fitGap;
      return back();
    }
    // Scrolled just far enough that the current link ends at the gutter, and a little more if that lets the next link
    // peek 16 px (never more than 24 px extra). Snapping waits until the reader touches the row, or it would pull the
    // row to the next snap point and hide more than it must.
    let to = Math.ceil(curRight - end);
    const next = items[at + 1];
    if (next) {
      const peek = Math.ceil(next.getBoundingClientRect().left + 16 - box.right);
      if (peek > to && peek - to <= 24) to = peek;
    }
    const room = ul.scrollWidth - ul.clientWidth;
    if (to > room) last.style.paddingInlineEnd = `${gut + to - room}px`;
    ul.style.scrollSnapType = 'none';
    ul.scrollLeft = to;
    back();
    const snap = () => { ul.style.scrollSnapType = ''; };
    for (const e of ['pointerdown', 'touchstart', 'wheel', 'keydown']) ul.addEventListener(e, snap, { once: true, passive: true });
  }

  subRow();
})();
