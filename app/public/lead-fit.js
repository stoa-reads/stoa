// For you's lead line in at most 2 lines (Juno, DZ-3; the fit.js pattern): src/foryou.js sends a lead's forms, fullest
// first, and the page draws the first that takes 2 lines or fewer at the width it really has. The last form stays
// even if it doesn't fit; nothing is cut. Measured, never counted in characters.
// Said once (Juno on #506): with `once`, a row whose shown words a row above already shows falls through to its
// book's next reason (data-alts), fitted the same way, and shows no lead only when nothing else is left.

export const LEAD_LINES = 2;

const strings = (f) => Array.isArray(f) && f.length > 0 && f.every((x) => typeof x === 'string');
const parse = (s) => {
  try {
    return JSON.parse(s || '');
  } catch {
    return null;
  }
};
/** A lead's reasons, each its forms fullest first: data-alts, else data-leads as the one reason. */
const reasonsOf = (el) => {
  const alts = parse(el.dataset.alts);
  if (Array.isArray(alts) && alts.length && alts.every(strings)) return alts;
  const forms = parse(el.dataset.leads);
  return strings(forms) ? [forms] : null;
};

/** Lines an element's text takes: its height over its line height. */
export const linesOf = (el, win = globalThis.window) => {
  const lh = parseFloat(win.getComputedStyle(el).lineHeight);
  const h = el.getBoundingClientRect().height;
  return lh > 0 ? Math.round(h / lh) : 1;
};

const set = (el, text) => {
  if (el.textContent !== text) el.textContent = text;
};
/** Draws a reason's fullest form that fits; returns the words shown. A strict line (data-strict, PA8: no clamps and
 * no ellipses) never keeps a form that doesn't fit: it returns null and the next reason is tried. */
const fit = (el, forms, lines, measure, strict = false) => {
  for (const [i, f] of forms.entries()) {
    set(el, f);
    if (measure(el) <= lines || (!strict && i === forms.length - 1)) return f;
  }
  return null;
};

/** Fits every [data-leads] and [data-alts] under `root`, in page order. A strict element shows the first reason that
 * fits in `lines` (said once too, with `once`), else nothing. */
export function fitLeads(root = globalThis.document, { lines = LEAD_LINES, measure = linesOf, once = false } = {}) {
  const shown = new Set();
  for (const el of root.querySelectorAll('[data-leads],[data-alts]')) {
    const reasons = reasonsOf(el);
    if (!reasons) continue;
    el.hidden = false;
    let words = null;
    const strict = el.dataset.strict !== undefined;
    for (const forms of once || strict ? reasons : reasons.slice(0, 1)) {
      const w = fit(el, forms, lines, measure, strict);
      if (w !== null && (!once || !shown.has(w))) {
        words = w;
        break;
      }
    }
    if (words === null) {
      set(el, '');
      el.hidden = true;
    } else shown.add(words);
  }
}

let watching = null;
/** Fits now, and again on a resize and once fonts are in. */
export function watchLeads(doc = globalThis.document, opts = {}) {
  fitLeads(doc, opts);
  if (watching) return void (watching.opts = opts);
  watching = { opts };
  let queued = false;
  const again = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => ((queued = false), fitLeads(doc, watching.opts)));
  };
  addEventListener('resize', again, { passive: true });
  doc.fonts?.ready.then(again);
}

/** Outside For you (which fits its whole list in page order, said once), each row fits its own line as it is drawn and
 * as its width changes: the first reason that fits in 2 lines, else none. */
let rowFitter = null;
export const fitRowLine = (li) => {
  if (typeof ResizeObserver === 'undefined') return;
  // Fitted in the next frame, not in the observer's own callback, so a line that changes the row's height doesn't
  // loop the observer (WebKit's "ResizeObserver loop" message, Vera on #520).
  rowFitter ||= new ResizeObserver((entries) => {
    const rows = entries.map((e) => e.target);
    requestAnimationFrame(() => rows.forEach((row) => fitLeads(row)));
  });
  rowFitter.observe(li);
};
