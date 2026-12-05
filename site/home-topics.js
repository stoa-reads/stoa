// Home's topic chips (HOME-DISCOVER-V2 §v2.2, Juno): "What are you working on?", Startups by default. A tap re-tunes the
// two rails under the chips in place: What tech builders recommend (#fi) puts the topic's books first, and Stoa's best
// (#sb) becomes Best in {topic}. Each topic's rails are prebuilt at /home-topic/<id>.json (scripts/reading-room.mjs
// homeTopicFiles), the same tiles the page draws. The choice is remembered in this browser.
//
// Nothing moves under the reader (CLS 0): a rail keeps the tallest height it has had while its tiles swap, the chips stay
// put, and a remembered topic is applied once its file is in, in place, with the page's own order of sections.

export const TOPIC_KEY = 'stoa:home-topic';

const read = (store) => {
  try {
    return store?.getItem(TOPIC_KEY) || '';
  } catch {
    return '';
  }
};
const write = (store, id) => {
  try {
    store?.setItem(TOPIC_KEY, id);
  } catch {
    /* private mode: the chip still works for this visit */
  }
};

/** A rail's new tiles: the day's Today's book left out (one file serves every day), then the first `max`. */
export function railItems(rail, { lead = '', max = 12 } = {}) {
  return (rail?.items || []).filter((x) => x && x.id !== lead).slice(0, max);
}

/** Swaps one rail section's title, See all and tiles in place, holding its height. */
export function swapRail(sec, rail, opts) {
  if (!sec || !rail) return false;
  const list = sec.querySelector('ul.rail');
  const h2 = sec.querySelector('h2');
  const all = sec.querySelector('.sec-h a');
  if (!list) return false;
  const items = railItems(rail, opts);
  if (!items.length) return false;
  const held = Math.max(list.getBoundingClientRect?.().height || 0, parseFloat(list.style.minHeight) || 0);
  if (held) list.style.minHeight = `${held}px`;
  list.innerHTML = items.map((x) => x.html).join('');
  list.scrollLeft = 0;
  if (h2 && rail.title) {
    // The row arrows read their label from the heading; keep any child (none today) and just set the words.
    h2.textContent = rail.title;
    for (const b of sec.querySelectorAll('.row-arrow')) b.setAttribute('aria-label', `${b.dataset.dir === '-1' ? 'Previous' : 'Next'}: ${rail.title}`);
  }
  if (all && rail.href) all.setAttribute('href', rail.href);
  return true;
}

export function wireHomeTopics(doc = document, { win = globalThis, store = globalThis.localStorage, fetcher = globalThis.fetch?.bind(globalThis) } = {}) {
  const box = doc.querySelector('[data-home-topics]');
  if (!box || !fetcher) return null;
  const chips = [...box.querySelectorAll('button[data-topic]')];
  const fi = doc.getElementById('fi')?.closest('section');
  const sb = doc.getElementById('sb')?.closest('section');
  const lead = box.dataset.lead || '';
  const cache = new Map();
  let shown = box.dataset.homeTopics;
  let want = shown;
  const load = (id) => {
    if (!cache.has(id))
      cache.set(
        id,
        fetcher(`/home-topic/${encodeURIComponent(id)}.json`)
          .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
          .catch((e) => {
            cache.delete(id);
            throw e;
          }),
      );
    return cache.get(id);
  };
  const press = (id) => {
    for (const c of chips) c.setAttribute('aria-pressed', String(c.dataset.topic === id));
  };
  const choose = async (id, { remember = true } = {}) => {
    if (!chips.some((c) => c.dataset.topic === id)) return false;
    want = id;
    press(id);
    if (id === shown) {
      if (remember) write(store, id);
      return true;
    }
    box.setAttribute('aria-busy', 'true');
    try {
      const data = await load(id);
      if (want !== id) return false; // a later tap won
      const opts = { lead, max: data.max || 12 };
      swapRail(fi, data.fi, opts);
      swapRail(sb, data.sb, opts);
      shown = id;
      box.dataset.homeTopics = id;
      // Remembered only once it shows (Vera on #702): a topic whose file didn't come isn't retried on every visit.
      if (remember) write(store, id);
      // Save, I've read it and the cover fade-in mark the new tiles as on any swapped rows.
      doc.dispatchEvent(new CustomEvent('stoa:rows'));
      return true;
    } catch {
      // The file didn't come: the rails stay as they were, and so does the pressed chip.
      if (want === id) press(shown);
      return false;
    } finally {
      if (want === id) box.removeAttribute('aria-busy');
    }
  };
  box.addEventListener('click', (e) => {
    const b = e.target.closest?.('button[data-topic]');
    if (b) choose(b.dataset.topic);
  });
  // Warm a chip's file on hover or focus, so the tap swaps at once.
  const warm = (e) => {
    const b = e.target.closest?.('button[data-topic]');
    if (b && b.dataset.topic !== shown) load(b.dataset.topic).catch(() => {});
  };
  box.addEventListener('pointerover', warm);
  box.addEventListener('focusin', warm);
  const saved = read(store);
  if (saved && saved !== shown) choose(saved, { remember: false });
  // The chosen chip in view on a phone, where the row scrolls sideways.
  const on = chips.find((c) => c.getAttribute('aria-pressed') === 'true');
  if (on && on !== chips[0]) {
    const list = on.closest?.('ul');
    if (list && list.scrollWidth > list.clientWidth) list.scrollLeft = Math.max(0, on.offsetLeft - list.offsetLeft - 16);
  }
  return { choose, get shown() { return shown; } };
}
