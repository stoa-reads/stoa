// The club's ranking of its past reads. Everyone ranks in private, placing each book by comparing
// it with the ones they've already ranked, with a line on why if they like. Every list stays sealed
// until an organizer reveals the club ranking: then the club sees the combined order, unveiled third
// to first, and each member's list and reasons.

import { doorHeld } from './door-hold.js';
import { h, api, avatar } from './ui.js';
import { cover, byline, amazonLinkFor, affiliateNote } from './cover.js';
import { openSheet } from './mobile.js';

const WHY_MAX = 280;
// replaceChildren writes null as the text "null", so leave the empty slots out first.
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
const people = (n) => `${n} ${n === 1 ? 'member' : 'members'}`;
const seenKey = (at) => `stoa-reveal-seen-${at}`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function seen(at) {
  try {
    return localStorage.getItem(seenKey(at)) === '1';
  } catch {
    return false;
  }
}
function markSeen(at) {
  try {
    localStorage.setItem(seenKey(at), '1');
  } catch {
    // Private windows: the reveal plays again next time, which is fine.
  }
}

/** A seal of the club: drawn, so it takes the club's colors. */
function sealMark() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('class', 'seal-mark');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML =
    '<circle cx="32" cy="32" r="29" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
    '<circle cx="32" cy="32" r="23" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="2 3"/>' +
    '<path d="M20 25h24M22 25v15M28 25v15M36 25v15M42 25v15M19 42h26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"/>';
  return svg;
}

/** One dot for each member, filled for those who've ranked. */
function tallyDots(done, total) {
  return h(
    'span',
    { class: 'tally-dots', role: 'img', 'aria-label': `${done} of ${people(total)} have ranked` },
    Array.from({ length: Math.min(total, 40) }, (_, i) => h('span', { class: i < done ? 'on' : '' })),
  );
}

// ---- Placing a book ------------------------------------------------------------------------------

/**
 * Finds where a book goes by asking "which stayed with you more?" against the middle of the books
 * still in play, like a binary search: at most a handful of taps for a long list.
 */
function placer(book, ranked, books, onPlaced, onCancel) {
  let lo = 0;
  let hi = ranked.length;
  const box = h('div', { class: 'placer', role: 'group', 'aria-labelledby': 'placer-q' });
  const ask = () => {
    if (lo >= hi) return onPlaced(lo);
    const mid = Math.floor((lo + hi) / 2);
    const other = books.get(ranked[mid]);
    const steps = Math.ceil(Math.log2(hi - lo + 1));
    const pick = (b, better) =>
      h(
        'button',
        {
          type: 'button',
          class: 'placer-pick',
          onclick: () => {
            if (better) hi = mid;
            else lo = mid + 1;
            ask();
          },
        },
        cover(b),
        h('span', { class: 'placer-title' }, b.title),
      );
    box.replaceChildren(
      h('p', { class: 'placer-q', id: 'placer-q' }, 'Which stayed with you more?'),
      h('p', { class: 'muted small' }, `Placing ${book.title}. ${steps <= 1 ? 'Last question.' : `About ${steps} more taps.`}`),
      h(
        'div',
        { class: 'placer-pair' },
        pick(book, true),
        h('span', { class: 'placer-or', 'aria-hidden': 'true' }, 'or'),
        pick(other, false),
      ),
      h('button', { type: 'button', class: 'link-button small', onclick: onCancel }, 'Not now'),
    );
    box.querySelector('.placer-pick')?.focus();
  };
  ask();
  return box;
}

// ---- The reveal ----------------------------------------------------------------------------------

function whyLines(bookId, lists) {
  return lists
    .filter((l) => l.notes[bookId])
    .map((l) =>
      h('li', {}, h('q', {}, l.notes[bookId]), h('span', { class: 'muted small' }, ` ${l.member?.name ?? 'A member'}`)),
    );
}

/** The top three on plinths, second, first and third, and the rest in order below. */
function podium(data, books) {
  const top = data.results.slice(0, 3);
  const order = [1, 0, 2].filter((i) => top[i]);
  return h(
    'ol',
    { class: 'podium', 'aria-label': 'The top three' },
    order.map((i) => {
      const r = top[i];
      const b = books.get(r.bookId);
      return h(
        'li',
        { class: `plinth plinth-${i + 1}`, value: i + 1, style: `--step:${2 - i}` },
        // The cover is decorative (aria-hidden), so the link carries the book's name for screen readers.
        h(
          'a',
          { href: `/books/${b.id}`, 'data-link': true, class: 'plinth-book', 'aria-label': b.title },
          cover(b, i === 0 ? 'L' : 'M'),
        ),
        h('span', { class: 'plinth-place', 'aria-hidden': 'true' }, String(i + 1)),
        h('span', { class: 'plinth-title' }, b.title),
        h(
          'span',
          { class: 'muted small' },
          `${r.points} ${r.points === 1 ? 'point' : 'points'}, on ${r.rankedBy} ${r.rankedBy === 1 ? 'list' : 'lists'}`,
        ),
      );
    }),
  );
}

/** What the points under each book mean, in one line. */
const pointsNote = () =>
  h(
    'p',
    { class: 'muted small points-note' },
    'Higher on someone’s list earns more points. Books they left off share their leftover points.',
  );

function resultRows(data, books, config, from, { live = false } = {}) {
  const max = Math.max(1, ...data.results.map((r) => r.points ?? 0));
  // Before the reveal members get places only (src/rankings.js): no points to show.
  const pts = (r) => (r.points === undefined ? '' : `${r.points} ${r.points === 1 ? 'point' : 'points'}`);
  return data.results.slice(from).map((r, i) => {
    const b = books.get(r.bookId);
    return h(
      'li',
      {},
      // The place, in the display face, in its own column so the bar ends short of it (Juno, #632).
      live ? h('span', { class: 'rank-n', 'aria-hidden': 'true' }, String(r.place ?? from + i + 1)) : null,
      h(
        'span',
        { class: 'ranked-book' },
        cover(b, 'S'),
        h(
          'span',
          {},
          h('a', { href: `/books/${b.id}`, 'data-link': true }, h('strong', {}, b.title)),
          byline(b) ? h('span', { class: 'muted small' }, `, ${byline(b)}`) : null,
        ),
      ),
      // No bar without points: before the reveal members get places only.
      r.points === undefined ? null : h('span', { class: 'bar', style: `--w:${(r.points / max) * 100}%` }),
      live
        ? // "18 points, club rating 4.6" (Juno, #632): the club's own reviews, left off when nobody rated it.
          h(
            'span',
            { class: 'muted small' },
            [pts(r), r.average === null || r.average === undefined ? '' : `club rating ${r.average}`]
              .filter(Boolean)
              .join(', ')
              .replace(/^c/, 'C') || 'Not rated yet',
          )
        : h('span', { class: 'muted small' }, `${pts(r)}, ranked by ${r.rankedBy}. `, amazonLinkFor(b, config, { note: false })),
    );
  });
}

/** A book whose ratings are sealed waits out of the club ranking until its reveal (owner, Nov 21: "a surprise"). */
function sealedOut(data) {
  const titles = data.books.filter((b) => b.ratingsSealed).map((b) => b.title);
  if (!titles.length) return null;
  const list = titles.length === 1 ? titles[0] : `${titles.slice(0, -1).join(', ')} and ${titles.at(-1)}`;
  return h(
    'p',
    { class: 'muted small sealed-out' },
    `${list} ${titles.length === 1 ? 'joins' : 'join'} the ranking when its ratings are revealed.`,
  );
}

function restOfResults(data, books, config) {
  if (data.results.length <= 3) return null;
  return [h('ol', { class: 'results club-ranking', start: 4 }, resultRows(data, books, config, 3)), affiliateNote(config)];
}

/**
 * The club's standing before the reveal (owner, Nov 21): the combined one-vs-one order as it is right now, for every
 * member once two have ranked. Only the combined order: each person's list and reasons wait for the reveal.
 */
function standing(data, books, config) {
  const lists = `${data.rankers} ${data.rankers === 1 ? 'member’s list' : 'members’ lists'}`;
  return h(
    'section',
    { class: 'standing', 'aria-labelledby': 'standing-h' },
    h('h2', { id: 'standing-h' }, 'Where the club stands'),
    h(
      'p',
      { class: 'muted small standing-note' },
      // Points show only to organizers before the reveal, so only they get the points gloss.
      data.results[0]?.points === undefined
        ? `From ${lists}, one book against another.`
        : `From ${lists}. Higher on someone’s list earns more points. Books they left off share their leftover points.`,
    ),
    h('ol', { class: 'results club-ranking standing-list' }, resultRows(data, books, config, 0, { live: true })),
    sealedOut(data),
  );
}

/** Everyone's list: their first pick and why, and the whole list behind a tap. */
function everyonesPicks(data, books) {
  if (!data.lists?.length) return null;
  return h(
    'section',
    { class: 'picks', 'aria-labelledby': 'picks-h' },
    h('h2', { id: 'picks-h' }, 'Everyone’s picks'),
    h(
      'ul',
      { class: 'pick-list' },
      data.lists.map((l) => {
        const first = books.get(l.ranking[0]);
        return h(
          'li',
          { class: `pick${l.mine ? ' mine' : ''}` },
          h(
            'p',
            { class: 'pick-who' },
            l.member
              ? avatar(l.member, 28)
              : h('span', { class: 'avatar avatar-initials', style: '--size:28px', 'aria-hidden': 'true' }, '?'),
            h('strong', {}, l.member?.name ?? 'A member'),
            l.mine ? h('span', { class: 'muted small' }, l.member ? ' (you)' : ' (you, without your name)') : null,
          ),
          h(
            'p',
            { class: 'pick-first' },
            h('span', { class: 'muted small' }, 'Their favorite: '),
            h('a', { href: `/books/${first.id}`, 'data-link': true }, first.title),
          ),
          l.notes[first.id] ? h('blockquote', { class: 'pick-why' }, l.notes[first.id]) : null,
          l.ranking.length > 1
            ? h(
                'details',
                { class: 'pick-all' },
                h('summary', {}, `Their whole list (${l.ranking.length})`),
                h(
                  'ol',
                  {},
                  l.ranking.map((id) =>
                    h(
                      'li',
                      {},
                      books.get(id).title,
                      l.notes[id] && id !== first.id ? h('span', { class: 'muted small' }, ` “${l.notes[id]}”`) : null,
                    ),
                  ),
                ),
              )
            : null,
        );
      }),
    ),
  );
}

function revealStage(data, books, config, { organizer, onSeal }) {
  const stage = h('section', { class: 'reveal', 'aria-labelledby': 'reveal-h' });
  const date = new Date(data.releasedAt).toLocaleDateString(undefined, { dateStyle: 'long' });
  // The rest of the order and everyone's lists wait behind the curtain too.
  const after = h(
    'div',
    { class: 'after-reveal', hidden: true },
    restOfResults(data, books, config),
    sealedOut(data),
    everyonesPicks(data, books),
  );
  const showResults = (animate) => {
    after.hidden = false;
    stage.classList.toggle('is-revealing', animate);
    const top = data.results[0] ? books.get(data.results[0].bookId) : null;
    fill(
      stage,
      h('p', { class: 'reveal-kicker' }, `Revealed ${date}. ${people(data.rankers)} ranked.`),
      h('h2', { id: 'reveal-h', tabindex: '-1' }, top ? `The club’s favorite is ${top.title}` : 'The club ranking'),
      data.results.length ? podium(data, books) : h('p', {}, 'Nobody ranked anything.'),
      data.results.length ? pointsNote() : null,
      top && data.lists ? h('ul', { class: 'reveal-why' }, whyLines(top.id, data.lists).slice(0, 3)) : null,
      h(
        'div',
        { class: 'actions' },
        h(
          'button',
          { type: 'button', class: 'link-button on-panel', onclick: () => showResults(!reduced()) },
          'Play the reveal again',
        ),
        organizer ? h('button', { type: 'button', class: 'link-button on-panel', onclick: onSeal }, 'Seal it again') : null,
      ),
    );
    if (animate) stage.querySelector('h2').focus({ preventScroll: true });
    markSeen(data.releasedAt);
  };
  if (seen(data.releasedAt) || !data.results.length) showResults(false);
  else
    fill(
      stage,
      sealMark(),
      h('p', { class: 'reveal-kicker' }, `${people(data.rankers)} ranked our reads.`),
      h('h2', { id: 'reveal-h' }, 'The club ranking is in'),
      h('p', {}, 'Every list has been unsealed. Ready to see how the club voted?'),
      h('button', { type: 'button', class: 'on-panel-button', onclick: () => showResults(!reduced()) }, 'Reveal it'),
    );
  return h('div', {}, stage, after);
}

// ---- The page ------------------------------------------------------------------------------------

export async function rankingsPage(me, { render, navigate, config = {} }) {
  let data = await api('GET', '/api/rankings');
  const organizer = me.member.role === 'organizer';
  const books = new Map(data.books.map((b) => [b.id, b]));

  if (!data.books.length) {
    render(
      h(
        'section',
        { class: 'narrow' },
        h('p', { class: 'eyebrow' }, 'Club ranking'),
        h('h1', {}, 'Rank our reads'),
        h('p', { class: 'lede' }, 'Once the club has finished a book, you can rank it here.'),
        // A next step from the empty page (dead-ends walk, Nov 14).
        // Held on a club's own address (door-hold.js) until the owner's yes.
        doorHeld() ? null : h('p', {}, h('a', { href: '/shelf', 'data-link': true, class: 'button secondary' }, 'See our shelf')),
      ),
    );
    return;
  }

  let ranked = [...data.myRanking];
  const notes = { ...data.myNotes };
  let named = data.myNamed;
  let placing = null;
  const list = h('ol', { class: 'ranking' });
  const rest = h('ul', { class: 'ranking unranked' });
  const placeBox = h('div', { class: 'place-box' });
  const status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const say = (msg, isError = false) => {
    status.textContent = msg;
    status.classList.toggle('error', isError);
  };

  // Every change saves itself; reasons wait for a pause in typing.
  let timer;
  const save = (wait = 0) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        data = { ...data, ...(await api('PUT', '/api/rankings/mine', { ranking: ranked, notes, named })) };
        say(
          !ranked.length
            ? 'Your ranking is cleared.'
            : data.released
              ? 'Saved. The club sees your list.'
              : 'Saved and sealed until the reveal.',
        );
      } catch (e) {
        say(e.message, true);
      }
    }, wait);
  };

  const swap = (i, j) => {
    [ranked[i], ranked[j]] = [ranked[j], ranked[i]];
    draw();
    save();
  };

  const startPlacing = (bid) => {
    placing = bid;
    const b = books.get(bid);
    if (!ranked.length) return placed(bid, 0);
    placeBox.replaceChildren(
      placer(
        b,
        ranked,
        books,
        (at) => placed(bid, at),
        () => {
          placing = null;
          placeBox.replaceChildren();
          draw();
        },
      ),
    );
    draw();
    placeBox.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
  };
  const placed = (bid, at) => {
    ranked.splice(at, 0, bid);
    placing = null;
    placeBox.replaceChildren();
    draw(bid);
    save();
    say(`Placed ${books.get(bid).title} at number ${at + 1}.`);
  };

  const reasonEditor = (bid, row) => {
    const input = h(
      'textarea',
      {
        rows: 2,
        maxlength: WHY_MAX,
        'aria-label': `Why ${books.get(bid).title} is here`,
        placeholder: 'One line on why it’s here',
      },
      notes[bid] || '',
    );
    input.addEventListener('input', () => {
      notes[bid] = input.value;
      save(700);
    });
    input.addEventListener('blur', () => draw());
    row.querySelector('.why')?.replaceWith(input);
    input.focus();
  };

  const draw = (justPlaced) => {
    list.replaceChildren(
      ...ranked.map((bid, i) => {
        const b = books.get(bid);
        const row = h(
          'li',
          { class: bid === justPlaced ? 'just-placed' : null },
          cover(b, 'S'),
          h(
            'span',
            { class: 'grow' },
            h('span', { class: 'rank-title' }, b.title),
            notes[bid]
              ? h(
                  'button',
                  { type: 'button', class: 'why link-button', onclick: () => reasonEditor(bid, row) },
                  `“${notes[bid]}”`,
                )
              : h(
                  'button',
                  { type: 'button', class: 'why link-button small', onclick: () => reasonEditor(bid, row) },
                  'Add a reason',
                ),
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'icon',
              'aria-label': `Move ${b.title} up`,
              disabled: i === 0,
              onclick: () => swap(i, i - 1),
            },
            '↑',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'icon',
              'aria-label': `Move ${b.title} down`,
              disabled: i === ranked.length - 1,
              onclick: () => swap(i, i + 1),
            },
            '↓',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'icon',
              'aria-label': `Take ${b.title} off your list`,
              onclick: () => {
                ranked = ranked.filter((x) => x !== bid);
                draw();
                save();
              },
            },
            '×',
          ),
        );
        return row;
      }),
    );
    if (!ranked.length)
      list.replaceChildren(h('li', { class: 'muted empty-rank' }, 'Nothing ranked yet. Place a book below to start.'));
    const left = data.books.filter((b) => !ranked.includes(b.id));
    rest.replaceChildren(
      ...left.map((b) =>
        h(
          'li',
          {},
          cover(b, 'S'),
          h('span', { class: 'grow' }, b.title),
          h(
            'button',
            { type: 'button', class: 'secondary', disabled: placing === b.id, onclick: () => startPlacing(b.id) },
            ranked.length ? 'Place it' : 'Start with this',
          ),
        ),
      ),
    );
    unrankedHead.hidden = !left.length;
  };
  const unrankedHead = h('h3', { class: 'muted' }, 'Still to place');

  const reveal = () => {
    const waiting = data.waitingOn || [];
    const sheet = openSheet(
      'Reveal the club ranking?',
      h(
        'div',
        { class: 'reveal-confirm' },
        h('p', {}, `${data.rankers} of ${people(data.members)} have ranked.`),
        waiting.length
          ? h('p', { class: 'muted' }, `Still waiting on ${waiting.join(', ')}. They can rank after the reveal too.`)
          : h('p', { class: 'muted' }, 'Everyone has ranked.'),
        h(
          'p',
          {},
          'Everyone will see the club ranking, each person’s list and their reasons. People who chose not to be named show as “a member”.',
        ),
        h(
          'div',
          { class: 'actions' },
          h(
            'button',
            {
              type: 'button',
              onclick: async () => {
                await api('POST', '/api/rankings/release');
                sheet.close();
                navigate('/rankings');
              },
            },
            'Reveal it to the club',
          ),
          h('button', { type: 'button', class: 'secondary', onclick: () => sheet.close() }, 'Not yet'),
        ),
      ),
    );
  };
  const seal = async () => {
    if (!confirm('Seal the ranking again? Members won’t see the results or anyone’s list until you reveal it.')) return;
    await api('DELETE', '/api/rankings/release');
    navigate('/rankings');
  };

  // The live standing replaces the organizers' old peek: everyone sees the same thing once two have ranked.
  const live = !data.released && data.results?.length ? standing(data, books, config) : null;

  const top = data.released
    ? revealStage(data, books, config, { organizer, onSeal: seal })
    : h(
        'section',
        { class: 'sealed', 'aria-labelledby': 'sealed-h' },
        sealMark(),
        h('h2', { id: 'sealed-h' }, 'Sealed until the reveal'),
        h('p', {}, `${data.rankers} of ${people(data.members)} have ranked.`),
        tallyDots(data.rankers, data.members),
        h(
          'p',
          { class: 'sealed-note' },
          organizer
            ? data.waitingOn?.length
              ? `Still waiting on ${data.waitingOn.join(', ')}.`
              : 'Everyone has ranked. Reveal it when you’re all together, or whenever feels right.'
            : live
              ? 'Each list stays sealed until the reveal. The club’s standing below updates as members rank.'
              : 'No one sees anyone’s list, not even the organizers, until it’s revealed. Then the club sees every list together.',
        ),
        !data.results?.length && data.rankers < (data.standingFrom ?? 3)
          ? h('p', { class: 'sealed-note' }, 'Where the club stands shows here once three members have ranked.')
          : null,
        organizer
          ? h(
              'div',
              { class: 'actions' },
              h('button', { type: 'button', class: 'on-panel-button', onclick: reveal }, 'Reveal to the club'),
            )
          : null,
      );

  // UX-038: be honest that "a member" hides a name, not a person, in a small club.
  const nameHint = h('p', { class: 'hint name-hint', id: 'name-hint' });
  const hint = () =>
    (nameHint.textContent = named
      ? 'Everyone will see your name next to your list.'
      : 'Your list shows as “a member”. In a small club, people may still guess it’s you.');
  const nameToggle = h(
    'div',
    { class: 'name-toggle' },
    h(
      'label',
      { class: 'check' },
      h('input', {
        type: 'checkbox',
        checked: named,
        'aria-describedby': 'name-hint',
        onchange: (e) => {
          named = e.target.checked;
          hint();
          if (ranked.length) save();
        },
      }),
      ' Show my name with my list when it’s revealed',
    ),
    nameHint,
  );
  hint();

  draw();
  render(
    h(
      'section',
      { class: 'narrow rankings' },
      h('p', { class: 'eyebrow' }, 'Club ranking'),
      h('h1', {}, 'Rank our reads'),
      h(
        'p',
        { class: 'lede' },
        'Place each book we’ve read by choosing which stayed with you more. Add a line on why, if you like.',
      ),
      top,
      live,
      h('h2', {}, 'Your ranking'),
      placeBox,
      list,
      unrankedHead,
      rest,
      nameToggle,
      status,
    ),
  );

  const asked = new URLSearchParams(location.search).get('place');
  if (asked && books.has(asked) && !ranked.includes(asked)) startPlacing(asked);
}
