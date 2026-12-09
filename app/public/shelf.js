// The Shelf (nominations, up next, past reads), nominating a book, and ranked votes.

import { audit3Held, doorHeld, verbD } from './door-hold.js';
import { cover, byline, amazonLinkFor, curly, heroTitle } from './cover.js';
import { fitRowLine } from './lead-fit.js';
import { h, api, form, field, copy, countTag, STOA_QUESTIONS_TITLE, STOA_QUESTIONS_SOURCE, authorList } from './ui.js';
import { reviewsSection, threadSection, wallSection, findText, fold } from './talk.js';
import { wallNotesSection } from './wall.js';
import { labels } from './brand.js';
import { BASE } from './base.js';
import { stoaBookHref } from './stoa-link.js';
import { openSheet } from './mobile.js';
import { statusControl } from './status-control.js';
import { closesText, clubZoneLine, fromClubMinute } from './times.js';
import { yourShelfRail, stoaFind, stoaBook, drawResults, titleKey } from './suggest-from.js';
import { formatChoice, loadRound, loadShelfRounds, roundNextSlot, roundShelf, roundsHere, startRoundForm } from './rounds.js';

const STATUS_LABEL = { up_next: 'Next book', read: 'Past reads' };

/** Whether this club's next book is an organizer's pick (members pitch, nobody votes). */
export const organizerPicks = (me) => me.club?.pickMode === 'organizer';

/** A shelf status in the club's words: in an organizer-pick club, nominations are pitches. */
// P1 #5: "Suggested" in every club; the club door keeps "Nominated" or "Pitched" while item D is held (door-hold.js).
const statusLabel = (status, me) =>
  status === 'nominated' ? verbD('Suggested', organizerPicks(me) ? 'Pitched' : 'Nominated') : STATUS_LABEL[status];

export { cover, COVER_BREAKS, coverTitle, coverSrc, bookYear, byline, affiliateNote, amazonLinkFor } from './cover.js';

/**
 * R3-18: a suggested book on the club Shelf is the list row Read together uses (PA8): its 64 px cover, title, author
 * and one line, between hairlines with no card. The line is the pitch, the suggester's first name then “{pitch}”,
 * when it fits in 2 lines (strict, lead-fit.js: never clamped), else "Suggested by {name}" (Juno). In a club where an
 * organizer picks, the organizer's "Pick it" sits under the text.
 */
function suggestedRow(book, { onPick, pitched = false } = {}) {
  const name = book.nominatedBy?.name;
  const by = name ? `${verbD('Suggested', pitched ? 'Pitched' : 'Nominated')} by ${name}` : null;
  const pitch = book.pitch ? curly(`${name ? `${name.split(' ')[0]}: ` : ''}“${book.pitch}”`) : null;
  const reasons = [pitch, by].filter(Boolean).map((t) => [t]);
  const li = h(
    'li',
    { class: 'list-row wall-row suggested-row', 'data-find': findText(book) },
    h(
      'a',
      { href: `/books/${book.id}`, 'data-link': true, class: 'pick-row' },
      cover(book, 'S'),
      h(
        'span',
        { class: 'pick-row-body' },
        h('strong', {}, curly(book.title)),
        book.authors?.length ? h('span', { class: 'muted' }, authorList(book.authors, ', ')) : null,
        reasons.length
          ? h('span', { class: 'list-row-line', 'data-alts': JSON.stringify(reasons), 'data-strict': '' }, reasons[0][0])
          : null,
      ),
    ),
    onPick
      ? h(
          'p',
          { class: 'suggested-acts' },
          h('button', { type: 'button', class: 'secondary small', onclick: () => onPick(book) }, 'Pick it'),
        )
      : null,
  );
  if (reasons.length) fitRowLine(li);
  return li;
}

function bookCard(book, { selectable, selected, onToggle, onPick, pitched = Boolean(onPick) } = {}) {
  return h(
    'li',
    { class: 'book', 'data-find': findText(book), 'data-book-id': book.id },
    cover(book),
    h(
      'div',
      { class: 'book-body' },
      h('h3', {}, h('a', { href: `/books/${book.id}`, 'data-link': true }, curly(book.title))),
      byline(book) ? h('p', { class: 'muted' }, byline(book)) : null,
      book.pitch
        ? h('blockquote', {}, `“${book.pitch}”`, book.nominatedBy ? h('cite', {}, ` ${book.nominatedBy.name}`) : null)
        : null,
      !book.pitch && book.nominatedBy
        ? h('p', { class: 'muted small' }, `${verbD('Suggested', pitched ? 'Pitched' : 'Nominated')} by ${book.nominatedBy.name}`)
        : null,
      onPick
        ? h(
            'div',
            { class: 'actions' },
            h('button', { type: 'button', class: 'secondary small', onclick: () => onPick(book) }, 'Pick it'),
          )
        : null,
      selectable
        ? h(
            'label',
            { class: 'check' },
            h('input', { type: 'checkbox', checked: selected, onchange: (e) => onToggle(book.id, e.target.checked) }),
            ' In the vote',
          )
        : null,
    ),
  );
}

/**
 * Back from "start a club around this book" (/shelf?added=<pick id>): one line saying where the
 * book went. The address is tidied so a reload doesn't say it again.
 */
function addedNote(books, me) {
  const url = new URL(location.href);
  if (!url.searchParams.has('added')) return null;
  url.searchParams.delete('added');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  const book = books[0];
  if (!book) return null;
  return h(
    'p',
    { class: 'added-note', role: 'status' },
    h('em', {}, curly(book.title)),
    ` is on your shelf, under ${statusLabel(book.status, me)}.`,
  );
}

/**
 * W3-1: an organizer whose club has one nomination and nothing read or up next (often a club just
 * started from a book on stoareads.com) can make it the first book in one tap, with no vote.
 * Members still see the vote note: only organizers can pick.
 */
function firstBookNote(book, navigate) {
  const status = h('span', { class: 'form-status', role: 'status' });
  const button = h(
    'button',
    {
      type: 'button',
      class: 'secondary',
      onclick: async () => {
        button.disabled = true;
        status.textContent = '';
        try {
          const { upcoming } = await api('GET', '/api/gatherings');
          await afterPick(book, upcoming.length ? undefined : 'new', navigate);
        } catch (e) {
          button.disabled = false;
          status.textContent = e.message;
        }
      },
    },
    'Make it our first book',
  );
  return h(
    'div',
    { class: 'first-book-note' },
    h(
      'p',
      { class: 'muted section-note' },
      verbD(
        'No vote needed for the first one. Or suggest one more to vote.',
        'No vote needed for the first one. Or nominate one more to vote.',
      ),
    ),
    h('div', { class: 'actions' }, button, status),
  );
}

/**
 * What the Nominated section says under its heading, in a club that votes. One nomination with
 * nothing read or up next is the club's first book (W3-1): organizers can just make it so.
 * Members, and clubs that already have a book, keep the note that a vote needs two.
 */
export function nominationNote({ organizer, picks, books }) {
  const nominated = books.filter((b) => b.status === 'nominated').length;
  if (picks || nominated !== 1) return null;
  const first = !books.some((b) => b.status === 'read' || b.status === 'up_next');
  return organizer && first ? 'first-book' : organizer ? 'one-more' : null;
}

/** W3-1: up to six of Stoa's start-here picks (nonfiction only), for a club's first book. */
export function firstPicks(shelves, max = 6) {
  // Shorter first, by sourced page counts only (BOOKS.md): known short or medium, then unknown, then long.
  const rank = (b) => (b.pages == null ? 1 : b.pages <= 400 ? 0 : 2);
  const starts = shelves
    .map((s) => s.books.find((b) => b.start) || null)
    .filter(Boolean)
    .map((b, i) => ({ b, i }))
    .sort((x, y) => rank(x.b) - rank(y.b) || (x.b.pages ?? 0) - (y.b.pages ?? 0) || x.i - y.i)
    .map(({ b }) => b);
  // Nonfiction only (squad/MISSION.md): the shelves come without the fiction ones, and a stray
  // fiction pick is skipped here too.
  // A book that starts two shelves is listed once (lifecycle #15), by title and first author, so two editions count once.
  const seen = new Set();
  const once = (b) => {
    const key = `${String(b.title).trim().toLowerCase()}|${String(b.authors?.[0] ?? '')
      .trim()
      .toLowerCase()}`;
    return seen.has(key) ? false : seen.add(key);
  };
  return starts.filter((b) => b.kind !== 'fiction' && once(b)).slice(0, max);
}

export async function shelfPage(me, { render, navigate, config = {} }) {
  const shelfP = api('GET', '/api/books');
  // Slice 7: shelf v3 behind CLUB_SHELF3 (club-shelf3.js), today's list and wall otherwise or as their fallback.
  // Imported when the Shelf opens, never on the first load; a club's own address too since Seph's yes (cltbb card 2).
  const cs3P = import('./club-shelf3.js').catch(() => null).then((cs3) => (cs3?.clubShelf3On(config) ? cs3 : null));
  // F6 (club-e2e): an open Your own pick round fills the Next slot instead of "Nothing picked yet." Held club addresses
  // keep the empty slot.
  const openRoundP = roundsHere(config) && !audit3Held() ? loadRound() : Promise.resolve(null);
  const [{ books }, { votes }, wall, rounds, top, openRound] = await Promise.all([
    shelfP,
    api('GET', '/api/votes'),
    cs3P.then((cs3) =>
      cs3
        ? cs3
            .pastReadsSection(me, { navigate, cover, keep: keepButton, wall: () => wallSection(cover, config) })
            .catch(() => wallSection(cover, config))
        : wallSection(cover, config),
    ),
    roundsHere(config) ? loadShelfRounds() : [],
    // The current read and what comes after it, covers out; null keeps the "Next book" list.
    Promise.all([shelfP, cs3P]).then(([{ books, currentId }, cs3]) =>
      cs3
        ? cs3
            .topSection(me, {
              books,
              currentId,
              navigate,
              cover,
              keep: keepButton,
              suggest: verbD('Suggest a book', organizerPicks(me) ? 'Pitch a book' : 'Nominate a book'),
            })
            .catch(() => null)
        : null,
    ),
    openRoundP.catch(() => null),
  ]);
  const organizer = me.member.role === 'organizer';
  const picks = organizerPicks(me);
  const open = votes.filter((v) => v.status !== 'closed');
  const nominated = books.filter((b) => b.status === 'nominated');
  const onPick = organizer && picks ? (book) => pickSheet(book, { navigate }) : undefined;
  const note = nominationNote({ organizer, picks, books });

  // Organizers start a vote from a sheet, so the Shelf itself stays a list (D-4).
  const canStartVote = organizer && !picks && nominated.length >= 2 && !open.length;
  const openVoteSheet = () => {
    // On the club's clock, as on the gathering form (Juno, lifecycle #5).
    const tz = me.club.timezone;
    const zone = clubZoneLine(tz);
    const sheet = openSheet(
      'Start a vote',
      form(
        { class: 'vote-sheet' },
        [
          h(
            'fieldset',
            { class: 'vote-books' },
            h('legend', {}, 'Which books?'),
            nominated.map((b) =>
              h(
                'label',
                { class: 'check' },
                h('input', { type: 'checkbox', name: 'book', value: b.id, checked: true }),
                ` ${b.title}`,
              ),
            ),
          ),
          field('Question', h('input', { name: 'title', placeholder: 'What should we read next?', maxlength: 120 })),
          // One datetime field, the same control as the gathering form's (Juno, lifecycle #5).
          field(
            'Voting closes',
            h('input', { name: 'closesAt', type: 'datetime-local' }),
            `Optional. You can also close it yourself. Results stay hidden until it closes.${zone ? ` ${zone}` : ''}`,
          ),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'anonymous' }), ' Keep ballots anonymous'),
          h('button', { type: 'submit' }, 'Open the vote'),
        ],
        async (data) => {
          const bookIds = [...sheet.querySelectorAll('input[name=book]:checked')].map((i) => i.value);
          if (bookIds.length < 2) throw new Error(verbD('Pick at least two books.', 'Choose at least two books.'));
          const closesAt = data.closesAt ? fromClubMinute(data.closesAt, tz) : undefined;
          const { vote } = await api('POST', '/api/votes', {
            title: data.title || undefined,
            bookIds,
            closesAt,
            anonymous: Boolean(data.anonymous),
          });
          sheet.close();
          navigate(`/votes/${vote.id}`);
        },
      ),
    );
  };

  const section = (status) => {
    const list = books.filter((b) => b.status === status);
    const pitched = picks && status === 'nominated';
    return h(
      'section',
      { class: `shelf-section shelf-${status}`, 'data-find-section': true },
      h('h2', {}, statusLabel(status, me), list.length ? countTag(list.length) : null),
      status === 'nominated' && canStartVote
        ? h(
            'div',
            { class: 'actions section-actions' },
            h('button', { type: 'button', class: 'secondary', id: 'start-vote', onclick: openVoteSheet }, 'Start a vote'),
          )
        : null,
      status === 'nominated' && note === 'first-book' ? firstBookNote(nominated[0], navigate) : null,
      status === 'nominated' && note === 'one-more'
        ? h(
            'p',
            { class: 'muted section-note' },
            verbD(
              'A vote needs at least two suggestions. One more to go.',
              'A vote needs at least two nominations. One more to go.',
            ),
          )
        : null,
      pitched && list.length
        ? h(
            'p',
            { class: 'muted section-note' },
            organizer
              ? verbD(
                  'Books members suggested. Pick the one the club reads next.',
                  'Books members pitched. Pick the one the club reads next.',
                )
              : verbD(
                  'Books members suggested. An organizer picks the next one.',
                  'Books members pitched. An organizer picks the next one.',
                ),
          )
        : null,
      list.length && status === 'nominated'
        ? h(
            'ul',
            { class: 'pick-list-rows wall-list suggested-list' },
            list.map((b) => suggestedRow(b, { onPick: pitched ? onPick : undefined, pitched })),
          )
        : list.length
          ? h(
              'ul',
              { class: 'book-list' },
              list.map((b) =>
                bookCard(b, {
                  onPick: pitched ? onPick : undefined,
                  pitched,
                }),
              ),
            )
          : h(
              'p',
              { class: 'muted empty' },
              status === 'nominated'
                ? pitched
                  ? verbD('Nothing suggested yet.', 'Nothing pitched yet.')
                  : verbD('Nothing suggested yet. Be the first.', 'Nothing nominated yet. Be the first.')
                : // Club empty states (Iris): say who moves it next. An organizer has "Pick the next book" above.
                  organizer
                  ? 'Nothing picked yet.'
                  : picks
                    ? 'Nothing picked yet. An organizer picks it from the suggestions.'
                    : 'Nothing picked yet. Suggest a book and the club chooses.',
            ),
    );
  };

  // Shelf v3 (off a club's own address; cltbb.com keeps today's header until Seph says, Juno PA5): two actions in one
  // row, Suggest (primary) then Rank, and a search button that opens the field under them. "Pick the next book" stands
  // on the "Next book" plank, where it acts.
  const v3 = Boolean(await cs3P);
  const finder = books.length || rounds.length || wall.querySelector('[data-find]') ? shelfSearch() : null;
  const pickVerbOnly = organizer && picks && !audit3Held();
  // V3/C11: the override is its own action; cltbb.com keeps "Skip the vote".
  const overrideText = !picks && !audit3Held() ? (v3 ? 'Pick the next book yourself' : 'Skip the vote') : 'Pick the next book';
  // C11: needs a finished book.
  const canRank = books.some((b) => b.status === 'read');
  const pickHere = organizer && v3 && top && !pickVerbOnly;
  // With nothing up next (VA9), the organiser's one action is in the "Nothing picked yet." line itself (Juno).
  const pickLink = () => h('a', { href: '/shelf/pick', 'data-link': true }, overrideText);
  const noneLink = pickHere ? top.querySelector('.cs3-none a') : null;
  if (noneLink) noneLink.replaceWith(pickLink());
  else if (pickHere) top.append(h('p', { class: 'cs3-pick', 'data-browse-only': '' }, pickLink()));
  if (v3 && finder) finder.hidden = true;
  const suggestText = verbD('Suggest a book', picks ? 'Pitch a book' : 'Nominate a book');
  const toggleFinder = (button) => {
    const opening = finder.hidden;
    finder.hidden = !opening;
    button.setAttribute('aria-expanded', String(opening));
    if (opening) finder.querySelector('input')?.focus();
  };
  if (v3 && finder)
    finder.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const button = document.querySelector('.shelf-find-open');
      if (button) (toggleFinder(button), button.focus());
    });
  const v3Head = () =>
    h(
      'section',
      { class: 'porch-head porch-head-v3' },
      h('h1', {}, 'Our shelf'),
      h(
        'div',
        { class: 'actions' },
        // Suggest opens the club's search under the row, focused (Juno, #497): a book already on the shelf shows, and
        // one that isn't is a tap away ("Look it up to suggest"). Tapped again, or Escape, it closes.
        // V3 (club-e2e, Juno): in a club where the organizer picks, the organizer's verb is Pick, never Suggest beside it.
        pickVerbOnly
          ? h('a', { href: '/shelf/pick', 'data-link': true, class: 'button' }, 'Pick the next book')
          : finder
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'button shelf-find-open',
                  'aria-expanded': 'false',
                  'aria-controls': 'shelf-find',
                  onclick: (e) => toggleFinder(e.currentTarget),
                },
                suggestText,
              )
            : h('a', { href: '/shelf/nominate', 'data-link': true, class: 'button' }, suggestText),
        canRank ? h('a', { href: '/rankings', 'data-link': true, class: 'button secondary' }, 'Rank our reads') : null,
      ),
      // No top shelf yet (nothing read or up next): Pick the next book stays a link under the actions.
      organizer && !pickHere && !pickVerbOnly
        ? h('p', { class: 'porch-head-link' }, h('a', { href: '/shelf/pick', 'data-link': true }, overrideText))
        : null,
    );

  render(
    v3
      ? v3Head()
      : h(
          'section',
          { class: 'porch-head' },
          h('h1', {}, 'Our shelf'),
          h(
            'div',
            { class: 'actions' },
            organizer && picks ? h('a', { href: '/shelf/pick', 'data-link': true, class: 'button' }, 'Pick the next book') : null,
            h(
              'a',
              { href: '/shelf/nominate', 'data-link': true, class: `button${organizer && picks ? ' secondary' : ''}` },
              verbD('Suggest a book', picks ? 'Pitch a book' : 'Nominate a book'),
            ),
            h('a', { href: '/rankings', 'data-link': true, class: 'button secondary' }, 'Rank our reads'),
          ),
          // A vote club's organiser can still start a round or choose a book outright: a text link under the shared
          // actions (Juno, lifecycle #13).
          organizer && !picks
            ? h('p', { class: 'porch-head-link' }, h('a', { href: '/shelf/pick', 'data-link': true }, overrideText))
            : null,
        ),
    addedNote(books, me),
    finder,
    open.length && !picks
      ? h(
          'section',
          { class: 'card vote-callout' },
          open.map((v) =>
            h(
              'div',
              { class: 'vote-open' },
              h(
                'div',
                {},
                h('p', { class: 'vote-open-label' }, 'Vote open'),
                h('h2', {}, v.title),
                h('p', { class: 'muted' }, `${v.books.length} books, ${votedCount(v)}`),
              ),
              h('a', { href: `/votes/${v.id}`, 'data-link': true, class: 'button' }, 'Vote'),
            ),
          ),
        )
      : null,
    top || section('up_next'),
    section('nominated'),
    // Your own pick (B7): each round the club has met for, newest first, beside the books read together.
    roundShelf(rounds, { timeZone: me.club?.timezone }),
    wall,
  );
  fillOpenRound(openRound, config);
  drawShelvesNow();
  showJustSuggested();
  if (location.hash === '#start-vote' && canStartVote) openVoteSheet();
}

/**
 * F6: an open Your own pick round takes the empty Next slot. Its "Pick the next book" links go, and so does the
 * heading's "0", which would contradict the round's own count (Juno on #514).
 */
function fillOpenRound(openRound, config) {
  const emptyNext = document.querySelector('.cs3-none') || document.querySelector('.shelf-up_next > p.empty');
  if (!openRound || openRound.endedAt || !emptyNext) return;
  const slot = roundNextSlot(openRound, { club: config.site && !config.home ? '/club' : '/' });
  emptyNext.replaceWith(slot);
  document.querySelector('.cs3-pick')?.remove();
  for (const a of document.querySelectorAll('main a[href$="/shelf/pick"]')) {
    const line = a.parentElement;
    if (line?.classList.contains('porch-head-link')) line.remove();
    else a.remove();
  }
  for (const count of slot.closest('section')?.querySelectorAll('h2 .count') ?? []) count.remove();
  // V3 (club-e2e, Juno): while the round is open, its verb is Pick, so the Shelf doesn't also ask to suggest. An empty
  // Suggested section goes too; one with books in it stays, so nothing on the shelf is hidden.
  document.querySelector('.porch-head .shelf-find-open, .porch-head a[href$="/shelf/nominate"]')?.remove();
  const suggested = document.querySelector('.shelf-nominated');
  if (suggested?.querySelector('.empty')) suggested.remove();
}

/**
 * Shelf v3 draws once it knows its width. Asked here, straight after render, the top shelf and the past reads take their
 * full height before the first paint, as My Shelf's do (library.js), instead of a frame later, when everything under
 * the top shelf jumped down by its height (CLS 0.24 at 375 on the rig, D).
 */
export function drawShelvesNow(root = document) {
  const screen = typeof innerHeight === 'number' ? innerHeight : 900;
  for (const el of root.querySelectorAll('.cs3 > [data-browse-only] > :first-child')) el.drawTo?.(screen + 1500);
}

/**
 * Search the club's own books as you type: nominations, up next and the wall narrow to matches.
 * When nothing on the shelf matches, it offers to look the book up and nominate it.
 */
function shelfSearch() {
  const status = h('p', { class: 'shelf-find-status muted', role: 'status', 'aria-live': 'polite' });
  const run = (raw) => {
    const page = input.closest('main') || document;
    const q = fold(raw).trim();
    const words = q.split(/\s+/).filter(Boolean);
    let hits = 0;
    for (const item of page.querySelectorAll('[data-find]')) {
      const show = words.every((w) => item.dataset.find.includes(w));
      item.hidden = !show;
      if (show) hits++;
    }
    for (const sec of page.querySelectorAll('[data-find-section]'))
      sec.hidden = Boolean(q) && !sec.querySelector('[data-find]:not([hidden])');
    // Shelf v3's past reads (club-shelf3.js): the spines step aside while searching, and a plain list of matches shows.
    for (const el of page.querySelectorAll('[data-browse-only]')) el.hidden = Boolean(q);
    for (const el of page.querySelectorAll('[data-find-only]')) el.hidden = !q;
    // Calls to action that aren't books step aside while searching.
    for (const el of page.querySelectorAll('.vote-callout, .start-vote')) el.hidden = Boolean(q);
    if (!q) return status.replaceChildren();
    const lookUp = h(
      'a',
      { href: `/shelf/nominate?q=${encodeURIComponent(raw.trim())}`, 'data-link': true },
      verbD('Look it up to suggest', 'Look it up to nominate'),
    );
    status.replaceChildren(
      hits
        ? `${hits} of the club’s books ${hits === 1 ? 'matches' : 'match'}. Not the one? `
        : `Nothing on the shelf matches “${raw.trim()}”. `,
      lookUp,
    );
  };
  const input = h('input', {
    type: 'search',
    name: 'find',
    placeholder: 'Title, author or ISBN',
    autocomplete: 'off',
    enterkeyhint: 'search',
    'aria-label': 'Search the club’s books',
    oninput: (e) => run(e.target.value),
  });
  return h(
    'div',
    { class: 'shelf-find', id: 'shelf-find', role: 'search' },
    h('label', { class: 'shelf-find-field' }, h('span', { class: 'sr-only' }, 'Search the club’s books'), input),
    status,
  );
}

/**
 * Find a book: search Open Library as you type, or type one in by hand. onChoose(book) gets the
 * book's details, ready to send to POST /api/books. Returns the search box, its results and the
 * by-hand form, for the page to lay out.
 */
export function bookFinder(onChoose, { stoa = false, onClubShelf = new Set() } = {}) {
  const results = h('ul', { class: `search-results${stoa ? ' sf-results' : ''}`, 'aria-live': 'polite' });
  let timer;
  let asked = 0;
  const search = h('input', {
    type: 'search',
    placeholder: 'Title, author or ISBN',
    'aria-label': 'Search for a book',
    oninput: (e) => {
      clearTimeout(timer);
      const q = e.target.value.trim();
      if (q.length < 2) return results.replaceChildren();
      timer = setTimeout(async () => {
        if (stoa) {
          // The suggest page (Juno, Nov 24): Stoa's own books first, then Open Library's under "Not on Stoa yet".
          const mine = ++asked;
          results.replaceChildren(h('li', { class: 'muted' }, 'Searching…'));
          const [found, open] = await Promise.all([
            stoaFind(q).catch(() => []),
            api('GET', `/api/books/search?q=${encodeURIComponent(q)}`)
              .then((d) => d.results)
              .catch(() => []),
          ]);
          if (mine === asked) drawResults(results, { stoa: found, open, onClubShelf, onChoose });
          return;
        }
        results.replaceChildren(h('li', { class: 'muted' }, 'Searching Open Library…'));
        try {
          const data = await api('GET', `/api/books/search?q=${encodeURIComponent(q)}`);
          results.replaceChildren(
            ...(data.results.length
              ? data.results.map((r) =>
                  h(
                    'li',
                    {},
                    h(
                      'button',
                      { type: 'button', class: 'result', onclick: () => onChoose(r) },
                      cover(r, 'S'),
                      h('span', {}, h('strong', {}, r.title), h('span', { class: 'muted' }, byline(r))),
                    ),
                  ),
                )
              : [h('li', { class: 'muted' }, 'No matches. Try other words, or add it by hand below.')]),
          );
        } catch (err) {
          results.replaceChildren(h('li', { class: 'error' }, err.message));
        }
      }, 300);
    },
  });

  const manual = h(
    'details',
    { class: stoa ? 'manual sf-manual' : 'manual' },
    h('summary', {}, stoa ? 'Add it by hand' : 'Can’t find it? Add it by hand'),
    form(
      { class: 'card' },
      [
        field('Title', h('input', { name: 'title', required: true, maxlength: 200 })),
        field('Author', h('input', { name: 'author', maxlength: 100 })),
        field('Year', h('input', { name: 'year', inputmode: 'numeric', maxlength: 5 })),
        field('ISBN', h('input', { name: 'isbn', maxlength: 20 }), 'Optional. Used to link to the book on Amazon.'),
        field(
          'Amazon link',
          h('input', { name: 'amazonLink', type: 'url', maxlength: 500, placeholder: 'https://www.amazon.com/dp/…' }),
          'Optional. Without one, Stoa links to it by ISBN or title.',
        ),
        h('button', { type: 'submit' }, 'Use this book'),
      ],
      async ({ title, author, year, isbn, amazonLink }) => {
        if (!title.trim()) throw new Error('Give the book a title');
        manual.open = false;
        onChoose({
          title: title.trim(),
          authors: author ? [author] : [],
          year: year || undefined,
          isbn: isbn || undefined,
          amazonLink: amazonLink || undefined,
        });
      },
    ),
  );
  return { search, results, manual };
}

/** A member picker: who pitched a book. */
export function pitcherSelect(members, selected) {
  return h(
    'select',
    { name: 'pitchedBy' },
    members.map((m) => h('option', { value: m.id, selected: m.id === selected }, m.name)),
  );
}

/**
 * Which gathering a picked book is for: one coming up (the first with no book yet is suggested), a
 * new one to plan next, or none for now. Leaves out `except`, the gathering the pitches came from.
 */
export function gatheringSelect(upcoming, { except } = {}) {
  const ahead = upcoming.filter((g) => (g.status === 'proposing' || g.status === 'set') && g.id !== except);
  const suggested = ahead.find((g) => !g.book) || null;
  const day = (g) =>
    g.startsAt ? new Date(g.startsAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'date to be set';
  return h(
    'select',
    { name: 'gatheringId' },
    ahead.map((g) =>
      h('option', { value: g.id, selected: g === suggested }, `${g.title}, ${day(g)}${g.book ? ` (now: ${g.book.title})` : ''}`),
    ),
    h('option', { value: 'new', selected: !suggested }, 'A new gathering, planned next'),
    h('option', { value: '' }, 'No gathering yet'),
  );
}

/** Where to go once a book is picked: its gathering, the new-gathering form, or the book itself. */
async function afterPick(book, gatheringId, navigate) {
  const target = gatheringId && gatheringId !== 'new' ? gatheringId : undefined;
  await api('POST', `/api/books/${book.id}/pick`, { gatheringId: target });
  if (target) navigate(`/gatherings/${target}`);
  else if (gatheringId === 'new') navigate(`/gatherings/new?book=${book.id}`);
  else navigate(`/books/${book.id}`);
}

/**
 * Organizers, in a club where they pick: make a book on the shelf the next read, and say which
 * gathering it's for. Opens as a sheet over the page.
 */
export async function pickSheet(book, { navigate, except } = {}) {
  const { upcoming } = await api('GET', '/api/gatherings');
  const sheet = openSheet(
    'Pick the next book',
    h(
      'div',
      { class: 'picked' },
      cover(book, 'S'),
      h('div', {}, h('strong', {}, curly(book.title)), byline(book) ? h('p', { class: 'muted' }, byline(book)) : null),
    ),
    form(
      { class: 'pick-form' },
      [
        field('For', gatheringSelect(upcoming, { except }), 'It becomes the next book, and the book for that gathering.'),
        h(
          'div',
          { class: 'actions' },
          h('button', { type: 'submit' }, 'Make it our next book'),
          h('button', { type: 'button', class: 'secondary', onclick: () => sheet.close() }, 'Not yet'),
        ),
      ],
      async ({ gatheringId }) => {
        await afterPick(book, gatheringId, navigate);
        sheet.close();
      },
    ),
  );
  return sheet;
}

/**
 * F14 (Juno): the rest of Stoa's picks open in the same rail, in place on Pick the next book. Nothing here leaves the
 * pick flow, and every pick is one card, one tap from being the club's next book.
 */
export function morePicksButton(rail, rest, card) {
  const more = h(
    'button',
    {
      type: 'button',
      class: 'link-button tap',
      onclick: () => {
        const added = rest.map(card);
        rail.append(...added);
        more.closest('p')?.remove();
        added[0]?.querySelector('button')?.focus();
      },
    },
    'See all of Stoa’s picks',
  );
  return h('p', {}, more);
}

/**
 * Nominate a book (or pitch one, in a club where an organizer picks), or, with `pick`, an
 * organizer's own pick of the next book: one already pitched, or any book at all.
 */
export async function nominatePage(me, { render, navigate, config }, { pick = false } = {}) {
  const picks = organizerPicks(me);
  const organizer = me.member.role === 'organizer';
  if (pick && !organizer) return navigate('/shelf');
  const details = h('div', { class: 'picked-details' });
  let picked = null;
  // The club read comes in both modes: it carries Stoa's book of the month for the list below (SPEC-BOOK-OF-MONTH §4b).
  const [shelf, club, gatherings] = pick
    ? await Promise.all([api('GET', '/api/books'), api('GET', '/api/club'), api('GET', '/api/gatherings')])
    : [await api('GET', '/api/books').catch(() => null), await api('GET', '/api/club').catch(() => null), null];
  // The club's books still up for a pick, by title: your shelf leaves them out, and search says they're already there.
  const onClubShelf = new Set((shelf?.books || []).filter((b) => b.status !== 'read').map((b) => titleKey(b.title)));
  let fromShelf = null;

  const showPicked = () => {
    details.replaceChildren(
      picked
        ? form(
            { class: 'card' },
            [
              h(
                'div',
                { class: 'picked' },
                cover(picked),
                h(
                  'div',
                  {},
                  h('h2', {}, picked.title),
                  // Authors joined with "and", as the result rows (Juno, #721).
                  h('p', { class: 'muted' }, [authorList(picked.authors || [], ' and '), picked.year].filter(Boolean).join(', ')),
                ),
              ),
              pick
                ? field(
                    verbD('Suggested by', 'Pitched by'),
                    pitcherSelect(club.members, me.member.id),
                    'Who brought it to the club.',
                  )
                : null,
              field(
                verbD('Why this book', pick ? 'The pitch' : 'Your pitch'),
                h('textarea', {
                  name: 'pitch',
                  maxlength: 280,
                  rows: 2,
                  placeholder: pick ? 'One line on why we’re reading it' : 'One line on why the club should read it',
                }),
                'Optional, up to 280 characters.',
              ),
              pick ? field('For', gatheringSelect(gatherings.upcoming)) : null,
              h(
                'button',
                { type: 'submit' },
                pick ? 'Make it our next book' : verbD('Suggest it', picks ? 'Pitch it' : 'Nominate it'),
              ),
            ],
            async ({ pitch, pitchedBy, gatheringId }) => {
              const { cover: _drawn, ...send } = picked;
              const { book } = await api('POST', '/api/books', { ...send, pitch, pitchedBy });
              if (pick) return afterPick(book, gatheringId, navigate);
              // Back on the Shelf with the new book lit for a moment (Juno): showJustSuggested.
              navigate(`/shelf?new=${encodeURIComponent(book.id)}`);
            },
          )
        : null,
    );
    details.querySelector('textarea')?.focus();
  };
  const { search, results, manual } = bookFinder(
    (book) => {
      fromShelf?.clear();
      select(book);
    },
    { stoa: true, onClubShelf },
  );

  const pitched = pick ? shelf.books.filter((b) => b.status === 'nominated') : [];
  // W3-1: the club's first book: offer a few of Stoa's picks, each with three questions.
  let starters = [];
  let allStarters = [];
  if (pick && !shelf.books.some((b) => b.status === 'read' || b.status === 'up_next')) {
    try {
      allStarters = firstPicks((await api('GET', '/api/picks')).shelves, Infinity);
      starters = allStarters.slice(0, 6);
    } catch {
      // The picks didn't load: search still works.
    }
  }
  const choose = (b) => {
    fromShelf?.clear();
    select({ pickId: b.id, title: b.title, authors: b.authors, year: b.year, cover: b.cover });
  };
  // The confirm block sits right under what was tapped (Juno, #721): the result row, else its group; one at a time.
  let tapped = null;
  const confirmRow = h('li', { class: 'sf-confirm' });
  const place = () => {
    const at = tapped;
    tapped = null;
    const row = at?.closest('.sf-results > li');
    if (row) {
      confirmRow.append(details);
      return row.after(confirmRow);
    }
    confirmRow.remove();
    const group = at?.closest('.round-one > section, .round-one > details');
    if (group) group.after(details);
    else manual.before(details);
  };
  const select = (book) => {
    picked = book;
    place();
    showPicked();
    // Land on the chosen book, below the sticky header, with the note field ready.
    details.scrollIntoView({ block: 'start' });
    details.querySelector('textarea')?.focus({ preventScroll: true });
  };
  const starterCard = (b) =>
    h(
      'li',
      {},
      h(
        'button',
        {
          type: 'button',
          class: 'cover-card plain',
          'aria-label': `${b.title} by ${authorList(b.authors, ' and ')}`,
          onclick: () => choose(b),
        },
        h('span', { class: 'cover-card-art' }, cover(b, 'M')),
        h('strong', {}, curly(b.title)),
        h('span', { class: 'muted' }, authorList(b.authors, ' and ')),
      ),
    );
  // Stoa's book of the month (SPEC-BOOK-OF-MONTH §4b): first in the list, labelled so it never passes as a member's
  // suggestion, and never preselected. Choosing it is the same as choosing any other book.
  const botm = club?.bookOfMonth || null;
  // Its real cover comes from Stoa's own index (the app's catalog has none); the typeset tile until then.
  let botmCover;
  const botmItem = botm
    ? botmSuggestion(
        botm,
        pick ? 'Pick it' : verbD('Suggest it', picks ? 'Pitch it' : 'Nominate it'),
        () =>
          select(
            botm.pickId
              ? { pickId: botm.pickId, title: botm.fullTitle, authors: botm.authors, year: botm.year, coverUrl: botmCover }
              : { title: botm.fullTitle, authors: botm.authors, year: botm.year, coverUrl: botmCover },
          ),
        // Alone in the list it sits under its own heading, so the row needs no label of its own.
        { label: pitched.length > 0 },
      )
    : null;
  if (botmItem)
    stoaBook(botm.id)
      .then((r) => {
        if (!r?.coverUrl) return;
        botmCover = r.coverUrl;
        botmItem.querySelector('.cover')?.replaceWith(cover({ ...botm, coverUrl: r.coverUrl }));
      })
      .catch(() => {});
  const rail = h('ul', { class: 'cover-scroll' }, starters.map(starterCard));
  const startersRow = starters.length
    ? h(
        'section',
        { class: 'first-picks', 'aria-labelledby': 'first-picks-title' },
        h(
          'h2',
          { id: 'first-picks-title' },
          pitched.length ? 'Or start with one of Stoa’s picks' : 'Start with one of Stoa’s picks',
        ),
        h('p', { class: 'muted' }, 'Each comes with three questions to talk about.'),
        rail,
        audit3Held() || allStarters.length <= starters.length
          ? h('p', {}, h('a', { href: '/discover', 'data-link': true }, 'See all of Stoa’s picks'))
          : morePicksButton(rail, allStarters.slice(starters.length), starterCard),
      )
    : null;
  // "Your own pick" (SPEC-CLUBS B3): the format comes first, with One book already chosen, so One book stays 2 taps.
  const rounds = pick && roundsHere(config);
  const ownRound = rounds
    ? h('div', { class: 'round-own', hidden: true }, startRoundForm(gatherings.upcoming, { navigate, config }))
    : null;
  const oneBook = h('div', { class: 'round-one' });
  // "Start the next round" on Home opens this sheet with Your own pick already chosen (Juno, lifecycle #13).
  // A club set to "Each reads their own" (Seph, Dec 9) opens on it too; ?format=one still asks for One book.
  const askedFormat = new URLSearchParams(location.search).get('format');
  const startOwn =
    Boolean(rounds) && (askedFormat === 'own' || (askedFormat !== 'one' && !config.home && me.club?.readFormat === 'own'));
  const showFormat = (value) => {
    oneBook.hidden = value !== 'one';
    ownRound.hidden = value !== 'own';
  };
  const format = rounds
    ? formatChoice(
        (value) => {
          showFormat(value);
          if (value === 'own') ownRound.querySelector('input')?.focus();
        },
        startOwn ? 'own' : 'one',
      )
    : null;
  if (startOwn) showFormat('own');
  // "From your shelf" (Juno, Nov 24): your own Next up, Reading now and Read, before the search.
  fromShelf = await yourShelfRail((book) => select(book), onClubShelf);
  oneBook.append(
    ...[
      pick
        ? h(
            'p',
            { class: 'lede' },
            starters.length && !pitched.length
              ? 'No vote needed: start with one of Stoa’s picks, or find any book.'
              : verbD(
                  'No vote needed: pick a suggested book, or find any book.',
                  'No vote needed: choose a book that was pitched, or find any book.',
                ),
          )
        : null,
      pitched.length || botmItem
        ? h(
            'section',
            { class: 'pitched-list' },
            // A heading over the list always, so the row's h3 never follows the page's h1 (Vera A, axe heading-order):
            // the suggestions' own, or the book of the month's when it is the only row.
            pitched.length
              ? h('h2', {}, verbD('Suggested', 'Pitched'), pitched.length ? countTag(pitched.length) : null)
              : h('h2', {}, 'Stoa’s book of the month'),
            h(
              'ul',
              { class: 'book-list' },
              botmItem,
              pitched.map((b) => bookCard(b, { onPick: (book) => pickSheet(book, { navigate }) })),
            ),
          )
        : null,
      startersRow,
      fromShelf,
      (pick && (pitched.length || starters.length)) || botmItem || fromShelf
        ? h('h2', { class: 'find-any' }, 'Or find any book')
        : null,
      field('Search', search, 'Stoa’s books first, then Open Library’s. Covers come from Open Library and Google Books.'),
      results,
      details,
      manual,
    ].filter(Boolean),
  );
  oneBook.addEventListener('click', (e) => (tapped = e.target), true);
  render(
    h(
      'section',
      { class: 'narrow' },
      h('p', { class: 'eyebrow' }, 'The shelf'),
      h('h1', {}, pick ? 'Pick the next book' : verbD('Suggest a book', picks ? 'Pitch a book' : 'Nominate a book')),
      format,
      oneBook,
      ownRound,
    ),
  );
  // Suggested from a picked book (Discover's "Suggest to <club>"): the book is already chosen.
  const fromPick = new URLSearchParams(location.search).get('pick');
  if (fromPick && !pick) {
    try {
      const { book } = await api('GET', `/api/picks/${encodeURIComponent(fromPick)}`);
      picked = { pickId: book.id, title: book.title, authors: book.authors, year: book.year, cover: book.cover };
      showPicked();
      details.scrollIntoView({ block: 'start' });
    } catch {
      // Not one of ours after all: the page works as usual.
    }
  }
  const asked = new URLSearchParams(location.search).get('q');
  if (asked) {
    search.value = asked;
    search.dispatchEvent(new Event('input'));
  }
  // With the format rows first (Part B), the page opens at its top, not scrolled down to the search box.
  if (!pitched.length && !rounds && !fromShelf) search.focus();
}

/**
 * Stoa's book of the month as a row in the book step's list (SPEC-BOOK-OF-MONTH §4b): the same row as a suggested
 * book, with the small "Stoa’s book of the month" label in place of who suggested it. `onChoose` fills the form below,
 * exactly as choosing any book does; nothing is chosen until the reader taps.
 */
export function botmSuggestion(book, action, onChoose, { label = true } = {}) {
  return h(
    'li',
    { class: 'book botm-suggestion' },
    cover(book),
    h(
      'div',
      { class: 'book-body' },
      h('h3', {}, curly(book.title)),
      byline(book) ? h('p', { class: 'muted' }, byline(book)) : null,
      label ? h('p', { class: 'muted small' }, 'Stoa’s book of the month') : null,
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'secondary small', onclick: onChoose }, action)),
    ),
  );
}

/** A club book's place on your own shelf: one status control (S6), the same words as stoareads.com's (F3). */
const keepButton = (book) => statusControl(book);

/** Organizers: change who nominated (or pitched) a book, including past and imported ones. */
function nominatorEditor(book, members, me, navigate) {
  const word = organizerPicks(me) ? 'pitched' : 'nominated';
  return h(
    'details',
    { class: 'manual nominator-editor' },
    h('summary', {}, `Change who ${word} it`),
    form(
      { class: 'card' },
      [
        field(
          `${word[0].toUpperCase()}${word.slice(1)} by`,
          h(
            'select',
            { name: 'nominatedBy' },
            h('option', { value: '', selected: !book.nominatedBy }, 'Nobody in particular'),
            members.map((m) => h('option', { value: m.id, selected: m.id === book.nominatedBy?.id }, m.name)),
          ),
          'Only organizers can change this.',
        ),
        h('button', { type: 'submit' }, 'Save'),
      ],
      async ({ nominatedBy }) => {
        await api('PATCH', `/api/books/${book.id}`, { nominatedBy: nominatedBy || null });
        navigate(`/books/${book.id}`);
      },
    ),
  );
}

function amazonEditor(book, navigate) {
  return h(
    'details',
    { class: 'manual' },
    h('summary', {}, book.amazonLink ? 'Change the Amazon link' : 'Paste a better Amazon link'),
    form(
      { class: 'card' },
      [
        field(
          'Amazon link',
          h('input', {
            name: 'amazonLink',
            type: 'url',
            maxlength: 500,
            value: book.amazonLink || '',
            placeholder: 'https://www.amazon.com/dp/…',
          }),
          'Leave it empty to link by ISBN or title.',
        ),
        h('button', { type: 'submit' }, 'Save link'),
      ],
      async ({ amazonLink }) => {
        await api('PATCH', `/api/books/${book.id}`, { amazonLink: amazonLink || null });
        navigate(`/books/${book.id}`);
      },
    ),
  );
}

/** On a book the club has read: where it lands in your ranking of the club's reads. */
function placeIt(book) {
  return h(
    'p',
    { class: 'place-it' },
    h('span', {}, 'Where does it land among the club’s reads? '),
    h('a', { href: `/rankings?place=${encodeURIComponent(book.id)}`, 'data-link': true }, 'Place it in your ranking'),
  );
}

/**
 * W2-3: the server says this club book is, by title and author, one of Stoa's picks. Only organizers
 * are asked, one book at a time, and nothing is linked until they say so.
 */
function stoaPickOffer(book, pick, navigate) {
  const status = h('p', { class: 'form-status', role: 'status' });
  const button = h(
    'button',
    {
      type: 'button',
      class: 'secondary',
      onclick: async () => {
        button.disabled = true;
        status.textContent = '';
        try {
          await api('POST', `/api/books/${book.id}/stoa-pick`, { pickId: pick.id });
          navigate(`/books/${book.id}`);
        } catch (e) {
          button.disabled = false;
          status.textContent = e.message || 'That didn’t work. Try again.';
        }
      },
    },
    'Use its questions',
  );
  const questions = pick.questions || [];
  const count = ['no', 'one', 'two', 'three', 'four', 'five'][questions.length] || String(questions.length);
  const card = h(
    'section',
    { class: 'card stoa-pick-offer', 'aria-labelledby': 'stoa-pick-offer-title' },
    h('h2', { id: 'stoa-pick-offer-title' }, 'This looks like Stoa’s pick'),
    h(
      'p',
      {},
      `Stoa has ${count} questions for `,
      h('em', {}, pick.title),
      ` by ${authorList(pick.authors, ' and ')}. Use them for this book?`,
    ),
    questions.length
      ? h(
          'details',
          { class: 'stoa-pick-questions' },
          h('summary', {}, 'See the questions'),
          h(
            'ol',
            {},
            questions.map((q) => h('li', {}, q)),
          ),
        )
      : null,
    h('p', { class: 'muted small' }, 'Only organizers see this.'),
    h(
      'div',
      { class: 'stoa-pick-actions' },
      button,
      h(
        'button',
        {
          type: 'button',
          class: 'link-button',
          onclick: async (e) => {
            // One tap, no confirm: saved for the club, so no organizer is asked again (W2-3b).
            const notThis = e.currentTarget;
            notThis.disabled = true;
            status.textContent = '';
            try {
              await api('POST', `/api/books/${book.id}/stoa-pick/decline`, { pickId: pick.id });
              const undoStatus = h('span', { role: 'status' });
              const done = h(
                'p',
                { class: 'stoa-pick-declined', tabindex: '-1' },
                'Okay. Stoa won’t offer it again for this book. ',
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'link-button',
                    onclick: async () => {
                      try {
                        await api('DELETE', `/api/books/${book.id}/stoa-pick/decline`);
                        navigate(`/books/${book.id}`);
                      } catch (undoErr) {
                        undoStatus.textContent = ` ${undoErr.message || 'That didn’t work. Try again.'}`;
                      }
                    },
                  },
                  'Undo',
                ),
                undoStatus,
              );
              card.replaceWith(done);
              done.focus();
            } catch (err) {
              notThis.disabled = false;
              status.textContent = err.message || 'That didn’t work. Try again.';
            }
          },
        },
        'Not this book',
      ),
    ),
    status,
  );
  return card;
}

/** The hero's h1 with its words as the link to the book's page (one link: the cover beside it is hidden from tab order). */
function heroLink(h1, href) {
  h1.replaceChildren(h('a', { href, class: 'book-hero-link' }, ...h1.childNodes));
  return h1;
}

export async function bookPage(me, id, { render, navigate, config }) {
  const { book, stoaPick } = await api('GET', `/api/books/${encodeURIComponent(id)}`);
  const [reviews, wall, talk] = await Promise.all([
    book.status === 'nominated' ? null : reviewsSection(me, book),
    book.status === 'nominated'
      ? null
      : wallNotesSection(me, `book:${book.id}`, {
          intro:
            book.status === 'read'
              ? 'Questions and ideas for the club, kept with this book. Missed the night? Add yours.'
              : 'Ideas and answers for when we meet. Can’t come? Pin yours here and it will be read out at the gathering.',
        }),
    threadSection(me, `book:${book.id}`, {
      title: 'Talk about this book',
      intro: 'Conversation, quotes and replies, any time.',
      quotes: true,
      empty: 'No one has said anything yet. Share a thought or a passage you underlined.',
      // While the club is reading it, talk from further in than you folds away, as in Home's reading room.
      spoilerSafe: book.status === 'up_next',
    }),
  ]);
  const organizer = me.member.role === 'organizer';
  const members = organizer ? (await api('GET', '/api/club')).members : [];
  const mine = book.nominatedBy?.id === me.member.id;
  // Seph 12:46Z Dec 1: the cover and title open the book's own stoareads.com page, when Stoa has the book.
  const stoaPage = stoaBookHref(book, config, BASE);
  const status = h('p', { class: 'muted', role: 'status' });
  const move = (to, label) =>
    h(
      'button',
      {
        type: 'button',
        class: 'secondary',
        onclick: async () => {
          await api('PATCH', `/api/books/${book.id}`, { status: to });
          navigate(`/books/${book.id}`);
        },
      },
      label,
    );
  const pick =
    organizer && book.status === 'nominated'
      ? organizerPicks(me)
        ? h('button', { type: 'button', onclick: () => pickSheet(book, { navigate }) }, 'Pick it as our next book')
        : move('up_next', 'Make it the next book')
      : null;
  const moves = h(
    'div',
    { class: 'actions' },
    organizer && book.status === 'read' ? move('up_next', 'Make it the next book') : null,
    organizer && book.status !== 'read' ? move('read', 'Mark as read') : null,
    organizer && book.status !== 'nominated' ? move('nominated', 'Back to nominations') : null,
  );
  const remove =
    organizer || (mine && book.status === 'nominated')
      ? h(
          'button',
          {
            type: 'button',
            class: 'danger',
            onclick: async () => {
              if (!confirm(`Remove ${book.title} from the shelf?`)) return;
              try {
                await api('DELETE', `/api/books/${book.id}`);
                navigate('/shelf');
              } catch (e) {
                status.textContent = e.message;
              }
            },
          },
          'Remove from the shelf',
        )
      : null;
  // P-005: the organizer's tools sit in one fold at the end, so the page reads as a book page first.
  const manage =
    organizer || mine
      ? h(
          'details',
          { class: 'manage-book' },
          h('summary', {}, organizer ? 'Manage this book' : verbD('Manage your suggestion', 'Manage your nomination')),
          h(
            'div',
            { class: 'manage-book-body' },
            moves.childElementCount ? moves : null,
            amazonEditor(book, navigate),
            organizer ? nominatorEditor(book, members, me, navigate) : null,
            remove ? h('div', { class: 'manage-book-remove' }, remove) : null,
          ),
        )
      : null;
  render(
    h(
      'section',
      { class: 'book-page' },
      h(
        'header',
        { class: 'book-hero' },
        stoaPage
          ? h('a', { href: stoaPage, class: 'book-hero-cover', tabindex: '-1', 'aria-hidden': 'true' }, cover(book, 'L'))
          : cover(book, 'L'),
        h(
          'div',
          { class: 'book-hero-text' },
          h('p', { class: 'eyebrow' }, statusLabel(book.status, me)),
          // R3-27: the h1 is the tab title's source too (app.js setTitle), so both read curly.
          stoaPage ? heroLink(heroTitle(book.title), stoaPage) : heroTitle(book.title),
          h('p', { class: 'lede' }, byline(book)),
          book.pitch
            ? h('blockquote', {}, `“${book.pitch}”`, book.nominatedBy ? h('cite', {}, ` ${book.nominatedBy.name}`) : null)
            : null,
          keepButton(book),
        ),
      ),
      h(
        'div',
        { class: 'book-columns' },
        h(
          'div',
          { class: 'book-main' },
          book.description ? h('p', { class: 'description' }, book.description) : null,
          stoaPick ? stoaPickOffer(book, stoaPick, navigate) : null,
          book.stoaQuestions?.length
            ? h(
                'section',
                { class: 'stoa-questions', 'aria-labelledby': 'stoa-questions-title' },
                h('h2', { id: 'stoa-questions-title' }, STOA_QUESTIONS_TITLE),
                h('p', { class: 'muted small' }, STOA_QUESTIONS_SOURCE),
                h(
                  'ol',
                  { class: 'questions' },
                  book.stoaQuestions.map((q) => h('li', {}, q)),
                ),
              )
            : null,
          reviews,
          book.status === 'read' ? placeIt(book) : null,
          wall,
          talk,
        ),
        h(
          'aside',
          { class: 'book-aside' },
          h(
            'dl',
            { class: 'facts' },
            book.pages ? [h('dt', {}, 'Pages'), h('dd', {}, book.pages)] : null,
            book.nominatedBy
              ? [
                  h('dt', {}, verbD('Suggested by', organizerPicks(me) ? 'Pitched by' : 'Nominated by')),
                  h('dd', {}, book.nominatedBy.name),
                ]
              : null,
            book.openLibraryKey
              ? [
                  h('dt', {}, 'Open Library'),
                  h(
                    'dd',
                    {},
                    h('a', { href: `https://openlibrary.org${book.openLibraryKey}`, rel: 'noopener' }, 'View the book'),
                  ),
                ]
              : null,
            // W2-2: a public-domain pick links to its free copy, the same one Discover shows.
            book.freeUrl
              ? [
                  h('dt', {}, 'Free copy'),
                  h(
                    'dd',
                    {},
                    h(
                      'span',
                      { class: 'free-copy' },
                      h(
                        'a',
                        { href: book.freeUrl, target: '_blank', rel: 'noopener' },
                        'Read it free',
                        h('span', { 'aria-hidden': 'true' }, ' ↗'),
                        h('span', { class: 'sr-only' }, ' (opens in a new tab)'),
                      ),
                      ' on Project Gutenberg',
                    ),
                  ),
                ]
              : null,
            book.amazonUrl ? [h('dt', {}, 'Amazon'), h('dd', {}, amazonLinkFor(book, config))] : null,
          ),
          pick ? h('div', { class: 'actions' }, pick) : null,
          manage,
          status,
        ),
      ),
    ),
  );
}

/** "3 of 8 have voted": how far along an open vote is. */
function votedCount(vote) {
  if (!vote.members) return `${vote.ballots} voted so far`;
  return `${vote.ballots} of ${vote.members} ${vote.ballots === 1 ? 'has' : 'have'} voted`;
}

/**
 * UX-032: for organizers, who hasn't voted yet (names only, never rankings), with a reminder to
 * paste into the group chat. The server leaves the list out for members and anonymous votes.
 */
function stillToVote(vote, me) {
  const people = vote.stillToVote || [];
  const names = [
    ...people.filter((m) => m.id === me.member.id).map(() => 'you'),
    ...people.filter((m) => m.id !== me.member.id).map((m) => m.name),
  ];
  if (!names.length) return null;
  const link = `${location.origin}/votes/${vote.id}`;
  // Held on a club's own address (door-hold.js): the old straight marks, applied to the words only, never the title.
  const message = doorHeld()
    ? `Reminder: we're voting on "${vote.title}" in Stoa. Rank the books here: ${link}` // eslint-disable-line no-restricted-syntax -- the club door's held copy (Forge, #424)
    : `Reminder: we’re voting on “${vote.title}” in Stoa. Rank the books here: ${link}`;
  const status = h('span', { class: 'invite-status', role: 'status' });
  const button = h(
    'button',
    {
      type: 'button',
      class: 'secondary small',
      onclick: async () => {
        const ok = await copy(message);
        button.textContent = ok ? 'Copied' : 'Copy a reminder';
        status.textContent = ok ? '' : message;
        if (ok) setTimeout(() => (button.textContent = 'Copy a reminder'), 2000);
      },
    },
    'Copy a reminder',
  );
  return h(
    'div',
    { class: 'still-to-vote' },
    h('p', {}, h('strong', {}, 'Still to vote: '), names.join(', ')),
    h('p', { class: 'muted small' }, 'Only organizers see this. Nobody sees how anyone ranked until the vote closes.'),
    button,
    status,
  );
}

export async function votePage(me, id, { render, navigate }) {
  const { vote } = await api('GET', `/api/votes/${encodeURIComponent(id)}`);
  const organizer = me.member.role === 'organizer';
  const books = new Map(vote.books.map((b) => [b.id, b]));

  if (vote.status !== 'open') {
    const winner = books.get(vote.winnerBookId);
    const max = Math.max(1, ...vote.results.map((r) => r.points));
    render(
      h(
        'section',
        { class: 'narrow' },
        h('p', { class: 'eyebrow' }, vote.status === 'tied' ? 'A tie' : 'The club has chosen'),
        h('h1', {}, vote.title),
        winner
          ? h(
              'div',
              { class: 'picked winner' },
              cover(winner),
              h('div', {}, h('h2', {}, winner.title), h('p', { class: 'muted' }, byline(winner))),
            )
          : null,
        // UX-034: say where the winner went, and give the organizer the next step.
        winner && vote.status === 'closed'
          ? h(
              'div',
              { class: 'vote-next' },
              h('p', {}, h('em', {}, winner.title), ` is now the next book on the ${labels().shelf}.`),
              h(
                'div',
                { class: 'actions' },
                organizer
                  ? h(
                      'a',
                      { href: `/gatherings/new?book=${winner.id}`, 'data-link': true, class: 'button' },
                      'Plan a gathering for it',
                    )
                  : null,
                h('a', { href: '/shelf', 'data-link': true, class: 'button secondary' }, `Back to the ${labels().shelf}`),
              ),
            )
          : null,
        vote.status === 'tied'
          ? h(
              'div',
              { class: 'card' },
              h(
                'p',
                {},
                organizer
                  ? 'These books tied. Pick the one the club reads next:'
                  : 'These books tied. An organizer will pick between them.',
              ),
              organizer
                ? h(
                    'div',
                    { class: 'actions' },
                    vote.tiedBookIds.map((bid) =>
                      h(
                        'button',
                        {
                          type: 'button',
                          onclick: async () => {
                            await api('POST', `/api/votes/${vote.id}/close`, { winnerBookId: bid });
                            navigate(`/votes/${vote.id}`);
                          },
                        },
                        books.get(bid)?.title,
                      ),
                    ),
                  )
                : null,
            )
          : null,
        h(
          'p',
          { class: 'muted small points-note' },
          'Higher on a ballot earns more points. Books someone left unranked share their leftover points.',
        ),
        h(
          'ol',
          { class: 'results' },
          vote.results.map((r) =>
            h(
              'li',
              {},
              h('span', {}, books.get(r.bookId)?.title),
              h('span', { class: 'bar', style: `--w:${(r.points / max) * 100}%` }),
              h(
                'span',
                { class: 'muted small' },
                `${r.points} point${r.points === 1 ? '' : 's'}, ${r.firstChoices} first choice${r.firstChoices === 1 ? '' : 's'}`,
              ),
            ),
          ),
        ),
        h(
          'p',
          { class: 'muted' },
          `${vote.ballots} ${vote.ballots === 1 ? 'person' : 'people'} voted.${vote.anonymous ? ' Ballots were anonymous.' : ''}`,
        ),
        vote.voters
          ? h(
              'details',
              {},
              h('summary', {}, 'How everyone ranked'),
              h(
                'ul',
                {},
                vote.voters.map((v) =>
                  h('li', {}, h('strong', {}, v.name), ': ', v.ranking.map((bid) => books.get(bid)?.title).join(' → ')),
                ),
              ),
            )
          : null,
      ),
    );
    return;
  }

  // Open: rank the books by moving them up and down. Books left in "Not ranked" share the leftover points.
  let ranked = vote.myRanking ? [...vote.myRanking] : [];
  const list = h('ol', { class: 'ranking' });
  const rest = h('ul', { class: 'ranking unranked' });
  const status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  // Moves are announced here, apart from the ballot status (S-J01).
  const moved = h('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const titleOf = (bid) => books.get(bid).title;
  const notRanked = h('h3', { class: 'muted' }, 'Not ranked');

  // A move button stays in the tab order at the ends of the list (aria-disabled, not disabled),
  // so focus can stay on it after the move and a screen reader says why it does nothing.
  const control = (bid, act, label, text, { off = false, onclick } = {}) =>
    h(
      'button',
      {
        type: 'button',
        class: 'icon',
        'data-bid': bid,
        'data-act': act,
        'aria-label': label,
        ...(off ? { 'aria-disabled': 'true' } : {}),
        onclick: off ? null : onclick,
      },
      text,
    );

  const draw = (focus = null) => {
    list.replaceChildren(
      ...ranked.map((bid, i) =>
        h(
          'li',
          { 'data-bid': bid, tabindex: '-1' },
          cover(books.get(bid), 'S'),
          h('span', { class: 'grow' }, titleOf(bid)),
          control(bid, 'up', i === 0 ? `Move ${titleOf(bid)} up (already first)` : `Move ${titleOf(bid)} up`, '↑', {
            off: i === 0,
            onclick: () => swap(i, i - 1, 'up'),
          }),
          control(
            bid,
            'down',
            i === ranked.length - 1 ? `Move ${titleOf(bid)} down (already last)` : `Move ${titleOf(bid)} down`,
            '↓',
            { off: i === ranked.length - 1, onclick: () => swap(i, i + 1, 'down') },
          ),
          control(bid, 'unrank', `Unrank ${titleOf(bid)}`, '×', {
            onclick: () => {
              ranked = ranked.filter((x) => x !== bid);
              moved.textContent = `${titleOf(bid)} unranked`;
              draw({ bid, act: 'rank' });
            },
          }),
        ),
      ),
    );
    const unranked = vote.books.filter((b) => !ranked.includes(b.id));
    // Gone once every book is ranked, so no empty heading is left (lifecycle #3).
    notRanked.hidden = !unranked.length;
    rest.replaceChildren(
      ...unranked.map((b) =>
        h(
          'li',
          { 'data-bid': b.id, tabindex: '-1' },
          cover(b, 'S'),
          h('span', { class: 'grow' }, b.title),
          h(
            'button',
            {
              type: 'button',
              class: 'secondary',
              'data-bid': b.id,
              'data-act': 'rank',
              'aria-label': `Rank ${b.title}`,
              onclick: () => {
                ranked.push(b.id);
                moved.textContent = `${b.title} ranked ${ranked.length} of ${ranked.length}`;
                draw({ bid: b.id, act: ranked.length > 1 ? 'up' : 'unrank' });
              },
            },
            'Rank',
          ),
        ),
      ),
    );
    if (focus) {
      // The same control for the same book, else another control for it, else its row.
      const sel = (act) => `[data-bid="${CSS.escape(focus.bid)}"][data-act="${act}"]`;
      const target =
        document.querySelector(sel(focus.act)) ??
        ['up', 'down', 'unrank', 'rank'].map((a) => document.querySelector(sel(a))).find(Boolean) ??
        document.querySelector(`li[data-bid="${CSS.escape(focus.bid)}"]`);
      target?.focus();
    }
  };
  const swap = (i, j, act) => {
    [ranked[i], ranked[j]] = [ranked[j], ranked[i]];
    moved.textContent = `${titleOf(ranked[j])} moved to ${j + 1} of ${ranked.length}`;
    draw({ bid: ranked[j], act });
  };
  draw();

  const closes = vote.closesAt ? closesText(vote.closesAt) : null;
  const countText = (v) => `${votedCount(v)}${closes ? `. Closes ${closes}` : ''}. Results appear when it closes.`;
  const countLine = h('p', { class: 'muted' }, countText(vote));
  // Who hasn't voted yet, for organizers; redrawn with the count after a ballot (lifecycle #2).
  const still = h('div', { class: 'still-to-vote-slot' }, stillToVote(vote, me));
  render(
    h(
      'section',
      { class: 'narrow' },
      h('p', { class: 'eyebrow' }, 'Vote open'),
      h('h1', {}, vote.title),
      countLine,
      still,
      h('h2', {}, 'Your ranking'),
      list,
      notRanked,
      rest,
      moved,
      h(
        'div',
        { class: 'actions' },
        h(
          'button',
          {
            type: 'button',
            onclick: async () => {
              try {
                const { vote: now } = await api('PUT', `/api/votes/${vote.id}/ballot`, { ranking: ranked });
                // The count and the list of who's left come from the server's answer, not a reload (lifecycle #2).
                if (now) {
                  countLine.textContent = countText(now);
                  still.replaceChildren(...[stillToVote(now, me)].filter(Boolean));
                }
                status.textContent = 'Your ballot is in. You can change it until the vote closes.';
                status.classList.remove('error');
              } catch (e) {
                status.textContent = e.message;
                status.classList.add('error');
              }
            },
          },
          vote.myRanking ? 'Update my ballot' : 'Cast my ballot',
        ),
        organizer
          ? h(
              'button',
              {
                type: 'button',
                class: 'secondary',
                onclick: async () => {
                  if (!confirm('Close the vote now and show the results?')) return;
                  await api('POST', `/api/votes/${vote.id}/close`);
                  navigate(`/votes/${vote.id}`);
                },
              },
              'Close the vote',
            )
          : null,
      ),
      status,
    ),
  );
}

/**
 * Back on the Shelf after a suggestion (/shelf?new=<id>, Juno Nov 24): the new book is scrolled to and lit for 2 s,
 * a still ring under reduced motion. The address loses ?new so a reload doesn't light it again.
 */
export function showJustSuggested(doc = document) {
  const id = new URLSearchParams(location.search).get('new');
  if (!id) return;
  history.replaceState(history.state, '', location.pathname + location.hash);
  const row =
    doc.querySelector(`[data-book-id="${CSS.escape(id)}"]`) ||
    doc.querySelector(`a[href$="/books/${CSS.escape(id)}"]`)?.closest('li');
  if (!row) return;
  row.classList.add('sf-new');
  row.scrollIntoView({ block: 'center' });
  setTimeout(() => row.classList.remove('sf-new'), 2000);
}
