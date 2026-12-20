// The club reading room on Club Home (UX audit Nov 28, rows 7 and 8; Juno's mocks 6 and 7). While the club is reading
// a book, Home is that book: where everyone is in it, the questions for the next gathering in vote order, and one
// spoiler-safe stream of talk (talk.js threadSection with spoilerSafe). Loaded with a club's pages, never on first load.
//
// Progress is the same number as Reading now on My Shelf. Each member chooses once whether their club sees it (Seph,
// 15:45Z Nov 28); until then the club only sees that they haven't said yet. Nothing here leaves the club.

import { h, api, avatar } from './ui.js';
import { openSheet } from './mobile.js';
import { cover, byline } from './cover.js';
import { forgetMine } from './status-control.js';
import { threadSection, clubLaurels } from './talk.js';
import { laurelRate } from './laurel-rate.js';
import { ratingWords } from './onboarding/stars.js';

const STEPS = [0, 10, 25, 40, 50, 60, 75, 90, 100];

/** "Dec 7", in the club's time zone. */
const shortDay = (ms, timeZone) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone });

const listNames = (names) => (names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** Members placed on the line, grouped where their avatars would overlap (within 10 points of each other on a phone). */
export function clusters(where, gap = 10) {
  const out = [];
  for (const w of [...where].sort((a, b) => a.pct - b.pct)) {
    const last = out.at(-1);
    if (last && w.pct - last.at(-1).pct < gap) last.push(w);
    else out.push([w]);
  }
  return out.map((group) => ({
    group: group.sort((a, b) => Number(Boolean(b.me)) - Number(Boolean(a.me))),
    pct: Math.round(group.reduce((n, w) => n + w.pct, 0) / group.length),
  }));
}

/** The words for "where you are" on the button. */
export const placeWord = (pct) => (pct === null ? 'Say where you are' : pct >= 100 ? 'I’ve finished' : `I’m at ${pct}%`);

/** The book the room is about: cover, title, author. */
function roomHead(book) {
  return h(
    'a',
    { class: 'room-head', href: `/books/${book.id}`, 'data-link': true },
    cover(book, 'L'),
    h(
      'span',
      { class: 'room-head-text' },
      h('span', { class: 'eyebrow' }, 'Reading now'),
      h('span', { class: 'room-title' }, book.title),
      h('span', { class: 'muted' }, byline(book)),
    ),
  );
}

/**
 * The sheet that sets your place: a slider (or the page, when the book's length is known), and the first time, the
 * one question whether the club sees it.
 */
function placeSheet(state, { clubName, onSaved }) {
  const pages = Number(state.book.pages) || 0;
  let pct = state.me.pct ?? 0;
  const out = h('output', { class: 'place-out', 'aria-live': 'polite' });
  const range = h('input', {
    type: 'range',
    min: 0,
    max: 100,
    step: 1,
    value: pct,
    class: 'place-range',
    'aria-label': 'How far you are, in percent',
  });
  const page = pages
    ? h('input', {
        type: 'number',
        min: 0,
        max: pages,
        inputmode: 'numeric',
        class: 'place-page',
        'aria-label': `Page, out of ${pages}`,
      })
    : null;
  const paint = () => {
    out.textContent = pct >= 100 ? 'Finished' : `${pct}%`;
    range.value = String(pct);
    if (page && document.activeElement !== page) page.value = String(Math.round((pct / 100) * pages));
    for (const b of quick.querySelectorAll('button')) b.setAttribute('aria-pressed', String(Number(b.value) === pct));
  };
  range.addEventListener('input', () => {
    pct = Number(range.value);
    paint();
  });
  page?.addEventListener('input', () => {
    const n = Number(page.value);
    if (Number.isFinite(n) && n >= 0) pct = Math.min(100, Math.round((n / pages) * 100));
    paint();
  });
  const quick = h(
    'div',
    { class: 'place-quick', role: 'group', 'aria-label': 'Quick picks' },
    STEPS.map((n) =>
      h(
        'button',
        {
          type: 'button',
          value: n,
          onclick: () => {
            pct = n;
            paint();
          },
        },
        n === 100 ? 'Done' : `${n}%`,
      ),
    ),
  );
  const msg = h('p', { class: 'st-msg', role: 'status' });
  const save = async (share) => {
    msg.textContent = '';
    try {
      const next = await api('PUT', '/api/room/progress', share === undefined ? { pct } : { pct, share });
      forgetMine();
      sheet.close();
      onSaved(next);
    } catch (err) {
      msg.textContent = err?.message || 'That didn’t save. Try again.';
    }
  };
  // Asked once: the first save says whether the club sees it. After that, one line to change it.
  const ask = state.me.share === null;
  const actions = ask
    ? h(
        'div',
        { class: 'place-ask' },
        h('p', { class: 'place-ask-q' }, `Show ${clubName} where you are?`),
        h(
          'p',
          { class: 'muted small' },
          'They see your place on the line and how far in you were on your posts. The room folds talk from further in for you either way. You can change this any time.',
        ),
        h(
          'div',
          { class: 'actions' },
          h('button', { type: 'button', onclick: () => save(true) }, 'Show my club'),
          h('button', { type: 'button', class: 'secondary', onclick: () => save(false) }, 'Keep it to myself'),
        ),
      )
    : h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', onclick: () => save() }, 'Save'),
        h(
          'p',
          { class: 'muted small place-share' },
          state.me.share ? `${clubName} sees where you are. ` : 'Only you see where you are. ',
          h(
            'button',
            { type: 'button', class: 'link-button', onclick: () => save(!state.me.share) },
            state.me.share ? 'Stop showing it' : 'Show my club',
          ),
        ),
      );
  const sheet = openSheet(
    'Where are you in the book?',
    h(
      'div',
      { class: 'place-sheet' },
      h('p', { class: 'muted small' }, `${state.book.title.split(':')[0]}. The same place shows on your Reading now.`),
      h(
        'div',
        { class: 'place-now' },
        out,
        page ? h('label', { class: 'place-page-label' }, 'Page ', page, ` of ${pages}`) : null,
      ),
      range,
      quick,
      actions,
      msg,
    ),
  );
  sheet.classList.add('place-dialog');
  paint();
  range.focus({ preventScroll: true });
}

/** Where everyone is: one line, each member who shares at their place, and the gathering's goal marked. */
function whereSection(state, ctx) {
  const box = h('section', { class: 'room-where', 'aria-labelledby': 'room-where-h' });
  const draw = () => {
    const { me, where, quiet, gathering } = state;
    const goal = gathering?.readToPct ?? null;
    const line = h('div', { class: 'room-line', role: 'img' });
    const said = where.map((w) => `${w.me ? 'You' : w.name} ${w.pct >= 100 ? 'finished' : `at ${w.pct}%`}`);
    line.setAttribute(
      'aria-label',
      [said.length ? said.join(', ') : 'Nobody has shared where they are yet', goal !== null ? `meeting goal ${goal}%` : null]
        .filter(Boolean)
        .join('; '),
    );
    line.append(h('span', { class: 'room-rail', 'aria-hidden': 'true' }));
    if (me.pct !== null) {
      const fill = h('span', { class: 'room-fill', 'aria-hidden': 'true' });
      fill.style.width = `${me.pct}%`;
      line.append(fill);
    }
    if (goal !== null) {
      const mark = h('span', { class: 'room-goal', 'aria-hidden': 'true' }, h('span', {}, 'Meeting goal'));
      mark.style.left = `${goal}%`;
      if (goal > 80) mark.classList.add('end');
      if (goal < 20) mark.classList.add('start');
      line.append(mark);
    }
    for (const c of clusters(where)) {
      const dot = h(
        'span',
        {
          class: 'room-dot',
          'aria-hidden': 'true',
          title: c.group.map((w) => `${w.name} ${w.pct}%`).join(', '),
        },
        c.group.slice(0, 3).map((w) => {
          const a = avatar(w, 32);
          if (w.me) a.classList.add('me');
          return a;
        }),
        c.group.length > 3 ? h('span', { class: 'room-more' }, `+${c.group.length - 3}`) : null,
      );
      dot.style.left = `${c.pct}%`;
      line.append(dot);
    }
    const others = quiet;
    const day = gathering?.startsAt ? shortDay(gathering.startsAt, ctx.timeZone) : null;
    box.replaceChildren(
      ...[
        h(
          'div',
          { class: 'room-sec-head' },
          h('h2', { id: 'room-where-h' }, 'Where everyone is'),
          h(
            'button',
            {
              type: 'button',
              class: 'link-button room-place',
              onclick: () => placeSheet(state, { clubName: ctx.clubName, onSaved: ctx.update }),
            },
            placeWord(me.pct),
          ),
        ),
        line,
        gathering?.readTo
          ? h(
              'p',
              { class: 'room-goal-line' },
              day ? `For ${day}: read to ${gathering.readTo}.` : `Read to ${gathering.readTo}.`,
              gathering.canSetGoal ? [' ', goalButton(state, ctx, 'Change')] : null,
            )
          : gathering?.canSetGoal
            ? h('p', { class: 'room-goal-line muted' }, goalButton(state, ctx, 'Set how far to read for the gathering'))
            : null,
        me.pct !== null && me.share === false ? h('p', { class: 'muted small' }, 'Only you see where you are.') : null,
        others.length
          ? h(
              'p',
              { class: 'muted small room-quiet' },
              `${listNames(others)} ${others.length === 1 ? 'hasn’t' : 'haven’t'} said yet.`,
            )
          : null,
      ].filter(Boolean),
    );
  };
  draw();
  box.redraw = draw;
  return box;
}

function goalButton(state, ctx, label) {
  return h(
    'button',
    {
      type: 'button',
      class: 'link-button',
      onclick: () => {
        const words = h('input', {
          name: 'readTo',
          maxlength: 120,
          value: state.gathering.readTo || '',
          placeholder: 'the end of chapter 6',
          'aria-label': 'Read to',
        });
        const pct = h('input', {
          name: 'pct',
          type: 'number',
          min: 0,
          max: 100,
          inputmode: 'numeric',
          value: state.gathering.readToPct ?? '',
          'aria-label': 'About what percent of the book',
        });
        const msg = h('p', { class: 'st-msg', role: 'status' });
        const sheet = openSheet(
          'How far to read',
          h(
            'form',
            {
              class: 'goal-form',
              onsubmit: async (e) => {
                e.preventDefault();
                try {
                  const body = { readTo: words.value.trim() };
                  if (pct.value !== '') body.pct = Number(pct.value);
                  ctx.update(await api('PUT', '/api/room/goal', body));
                  sheet.close();
                } catch (err) {
                  msg.textContent = err?.message || 'That didn’t save. Try again.';
                }
              },
            },
            h('label', {}, h('span', {}, 'Read to'), words),
            h('label', {}, h('span', {}, 'About how far, in percent (optional)'), pct),
            h('div', { class: 'actions' }, h('button', { type: 'submit' }, 'Save')),
            msg,
          ),
        );
        words.focus();
      },
    },
    label,
  );
}

/** Questions for the gathering: anyone adds one, one tap votes, the host marks them raised at the table. */
function questionsSection(state, ctx) {
  const box = h('section', { class: 'room-questions', 'aria-labelledby': 'room-q-h', id: 'questions' });
  const host = ctx.organizer || state.gathering?.canSetGoal;
  const draw = () => {
    const day = state.gathering?.startsAt ? shortDay(state.gathering.startsAt, ctx.timeZone) : null;
    const input = h('input', {
      name: 'body',
      maxlength: 300,
      required: true,
      placeholder: 'Add a question',
      'aria-label': 'A question for the meeting',
      class: 'room-q-input',
    });
    const msg = h('p', { class: 'st-msg', role: 'status' });
    const add = h(
      'form',
      {
        class: 'room-q-add',
        onsubmit: async (e) => {
          e.preventDefault();
          const body = input.value.trim();
          if (!body) return input.focus();
          try {
            await api('POST', '/api/posts', { on: state.questionsOn, kind: 'question', body });
            await ctx.refresh();
          } catch (err) {
            msg.textContent = err?.message || 'That didn’t save. Try again.';
          }
        },
      },
      input,
      h('button', { type: 'submit', class: 'secondary' }, 'Add'),
    );
    box.ask = (words) => {
      input.value = words.slice(0, 300);
      box.scrollIntoView({ block: 'center', behavior: 'smooth' });
      input.focus({ preventScroll: true });
    };
    box.replaceChildren(
      ...[
        h(
          'div',
          { class: 'room-sec-head' },
          h('h2', { id: 'room-q-h' }, day ? `Questions for ${day}` : 'Questions for the meeting'),
          state.questions.length ? h('span', { class: 'muted' }, String(state.questions.length)) : null,
        ),
        state.questions.length
          ? h(
              'ol',
              { class: 'room-q-list' },
              state.questions.map((q) => questionRow(q, { host, refresh: ctx.refresh })),
            )
          : h(
              'p',
              { class: 'muted small' },
              'What do you want to talk about when you meet? Add it here and the club votes it up.',
            ),
        add,
        msg,
      ].filter(Boolean),
    );
  };
  draw();
  box.redraw = draw;
  return box;
}

function questionRow(q, { host, refresh }) {
  let { votes, voted } = q;
  const count = h('strong', {}, `+${votes}`);
  const vote = h(
    'button',
    {
      type: 'button',
      class: `room-vote${voted ? ' on' : ''}`,
      'aria-pressed': String(voted),
      'aria-label': `${voted ? 'Take back your vote' : 'Vote for this question'}, ${votes} ${votes === 1 ? 'vote' : 'votes'}`,
      disabled: Boolean(q.raised),
    },
    count,
    h('span', {}, votes === 1 ? 'vote' : 'votes'),
  );
  vote.addEventListener('click', async () => {
    vote.disabled = true;
    try {
      const r = await api('PUT', `/api/posts/${q.id}/upvote`, { on: !voted });
      votes = r.votes;
      voted = r.voted;
      count.textContent = `+${votes}`;
      vote.lastChild.textContent = votes === 1 ? 'vote' : 'votes';
      vote.classList.toggle('on', voted);
      vote.setAttribute('aria-pressed', String(voted));
      vote.setAttribute(
        'aria-label',
        `${voted ? 'Take back your vote' : 'Vote for this question'}, ${votes} ${votes === 1 ? 'vote' : 'votes'}`,
      );
    } finally {
      vote.disabled = false;
    }
  });
  return h(
    'li',
    { class: `room-q${q.raised ? ' raised' : ''}` },
    vote,
    h(
      'div',
      { class: 'room-q-body' },
      h('p', {}, q.body),
      h(
        'p',
        { class: 'muted small' },
        q.member?.name ?? 'A former member',
        q.raised ? h('span', { class: 'badge' }, 'Raised') : null,
        host
          ? h(
              'button',
              {
                type: 'button',
                class: 'link-button small',
                onclick: async () => {
                  await api('PATCH', `/api/posts/${q.id}`, { raised: !q.raised });
                  await refresh();
                },
              },
              q.raised ? 'Not raised yet' : 'Mark as raised',
            )
          : null,
      ),
    ),
  );
}

/**
 * The room's parts for Club Home: the book at the top, then (after the gathering card the porch already draws) where
 * everyone is and the questions. The talk comes from threadSection with spoilerSafe, wired to "Raise at meeting".
 */
export function readingRoom(session, data, { clubName, timeZone }) {
  const state = { ...data };
  const ctx = {
    clubName,
    timeZone,
    organizer: session.member.role === 'organizer',
    update: (next) => {
      Object.assign(state, next);
      where.redraw();
      questions.redraw();
      // Your place changed: the talk's fold follows it.
      document.dispatchEvent(new CustomEvent('stoa:place', { detail: state.me.pct }));
    },
    refresh: async () => ctx.update(await api('GET', '/api/room')),
  };
  const where = whereSection(state, ctx);
  const questions = questionsSection(state, ctx);
  return {
    head: roomHead(state.book),
    body: [where, questions],
    raise: (post) => questions.ask(post.body),
    place: () => state.me.pct,
  };
}

const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;

/**
 * The club ranking, always on Club Home (Seph 16:15Z Nov 29): the top of the standing with each book's club rating, and
 * the way to the full list. Before the standing shows (fewer than three have ranked), the invitation to rank.
 */
export function rankingSection() {
  const box = h('section', { class: 'room-ranking', 'aria-labelledby': 'room-ranking-h' });
  const draw = async () => {
    let data;
    try {
      data = await api('GET', '/api/rankings');
    } catch {
      box.replaceChildren();
      return;
    }
    if (!data.books?.length) return box.replaceChildren();
    const byId = new Map(data.books.map((b) => [b.id, b]));
    const top = (data.results || []).filter((r) => byId.has(r.bookId)).slice(0, 10);
    const ranked = data.myRanking?.length > 0;
    const head = h(
      'div',
      { class: 'room-sec-head' },
      h('h2', { id: 'room-ranking-h' }, 'Club ranking'),
      h('a', { href: '/rankings', 'data-link': true, class: 'small' }, top.length ? 'Full ranking' : 'Rank our reads'),
    );
    if (!top.length) {
      const left = Math.max(0, (data.standingFrom || 3) - (data.rankers || 0));
      return box.replaceChildren(
        head,
        h(
          'p',
          { class: 'muted small' },
          ranked
            ? `Your list is in. The club ranking shows once ${left === 1 ? 'one more member ranks' : `${left} more members rank`}.`
            : `Put the ${data.books.length} ${data.books.length === 1 ? 'book' : 'books'} you’ve read together in order. The club ranking shows once ${data.standingFrom || 3} of you have.`,
        ),
      );
    }
    box.replaceChildren(
      head,
      // The order is the members' own lists, counted as votes: no score shows beside a place, so a place never seems
      // to contradict a number (Juno on #722). Club ratings stay on each book and in the reveal.
      h(
        'p',
        { class: 'muted small' },
        `From ${data.rankers} ${data.rankers === 1 ? 'member’s' : 'members’'} ranked lists. Books that tie share a place.`,
      ),
      h(
        'ol',
        { class: 'room-rank-list' },
        top.map((r) => {
          const b = byId.get(r.bookId);
          return h(
            'li',
            {},
            h('span', { class: 'room-rank-n', 'aria-label': `${ordinal(r.place)} place` }, String(r.place)),
            h(
              'a',
              { href: `/books/${b.id}`, 'data-link': true, class: 'room-rank-book' },
              cover(b, 'S'),
              h('span', { class: 'room-rank-title' }, b.title),
            ),
          );
        }),
      ),
      ...(ranked
        ? []
        : [h('p', { class: 'muted small' }, h('a', { href: '/rankings', 'data-link': true }, 'Add your list'), ' to move it.')]),
    );
  };
  draw();
  box.redraw = draw;
  return box;
}

const POLL_MS = 4000;
/** From the reveal to the first card turning: one poll and a second, so every member is watching when it starts. */
const LEAD_MS = POLL_MS + 1000;

/**
 * The live reveal (src/reveal.js): an organizer opens it for a finished book, everyone votes and sees who has (never
 * what), and the reveal turns the votes over on every screen in the same order, timed from the server's clock.
 */
export function revealSection(session, { inWrap = false } = {}) {
  const organizer = session.member.role === 'organizer';
  const box = h('section', { class: 'room-reveal', 'aria-labelledby': 'room-reveal-h' });
  let state = null;
  let skew = 0; // server time minus this device's, so every screen turns the same vote at the same moment
  let timer = null;
  let flips = [];
  let votePicker = null;
  let shownFor = null;

  const load = async () => {
    const r = await api('GET', '/api/room/reveal');
    skew = r.now - Date.now();
    return r;
  };
  const stop = () => {
    clearTimeout(timer);
    timer = null;
  };
  const poll = () => {
    stop();
    timer = setTimeout(async () => {
      if (!box.isConnected) return stop();
      if (document.visibilityState === 'visible') {
        try {
          draw(await load());
        } catch {
          /* try again next time */
        }
      }
      poll();
    }, POLL_MS);
  };
  const act = async (method, path, body) => {
    try {
      draw(await api(method, path, body));
    } catch (e) {
      box.querySelector('.room-reveal-msg')?.replaceChildren(e.message || 'That didn’t work. Try again.');
    }
  };

  const startCard = (books) =>
    h(
      'div',
      { class: 'card room-reveal-card' },
      h('h2', { id: 'room-reveal-h' }, 'Reveal the laurels'),
      h(
        'p',
        { class: 'muted small' },
        'Open the vote for a book you’ve finished. Everyone sees who has voted, never what, until you reveal them all at once.',
      ),
      h(
        'div',
        { class: 'actions' },
        books.map((b) =>
          h(
            'button',
            { type: 'button', onclick: () => act('POST', '/api/room/reveal', { bookId: b.id }) },
            `Open the vote: ${b.title}`,
          ),
        ),
      ),
      h('p', { class: 'room-reveal-msg muted small', role: 'status' }),
    );

  const votingCard = (rv) => {
    if (shownFor !== rv.book.id || !votePicker) {
      shownFor = rv.book.id;
      votePicker = laurelRate(rv.book.title, rv.mine || 0, (v) => act('PUT', '/api/room/reveal/vote', { rating: v || null })).el;
    }
    const total = rv.voted.length + rv.waiting.length;
    return h(
      'div',
      { class: 'card room-reveal-card' },
      h('p', { class: 'eyebrow' }, 'The reveal'),
      h('h2', { id: 'room-reveal-h' }, rv.book.title),
      h('p', { class: 'muted small' }, 'Your vote stays sealed until the reveal. You can change it until then.'),
      votePicker,
      h(
        'div',
        { class: 'room-voted', 'aria-live': 'polite' },
        h('p', { class: 'small' }, h('strong', {}, `${rv.voted.length} of ${total}`), ' have voted'),
        h(
          'ul',
          { class: 'room-voted-list', 'aria-label': 'Voted' },
          rv.voted.map((m) => h('li', { title: m.name }, avatar(m, 32), h('span', { class: 'sr-only' }, m.name))),
        ),
        rv.waiting.length ? h('p', { class: 'muted small' }, `Waiting on ${rv.waiting.map((m) => m.name).join(', ')}.`) : null,
      ),
      rv.canReveal
        ? h(
            'div',
            { class: 'actions' },
            h(
              'button',
              { type: 'button', disabled: !rv.voted.length, onclick: () => act('POST', '/api/room/reveal/open') },
              'Reveal to everyone',
            ),
            h(
              'button',
              { type: 'button', class: 'link-button', onclick: () => act('DELETE', '/api/room/reveal') },
              'Close the vote',
            ),
          )
        : null,
      h('p', { class: 'room-reveal-msg muted small', role: 'status' }),
    );
  };

  const revealedCard = (rv, { replay = false } = {}) => {
    flips.forEach(clearTimeout);
    flips = [];
    // Everyone starts together: members hear of the reveal on their next poll, up to POLL_MS late, so the first card
    // turns after that (Vera A P2, #722). A replay starts at once.
    const at = replay ? Date.now() + 600 : rv.revealedAt - skew + LEAD_MS;
    const cards = rv.votes.map((v) =>
      h(
        'li',
        { class: 'room-flip', 'aria-hidden': 'true' },
        h('span', { class: 'room-flip-face room-flip-back' }, avatar(v.member, 40), h('span', { class: 'small' }, v.member.name)),
        h(
          'span',
          { class: 'room-flip-face room-flip-front' },
          avatar(v.member, 40),
          h('span', { class: 'small' }, v.member.name),
          clubLaurels(v.rating, `${v.member.name}: ${ratingWords(v.rating)}`),
        ),
      ),
    );
    const tail = h('div', { class: 'room-reveal-result', hidden: true });
    const said = h('p', { class: 'sr-only', 'aria-live': 'polite' });
    const done = async () => {
      tail.hidden = false;
      said.textContent = rv.votes.map((v) => `${v.member.name}: ${ratingWords(v.rating)}`).join('. ');
      let place = null;
      try {
        const { results } = await api('GET', '/api/rankings');
        const r = results?.find((x) => x.bookId === rv.book.id);
        if (r?.place) place = `${ordinal(r.place)} of ${results.length} in the club ranking`;
      } catch {
        /* the average is enough */
      }
      tail.replaceChildren(
        ...[
          rv.average !== null
            ? h(
                'p',
                { class: 'club-average' },
                h('span', {}, 'Club average'),
                h(
                  'span',
                  { class: 'club-average-mark' },
                  clubLaurels(rv.average, `${rv.average} out of 5 laurels`),
                  h('span', { class: 'club-average-n', 'aria-hidden': 'true' }, String(rv.average)),
                ),
              )
            : null,
          place && rv.inRankings
            ? h('p', { class: 'room-reveal-place' }, place)
            : h(
                'p',
                { class: 'small' },
                h('a', { href: '/rankings', 'data-link': true }, 'Put it in your ranking'),
                ' to see where it lands.',
              ),
          rv.gatheringId && !inWrap
            ? h(
                'p',
                { class: 'small' },
                h('a', { href: `/gatherings/${rv.gatheringId}?wrap`, 'data-link': true }, 'Open the wrap-up'),
              )
            : null,
        ].filter(Boolean),
      );
    };
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    cards.forEach((c, i) => {
      const wait = at + i * rv.flipMs - Date.now();
      if (wait <= 0 || reduce) c.classList.add('on');
      else flips.push(setTimeout(() => c.classList.add('on'), wait));
    });
    const end = at + cards.length * rv.flipMs - Date.now();
    if (end <= 0 || reduce) done();
    else flips.push(setTimeout(done, end));
    return h(
      'div',
      { class: 'card room-reveal-card' },
      h('p', { class: 'eyebrow' }, 'The reveal'),
      h('h2', { id: 'room-reveal-h', tabindex: '-1' }, rv.book.title),
      rv.votes.length ? h('ol', { class: 'room-flips' }, cards) : h('p', { class: 'muted small' }, 'Nobody voted.'),
      said,
      tail,
      rv.votes.length && Date.now() - (rv.revealedAt - skew) > LEAD_MS + cards.length * rv.flipMs + 5000
        ? h(
            'div',
            { class: 'actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'link-button',
                onclick: (e) => {
                  const next = revealedCard(rv, { replay: true });
                  e.target.closest('.room-reveal-card').replaceWith(next);
                  next.querySelector('h2')?.focus(); // Vera A P3: focus stays in the card, not on the page.
                },
              },
              'Watch it again',
            ),
          )
        : null,
    );
  };

  let revealedShown = null;
  function draw(r) {
    state = r;
    const rv = r.reveal;
    if (!rv) {
      stop();
      votePicker = null;
      shownFor = null;
      revealedShown = null;
      return box.replaceChildren(...(organizer && r.canStart.length ? [startCard(r.canStart)] : []));
    }
    if (rv.phase === 'voting') {
      revealedShown = null;
      box.replaceChildren(votingCard(rv));
      return poll();
    }
    stop();
    // Drawn once per reveal, so a later poll never restarts the turning.
    if (revealedShown === rv.revealedAt) return;
    revealedShown = rv.revealedAt;
    box.replaceChildren(revealedCard(rv));
  }
  load()
    .then(draw)
    .catch(() => box.replaceChildren());
  box.current = () => state;
  return box;
}

/**
 * The meeting brief (Seph 16:21Z Nov 29): one page for whoever runs the gathering, read on a phone at the table or
 * printed. /gatherings/:id?brief. The questions in vote order, where everyone is (those who share), the reading goal,
 * who's coming and the reveal's state, with nothing to tap but Print and the way back.
 */
export async function briefPage(me, g, { render, whenRange }) {
  const tz = me.club.timezone;
  const b = await api('GET', `/api/room/brief/${encodeURIComponent(g.id)}`);
  const going = (g.rsvps || []).filter((r) => r.answer === 'going').map((r) => r.member.name);
  const maybe = (g.rsvps || []).filter((r) => r.answer === 'maybe').map((r) => r.member.name);
  const sec = (title, ...body) => {
    const kids = body.flat().filter(Boolean);
    return kids.length ? h('section', { class: 'brief-sec' }, h('h2', {}, title), ...kids) : null;
  };
  const list = (items, cls = '') => (items.length ? h('ul', { class: `brief-list ${cls}` }, items) : null);
  const named = (names) => names.join(', ');
  const asked = [...new Set([...(g.questions || []), ...(g.book?.stoaQuestions || [])])];
  const r = b.ratings;
  const reveal = !r
    ? null
    : r.sealed
      ? h(
          'p',
          {},
          r.open
            ? `${r.voted} of ${b.members} have voted. The vote is open on Club Home.`
            : r.voted
              ? `${r.voted} of ${b.members} have rated it. Their laurels stay sealed until you reveal them on Club Home.`
              : [
                  'Nobody has rated it yet.',
                  h('span', { class: 'brief-screen-only' }, ' When you’ve finished it, open the vote on Club Home.'),
                ],
        )
      : r.average !== null
        ? h('p', {}, `Revealed. Club average ${r.average} of 5 laurels, from ${r.voted}.`)
        : null;
  render(
    h(
      'article',
      { class: 'narrow brief' },
      h(
        'header',
        { class: 'brief-head' },
        h('p', { class: 'eyebrow' }, 'Meeting brief'),
        h('p', { class: 'muted small brief-print-only' }, me.club.name),
        h('h1', {}, b.book?.title || g.title || 'Gathering'),
        b.book ? h('p', { class: 'muted' }, byline(b.book)) : null,
        h('p', { class: 'brief-when' }, g.startsAt ? whenRange(g.startsAt, g.endsAt, tz) : 'Date not set yet'),
        g.place ? h('p', {}, g.place) : null,
        g.host ? h('p', { class: 'muted small' }, `Hosted by ${g.host.name}`) : null,
        h(
          'div',
          { class: 'actions brief-tools' },
          h('button', { type: 'button', onclick: () => window.print() }, 'Print'),
          h('a', { href: `/gatherings/${g.id}`, 'data-link': true, class: 'button secondary' }, 'Back to the gathering'),
        ),
      ),
      sec(
        'Coming',
        going.length
          ? h('p', {}, h('strong', {}, `${going.length} going: `), named(going))
          : h('p', { class: 'muted' }, 'Nobody has said they’re going yet.'),
        maybe.length ? h('p', { class: 'muted' }, `Maybe: ${named(maybe)}`) : null,
      ),
      sec(
        'Where everyone is',
        b.gathering.readTo
          ? h(
              'p',
              {},
              `Goal: read to ${b.gathering.readTo}${b.gathering.readToPct !== null ? ` (${b.gathering.readToPct}%)` : ''}.`,
            )
          : null,
        list(
          (b.where || []).map((w) =>
            h('li', {}, h('span', {}, w.name), h('span', { class: 'brief-n' }, w.pct >= 100 ? 'Finished' : `${w.pct}%`)),
          ),
          'brief-places',
        ),
        b.quiet?.length ? h('p', { class: 'muted small' }, `Not shared: ${named(b.quiet)}.`) : null,
      ),
      sec(
        'Questions from the club',
        b.questions.length
          ? h(
              'ol',
              { class: 'brief-qs' },
              b.questions.map((q) =>
                h(
                  'li',
                  { class: q.raised ? 'raised' : '' },
                  h('span', {}, q.body),
                  h('span', { class: 'brief-n' }, q.raised ? 'Raised' : `+${q.votes}`),
                ),
              ),
            )
          : h('p', { class: 'muted' }, 'No questions yet. Members add them on Club Home.'),
      ),
      asked.length
        ? sec(
            'Questions to start with',
            h(
              'ol',
              { class: 'brief-qs' },
              asked.map((q) => h('li', {}, h('span', {}, q))),
            ),
          )
        : null,
      sec(
        'The reveal',
        reveal,
        b.book
          ? h(
              'p',
              { class: 'brief-screen-only' },
              h('a', { href: `/gatherings/${g.id}?wrap`, 'data-link': true }, 'Run the wrap-up'),
              ': ratings, lines and quotes live at the table.',
            )
          : null,
      ),
      g.notes ? sec('Notes', h('p', { class: 'brief-notes' }, g.notes)) : null,
    ),
  );
}

/**
 * Club Home's talk: while the club reads a book, the book's
 * stream with the club's own talk in it, spoiler-safe, carrying the room's parts for the page to place (talk.room);
 * otherwise the club's own thread, drawn with `clubTalk`.
 */
export async function roomHome(session, clubTalk) {
  const data = await api('GET', '/api/room').catch(() => ({ book: null }));
  // The reveal and the club ranking are on Club Home whether or not the club is reading a book right now.
  const reveal = revealSection(session);
  const ranking = rankingSection();
  if (!data.book) {
    const talk = await threadSection(session, 'club', clubTalk);
    talk.room = { head: null, body: [reveal, ranking] };
    return talk;
  }
  const club = session.club || {};
  const room = readingRoom(session, data, { clubName: club.name || 'Your club', timeZone: club.timezone });
  const talk = await threadSection(session, `book:${data.book.id}`, {
    title: 'Talk',
    spoilerSafe: true,
    withClub: true,
    polls: true,
    thought: true,
    raise: room.raise,
    passageBook: data.book,
    say: 'Share a thought, a passage or a question',
    placeSet: clubTalk.placeSet,
  });
  talk.room = { ...room, body: [reveal, ...room.body, ranking] };
  return talk;
}
