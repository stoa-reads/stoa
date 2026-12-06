// Your taste (SPEC-MYBOOKS-M §M3, Juno 01:20 UTC Nov 10): one page for rating, genres and the ranking's dials, on
// stoareads.com and the app. Everything a site does differently comes in through `site`, so this file imports nothing
// but the shared onboarding pieces (the §E strip, dom). Edit here, never the copies.
//
// The page: "Your taste", then Rate what you've read (the §E strip, five at a time), Genres (Less, Usual or More for
// each of the 19, G4), Tune the ranking (the three L6 dials), Beyond your usual (one checkbox: mix in genres outside
// your usual, as the app has it, Juno 09:13 UTC Nov 10), and Your top 5 (a sticky column on a wide screen, a sticky
// bar on a phone). Every change saves as you go; there is no Save button.
//
// site = {
//   taste() -> Promise<{ moreGenres, lessGenres, tune, explore }>  the reader's own stored taste (genre ids, as the
//                                                 app serves them since app #342: chosen, or derived from subjects;
//                                                 dials -2..2)
//   save(body) -> Promise<{ moreGenres, lessGenres, tune, explore }>  { moreGenres?, lessGenres?, tune?, explore? },
//                                                 partial is fine; never with more/less (the app refuses the mix)
//   rateSite                                       the adapter the §E strip takes (onboarding.js rateStrip)
//   top() -> Promise<{ books, state?, basis? } | null>  For you's first five, ranked by Stoa's engine only (M0: no model);
//                                                 basis 'best' or state 'empty': nothing of the reader's yet
//   cover(book, { width }) -> Element              the toned cover box, real cover on top
//   bookHref(book) -> string                       the book's page
// }
//
// No member data goes to any model, and nothing here is logged.

import { h, put } from '../onboarding/dom.js';
import { GENRE_ROWS, rateStrip } from '../onboarding/onboarding.js';

/** Tune the ranking's three dials (SPEC-TUNE-RANKING-rhea.md §6, SPEC-LIBRARY §9): each stop's words, -2 to 2. */
export const DIALS = [
  ['era', 'When written', ['Classics', 'More classics', 'Stoa’s balance', 'More recent', 'Newest']],
  [
    'depth',
    'Depth',
    ['More approachable', 'A bit more approachable', 'Stoa’s balance', 'A bit more demanding', 'More demanding'],
    'Leans on university presses, course reading, length and bestseller lists.',
  ],
  ['length', 'Length', ['Shorter', 'A bit shorter', 'Stoa’s balance', 'A bit longer', 'Longer']],
];
export const TUNE_LINE = 'Changes only your own recommendations. Shelves and Stoa’s ranking stay the same.';
export const GENRES_LINE = 'More or less of a genre tilts your picks. Nothing is hidden.';
export const TOP_EMPTY = 'Rate a few books or choose a genre, and your top 5 shows here.';
export const FAILED = 'Couldn’t save that. Try again.';
export const EXPLORE_LABEL = 'Mix in genres outside my usual';
const SAVE_DELAY = 300;
const SAVED_FOR = 2000;
const NO_TUNE = { era: 0, depth: 0, length: 0 };

/** The 19 genres (G4), [id, short name] in Discover order: the onboarding grid's list, so there is one. */
export { GENRE_ROWS };

/** Each of the 19 as 'less', 'usual' or 'more'. Less wins a tie, as the app stores it. */
export function genreStates(more = [], less = []) {
  const m = new Set(Array.isArray(more) ? more : []);
  const l = new Set(Array.isArray(less) ? less : []);
  return Object.fromEntries(GENRE_ROWS.map(([id]) => [id, l.has(id) ? 'less' : m.has(id) ? 'more' : 'usual']));
}
/** The stored lists for a set of genre states, in Discover order. */
export function genreLists(states) {
  const pick = (want) => GENRE_ROWS.map(([id]) => id).filter((id) => states[id] === want);
  return { moreGenres: pick('more'), lessGenres: pick('less') };
}
/** Only the three dials, each a whole number from -2 to 2; anything else reads as Stoa's balance. */
export function dialsOf(tune) {
  const out = { ...NO_TUNE };
  for (const k of Object.keys(NO_TUNE)) if (Number.isInteger(tune?.[k]) && Math.abs(tune[k]) <= 2) out[k] = tune[k];
  return out;
}

/** Mounts the page. Returns its root; the parts fill in as the reader's taste and picks arrive. */
export function tastePage(site) {
  const root = h('div', { class: 'tst' });
  let saved = { states: genreStates(), tune: { ...NO_TUNE } };
  let states = saved.states;
  let tune = saved.tune;
  let ready = false;

  // ---- Saving: optimistic, one write 300 ms after the last change, the top 5 after it -------------------------------
  let timer = null;
  let chain = Promise.resolve();
  let said = null;
  const say = (status, text) => {
    clearTimeout(said);
    status.textContent = text;
    if (text === 'Saved') said = setTimeout(() => (status.textContent = ''), SAVED_FOR);
  };
  const save = (status) => {
    if (!ready) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const body = { ...genreLists(states), tune: { ...tune } };
      chain = chain.then(async () => {
        try {
          const next = await site.save(body);
          saved = { states: genreStates(next?.moreGenres, next?.lessGenres), tune: dialsOf(next?.tune) };
          say(status, 'Saved');
          loadTop();
        } catch {
          // The controls go back to what is stored, and one line says so.
          states = saved.states;
          tune = saved.tune;
          syncControls();
          say(status, FAILED);
        }
      });
    }, SAVE_DELAY);
  };

  // ---- 1. Rate what you've read (§E, five at a time) -----------------------------------------------------------------
  const strip = rateStrip(site.rateSite, { mode: 'taste', level: 2, onChange: () => loadTop() });

  // ---- 2. Genres: Less, Usual or More for each of the 19 ---------------------------------------------------------------
  const subjStatus = h('span', { class: 'tst-status', role: 'status', 'aria-live': 'polite' });
  const genreRows = GENRE_ROWS.map(([id, label]) => {
    const name = h('span', { class: 'tst-name', id: `tst-s-${id}` }, label);
    const opts = ['less', 'usual', 'more'].map((value) =>
      h(
        'label',
        { class: 'tst-opt' },
        h('input', {
          type: 'radio',
          class: 'tst-radio',
          name: `tst-s-${id}`,
          value,
          checked: states[id] === value,
          disabled: true,
          onchange: () => {
            states = { ...states, [id]: value };
            save(subjStatus);
          },
        }),
        h('span', { class: 'tst-opt-t' }, value === 'usual' ? 'Usual' : value === 'less' ? 'Less' : 'More'),
      ),
    );
    return h(
      'li',
      { class: 'tst-row', 'data-genre': id },
      name,
      h('div', { class: 'tst-opts', role: 'radiogroup', 'aria-labelledby': `tst-s-${id}` }, opts),
    );
  });
  const genres = h(
    'section',
    { class: 'tst-sec', id: 'genres', 'aria-labelledby': 'tst-genres-h' },
    h('div', { class: 'tst-head' }, h('h2', { class: 'tst-h2', id: 'tst-genres-h' }, 'Genres'), subjStatus),
    h('p', { class: 'tst-line' }, GENRES_LINE),
    h('ul', { class: 'tst-rows', role: 'list' }, genreRows),
  );

  // ---- 3. Tune the ranking: the three L6 dials -----------------------------------------------------------------------
  const tuneStatus = h('span', { class: 'tst-status', role: 'status', 'aria-live': 'polite' });
  const dialRows = DIALS.map(([key, label, stopWords, hint]) => {
    const now = h('p', { class: 'tst-now', 'aria-hidden': 'true' }, stopWords[2]);
    const input = h('input', {
      type: 'range',
      class: 'tst-range',
      id: `tst-${key}`,
      min: '-2',
      max: '2',
      step: '1',
      value: '0',
      disabled: true,
      'aria-valuetext': stopWords[2],
      'aria-describedby': hint ? `tst-${key}-hint` : null,
      oninput: (e) => {
        const v = Number(e.target.value);
        tune = { ...tune, [key]: v };
        e.target.setAttribute('aria-valuetext', stopWords[v + 2]);
        now.textContent = stopWords[v + 2];
        save(tuneStatus);
      },
    });
    return h(
      'div',
      { class: 'tst-dial', 'data-dial': key },
      h('div', { class: 'tst-dial-top' }, h('label', { class: 'tst-dial-name', for: `tst-${key}` }, label), now),
      input,
      h('div', { class: 'tst-ends', 'aria-hidden': 'true' }, h('span', {}, stopWords[0]), h('span', {}, stopWords[4])),
      hint ? h('p', { class: 'tst-hint', id: `tst-${key}-hint` }, hint) : null,
    );
  });
  const reset = h(
    'button',
    {
      type: 'button',
      class: 'tst-text tst-reset',
      disabled: true,
      onclick: () => {
        tune = { ...NO_TUNE };
        syncControls();
        save(tuneStatus);
      },
    },
    'Reset to Stoa’s balance',
  );
  const tuneSec = h(
    'section',
    { class: 'tst-sec', id: 'tune', 'aria-labelledby': 'tst-tune-h' },
    h('div', { class: 'tst-head' }, h('h2', { class: 'tst-h2', id: 'tst-tune-h' }, 'Tune the ranking'), tuneStatus),
    h('p', { class: 'tst-line' }, TUNE_LINE),
    dialRows,
    reset,
  );

  // ---- 4. Beyond your usual: one checkbox, saved on its own as soon as it changes ------------------------------------
  let explore = false;
  const exploreStatus = h('span', { class: 'tst-status', role: 'status', 'aria-live': 'polite' });
  const exploreBox = h('input', {
    type: 'checkbox',
    class: 'tst-box',
    disabled: true,
    onchange: (e) => {
      const want = e.target.checked;
      chain = chain.then(async () => {
        try {
          const next = await site.save({ explore: want });
          explore = typeof next?.explore === 'boolean' ? next.explore : want;
          exploreBox.checked = explore;
          say(exploreStatus, 'Saved');
          loadTop();
        } catch {
          exploreBox.checked = explore;
          say(exploreStatus, FAILED);
        }
      });
    },
  });
  const exploreSec = h(
    'section',
    { class: 'tst-sec', 'aria-labelledby': 'tst-explore-h' },
    h('div', { class: 'tst-head' }, h('h2', { class: 'tst-h2', id: 'tst-explore-h' }, 'Beyond your usual'), exploreStatus),
    h('label', { class: 'tst-check' }, exploreBox, h('span', {}, EXPLORE_LABEL)),
  );

  /** Puts every control at the state held now (after the load, a failed save or Reset). */
  function syncControls() {
    for (const i of root.querySelectorAll('.tst-radio')) {
      i.checked = states[i.name.slice(6)] === i.value;
      i.disabled = !ready;
    }
    for (const [key, , stopWords] of DIALS) {
      const i = root.querySelector(`#tst-${key}`);
      if (!i) continue;
      i.value = String(tune[key]);
      i.disabled = !ready;
      i.setAttribute('aria-valuetext', stopWords[tune[key] + 2]);
      i.closest('.tst-dial').querySelector('.tst-now').textContent = stopWords[tune[key] + 2];
    }
    reset.disabled = !ready;
    exploreBox.checked = explore;
    exploreBox.disabled = !ready;
  }

  // ---- 5. Your top 5: a sticky column on a wide screen, a sticky bar on a phone ----------------------------------------
  let open = false;
  const list = h('ol', { class: 'tst-top-list', id: 'tst-top-list', role: 'list', 'aria-busy': 'true' });
  const thumbs = h('span', { class: 'tst-thumbs', 'aria-hidden': 'true' });
  const barLabel = h('span', { class: 'tst-bar-see' }, 'See them');
  const bar = h(
    'button',
    {
      type: 'button',
      class: 'tst-bar',
      'aria-expanded': 'false',
      'aria-controls': 'tst-top-list',
      onclick: () => {
        open = !open;
        aside.classList.toggle('tst-open', open);
        bar.setAttribute('aria-expanded', String(open));
        barLabel.textContent = open ? 'Hide' : 'See them';
      },
    },
    thumbs,
    h('span', { class: 'tst-bar-t' }, 'Your top 5'),
    barLabel,
  );
  const topLive = h('p', { class: 'tst-sr', role: 'status', 'aria-live': 'polite' });
  const aside = h(
    'aside',
    { class: 'tst-top', 'aria-labelledby': 'tst-top-h' },
    h('h2', { class: 'tst-h2 tst-top-h', id: 'tst-top-h' }, 'Your top 5'),
    bar,
    list,
    topLive,
  );
  let topSeq = 0;
  let topOnce = false;
  function loadTop() {
    const mine = ++topSeq;
    Promise.resolve(site.top?.())
      .then((answer) => {
        if (mine !== topSeq) return;
        list.removeAttribute('aria-busy');
        // An empty profile's For you is Stoa's shared order (M4, basis 'best'): not "your" top 5, so the empty line shows.
        const empty = answer?.basis === 'best' || answer?.state === 'empty';
        const books = empty ? [] : (answer?.books || []).slice(0, 5);
        if (!books.length) {
          put(thumbs);
          put(list, h('li', { class: 'tst-top-empty' }, TOP_EMPTY));
          aside.classList.add('tst-top-none');
          return;
        }
        aside.classList.remove('tst-top-none');
        put(
          list,
          books.map((b, i) =>
            h(
              'li',
              { class: 'tst-top-row' },
              h('span', { class: 'tst-top-n', 'aria-hidden': 'true' }, String(i + 1)),
              h('a', { class: 'tst-top-cv', href: site.bookHref(b), tabindex: '-1', 'aria-hidden': 'true' }, site.cover(b, { width: 40 })),
              h(
                'span',
                { class: 'tst-top-text' },
                h('a', { class: 'tst-top-t', href: site.bookHref(b) }, b.title),
                b.authors?.length ? h('span', { class: 'tst-top-by' }, b.authors.join(', ')) : null,
              ),
            ),
          ),
        );
        put(thumbs, books.map((b) => h('span', { class: 'tst-thumb' }, site.cover(b, { width: 32 }))));
        // The first fill is the page arriving; after that, a change the reader made.
        if (topOnce) topLive.textContent = 'Your top 5 updated.';
        topOnce = true;
      })
      .catch(() => {
        if (mine !== topSeq) return;
        list.removeAttribute('aria-busy');
        if (!list.querySelector('.tst-top-row')) put(list, h('li', { class: 'tst-top-empty' }, 'Your top 5 couldn’t load just now.'));
      });
  }

  put(
    root,
    h('h1', { class: 'tst-h1' }, 'Your taste'),
    h('div', { class: 'tst-cols' }, h('div', { class: 'tst-main' }, strip, genres, tuneSec, exploreSec), aside),
  );

  Promise.resolve(site.taste())
    .then((t) => {
      saved = { states: genreStates(t?.moreGenres, t?.lessGenres), tune: dialsOf(t?.tune) };
      states = saved.states;
      tune = saved.tune;
      explore = t?.explore === true;
      ready = true;
      syncControls();
    })
    .catch(() => {
      // The controls stay as Stoa's balance and say why, rather than look settable and then fail.
      say(subjStatus, 'Your genres couldn’t load just now.');
      say(tuneStatus, 'Your dials couldn’t load just now.');
      say(exploreStatus, 'This couldn’t load just now.');
    });
  loadTop();
  return root;
}
