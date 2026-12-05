// The ask box's behaviour (SPEC-FIRST-PROMPTS, Juno; one component for stoareads.com and the app). The page is built
// with the new-reader set in it (ask-box.mjs); on load the picker chooses this reader's four and the words are swapped
// in place: same rows, no fade, no motion, nothing announced. A tap on a line shows the line's stored answer under
// it: no search, no model, no account, and the field is left alone. Only a typed ask is the host's to send (sendTyped).
//
//   wireAsk(form, { load, pick, reader, render, sendTyped, win }) -> Promise<lines shown>
//
// load()      -> Promise<{ h, bank: [{ id, text, genre, sub, kind, sensitive? }], answers: { [id]: [book id] } }>
// pick(bank, reader, { seed, last, recent, tapped }) -> [line]  (the engine's pickPrompts, passed in by the host)
// reader()    -> Promise<{ genres?, liked?, less? }>, genre ids only, or {} for a new or signed-out reader
// render(ids, line, box) -> Promise: draw the stored answer's books into box (the host's own rows)
// sendTyped(q, form) : what Ask does with typed words; the host decides (sign in first, the app, or its own route)
// signIn()    -> true when Ask reads "Sign in to ask": a press with nothing typed goes to sign-in (sendTyped(''))
//
// What is kept, ids only, never anything typed: this tab's last sets (sessionStorage, so Back shows the same four)
// and the lines tapped in this browser (localStorage, so a tapped line is not offered again).
const SETS = 'stoa.asks.sets';
const TAPPED = 'stoa.asks.tapped';
const MAX_TAPPED = 200;

const read = (store, key, fallback) => {
  try {
    const v = JSON.parse(store?.getItem(key) || 'null');
    return Array.isArray(v) ? v : fallback;
  } catch {
    return fallback;
  }
};
const write = (store, key, v) => {
  try {
    store?.setItem(key, JSON.stringify(v));
  } catch {}
};

/** This tab's shown sets, newest first: [[ids of this load], [the one before], ...]. */
export const readSets = (store) => read(store, SETS, []).filter((s) => Array.isArray(s)).slice(0, 4);
export const readTapped = (store) => read(store, TAPPED, []).filter((x) => typeof x === 'string');

/** Was this page reached by Back or Forward? Then the reader gets the four they left. */
const backOrForward = (win) => {
  try {
    return win.performance?.getEntriesByType?.('navigation')?.[0]?.type === 'back_forward';
  } catch {
    return false;
  }
};

/** A fresh seed per load (the picker is pure: same seed, same set). */
const freshSeed = (win) => {
  try {
    const a = new Uint32Array(2);
    win.crypto.getRandomValues(a);
    return `${a[0].toString(36)}${a[1].toString(36)}`;
  } catch {
    return String(Math.random()).slice(2);
  }
};

/** The four for this load: the set left on Back or Forward, else a new pick that avoids the last ones and the tapped. */
export function chooseLines(data, readerInfo, { pick, session, local, win, back = backOrForward(win), seed = freshSeed(win) }) {
  const byId = new Map(data.bank.map((l) => [l.id, l]));
  const sets = readSets(session);
  if (back && sets[0]?.length) {
    const kept = sets[0].map((id) => byId.get(id)).filter(Boolean);
    if (kept.length === sets[0].length) return kept;
  }
  const tapped = readTapped(local);
  const lines = pick(data.bank, readerInfo || {}, { seed, last: sets[0] || [], recent: sets.slice(1, 3).flat(), tapped });
  write(session, SETS, [lines.map((l) => l.id), ...sets].slice(0, 4));
  return lines;
}

/** Swap the words in place: the field's hint, then the three lines. Rows the picker did not fill keep their default. */
export function swapLines(form, lines) {
  const input = form.querySelector('.ask-row input');
  const [hint, ...rest] = lines;
  if (hint && input) {
    input.placeholder = hint.text;
    input.dataset.id = hint.id;
  }
  [...form.querySelectorAll('.ask-line')].forEach((b, i) => {
    const l = rest[i];
    if (!l) return;
    b.textContent = l.text;
    b.dataset.id = l.id;
  });
}

export function wireAsk(form, { load, pick, reader = async () => ({}), render, sendTyped, signIn = null, win = globalThis.window } = {}) {
  if (!form) return Promise.resolve([]);
  const input = form.querySelector('.ask-row input');
  const results = form.querySelector('.ask-results');
  const session = win?.sessionStorage;
  const local = win?.localStorage;
  let data = null;
  let served = null; // { id, text } of the line whose answer is showing: the same words asked again get it again
  const ready = (async () => {
    try {
      data = await load();
      if (!data?.bank?.length) return [];
      const who = await reader().catch(() => ({}));
      const lines = chooseLines(data, who, { pick, session, local, win });
      swapLines(form, lines);
      return lines;
    } catch {
      return []; // the default lines stay; a tap still serves their stored answers once the bank loads
    }
  })();

  const note = (text) => {
    results.innerHTML = '';
    const p = win.document.createElement('p');
    p.className = 'ask-note';
    p.textContent = text;
    results.append(p);
  };

  // A tap leaves the field as it was and does not focus it (no phone keyboard, nothing that looks ready to send):
  // the answer appears under its "For “line”" label, which takes focus so a screen reader hears it (Juno, Nov 12).
  const serve = async (id, text) => {
    served = { id, text };
    write(local, TAPPED, [id, ...readTapped(local).filter((x) => x !== id)].slice(0, MAX_TAPPED));
    try {
      if (!data) data = await load();
      const ids = data?.answers?.[id];
      if (!ids?.length) throw new Error('no answer');
      await render(ids, { id, text }, results);
      const head = results.firstElementChild;
      if (head) {
        head.tabIndex = -1;
        head.focus?.({ preventScroll: true });
      }
    } catch {
      note('We couldn’t show these books just now. Try again, or search for it.');
    }
  };

  form.addEventListener('click', (e) => {
    const b = e.target.closest('.ask-line');
    if (!b || !form.contains(b)) return;
    e.preventDefault();
    serve(b.dataset.id, b.textContent.trim());
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = input.value.trim();
    // A tapped line's words typed and asked are still its stored answer; any other words are the reader's own.
    if (served && q === served.text) return serve(served.id, served.text);
    served = null;
    // "Sign in to ask" with nothing typed yet (R3-71): it simply signs in.
    if (q.length < 3 && signIn?.()) return sendTyped?.('', form);
    if (q.length < 3) {
      note('Tell us a little more, like “a short history of Rome” or “something calm for a hard week”.');
      return input.focus();
    }
    sendTyped?.(q, form);
  });

  // ?line=<bank id> (a Try tap elsewhere, Juno §3) serves that line here. #ask=<words> only fills the field, never
  // sends: the words ride in the fragment, which no browser sends to a server, so they can't reach any log or
  // analytics (Forge, 06:42 UTC Nov 12). The fragment is then put back to #ask, so the words don't stay in the address.
  try {
    const line = new URLSearchParams(win.location.search).get('line');
    const m = /^#ask=(.*)$/s.exec(win.location.hash || '');
    if (line && /^[a-z0-9-]{2,24}$/.test(line))
      load().then((d) => {
        const l = d?.bank?.find((x) => x.id === line);
        if (l) serve(l.id, l.text);
      }, () => {});
    else if (m) {
      input.value = decodeURIComponent(m[1]).slice(0, 300);
      win.history?.replaceState?.(win.history.state, '', `${win.location.pathname}${win.location.search}#ask`);
      form.scrollIntoView?.({ block: 'start' }); // #ask=… names no element, so the browser doesn't scroll to the box
    }
  } catch {}

  return ready;
}
