// The search field's behaviour (SPEC-SEARCH-BAR §2), canonical for stoareads.com and the app. The field itself is
// markup and CSS (discover-parts.mjs searchField(), menu.css .sf) and works without this: Enter submits, and the
// clear button is a reset. This adds: the longest placeholder that fits whole, a clear that tells the page, a tap
// anywhere in the box, and "/" to search from any page. Nothing typed leaves the page.

/** The first of `list` no wider than `room` px by `measure` (text → px); the last when none fits. */
export function fitting(list, room, measure) {
  return list.find((t) => measure(t) <= room) ?? list.at(-1);
}

const listOf = (input) => (input.dataset.placeholders || '').split('|').filter(Boolean);

/** Sets each field's placeholder to the longest of its list that fits whole. Hidden fields are left alone. */
export function fitPlaceholders(doc = document) {
  let ctx = null;
  for (const input of doc.querySelectorAll('.sf input[data-placeholders]')) {
    const room = input.clientWidth;
    if (!room) continue;
    ctx ||= doc.createElement('canvas').getContext('2d');
    if (!ctx) return;
    const cs = getComputedStyle(input);
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const want = fitting(listOf(input), room - 1, (t) => ctx.measureText(t).width);
    if (input.placeholder !== want) input.placeholder = want;
  }
}

const typing = (el) => Boolean(el) && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

/** Wires every field in `doc`. `open`: what "/" does when no bar is on show (a phone: the page opens its search). */
export function wireFields(doc = document, { open } = {}) {
  const fit = () => fitPlaceholders(doc);
  fit();
  doc.defaultView.addEventListener('resize', fit);
  doc.fonts?.ready?.then(fit);
  // A field that was hidden at load (the phone sheet) or whose room changes without a resize is fitted when it does.
  const RO = doc.defaultView.ResizeObserver;
  if (RO) {
    const ro = new RO(fit);
    for (const input of doc.querySelectorAll('.sf input[data-placeholders]')) ro.observe(input);
  }
  doc.addEventListener('click', (e) => {
    const box = e.target.closest?.('.sf');
    if (!box) return;
    const input = box.querySelector('input');
    if (e.target.closest('.sf-x')) {
      // Clear: empty the field, tell the page (its results follow the input event), and keep typing there.
      e.preventDefault();
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    } else if (!e.target.closest('button, input')) input.focus();
  });
  doc.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || typing(doc.activeElement)) return;
    const input = [...doc.querySelectorAll('.sf input')].find((i) => i.offsetParent && !i.closest('dialog'));
    if (!input && !open) return;
    e.preventDefault();
    if (input) input.focus();
    else open();
  });
  return { fit };
}

const WIDE = '(min-width: 900px)';

/**
 * One search behaviour for every bar (SPEC-SEARCH-BAR §2, §3). `d` is the search dialog (discover-parts.mjs
 * searchSheet), `load` imports the sheet's runtime (search-sheet.js) and `warm` readies the index.
 * - A phone: any bar, or the header's search icon, opens the same full-screen search, with the bar's text in it.
 *   Cancel, Esc and the browser's Back close it.
 * - A wide screen: a bar outside a results page (the header's, the home's) opens the panel under itself, as wide as
 *   the bar and at least 520 px, inside the page margins. The bar keeps the caret and drives the panel. Nothing is
 *   greyed and nothing in the header is covered. Esc or a click outside closes it and keeps the text; Tab leaves.
 * A results page is the one exception on a wide screen: its bar (inside [data-search]) opens no panel, because the
 * results under it follow the typing and the page is the answer. Discover (data-discover) counts as a results page
 * only while it shows results for a query; before that its bar opens the panel like any other, and Enter shows results.
 * `tries` (optional) resolves to the panel's Try lines for this load; it runs on idle or at warm, and the sheet uses
 * them only once they are here (search-sheet.js wireSheet).
 * A host that draws pages after load and owns history (the app) passes { history: { push, back } } and calls
 * close({ byBack: true }) from its router on Back; it wires each bar it draws with the returned bind(input).
 * `after` (optional) is a promise the idle loading waits for first: a page whose own content loads after the shell (My
 * Shelf) passes it, so search's modules don't share a slow line with that content (speed-app). Opening search, or
 * pointing at a bar, still loads them at once.
 */
export function wirePanel(doc, d, { load, warm, history = null, tries = null, after = null } = {}) {
  if (!d || typeof d.showModal !== 'function') return null;
  const win = doc.defaultView;
  const wide = () => win.matchMedia(WIDE).matches;
  const own = d.querySelector('input[name="q"]');
  const icon = doc.querySelector('.hd-s');
  const root = doc.documentElement;
  let sheet = null;
  let bar = null; // the bar the panel hangs under (wide screens)
  let byBack = false;
  let from = null; // the bar that opened full-screen search (phones), where focus goes back on close
  let quiet = false; // focus is going back to the bar after Esc in the panel: don't reopen
  let pushed = false; // a host's history (the app's router) took an entry for full-screen search
  // Try's fresh lines: asked for on idle or at warm, so the sheet only ever reads lines that are already here.
  let lines = null;
  let asked = false;
  // The sheet's runtime comes with them, so by the time a reader opens search the swap is synchronous.
  const ask = () => {
    if (asked || typeof tries !== 'function') return;
    asked = true;
    Promise.resolve()
      .then(() => tries())
      .then((l) => {
        if (Array.isArray(l)) lines = l;
      })
      .catch(() => {});
    Promise.resolve()
      .then(() => load())
      .then((m) => {
        sheet ||= m.wireSheet(d, { tries: () => lines });
      })
      .catch(() => {});
  };
  const later = win.requestIdleCallback ? (f) => win.requestIdleCallback(f, { timeout: 4000 }) : (f) => win.setTimeout(f, 2000);
  if (tries) (after ? Promise.resolve(after).catch(() => {}).then(() => later(ask)) : later(ask));

  const place = () => {
    if (!bar) return;
    const r = bar.closest('.sf').getBoundingClientRect();
    const edge = Math.max(16, Math.round(doc.querySelector('.hd-in')?.getBoundingClientRect().left ?? 16));
    const w = Math.min(Math.max(Math.round(r.width), 520), win.innerWidth - 2 * edge);
    const left = Math.max(edge, Math.min(Math.round(r.left), win.innerWidth - edge - w));
    d.style.setProperty('--ss-top', `${Math.round(r.bottom + 8)}px`);
    d.style.setProperty('--ss-left', `${left}px`);
    d.style.setProperty('--ss-w', `${w}px`);
  };
  const ready = async (input) => {
    try {
      // A sheet wired only now came in after the panel showed: its Try keeps the build's set for this opening.
      const late = !sheet;
      sheet ||= (await load()).wireSheet(d, { tries: () => lines });
      ask();
      sheet.use(input);
      sheet.opened({ swap: !late });
    } catch {}
  };
  const openFull = (q = '', opener = null, pick = false) => {
    if (d.open) return;
    bar = null;
    from = opener;
    d.classList.remove('ss-under');
    d.showModal();
    root.classList.add('ss-open');
    if (history) {
      history.push?.();
      pushed = true;
    } else win.history.pushState({ ss: 1 }, '');
    own.value = q;
    own.focus();
    // From a results page's icon the query is selected, so typing replaces it and a tap keeps it (Juno, #434 nit).
    if (pick) own.select();
    else own.setSelectionRange?.(q.length, q.length);
    ready(own);
  };
  const openUnder = (input) => {
    if (d.open && bar === input) return;
    if (d.open) d.close();
    bar = input;
    d.classList.add('ss-under');
    root.classList.add('ss-under-open');
    place();
    d.setAttribute('open', ''); // not show(): that would take the caret from the bar
    ready(input);
  };
  const close = () => d.open && d.close();

  d.addEventListener('close', () => {
    root.classList.remove('ss-open', 'ss-under-open');
    if (history) {
      if (!bar && !byBack && pushed) history.back?.();
      pushed = false;
    } else if (!bar && !byBack && win.history.state?.ss) win.history.back();
    // Full screen, opened from a bar: focus goes back to that bar, not to the top of the page (Vera, #434). The bar
    // was blurred before the dialog opened, so the dialog's own return would land on body. quiet: no reopening.
    if (!bar && from?.isConnected) {
      quiet = true;
      from.focus({ preventScroll: true });
      quiet = false;
    }
    bar = null;
    from = null;
    byBack = false;
  });
  // A host with its own history (the app's router) calls close({ byBack: true }) on Back instead.
  if (!history)
    win.addEventListener('popstate', () => {
      if (!d.open || bar) return;
      byBack = true;
      d.close();
    });
  d.querySelector('.ss-x')?.addEventListener('click', close);
  icon?.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    // A wide window under 1024 px has the icon instead of the header's field (site-header.css): full-screen search there.
    const field = doc.querySelector('.hd .sf input');
    if (wide() && field?.offsetParent) field.focus();
    else openFull((new URLSearchParams(win.location.search).get('q') || '').trim(), null, true);
  });

  // Every bar outside the dialog. Focus opens search: full screen on a phone, the panel under the bar when wide.
  // bind() wires one bar, once; a page drawn later (the app) binds its bars as it draws them.
  const bound = new WeakSet();
  const bind = (input) => {
    // A field marked data-own searches something else (Browse's People): its page wires it, so no sheet opens.
    if (!input || bound.has(input) || d.contains(input) || input.hasAttribute?.('data-own')) return;
    bound.add(input);
    const page = input.closest('[data-search]');
    const paged = () => Boolean(page) && (!page.hasAttribute('data-discover') || new URLSearchParams(win.location.search).has('q'));
    input.setAttribute('aria-controls', d.id);
    const go = () => {
      if (quiet) return;
      if (!wide()) {
        const q = input.value;
        input.blur();
        openFull(q, input);
      } else if (!paged()) openUnder(input);
    };
    input.addEventListener('focus', go);
    // A phone: after Cancel or Esc focus is back in this bar, so a second tap fires no focus. The tap (and any typing)
    // opens search again (Vera, #434).
    input.addEventListener('click', () => !wide() && !d.open && go());
    input.addEventListener('input', () => {
      if (d.open) return;
      if (!wide()) go();
      else if (!paged()) openUnder(input);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && d.open && bar === input) {
        e.preventDefault();
        close();
      } else if (e.key === 'Escape' && !d.open && paged()) e.preventDefault(); // results: Esc keeps the query (Juno, #434 nit)
    });
    input.form?.addEventListener('submit', () => {
      sheet?.remember(input.value);
      if (bar === input) close(); // Enter shows the results; the panel steps aside
    });
    if (warm) {
      input.addEventListener('pointerenter', warm, { once: true });
      input.addEventListener('touchstart', warm, { once: true, passive: true });
    }
    if (tries) {
      input.addEventListener('pointerenter', ask, { once: true });
      input.addEventListener('touchstart', ask, { once: true, passive: true });
    }
  };
  for (const input of doc.querySelectorAll('.sf input[name="q"]')) bind(input);
  // The panel under a bar: a click outside both closes it; so does focus leaving both (Tab).
  doc.addEventListener('pointerdown', (e) => {
    if (bar && d.open && !d.contains(e.target) && !bar.closest('.sf').contains(e.target)) close();
  });
  doc.addEventListener('focusin', (e) => {
    if (bar && d.open && !d.contains(e.target) && !bar.closest('.sf').contains(e.target)) close();
  });
  // Esc closes search and keeps the text (a search field's own Esc would empty it first).
  d.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    const b = bar;
    close();
    quiet = true;
    b?.focus({ preventScroll: true });
    quiet = false;
  });
  win.addEventListener('resize', () => (bar && !wide() ? close() : place()));
  win.addEventListener('scroll', place, { passive: true });

  if (warm) {
    icon?.addEventListener('pointerenter', warm, { once: true });
    icon?.addEventListener('touchstart', warm, { once: true, passive: true });
  }
  if (tries) {
    icon?.addEventListener('pointerenter', ask, { once: true });
    icon?.addEventListener('touchstart', ask, { once: true, passive: true });
  }
  return {
    openFull,
    openUnder,
    bind,
    // close({ byBack: true }): the host's router went back, so the entry is already gone (no second back()).
    close: ({ byBack: back = false } = {}) => {
      if (back && d.open) byBack = true;
      close();
    },
  };
}
