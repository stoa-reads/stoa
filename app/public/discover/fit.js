// One-line text that never wraps, never clips and has no ellipsis (house rule; Juno on #367), canonical for
// stoareads.com and the app. Two kinds of line:
//   [data-forms]   a JSON list of forms, longest first (a byline down the §7.2a ladder, bylineForms in
//                  shared/onboarding). The page draws the first, the fullest; this steps down to the first that fits.
//   .cv-none i     a typeset cover's surname: shown when it fits, hidden when it doesn't.
// Either way the line is nowrap, so its height never changes and nothing moves (CLS 0). Lines added later (Discover
// draws covers in the browser) are fitted as they arrive, and every line again on a resize and once fonts are in.

const FORMS = '[data-forms]';
const SURNAME = '.cv-none i';
const fits = (el) => el.scrollWidth <= el.clientWidth + 0.5;

const formsOf = (el) => {
  try {
    const f = JSON.parse(el.dataset.forms);
    return Array.isArray(f) && f.length && f.every((x) => typeof x === 'string') ? f : null;
  } catch {
    return null;
  }
};

/** Fits every line under `root` (an element or the document). */
export function fitLines(root = document) {
  const all = (sel) => [...(root.matches?.(sel) ? [root] : []), ...root.querySelectorAll(sel)];
  for (const el of all(FORMS)) {
    const forms = formsOf(el);
    if (!forms) continue;
    for (const [i, f] of forms.entries()) {
      if (el.textContent !== f) el.textContent = f;
      if (fits(el) || i === forms.length - 1) break;
    }
  }
  // Surnames: all the reads, then all the writes, so a page of covers lays out once.
  const surnames = all(SURNAME);
  for (const el of surnames) el.style.visibility = '';
  const over = surnames.filter((el) => !fits(el));
  for (const el of over) el.style.visibility = 'hidden';
}

let watching = false;
/** Fits the page now, again on a resize and once fonts load, and fits lines added later. Safe to call twice. */
export function watchLines(doc = document) {
  fitLines(doc);
  if (watching) return;
  watching = true;
  let queued = null;
  const later = (root) => {
    if (queued === doc) return;
    queued = queued && queued !== root ? doc : root;
    requestAnimationFrame(() => {
      const r = queued;
      queued = null;
      fitLines(r);
    });
  };
  addEventListener('resize', () => later(doc), { passive: true });
  doc.fonts?.ready.then(() => later(doc));
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.matches(`${FORMS}, ${SURNAME}`) || n.querySelector(`${FORMS}, ${SURNAME}`))) return later(doc);
  }).observe(doc.body, { childList: true, subtree: true });
}

/**
 * The names in a byline as the sites write it ("A", "A and B", "A, B and C"), for bylineForms. A byline that doesn't
 * read back the same way (a name with a comma or " and " in it) stays one name, so its only form is itself.
 */
export function namesOf(by) {
  const s = String(by || '').trim();
  if (!s) return [];
  const at = s.lastIndexOf(' and ');
  const names = at < 0 ? [s] : [...s.slice(0, at).split(', '), s.slice(at + 5)];
  const back = names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return names.every((n) => n.trim() && !n.includes(',')) && back === s ? names : [s];
}

/**
 * The home's "Try" line (SPEC-HOME §2): it never wraps and scrolls sideways, with a fade at the right edge only while
 * there's more to see. Sets data-more on each .dh-try whose list runs past its right edge (cleared at the end), and
 * data-back once it has scrolled from the start.
 */
export function watchMore(doc = document) {
  for (const box of doc.querySelectorAll('.dh-try')) {
    const mark = () => {
      box.toggleAttribute('data-more', box.scrollLeft + box.clientWidth < box.scrollWidth - 1);
      box.toggleAttribute('data-back', box.scrollLeft > 1);
    };
    mark();
    box.addEventListener('scroll', mark, { passive: true });
    addEventListener('resize', mark, { passive: true });
    doc.fonts?.ready.then(mark);
  }
}
