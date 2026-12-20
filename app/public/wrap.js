// The wrap-up (the owner 15:33Z Dec 20; Juno's notes on club-wrap-up/SPEC.md): /gatherings/:id?wrap. During the meeting it
// shows how the club rated the book, live, with each member's line on it and the lines from the book they loved; the
// organizers and the host publish it to the club. It asks the server every few seconds while it's on screen (the same
// polling the reveal uses), and a poll only ever adds to the end of a list, so nothing moves under the reader.
// "Show on a screen" makes it big for a TV or laptop at the table. Nothing here leaves the club (src/wrap.js).

import { h, api, avatar } from './ui.js';
import { byline } from './cover.js';
import { clubLaurels } from './talk.js';
import { ratingWords } from './onboarding/stars.js';

const POLL_MS = 4000;
/** How long the reveal's cards take to turn before the ratings board replaces them (reveal.js LEAD_MS + FLIP_MS each). */
const LEAD_MS = POLL_MS + 1000;
const FLIP_MS = 1400;

const shortDay = (ms, timeZone) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone });
const laurelsWord = (n) => `${n} laurel${n === 1 ? '' : 's'}`;
/** "4.2": the club average always with one decimal, beside its laurels. */
export const oneDecimal = (v) => (Math.round(v * 10) / 10).toFixed(1);

/** The spread: one row per laurel level, 5 first, its level and count as text and a bar for the count. */
export function spreadRows(spread) {
  const most = Math.max(1, ...spread.map((s) => s.count));
  return spread.map((s) =>
    h(
      'li',
      { class: 'wrap-spread-row' },
      h('span', { class: 'wrap-spread-label' }, `${laurelsWord(s.laurels)}, ${s.count}`),
      h(
        'span',
        { class: 'wrap-spread-track', 'aria-hidden': 'true' },
        h('span', { class: 'wrap-spread-fill', style: `width:${Math.round((s.count / most) * 100)}%` }),
      ),
    ),
  );
}

export async function wrapPage(me, g, { render, whenRange }) {
  const tz = me.club.timezone;
  const path = `/api/wrap/${encodeURIComponent(g.id)}`;
  let state = await api('GET', path);
  let skew = state.now - Date.now();
  let timer = null;
  let boardAt = 0; // when the ratings board may replace the reveal's turning cards (this device's clock)
  let wasSealed = state.ratings.sealed;
  let gateOpen = false;
  let revealBox = null;

  const page = h('article', { class: 'narrow wrap' });
  const status = h('span', { class: 'wrap-status' });
  const msg = h('p', { class: 'wrap-msg muted small', role: 'status' });
  const tools = h('div', { class: 'actions wrap-tools' });
  const exit = h('button', { type: 'button', class: 'secondary wrap-exit', onclick: () => screen(false) }, 'Exit screen');
  const ratingsSec = h('section', { class: 'wrap-sec', 'aria-labelledby': 'wrap-rated-h' });
  const saidSec = h('section', { class: 'wrap-sec', 'aria-labelledby': 'wrap-said-h' });
  const quotesSec = h('section', { class: 'wrap-sec', 'aria-labelledby': 'wrap-quotes-h' });
  const gate = h('div', { class: 'card wrap-gate' });
  const body = h('div', { class: 'wrap-body' }, ratingsSec, saidSec, quotesSec);

  const screen = (on) => {
    document.body.classList.toggle('wrap-screen', on);
    drawTools();
    if (!on) tools.querySelector('.wrap-screen-on')?.focus();
  };
  const leave = () => {
    clearTimeout(timer);
    document.body.classList.remove('wrap-screen');
  };

  const act = async (method, url, payload, said = '') => {
    try {
      state = await api(method, url, payload);
      draw();
      msg.textContent = said;
      return true;
    } catch (e) {
      msg.textContent = e.message || 'That didn’t work. Try again.';
      return false;
    }
  };

  // ---- Running it: leave out, put back ----
  const runControl = (item) =>
    state.canRun
      ? h(
          'button',
          {
            type: 'button',
            class: 'link-button wrap-run',
            onclick: () =>
              act(
                'PUT',
                `${path}/out`,
                { id: item.id, out: !item.out },
                item.out ? 'Put back.' : 'Left out. Members don’t see it.',
              ),
          },
          item.out ? 'Put back' : 'Leave out',
        )
      : null;

  const lineText = (l) => (l.body ? h('p', { class: 'wrap-line-body' }, l.body) : null);

  function drawRatings() {
    const r = state.ratings;
    const title = h('h2', { id: 'wrap-rated-h' }, 'How we rated it');
    if (r.sealed) {
      const kids = [
        title,
        h(
          'p',
          {},
          h('strong', {}, `${r.voted} of ${r.members}`),
          ` ${r.voted === 1 ? 'has' : 'have'} voted. Ratings show here the moment they’re revealed.`,
        ),
        r.mine !== null
          ? h('p', { class: 'muted small' }, `Your vote: ${ratingWords(r.mine)}. Only you see it until the reveal.`)
          : null,
      ];
      if (r.open) kids.push((revealBox ??= revealSection(me, { inWrap: true })));
      else if (!r.open && state.canRun)
        kids.push(
          h(
            'p',
            { class: 'muted small' },
            h('a', { href: '/', 'data-link': true }, 'Open the vote on Club Home'),
            ' when you’re ready.',
          ),
        );
      return ratingsSec.replaceChildren(...kids.filter(Boolean));
    }
    // Just revealed on this screen: let the cards finish turning before the board takes their place.
    const wait = boardAt - Date.now();
    if (wait > 0 && revealBox?.isConnected) return;
    const rated = state.lines.filter((l) => l.rating !== null);
    ratingsSec.replaceChildren(
      title,
      r.average !== null
        ? h(
            'div',
            { class: 'wrap-average' },
            clubLaurels(r.average, `Club average ${oneDecimal(r.average)} out of 5 laurels`),
            h('span', { class: 'wrap-average-n', 'aria-hidden': 'true' }, oneDecimal(r.average)),
            h('span', { class: 'muted small' }, `from ${r.voted} of ${r.members}`),
          )
        : h('p', { class: 'muted' }, 'Nobody rated it.'),
      r.average !== null ? h('ul', { class: 'wrap-spread', 'aria-label': 'How many gave each' }, spreadRows(r.spread)) : null,
      rated.length
        ? h(
            'ol',
            { class: 'wrap-rows' },
            rated.map((l) =>
              h(
                'li',
                { class: `wrap-row${l.out ? ' out' : ''}` },
                avatar(l.member, 40),
                h(
                  'div',
                  { class: 'wrap-row-main' },
                  h(
                    'p',
                    { class: 'wrap-row-head' },
                    h('span', { class: 'wrap-name' }, l.member.name),
                    clubLaurels(l.rating, `${l.member.name}: ${ratingWords(l.rating)}`),
                  ),
                  lineText(l),
                  l.body ? runControl(l) : null,
                ),
              ),
            ),
          )
        : null,
    );
  }

  function drawSaid() {
    const r = state.ratings;
    // Revealed, a rater's line sits on their rating row; here go only lines from members who didn't rate.
    const lines = state.lines.filter((l) => l.body && (r.sealed || l.rating === null));
    if (!r.sealed && !lines.length) return saidSec.replaceChildren();
    saidSec.replaceChildren(
      h('h2', { id: 'wrap-said-h' }, 'What we said'),
      lines.length
        ? h(
            'ul',
            { class: 'wrap-lines' },
            lines.map((l) =>
              h(
                'li',
                { class: `wrap-row${l.out ? ' out' : ''}` },
                avatar(l.member, 40),
                h(
                  'div',
                  { class: 'wrap-row-main' },
                  h('p', { class: 'wrap-row-head' }, h('span', { class: 'wrap-name' }, l.member.name)),
                  lineText(l),
                  runControl(l),
                ),
              ),
            ),
          )
        : h('p', { class: 'muted wrap-empty' }, 'No lines yet. Add yours below.'),
    );
  }

  function drawQuotes() {
    quotesSec.replaceChildren(
      h('h2', { id: 'wrap-quotes-h' }, 'Lines we loved'),
      state.quotes.length
        ? h(
            'ul',
            { class: 'wrap-quotes' },
            state.quotes.map((q) =>
              h(
                'li',
                { class: q.out ? 'out' : '' },
                h('blockquote', { class: 'wrap-quote' }, q.body),
                h('p', { class: 'muted small wrap-quote-by' }, q.page ? `${q.member.name}, p. ${q.page}` : q.member.name),
                runControl(q),
              ),
            ),
          )
        : h('p', { class: 'muted wrap-empty' }, 'No quotes yet. Add a line from the book below.'),
    );
  }

  function drawTools() {
    const pub = state.gathering.publishedAt;
    status.replaceChildren(
      ...(pub
        ? [h('span', { class: 'muted small' }, `Published ${shortDay(pub, tz)}`)]
        : [h('span', { class: 'wrap-live-dot', 'aria-hidden': 'true' }), h('span', { class: 'small' }, 'Live')]),
    );
    const onScreen = document.body.classList.contains('wrap-screen');
    tools.replaceChildren(
      ...[
        state.canRun
          ? h(
              'button',
              {
                type: 'button',
                onclick: () =>
                  act(
                    'POST',
                    `${path}/publish`,
                    { on: !pub },
                    pub ? 'Taken down. Only this page shows it now.' : 'Published. Members see it on the gathering page.',
                  ),
              },
              pub ? 'Unpublish' : 'Publish',
            )
          : null,
        onScreen
          ? null
          : h('button', { type: 'button', class: 'secondary wrap-screen-on', onclick: () => screen(true) }, 'Show on a screen'),
        h('a', { href: `/gatherings/${g.id}`, 'data-link': true, class: 'wrap-back', onclick: leave }, 'Back to the gathering'),
      ].filter(Boolean),
    );
  }

  function draw() {
    const r = state.ratings;
    if (wasSealed && !r.sealed) {
      // The reveal happened while this page was open: the cards turn first (everyone at once), then the board.
      const n = state.lines.filter((l) => l.rating !== null).length;
      boardAt = (r.revealedAt ?? state.now) - skew + LEAD_MS + n * FLIP_MS + 1500;
      setTimeout(
        () => {
          revealBox = null;
          draw();
        },
        Math.max(0, boardAt - Date.now()),
      );
    }
    wasSealed = r.sealed;
    drawTools();
    const behind = state.me.pct !== null && state.me.pct < 100 && !gateOpen;
    gate.hidden = !behind;
    body.hidden = behind;
    drawRatings();
    drawSaid();
    drawQuotes();
  }

  // ---- Add yours ----
  const takeForm = h(
    'form',
    {
      class: 'wrap-form',
      onsubmit: async (e) => {
        e.preventDefault();
        const v = e.target.elements.take.value.trim();
        await act('PUT', `${path}/take`, { body: v }, v ? 'Your line is in.' : 'Your line is off.');
      },
    },
    h('label', { for: 'wrap-take' }, 'Your line on the book'),
    h('textarea', { id: 'wrap-take', name: 'take', rows: 2, maxlength: state.takeMax }, state.me.take || ''),
    h('div', { class: 'actions' }, h('button', { type: 'submit' }, 'Save your line')),
  );
  const quoteForm = h(
    'form',
    {
      class: 'wrap-form',
      onsubmit: async (e) => {
        e.preventDefault();
        const f = e.target.elements;
        const text = f.quote.value.trim();
        if (!text) return f.quote.focus();
        try {
          await api('POST', '/api/posts', {
            on: `gathering:${g.id}`,
            kind: 'quote',
            body: text,
            page: f.page.value.trim() || null,
          });
          e.target.reset();
          await act('GET', path, undefined, 'Your quote is in.');
        } catch (err) {
          msg.textContent = err.message || 'That didn’t work. Try again.';
        }
      },
    },
    h('label', { for: 'wrap-quote' }, 'A line from the book'),
    h('textarea', { id: 'wrap-quote', name: 'quote', rows: 3, maxlength: 4000 }),
    h(
      'div',
      { class: 'wrap-page-row' },
      h('label', { for: 'wrap-page' }, 'Page'),
      h('input', { id: 'wrap-page', name: 'page', inputmode: 'numeric', maxlength: 20, autocomplete: 'off' }),
    ),
    h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'secondary' }, 'Add the quote')),
  );

  gate.append(
    h('p', {}, 'The wrap-up talks about the whole book.'),
    h(
      'div',
      { class: 'actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'secondary',
          onclick: () => {
            gateOpen = true;
            draw();
            ratingsSec.querySelector('h2')?.focus();
          },
        },
        'Show it anyway',
      ),
    ),
  );

  // The reveal itself, while its vote is open, so it can be run from here (room.js revealSection).
  const { revealSection } = await import('./room.js');

  page.append(
    h(
      'header',
      { class: 'wrap-head' },
      h('p', { class: 'eyebrow' }, 'The wrap-up'),
      h('h1', {}, state.book.title),
      h('p', { class: 'muted' }, byline(state.book)),
      h(
        'p',
        { class: 'wrap-when' },
        [g.startsAt ? whenRange(g.startsAt, g.endsAt, tz) : null, g.place].filter(Boolean).join(', ') || 'Date not set yet',
      ),
      status,
      tools,
      msg,
    ),
    gate,
    body,
    h(
      'section',
      { class: 'wrap-sec wrap-add', 'aria-labelledby': 'wrap-add-h' },
      h('h2', { id: 'wrap-add-h' }, 'Add yours'),
      takeForm,
      quoteForm,
    ),
    exit,
  );
  draw();
  render(page);

  const poll = () => {
    timer = setTimeout(async () => {
      if (!page.isConnected) return leave();
      if (document.visibilityState === 'visible') {
        try {
          const next = await api('GET', path);
          skew = next.now - Date.now();
          state = next;
          draw();
        } catch {
          /* try again next time */
        }
      }
      poll();
    }, POLL_MS);
  };
  poll();
}
