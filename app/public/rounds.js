// "Your own pick" (SPEC-CLUBS Part B): the organiser's "Start the round", the round on Home, and the member's
// "Pick your book". What the club sees of a pick is decided on the server (src/rounds.js); this only draws it.

import { clearOfToast } from './toast-clear.js';
import { h, api, form, field, authorList } from './ui.js';
import { bookFinder, cover, byline, firstPicks, botmSuggestion } from './shelf.js';
import { fold, clubLaurels } from './talk.js';
import { laurelRate } from './laurel-rate.js';
import { paths } from './mobile.js';
import { audit2Held, audit3Held } from './door-hold.js';

/** The club's Home: /club on stoareads.app, / on a club's own address. */
const clubPath = (config = {}) => paths(Boolean(config.site) && !config.home).club;

/**
 * Whether "Your own pick" shows here. On everywhere: the owner said yes to it on a club's own address (cltbb.com) at 04:28
 * UTC Nov 14, with One book still the default. Set this false to take it off a club's own address again.
 */
const ON_CLUB_SITES = true;
export const roundsHere = (config = {}) => ON_CLUB_SITES || !config.home;

/**
 * The open round, or with a gathering id, that gathering's latest round, open or ended (its own page). Null when
 * there's none. A failure reads as no round, so the page still draws.
 */
export async function loadRound(gatheringId) {
  try {
    const q = gatheringId ? `?gathering=${encodeURIComponent(gatheringId)}` : '';
    return (await api('GET', `/api/club/round${q}`)).round;
  } catch {
    return null;
  }
}

const day = (ms, timeZone) =>
  new Date(ms).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone });

/**
 * The cover id inside a search result's image address, for the server to build its own address from (it never takes
 * an address): { openLibrary } or { google }, or nothing.
 */
export function coverId(url) {
  if (typeof url !== 'string') return undefined;
  const ol = url.match(/^https:\/\/covers\.openlibrary\.org\/b\/id\/([0-9]{1,12})-[SML]\.jpg$/);
  if (ol) return { openLibrary: ol[1] };
  const gb = url.match(/^https:\/\/books\.google\.com\/books\/content\?id=([A-Za-z0-9_-]{12})&/);
  return gb ? { google: gb[1] } : undefined;
}

/** The two formats, as the first thing on "Pick the next book" (B3; One book already chosen, so it stays 2 taps). */
export function formatChoice(onChange, initial = 'one') {
  const option = (value, title, detail, checked) =>
    h(
      'label',
      { class: 'check pick-mode' },
      h('input', { type: 'radio', name: 'format', value, checked, onchange: () => onChange(value) }),
      h('span', {}, h('strong', {}, title), h('span', { class: 'hint' }, detail)),
    );
  return h(
    'fieldset',
    { class: 'pick-modes round-format' },
    h('legend', { class: 'sr-only' }, 'Format'),
    option('one', 'One book', 'Everyone reads the same book.', initial !== 'own'),
    option('own', 'Your own pick', 'Everyone picks their own, then shares.', initial === 'own'),
  );
}

/** Theme and gathering, then "Start the round" (B3). Posts nothing and sends nothing. */
export function startRoundForm(upcoming, { navigate, config }) {
  const ahead = upcoming.filter((g) => g.status === 'proposing' || g.status === 'set');
  const when = (g) =>
    g.startsAt ? new Date(g.startsAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'date to be set';
  return form(
    { class: 'card round-start' },
    [
      field(
        'Theme (optional)',
        h('input', { name: 'theme', maxlength: 60, placeholder: 'A biography' }),
        'Blank means anything.',
      ),
      field(
        'Gathering',
        h(
          'select',
          { name: 'gatheringId' },
          ahead.map((g, i) => h('option', { value: g.id, selected: i === 0 }, `${g.title}, ${when(g)}`)),
          h('option', { value: '', selected: !ahead.length }, 'Set a date later'),
        ),
      ),
      h('button', { type: 'submit' }, 'Start the round'),
    ],
    async ({ theme, gatheringId }) => {
      await api('POST', '/api/club/rounds', { theme: theme.trim() || undefined, gatheringId: gatheringId || undefined });
      navigate(clubPath(config));
    },
  );
}

/** "Show my pick to the club": off until the member turns it on (B4). */
function showSwitch(round, onChange) {
  const input = h('input', {
    type: 'checkbox',
    role: 'switch',
    checked: round.mine.shown,
    onchange: async () => {
      input.disabled = true;
      try {
        onChange((await api('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: input.checked })).round);
      } catch (err) {
        input.checked = !input.checked;
        note.textContent = err.message;
      } finally {
        input.disabled = false;
      }
    },
  });
  const note = h('span', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  return h('label', { class: 'check round-show' }, input, ' Show my pick to the club', note);
}

/** "Ana", "Ana and Ben", "Ana, Ben and Cy": the first names under a shared tile. */
export const namesLine = (names) =>
  names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/**
 * The picks members chose to show (B5, B6): one cover tile per book, each with the first names of whoever picked it.
 * The server sends shown picks only, sorted by title then name, so a hidden pick leaves no gap and no hint.
 */
export function picksRow(picks = [], { href = null, picked = false, mineTitle = null } = {}) {
  if (!picks.length) return null;
  return h(
    'ul',
    { class: 'cover-scroll round-picks' },
    picks.map((t) =>
      h(
        'li',
        // On Our shelf, the shelf's own search finds a pick by its title, authors or who picked it.
        href ? { 'data-find': fold([t.book.title, ...(t.book.authors || []), ...t.names].join(' ')) } : {},
        h(
          href ? 'a' : 'div',
          href ? { class: 'cover-card plain', href, 'data-link': true } : { class: 'cover-card plain' },
          h('span', { class: 'cover-card-art' }, cover(t.book, 'M')),
          h('strong', {}, t.book.title),
          h('span', { class: 'muted' }, picked ? `Picked by ${namesLine(t.names)}` : namesLine(t.names)),
          // The member's own pick: this label, not a second "Your pick:" line under the row (Juno, lifecycle #11).
          mineTitle && t.book.title === mineTitle ? h('span', { class: 'muted small round-your-pick' }, 'Your pick') : null,
        ),
      ),
    ),
  );
}

/**
 * Our shelf (B7): one group per round the club has met for, headed by its date ("19 November 2026") over "Own pick: {theme}", with the picks
 * members chose to show. Each tile opens that gathering's "What we read". Nothing when there are none.
 */
export function roundShelf(rounds = [], { timeZone } = {}) {
  return rounds.map((r) =>
    h(
      'section',
      { class: 'shelf-section shelf-round', 'data-find-section': true },
      h('h2', {}, new Date(r.date).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone })),
      h('p', { class: 'muted section-purpose' }, r.theme ? `Own pick: ${r.theme}` : 'Own pick'),
      picksRow(r.picks, { href: r.gathering ? `/gatherings/${r.gathering.id}#what-we-read` : null, picked: true }),
    ),
  );
}

/** The club's rounds for Our shelf, or none. A failure reads as none, so the shelf still draws. */
export async function loadShelfRounds() {
  try {
    return (await api('GET', '/api/club/rounds')).rounds;
  } catch {
    return [];
  }
}

/** Most a share-back can say, as the server counts it (src/rounds.js SHAREBACK_MAX). */
export const SHAREBACK_MAX = 600;

/**
 * A member's laurels for their own pick (owner, Dec 9: "still a way to rank and review"). Offered once the club has met,
 * or whenever they've already rated. Who sees it is the server's call: the club, beside a shown pick, after the meeting.
 */
export const canRate = (r) => Boolean(r?.mine && !r.mine.skipped && (r.shareOpen || r.mine.rating != null));

/** "How was {title}?" and the shared laurel picker. A tap saves; tapping the shown laurel again takes the rating off. */
export function ownRating(r, { hint = true, ask = true } = {}) {
  const title = r.mine.book.title;
  const note = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  // Your own row on What we read says "Your rating: Liked it" on one line (Juno, #11).
  const { el, row } = laurelRate(title, r.mine.rating || 0, ask ? {} : { prefix: 'Your rating' }, async (value) => {
    note.textContent = '';
    try {
      const next = value
        ? (await api('PUT', `/api/club/rounds/${r.id}/rating`, { rating: value })).round
        : (await api('DELETE', `/api/club/rounds/${r.id}/rating`)).round;
      r.mine.rating = next?.mine?.rating ?? null;
    } catch (err) {
      note.textContent = err.message;
    }
  });
  const seen = !r.mine.shown
    ? 'Only you see your rating. Show your pick to share it.'
    : r.shareOpen
      ? 'Your club sees your rating.'
      : 'Your club sees your rating once you’ve met.';
  row.setAttribute('aria-description', `Your rating for ${title}. ${seen}`);
  return h(
    'div',
    { class: 'round-rating' },
    // The cover just above names the book, so the question doesn't (Juno, #11); the picker's description still does.
    ask ? h('p', { class: 'round-rating-q' }, h('strong', {}, 'How was it?')) : null,
    el,
    hint ? h('p', { class: 'hint' }, seen) : null,
    note,
  );
}

/** The member can share what they read: the club has met, and their pick is one the club can see (B6). */
export const canShare = (r) => Boolean(r?.shareOpen && r.mine && !r.mine.skipped && r.mine.shown);

/**
 * "What would you tell the club?" (B6): the member's own words, up to 600 characters, then Share.
 * Home adds "Not now"; editing adds "Cancel". Each hands the round as the server now has it to `onDone`.
 */
export function sharebackForm(round, { onDone, notNow = false, onCancel, value = '' }) {
  const body = h(
    'textarea',
    {
      name: 'body',
      rows: 4,
      maxlength: SHAREBACK_MAX,
      required: true,
      'aria-label': `What would you tell the club about ${round.mine.book.title}?`,
    },
    value,
  );
  const count = h('span', { class: 'muted small note-count', 'aria-live': 'polite' }, `${value.length} of ${SHAREBACK_MAX}`);
  body.addEventListener('input', () => (count.textContent = `${body.value.length} of ${SHAREBACK_MAX}`));
  const later = notNow
    ? h(
        'button',
        {
          type: 'button',
          class: 'link-button',
          onclick: async () => onDone((await api('PATCH', `/api/club/rounds/${round.id}/pick`, { promptDone: true })).round),
        },
        'Not now',
      )
    : null;
  const cancel = onCancel ? h('button', { type: 'button', class: 'link-button', onclick: onCancel }, 'Cancel') : null;
  return form(
    { class: 'round-shareback' },
    [
      // The book is named just above, so the label doesn't repeat a long title (Juno, #11); its accessible name does.
      field('What would you tell the club?', body),
      h(
        'div',
        { class: 'composer-row' },
        count,
        h('span', { class: 'round-actions' }, later, cancel, h('button', { type: 'submit' }, 'Share')),
      ),
    ],
    async (d) => onDone((await api('PUT', `/api/club/rounds/${round.id}/shareback`, { body: d.body })).round),
  );
}

/**
 * "What we read" (B6) on a gathering's page: each share-back as cover, title, first name and the member's own words,
 * never summarised. The member edits or deletes theirs here, or shares here after "Not now" on Home.
 */
export function whatWeRead(round, { onShared } = {}) {
  const box = h('section', { class: 'round-read', id: 'what-we-read', 'aria-labelledby': 'read-h' });
  const draw = (r, { editing = false, deleting = false } = {}) => {
    // A member whose pick is hidden still sees, edits and deletes their own words; only they can see them (Vera, #425).
    const ownHidden =
      r.mine && !r.mine.skipped && (r.mine.shareback || r.mine.rating != null) && !r.sharebacks.some((s) => s.mine)
        ? [{ book: r.mine.book, name: 'You', body: r.mine.shareback, mine: true, onlyYou: true }]
        : [];
    const items = [...r.sharebacks, ...ownHidden].map((s) => {
      const own = s.mine;
      const words =
        own && editing
          ? sharebackForm(r, { value: s.body, onDone: (next) => draw(next), onCancel: () => draw(r) })
          : s.body
            ? h('p', { class: 'round-words' }, s.body)
            : null;
      // Each reader's laurels for their own book; the member changes theirs right here.
      const laurels = own
        ? ownRating(r, { hint: false, ask: false })
        : clubLaurels(s.rating, `${s.name} rated it ${s.rating} out of 5 laurels`);
      const actions =
        own && !editing && s.body
          ? deleting
            ? // The question on its own line, then Keep before Delete, so the safe choice comes first (Juno, #425).
              h(
                'div',
                { class: 'round-delete-ask' },
                h('p', {}, 'Delete what you shared?'),
                h(
                  'p',
                  { class: 'round-actions' },
                  h('button', { type: 'button', class: 'link-button', onclick: () => draw(r) }, 'Keep'),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'link-button danger',
                      onclick: async () => draw((await api('DELETE', `/api/club/rounds/${r.id}/shareback`)).round),
                    },
                    'Delete',
                  ),
                ),
              )
            : h(
                'p',
                { class: 'round-actions' },
                // Editing needs the pick shown (the server's rule), so a hidden pick's words can only be deleted here.
                s.onlyYou
                  ? null
                  : h('button', { type: 'button', class: 'link-button', onclick: () => draw(r, { editing: true }) }, 'Edit'),
                h('button', { type: 'button', class: 'link-button', onclick: () => draw(r, { deleting: true }) }, 'Delete'),
              )
          : null;
      // No cover here: "What we're sharing" above already shows each book (Juno, lifecycle #14).
      return h(
        'li',
        {},
        h(
          'div',
          {},
          h('strong', {}, s.book.title),
          h('p', { class: 'muted' }, s.name),
          s.onlyYou
            ? h('p', { class: 'round-only-you muted' }, 'Only you can see this. Show your pick to share it with the club.')
            : null,
          laurels,
          words,
          actions,
        ),
      );
    });
    const ranked = r.sharebacks.some((s) => s.rating != null);
    // A first share redraws the whole page when asked, so What's next marks it done (lifecycle #14).
    const asking =
      canShare(r) && !r.mine.shareback ? sharebackForm(r, { onDone: (next) => (onShared ? onShared() : draw(next)) }) : null;
    // Not rated and nothing said yet: the laurels come first, above the words.
    const rateFirst = asking && r.mine.rating == null && !ownHidden.length ? ownRating(r) : null;
    if (!items.length && !asking) return box.replaceChildren();
    box.replaceChildren(
      ...[
        h('h2', { id: 'read-h' }, 'What we read'),
        ranked ? h('p', { class: 'muted section-purpose' }, 'Ranked by how each of us rated our own book.') : null,
        items.length ? h('ul', { class: 'round-read-list' }, items) : null,
        rateFirst,
        asking,
      ].filter(Boolean),
    );
    if (editing) box.querySelector('textarea')?.focus();
  };
  draw(round);
  return box;
}

/** F8 (club-e2e): the verb agrees with the count, as "1 of 2 has answered" does; held club addresses keep "have". */
export const pickedLine = (picked, members, held = audit3Held()) =>
  `${picked} of ${members} ${picked === 1 && !held ? 'has' : 'have'} picked.`;

/**
 * F6 (club-e2e): the Shelf's Next slot while a Your own pick round is open, in place of "Nothing picked yet.":
 * "This round: {theme}", how many have picked, and the way to the round on the club's Home.
 */
export const roundNextSlot = (r, { club = '/club' } = {}) =>
  h(
    'div',
    { class: 'round-next-slot', 'data-browse-only': '' },
    h('p', {}, h('strong', {}, `This round: ${r.theme || 'Your own pick'}`)),
    h('p', { class: 'muted' }, pickedLine(r.count.picked, r.count.members)),
    h('p', {}, h('a', { href: club, 'data-link': true }, 'See the round')),
  );

/** The card's heading: the round's name is the h2 and the format is its eyebrow (PA6); held club sites keep the old pair. */
export const roundHeading = (theme) =>
  audit2Held()
    ? [h('h2', {}, 'This round: your own pick'), theme ? h('p', { class: 'round-theme' }, theme) : null]
    : theme
      ? [h('p', { class: 'eyebrow' }, 'This round: your own pick'), h('h2', { class: 'round-theme' }, theme)]
      : [h('p', { class: 'eyebrow' }, 'This round'), h('h2', {}, 'Your own pick')];

/**
 * Home's card in a club set to "Each reads their own" (owner, Dec 9) with nothing up next and no round open: "Next round"
 * (Juno), since there's no single next book, and the way to start it for organizers. False for a one-book club.
 */
export const noRoundCard = (club, me) =>
  club.readFormat === 'own' &&
  h(
    'section',
    { class: 'card up-next' },
    h('h2', {}, 'Next round'),
    h(
      'p',
      { class: 'muted' },
      'No round open. ',
      me.role === 'organizer'
        ? h('a', { href: '/shelf/pick?format=own', 'data-link': true, class: 'button secondary small' }, 'Start the next round')
        : 'An organizer starts the next one, and everyone picks their own book.',
    ),
  );

/** The round on Home, for the asking member (B4, B5). Draws itself again after each change. */
export function roundCard(round, { timeZone, organizer = false }) {
  const card = h('section', { class: 'card round' });
  const draw = (r, { ending = false } = {}) => {
    if (!r) return card.replaceChildren(h('h2', {}, 'Next book'), h('p', { class: 'muted' }, 'Nothing picked yet.'));
    const { picked, members } = r.count;
    const mine = r.mine;
    // F9 (club-e2e): once the round's gathering has started, a pick is what the club met over: no more changing it.
    // Held club addresses keep Change.
    const met = !audit3Held() && Boolean(r.gathering?.startsAt && r.gathering.startsAt <= Date.now());
    const change = (text) => (met ? null : h('a', { href: '/shelf/own', 'data-link': true }, text));
    const skip = async () => draw((await api('PUT', `/api/club/rounds/${r.id}/pick`, { skip: true })).round);
    // replaceChildren is the DOM's own, so a missing part is left out here rather than written as "null".
    card.replaceChildren(
      ...[
        ...roundHeading(r.theme),
        r.gathering?.startsAt
          ? h(
              'p',
              { class: 'muted' },
              h('a', { href: `/gatherings/${r.gathering.id}`, 'data-link': true }, day(r.gathering.startsAt, timeZone)),
            )
          : null,
        h('p', { class: 'round-count' }, pickedLine(picked, members)),
        picksRow(r.picks, { mineTitle: mine?.shown ? mine.book.title : null }),
        !mine
          ? h(
              'div',
              { class: 'round-actions' },
              h('a', { href: '/shelf/own', 'data-link': true, class: 'button' }, 'Pick your book'),
              h('button', { type: 'button', class: 'link-button', onclick: skip }, 'Sit this one out'),
            )
          : mine.skipped
            ? h(
                'p',
                { class: 'muted' },
                'You’re sitting this one out. ',
                h('a', { href: '/shelf/own', 'data-link': true }, 'Pick your book'),
                '.',
              )
            : h(
                'div',
                { class: 'round-mine' },
                // A shown pick is already a tile above, labelled "Your pick" (Juno, lifecycle #11), so only Change stays here.
                mine.shown
                  ? met
                    ? null
                    : h('p', {}, change('Change your pick'))
                  : h(
                      'div',
                      { class: 'picked' },
                      cover(mine.book, 'S'),
                      h('p', {}, h('strong', {}, `Your pick: ${mine.book.title}`), met ? null : ' ', change('Change')),
                    ),
                showSwitch(r, draw),
                // F12 (club-e2e): only a shown pick gets "tell the club about it" after, so say so while there's time.
                !mine.shown && !met && !audit3Held()
                  ? h('p', { class: 'muted round-show-why' }, 'Show your pick so you can tell the club about it after.')
                  : null,
              ),
        // Laurels for your own book once the club has met, or as soon as you've rated it (owner, Dec 9).
        canRate(r) ? ownRating(r) : null,
        // After the club meets: one prompt, gone after Share or Not now (B6).
        canShare(r) && !mine.promptDone && !mine.shareback ? sharebackForm(r, { onDone: draw, notNow: true }) : null,
        canShare(r) && mine.shareback
          ? h(
              'p',
              { class: 'muted' },
              'You shared what you read with the club.',
              r.gathering
                ? [' ', h('a', { href: `/gatherings/${r.gathering.id}#what-we-read`, 'data-link': true }, 'See what we read')]
                : null,
            )
          : null,
        organizer && r.gathering && r.shareOpen ? nextRound(r, ending, draw, { second: !mine }) : null,
      ].filter(Boolean),
    );
  };
  draw(round);
  return card;
}

/**
 * The organiser's next step once the round's gathering has met (Juno, lifecycle #13): "Start the next round" opens the
 * pick sheet with Your own pick already chosen, and "End this round" asks inline first. Members see neither.
 */
function nextRound(r, ending, draw, { second = false } = {}) {
  const end = async () => {
    await api('POST', `/api/club/rounds/${r.id}/end`, {});
    draw(await loadRound());
  };
  return h(
    'div',
    { class: 'round-next' },
    // One primary per block (Juno, audit 2): when the organizer still has their own "Pick your book" above, that stays the
    // primary and this is the outline one. Held on a club's own address until the owner's yes (DOOR_AUDIT2).
    h(
      'a',
      { href: '/shelf/pick?format=own', 'data-link': true, class: second && !audit2Held() ? 'button secondary' : 'button' },
      'Start the next round',
    ),
    ending
      ? h(
          'div',
          { class: 'round-delete-ask round-end-ask', role: 'group', 'aria-label': 'End this round' },
          h('p', {}, 'End this round? Members can still share what they read.'),
          h(
            'p',
            { class: 'round-actions' },
            // A real button, since it commits a change; "Not yet" stays a link beside it (Juno, lifecycle #13).
            h('button', { type: 'button', class: 'secondary', onclick: end }, 'End the round'),
            h('button', { type: 'button', class: 'link-button', onclick: () => draw(r) }, 'Not yet'),
          ),
        )
      : h(
          'p',
          {},
          h(
            'button',
            { type: 'button', class: 'link-button tap-a2', onclick: () => draw(r, { ending: true }) },
            'End this round',
          ),
        ),
  );
}

/**
 * Puts the picked book on the member's Next up, unless it's already on their shelf: sent with no shelf, so a book
 * that's there stays where it is (reading.js). The new book's id for Undo, or null when nothing was added or it failed.
 */
async function addToNextUp(book) {
  try {
    const clean = Object.fromEntries(Object.entries(book).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    const res = await api('POST', '/api/me/books', clean);
    return res.existing ? null : res.book.id;
  } catch {
    return null;
  }
}

// Held on club sites (cltbb.com shows nothing new until the owner sees it there): flip after his OK.
const NEXT_UP_ON_CLUB_SITES = false;
const nextUpHere = (config) => NEXT_UP_ON_CLUB_SITES || !config.home;

/** Once the club's page draws its "Your pick" line, scroll it clear of the toast if they meet; never waits past 2 s. */
function keepPickClear(toast) {
  const place = () => {
    const line = document.querySelector('.round-mine');
    if (!line || !toast.isConnected) return Boolean(line);
    const by = clearOfToast(line.getBoundingClientRect(), toast.getBoundingClientRect());
    if (by) window.scrollBy({ top: by, behavior: 'instant' });
    return true;
  };
  if (place()) return;
  const seen = new MutationObserver(() => place() && seen.disconnect());
  seen.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => seen.disconnect(), 2000);
}

/** "Added to your Next up", with Undo, for about 4 seconds (held while in use). Undo takes the book off again; the pick stays. */
function nextUpToast(bookId) {
  document.querySelector('.toast.next-up')?.remove();
  const undo = h(
    'button',
    {
      type: 'button',
      onclick: async () => {
        undo.disabled = true;
        try {
          await api('DELETE', `/api/me/books/${bookId}`);
          note.textContent = 'Taken off your Next up.';
          undo.remove();
        } catch {
          undo.disabled = false;
        }
      },
    },
    'Undo',
  );
  const note = h('span', {}, 'Added to your Next up.');
  const toast = h('div', { class: 'toast next-up', role: 'status' }, note, undo);
  document.body.append(toast);
  keepPickClear(toast);
  // About 4 seconds, since at 320 it sits over the "Show my pick" switch (Juno, #428); never while it's in use.
  let timer = setTimeout(() => toast.remove(), 4000);
  const hold = () => clearTimeout(timer);
  const resume = () => {
    clearTimeout(timer);
    timer = setTimeout(() => toast.remove(), 4000);
  };
  toast.addEventListener('pointerenter', hold);
  toast.addEventListener('focusin', hold);
  toast.addEventListener('pointerleave', resume);
  toast.addEventListener('focusout', resume);
}

/** "Pick your book" (B4): From your list, then Stoa's picks, then search. Tap a book, then "This is my pick". */
export async function roundPickPage(me, { render, navigate, config }) {
  // Your list and Stoa's picks are read with the round, not after it (first-visit weight): two round trips become one.
  const lists = Promise.all([
    api('GET', '/api/me/books').catch(() => null),
    api('GET', '/api/picks').catch(() => null),
    // Stoa's book of the month (SPEC-BOOK-OF-MONTH §4b) comes with the club read.
    api('GET', '/api/club').catch(() => null),
  ]);
  const round = await loadRound();
  if (!round) return navigate(clubPath(config));
  const [mineRes, picksRes, clubRes] = await lists;
  const botm = clubRes?.bookOfMonth || null;
  const list = (mineRes?.books || []).filter((b) => b.shelf === 'want').slice(0, 12);
  const stoa = picksRes ? firstPicks(picksRes.shelves, 12) : [];
  const chosen = h('div', { class: 'picked-details' });
  let choice = null;
  let listed = null;
  const choose = (book, payload, nextUp = null) => {
    choice = payload;
    listed = nextUp;
    chosen.replaceChildren(
      form(
        { class: 'card' },
        [
          h(
            'div',
            { class: 'picked' },
            cover(book),
            h('div', {}, h('h2', {}, book.title), h('p', { class: 'muted' }, byline(book))),
          ),
          h('button', { type: 'submit' }, 'This is my pick'),
        ],
        async () => {
          await api('PUT', `/api/club/rounds/${round.id}/pick`, { book: choice });
          // A pick also goes on the member's own Next up (PROPOSAL-CLUBS-CONNECTED P1 #2). It never moves a book that's
          // already on their shelf, and a failure here leaves the pick as it is.
          const added = listed && nextUpHere(config) ? await addToNextUp(listed) : null;
          navigate(clubPath(config));
          if (added) nextUpToast(added);
        },
      ),
    );
    chosen.scrollIntoView({ block: 'start' });
    chosen.querySelector('button[type=submit]')?.focus({ preventScroll: true });
  };
  const row = (title, books, payload, nextUp = () => null) =>
    books.length
      ? h(
          'section',
          { class: 'first-picks' },
          h('h2', {}, title),
          h(
            'ul',
            { class: 'cover-scroll' },
            books.map((b) =>
              h(
                'li',
                {},
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'cover-card plain',
                    'aria-label': `${b.title}${b.authors?.length ? ` by ${authorList(b.authors, ' and ')}` : ''}`,
                    onclick: () => choose(b, payload(b), nextUp(b)),
                  },
                  h('span', { class: 'cover-card-art' }, cover(b, 'M')),
                  h('strong', {}, b.title),
                  h('span', { class: 'muted' }, authorList(b.authors, ' and ')),
                ),
              ),
            ),
          ),
        )
      : null;
  const { search, results, manual } = bookFinder((r) =>
    choose(
      r,
      { title: r.title, authors: r.authors, cover: coverId(r.coverUrl) },
      { title: r.title, authors: r.authors, isbn: r.isbn, coverUrl: r.coverUrl, openLibraryKey: r.openLibraryKey },
    ),
  );
  render(
    h(
      'section',
      { class: 'narrow round-pick' },
      h('p', { class: 'eyebrow' }, 'This round: your own pick'),
      h('h1', {}, 'Pick your book'),
      round.theme ? h('p', { class: 'lede' }, round.theme) : null,
      // First, labelled and not preselected (SPEC-BOOK-OF-MONTH §4b): the same line members see in the book step.
      // Under its own h2, so the row's h3 never follows the page's h1 (Vera A, axe heading-order).
      botm
        ? h(
            'section',
            { class: 'pitched-list botm-pick' },
            h('h2', {}, 'Stoa’s book of the month'),
            h(
              'ul',
              { class: 'book-list' },
              botmSuggestion(
                botm,
                'Pick it',
                () =>
                  choose(
                    { ...botm, title: botm.fullTitle },
                    { workId: botm.id },
                    { title: botm.fullTitle, authors: botm.authors },
                  ),
                { label: false },
              ),
            ),
          )
        : null,
      row('From your list', list, (b) => ({ mineId: b.id })),
      row(
        'Stoa’s picks',
        stoa,
        (b) => ({ workId: b.id }),
        (b) => ({ title: b.title, authors: b.authors, isbn: b.isbn }),
      ),
      h('h2', { class: 'find-any' }, 'Or find any book'),
      field('Search', search),
      results,
      chosen,
      manual,
    ),
  );
}
