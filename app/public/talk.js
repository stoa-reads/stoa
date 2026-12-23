// Reviews, the Painted Wall's stars, and threads (comments, quotes, announcements, replies, reactions).

import { labels } from './brand.js';
import { h, api, form, field, avatar, countTag, AFFILIATE_NOTE, authorList } from './ui.js';
import { audit4Held } from './door-hold.js';
import { curly } from './cover.js';
import { closesText } from './times.js';
import { laurelGlyphs, ratingWords, drawnLaurels } from './onboarding/stars.js';
import { laurelRate } from './laurel-rate.js';

const REACTIONS = ['👍', '❤️', '😂', '🤔', '📚'];

/** "4 laurels", "3 and a half laurels": a rating drawn to the nearest half, for a screen reader. */
const laurelCount = (v) => {
  const { whole, half } = drawnLaurels(v);
  if (half) return whole ? `${whole} and a half laurels` : 'half a laurel';
  return `${whole} ${whole === 1 ? 'laurel' : 'laurels'}`;
};

/**
 * A club rating as laurels, drawn to the nearest half: a member's in "How we rated it", or the club's average (Juno,
 * R3-99). Never "Your rating": `label` names it. Who sees it is unchanged (sealed until the reveal).
 */
export function clubLaurels(rating, label) {
  if (rating === null || rating === undefined) return null;
  const g = laurelGlyphs(rating, { cls: 'ob-glyphs read-it-laurels' });
  g.setAttribute('aria-label', label);
  return g;
}

/** "Club average", its laurels, then the exact number: "Club average 3.6 out of 5 laurels" to a screen reader. */
/**
 * The words beside a member's laurels (Juno on #663). A whole rating keeps its words ("Really liked it"). A half shows
 * just its number, "4½", as the club average shows "3.6": at 13 px the half laurel is hard to read, so the number is
 * the clear readout, and the laurels' own label already says "4 and a half laurels", so the number is aria-hidden.
 */
export const ratingMarkWords = (v) =>
  drawnLaurels(v).half
    ? h('span', { class: 'member-ratings-words', 'aria-hidden': 'true' }, ratingWords(v).replace(/ laurels?$/, ''))
    : h('span', { class: 'member-ratings-words' }, ratingWords(v));

export const clubAverage = (avg, extra = null) =>
  h(
    'p',
    { class: 'club-average' },
    h('span', { 'aria-hidden': 'true' }, 'Club average'),
    // The number stays with its laurels when the line wraps (Juno on #657).
    h(
      'span',
      { class: 'club-average-mark' },
      clubLaurels(avg, `Club average ${avg} out of 5 laurels`),
      h('span', { class: 'club-average-n', 'aria-hidden': 'true' }, String(avg)),
    ),
    extra,
  );

/** Your own rating as five small laurels, named in words ("Your rating: Loved it"), never ★ (R3-99). Only ever the
 *  reader's own: it says "Your rating". */
export function myLaurels(rating) {
  if (rating === null || rating === undefined) return null;
  return laurelGlyphs(rating, { cls: 'ob-glyphs read-it-laurels' });
}

export function ago(ms) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

// ---- Reviews ----------------------------------------------------------------------------------

/**
 * The shared laurels to tap, whole laurels only; tapping the laurel you already have clears it. A hidden field carries
 * the value. `seen` replaces "only you see it" where others do see it (the club's review form).
 */
export function starInput(initial = 0, labelId = 'rating-label', { title = '', seen = '' } = {}) {
  const stored = Number(initial) || 0;
  const value = h('input', { type: 'hidden', name: 'rating', value: stored || '' });
  // Whole laurels only; a stored half stays as it is until a laurel is picked (Juno, R3-99; Forge: no D1 rewrite).
  const { el, row } = laurelRate(title, stored, (next) => (value.value = next || ''));
  row.setAttribute('aria-labelledby', labelId);
  row.removeAttribute('aria-label');
  if (seen) row.setAttribute('aria-description', seen);
  return h('span', { class: 'star-input laurel-input' }, el, value);
}

function reviewItem(r, { me, onRemove }) {
  const body = r.body ? h('p', { class: 'review-body' }, r.body) : null;
  const hidden = r.hasSpoilers && r.member.id !== me.member.id;
  if (body && hidden) body.hidden = true;
  return h(
    'li',
    { class: 'review' },
    avatar(r.member, 36),
    h(
      'div',
      {},
      h(
        'div',
        { class: 'review-top' },
        // Stars live in "How we rated it" above (Juno, #632), so a member isn't listed twice with them.
        h('p', { class: 'review-head' }, h('strong', {}, r.member.name)),
        onRemove && r.member.id !== me.member.id ? reviewMenu(r, onRemove) : null,
      ),
      hidden && body
        ? h(
            'button',
            {
              type: 'button',
              class: 'link-button spoiler',
              'aria-expanded': 'false',
              onclick: (e) => {
                body.hidden = !body.hidden;
                e.target.setAttribute('aria-expanded', String(!body.hidden));
                e.target.textContent = body.hidden ? 'Contains spoilers. Show it' : 'Hide spoilers';
              },
            },
            'Contains spoilers. Show it',
          )
        : null,
      body,
    ),
  );
}

/** Organizers: a quiet "⋯" on someone else's review, instead of a Remove link under every one. */
function reviewMenu(r, onRemove) {
  const menu = h(
    'details',
    { class: 'review-menu' },
    h('summary', { 'aria-label': `More for ${r.member.name}’s review` }, h('span', { 'aria-hidden': 'true' }, '⋯')),
    h(
      'div',
      { class: 'review-menu-panel' },
      h(
        'button',
        {
          type: 'button',
          class: 'link-button danger-link',
          onclick: () => {
            menu.open = false;
            onRemove(r);
          },
        },
        'Remove review',
      ),
    ),
  );
  return menu;
}

/** Edit, Pin and Remove behind one quiet "⋯", so a post's own row stays react and Reply. */
function postMenu(p, items) {
  const actions = items.filter(Boolean);
  if (!actions.length) return null;
  const menu = h(
    'details',
    { class: 'review-menu post-menu' },
    h(
      'summary',
      { 'aria-label': p.member ? `More for ${p.member.name}’s post` : 'More for this post' },
      h('span', { 'aria-hidden': 'true' }, '⋯'),
    ),
    h('div', { class: 'review-menu-panel' }, ...actions),
  );
  menu.addEventListener('click', (e) => {
    if (e.target.closest('.review-menu-panel button')) menu.open = false;
  });
  return menu;
}

// Any ⋯ menu closes on Escape (focus goes back to the ⋯) or on a click anywhere else.
document.addEventListener('keydown', (e) => {
  const open = e.key === 'Escape' && e.target.closest?.('.review-menu[open]');
  if (!open) return;
  open.open = false;
  open.querySelector('summary').focus();
});
document.addEventListener('click', (e) => {
  for (const open of document.querySelectorAll('.review-menu[open]')) if (!open.contains(e.target)) open.open = false;
});

/** Your club sees your rating: said once beside every place a member rates a club book. */
export const CLUB_SEES = 'Your club sees your rating.';
/** A sealed book's rating: the club sees it at the reveal (owner, Nov 21: "I want it to be surprise"). */
export const CLUB_SEES_AT_REVEAL = 'Your club sees your rating at the reveal.';
/** A sealed book's one line, on the wall and the shelf sheet. */
export const SEALED_LINE = 'Ratings sealed until the reveal';

const revealSeenKey = (bookId, at) => `stoa-book-reveal-${bookId}-${at}`;
function revealSeen(bookId, at) {
  try {
    return localStorage.getItem(revealSeenKey(bookId, at)) === '1';
  } catch {
    return true;
  }
}
function markRevealSeen(bookId, at) {
  try {
    localStorage.setItem(revealSeenKey(bookId, at), '1');
  } catch {
    // Private windows: the reveal plays again next time, which is fine.
  }
}
const rated = (n) => `${n} ${n === 1 ? 'member has' : 'members have'} rated it`;

const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;

/** Where the book landed in the club's standing, once revealed: "2nd of 11 in the club ranking", or null. */
async function placeLine(bookId) {
  try {
    const { results } = await api('GET', '/api/rankings');
    const r = results?.find((x) => x.bookId === bookId);
    if (!r?.place) return null;
    return `${ordinal(r.place)} of ${results.length} in the club ranking`;
  } catch {
    return null;
  }
}

/**
 * A sealed book: how many have rated, never what, and for organizers the button that reveals the ratings and the
 * book's place in the club ranking at once (src/talk.js POST /api/books/:id/reveal).
 */
function sealedCard(data, { organizer, onReveal }) {
  const said = h('p', { class: 'error', role: 'alert' });
  return h(
    'div',
    { class: 'card book-seal' },
    h('h3', { class: 'book-seal-h' }, 'Sealed until the reveal'),
    h(
      'p',
      { class: 'muted' },
      data.ratings
        ? `${rated(data.ratings)}. Everyone’s ratings and where it lands in the club ranking come out together.`
        : 'Everyone’s ratings and where it lands in the club ranking come out together.',
    ),
    organizer
      ? h(
          'div',
          { class: 'actions' },
          h(
            'button',
            {
              type: 'button',
              onclick: async (e) => {
                if (!confirm('Reveal everyone’s ratings and where this book lands in the club ranking?')) return;
                e.currentTarget.disabled = true;
                said.textContent = '';
                try {
                  await onReveal();
                } catch (err) {
                  e.currentTarget.disabled = false;
                  said.textContent = err.message || 'That didn’t work. Try again.';
                }
              },
            },
            'Reveal ratings and ranking',
          ),
        )
      : null,
    organizer ? h('p', { class: 'muted small' }, 'Members see it the moment you reveal it.') : null,
    said,
  );
}

/** The first look after a reveal: a sealed card that opens on a tap to the ratings and the book's place. */
function revealMoment(data, me, book) {
  const box = h('div', { class: 'card book-seal book-reveal' });
  const open = async () => {
    markRevealSeen(book.id, data.revealedAt);
    const place = await placeLine(book.id);
    const list = memberRatings(data, me);
    const heading = h('h3', { class: 'book-seal-h', tabindex: '-1' }, 'The ratings are in');
    // Native replaceChildren writes a null as the text "null", so the missing parts are dropped first (#635).
    box.replaceChildren(
      ...[
        heading,
        data.average != null ? clubAverage(data.average) : null,
        place ? h('p', { class: 'book-reveal-place' }, place) : null,
        list || h('p', { class: 'muted' }, 'Nobody rated it.'),
      ].filter(Boolean),
    );
    box.classList.add('opened');
    // The button that opened it is gone, so focus moves to what it opened (Juno, #635).
    heading.focus();
  };
  box.append(
    h('h3', { class: 'book-seal-h' }, 'The ratings are in'),
    h('p', { class: 'muted' }, `${rated(data.ratings)}. See how the club rated it and where it lands.`),
    h('div', { class: 'actions' }, h('button', { type: 'button', onclick: open }, 'Reveal it')),
  );
  return box;
}

/**
 * Each member's rating of a club book, highest first, yours marked: "How we rated it" (owner, Nov 21). Only members of
 * the club ever get these (GET /api/books/:id/reviews checks it), and they come from the club's own reviews, never a
 * reader's private shelf rating. Null when nobody has rated it.
 */
export function memberRatings(data, me, { heading = 'How we rated it' } = {}) {
  if (data?.sealed) return null;
  const rated = (data?.reviews || [])
    .filter((r) => r.rating)
    .sort((a, b) => b.rating - a.rating || a.member.name.localeCompare(b.member.name));
  if (!rated.length) return null;
  return h(
    'div',
    { class: 'member-ratings' },
    h('h3', { class: 'member-ratings-h' }, heading),
    h(
      'ul',
      { class: 'member-ratings-list' },
      rated.map((r) =>
        h(
          'li',
          {},
          avatar(r.member, 28),
          // Under 600 px every row is two lines: the name, then its laurels and words (Juno on #657).
          h(
            'span',
            { class: 'member-ratings-body' },
            h(
              'span',
              { class: 'member-ratings-name' },
              r.member.id === me.member.id ? 'You' : r.member.name,
              // "Name, [laurels]" on one line; under 600 px the name has its own line, with no comma (Juno on #657).
              h('span', { class: 'member-ratings-comma', 'aria-hidden': 'true' }, ','),
            ),
            h('span', { class: 'member-ratings-mark' }, clubLaurels(r.rating, laurelCount(r.rating)), ratingMarkWords(r.rating)),
          ),
        ),
      ),
    ),
  );
}

/** The club's average, your own review form, and everyone else's take. */
export async function reviewsSection(me, book) {
  const box = h('section', { class: 'reviews', id: 'reviews', 'aria-labelledby': 'reviews-h' });
  const organizer = me.member.role === 'organizer';

  const draw = (data) => {
    // Only those who wrote something: a rating alone shows in "How we rated it".
    const others = data.reviews.filter((r) => r.member.id !== me.member.id && r.body);
    const mine = data.mine;
    const rating = starInput(mine?.rating ?? 0, 'rating-label', {
      title: book.title,
      seen: data.sealed ? CLUB_SEES_AT_REVEAL : CLUB_SEES,
    });
    // Just revealed and not yet opened here: the average waits inside the reveal, so the head can't give it away.
    const moment = !data.sealed && data.revealedAt && data.ratings && !revealSeen(book.id, data.revealedAt);

    const yours = form(
      { class: 'card review-form' },
      [
        h('h3', {}, mine ? 'Your review' : 'What did you think?'),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label', id: 'rating-label' }, 'Rating'),
          rating,
          h('span', { class: 'hint' }, data.sealed ? CLUB_SEES_AT_REVEAL : CLUB_SEES),
        ),
        field(
          'A few words',
          h(
            'textarea',
            { name: 'body', rows: 3, maxlength: 4000, placeholder: 'Optional. Only the club sees this.' },
            mine?.body ?? '',
          ),
        ),
        h(
          'label',
          { class: 'check' },
          h('input', { type: 'checkbox', name: 'hasSpoilers', checked: mine?.hasSpoilers }),
          ' Contains spoilers (hidden until someone chooses to read it)',
        ),
        h(
          'div',
          { class: 'actions' },
          h('button', { type: 'submit' }, mine ? 'Update' : 'Save review'),
          mine
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'link-button tap',
                  onclick: async () => {
                    if (!confirm('Delete your review?')) return;
                    draw(await api('DELETE', `/api/books/${book.id}/review`));
                  },
                },
                'Delete',
              )
            : null,
        ),
      ],
      async (d) => {
        const r = Number(d.rating);
        draw(
          await api('PUT', `/api/books/${book.id}/review`, {
            rating: r || null,
            body: d.body,
            hasSpoilers: Boolean(d.hasSpoilers),
          }),
        );
      },
    );

    box.replaceChildren(
      ...[
        h(
          'div',
          { class: 'reviews-head' },
          h('h2', { id: 'reviews-h' }, 'Reviews'),
          data.average !== null && !moment
            ? clubAverage(
                data.average,
                h('span', { class: 'muted' }, `from ${data.ratings} ${data.ratings === 1 ? 'rating' : 'ratings'}`),
              )
            : null,
        ),
        // UX-040: one line on what this section is for, beside Notes for the table and Talk.
        h('p', { class: 'muted section-purpose' }, 'Your rating and what you thought of the book.'),
        data.sealed
          ? sealedCard(data, {
              organizer,
              onReveal: async () => draw(await api('POST', `/api/books/${book.id}/reveal`)),
            })
          : moment
            ? revealMoment(data, me, book)
            : memberRatings(data, me),
        yours,
        others.length
          ? h(
              'ul',
              { class: 'review-list' },
              others.map((r) =>
                reviewItem(r, {
                  me,
                  onRemove: organizer
                    ? async (rev) => {
                        if (!confirm(`Remove ${rev.member.name}’s review?`)) return;
                        await api('DELETE', `/api/reviews/${rev.id}`);
                        draw(await api('GET', `/api/books/${book.id}/reviews`));
                      }
                    : null,
                }),
              ),
            )
          : h('p', { class: 'muted' }, 'Nobody else has written about it yet.'),
      ].filter(Boolean),
    );
  };

  draw(await api('GET', `/api/books/${book.id}/reviews`));
  return box;
}

// ---- Threads ----------------------------------------------------------------------------------

export function reactionBar(post, onChange) {
  const pick = h(
    'details',
    { class: 'react-pick' },
    h('summary', { 'aria-label': 'Add a reaction' }, '+'),
    h(
      'div',
      {},
      REACTIONS.map((emoji) =>
        h(
          'button',
          {
            type: 'button',
            'aria-label': `React ${emoji}`,
            onclick: async () => onChange(await api('PUT', `/api/posts/${post.id}/reactions`, { emoji, on: true })),
          },
          emoji,
        ),
      ),
    ),
  );
  return h(
    'div',
    { class: 'reactions' },
    post.reactions.map((r) =>
      h(
        'button',
        {
          type: 'button',
          class: `reaction${r.mine ? ' mine' : ''}`,
          'aria-pressed': String(r.mine),
          'aria-label': `${r.emoji} ${r.count}`,
          onclick: async () => onChange(await api('PUT', `/api/posts/${post.id}/reactions`, { emoji: r.emoji, on: !r.mine })),
        },
        `${r.emoji} ${r.count}`,
      ),
    ),
    pick,
  );
}

/**
 * A quick poll: tap an option to answer. Counts show once you've answered (or it has closed), so
 * the first answers don't steer the rest.
 */
function pollView(p, onChange, { changing = false } = {}) {
  const poll = p.poll;
  const open = !poll.closed;
  const choosing = open && (poll.myChoice === null || changing);
  const total = poll.options.reduce((n, o) => n + (o.count || 0), 0);
  const choose = async (i) => {
    const { post } = await api('PUT', `/api/posts/${p.id}/vote`, { choice: i });
    onChange(post.poll);
  };
  const list = choosing
    ? h(
        'ul',
        { class: 'poll-options', role: 'list' },
        poll.options.map((o, i) =>
          h(
            'li',
            {},
            h(
              'button',
              {
                type: 'button',
                class: `poll-option${poll.myChoice === i ? ' mine' : ''}`,
                'aria-pressed': String(poll.myChoice === i),
                onclick: () => choose(i),
              },
              h('span', { class: 'poll-dot', 'aria-hidden': 'true' }),
              o.text,
            ),
          ),
        ),
      )
    : h(
        'ul',
        { class: 'poll-results', role: 'list' },
        poll.options.map((o, i) => {
          const share = total ? Math.round(((o.count || 0) / total) * 100) : 0;
          return h(
            'li',
            { class: `poll-result${poll.myChoice === i ? ' mine' : ''}`, style: `--share:${share}%` },
            h(
              'span',
              { class: 'poll-result-text' },
              o.text,
              poll.myChoice === i ? h('span', { class: 'poll-you' }, 'Your answer') : null,
            ),
            h('span', { class: 'poll-result-count' }, `${share}%`),
            h('span', { class: 'sr-only' }, `, ${o.count} of ${total}`),
          );
        }),
      );
  const answered = `${poll.answered} ${poll.answered === 1 ? 'answer' : 'answers'}`;
  const when = poll.closed ? 'Closed' : poll.closesAt ? `Closes ${closesText(poll.closesAt)}` : null;
  return h(
    'div',
    { class: 'poll' },
    h('p', { class: 'poll-question' }, p.body),
    list,
    h(
      'p',
      { class: 'poll-foot' },
      h('span', {}, [answered, when].filter(Boolean).join('. ')),
      open && poll.myChoice !== null && !changing
        ? h(
            'button',
            { type: 'button', class: 'link-button tap', onclick: () => onChange(poll, { changing: true }) },
            'Change my answer',
          )
        : null,
      open && changing
        ? h(
            'button',
            {
              type: 'button',
              class: 'link-button tap',
              onclick: async () => {
                const { post } = await api('PUT', `/api/posts/${p.id}/vote`, { choice: null });
                onChange(post.poll);
              },
            },
            'Take back my answer',
          )
        : null,
    ),
  );
}

/** Where a quote comes from: the page, and on the porch the book too ("Meditations, p. 112"). */
function quoteCite(p) {
  if (p.book)
    return h(
      'cite',
      {},
      ' ',
      h('a', { href: `/books/${p.book.id}`, 'data-link': true }, p.book.title),
      p.page ? `, p. ${p.page}` : null,
    );
  return p.page ? h('cite', {}, ` p. ${p.page}`) : null;
}

/** A poll that redraws itself in place as you answer. */
function pollBox(p) {
  const box = h('div', { class: 'poll-box' });
  const show = (poll, opts) => {
    p = { ...p, poll };
    box.replaceChildren(pollView(p, show, opts));
  };
  show(p.poll);
  return box;
}

function postItem(post, ctx, { reply } = {}) {
  const { me, reload, raise } = ctx;
  const mine = post.member?.id === me.member.id;
  const organizer = me.member.role === 'organizer';
  const el = h('li', { class: `post post-${post.kind}${post.pinned ? ' pinned' : ''}${post.ahead ? ' ahead' : ''}` });

  const draw = (p) => {
    const content =
      p.kind === 'quote'
        ? h('blockquote', { class: 'quote-text' }, p.body, quoteCite(p))
        : p.kind === 'poll' && p.poll
          ? pollBox(p)
          : h('p', { class: 'post-body' }, p.body);
    const tools = h(
      'div',
      { class: 'post-tools' },
      reactionBar(p, ({ post: updated }) => draw({ ...p, reactions: updated.reactions })),
      !reply
        ? h(
            'button',
            {
              type: 'button',
              class: 'link-button small',
              onclick: () => {
                const existing = el.querySelector('.reply-form');
                if (existing) return existing.querySelector('textarea').focus();
                const f = form(
                  { class: 'reply-form' },
                  [
                    field('Reply', h('textarea', { name: 'body', rows: 2, maxlength: 4000, required: true })),
                    h('button', { type: 'submit' }, 'Reply'),
                  ],
                  async (d) => {
                    await api('POST', '/api/posts', { parentId: p.id, body: d.body });
                    reload();
                  },
                );
                el.append(f);
                f.querySelector('textarea').focus();
              },
            },
            'Reply',
          )
        : null,
      // The reading room: any post can become a question for the gathering.
      raise && !reply && p.kind !== 'poll' && p.kind !== 'announcement'
        ? h('button', { type: 'button', class: 'link-button small', onclick: () => raise(p) }, 'Raise at meeting')
        : null,
      postMenu(p, [
        mine
          ? h(
              'button',
              {
                type: 'button',
                class: 'link-button',
                onclick: () => {
                  const area = h('textarea', { name: 'body', rows: 3, maxlength: 4000, required: true }, p.body);
                  const f = form(
                    { class: 'edit-form' },
                    [
                      field('Edit', area),
                      h(
                        'div',
                        { class: 'actions' },
                        h('button', { type: 'submit' }, 'Save'),
                        h('button', { type: 'button', class: 'link-button', onclick: () => draw(p) }, 'Cancel'),
                      ),
                    ],
                    async (d) => {
                      const { post: updated } = await api('PATCH', `/api/posts/${p.id}`, { body: d.body });
                      draw({ ...p, ...updated });
                    },
                  );
                  content.replaceWith(f);
                  tools.hidden = true;
                  area.focus();
                },
              },
              'Edit',
            )
          : null,
        organizer && !reply
          ? h(
              'button',
              {
                type: 'button',
                class: 'link-button',
                onclick: async () => {
                  await api('PATCH', `/api/posts/${p.id}`, { pinned: !p.pinned });
                  reload();
                },
              },
              p.pinned ? 'Unpin' : 'Pin to top',
            )
          : null,
        mine || organizer
          ? h(
              'button',
              {
                type: 'button',
                class: 'link-button danger-link',
                onclick: async () => {
                  if (!confirm(reply || !p.replies?.length ? 'Remove this post?' : 'Remove this post and its replies?')) return;
                  await api('DELETE', `/api/posts/${p.id}`);
                  reload();
                },
              },
              'Remove',
            )
          : null,
      ]),
    );
    el.replaceChildren(
      p.member ? avatar(p.member, reply ? 28 : 36) : h('span', { class: 'avatar avatar-initials', 'aria-hidden': 'true' }, '?'),
      h(
        'div',
        { class: 'post-main' },
        h(
          'p',
          { class: 'post-head' },
          h('strong', {}, p.member?.name ?? 'A former member'),
          p.kind === 'announcement' ? h('span', { class: 'badge' }, 'Announcement') : null,
          p.pinned && p.kind !== 'announcement' ? h('span', { class: 'badge' }, 'Pinned') : null,
          ' ',
          h('time', { class: 'muted small', datetime: new Date(p.createdAt).toISOString() }, ago(p.createdAt)),
          p.editedAt ? h('span', { class: 'muted small' }, 'Edited') : null,
          // Where its writer was in the book (the reading room), when they share it.
          Number.isInteger(p.atPct) ? h('span', { class: 'at-pct' }, p.atPct >= 100 ? 'finished' : `at ${p.atPct}%`) : null,
        ),
        content,
        tools,
        p.replies?.length
          ? h(
              'ul',
              { class: 'replies' },
              p.replies.map((r) => postItem(r, ctx, { reply: true })),
            )
          : null,
      ),
    );
  };
  draw(post);
  return el;
}

/**
 * A conversation on the club, a book or a gathering.
 * @param {string} on "club", "book:<id>" or "gathering:<id>"
 */
export async function threadSection(
  me,
  on,
  {
    title = 'Talk',
    intro,
    quotes = false,
    empty,
    passageBook,
    question,
    placeSet,
    say = 'Say something to the club',
    pinNote = false,
    onPinned,
    // false: the posts show, with no box to add one (a gathering's thread once it has met). Empty, it isn't drawn.
    write = true,
    // The reading room (UX audit Nov 28): posts from further in than you fold away; the club's own talk joins the
    // book's (withClub); polls are offered; any post can be raised at the meeting; comments are called thoughts.
    spoilerSafe = false,
    withClub = false,
    polls = false,
    raise = null,
    thought = false,
  } = {},
) {
  const box = h('section', { class: 'thread', 'aria-label': title, id: on === 'club' ? 'talk' : null });
  const organizer = me.member.role === 'organizer';

  // Everything, or only up to where you are (the room's fold); kept for this visit.
  let everything = false;
  // After a fold or scope change the old button is gone: put focus on the scope that is now pressed (Vera A P3, #722).
  let refocus = false;
  if (spoilerSafe)
    document.addEventListener('stoa:place', function onPlace() {
      if (!box.isConnected) return document.removeEventListener('stoa:place', onPlace);
      reload();
    });
  const reload = async () => {
    // On the porch a passage comes from the book the club is reading; with none, there's no Passage.
    const [{ posts, place = null }, book, prompt, placed] = await Promise.all([
      withClub
        ? api('GET', `/api/posts?on=${encodeURIComponent(on)}&with=club`)
        : api('GET', `/api/posts?on=${encodeURIComponent(on)}`),
      passageBook,
      question,
      placeSet,
    ]);
    const kinds = [['comment', thought ? 'Thought' : 'Comment']];
    if (quotes) kinds.push(['quote', 'Quote']);
    else if (book) kinds.push(['quote', 'Passage']);
    if (organizer) kinds.push(['announcement', 'Announcement']);
    // Quick polls live on the porch, for small questions: where to meet, snacks, a date to skip.
    if (on === 'club' || polls) kinds.push(['poll', 'Poll']);
    // The kind of post is a segmented choice; a hidden field carries it with the form.
    const kind = h('input', { type: 'hidden', name: 'kind', value: 'comment' });
    const page = h('input', { name: 'page', maxlength: 20, placeholder: '112', inputmode: 'text', 'aria-label': 'Page' });
    const pageField = h('label', { class: 'page-field' }, 'Page', page);
    pageField.hidden = true;
    // C6 (Juno's audit): on stoareads.com's plain club pages the kinds are one compact menu beside Post, so the box
    // never wraps into a 2x2 grid on a phone. A club's own site keeps its segmented buttons.
    const plain = Boolean(globalThis.document?.documentElement?.classList?.contains('club-plain'));
    const menu = plain
      ? h(
          'select',
          { class: 'kind-menu', 'aria-label': 'Kind of post', onchange: () => choose(menu.value) },
          kinds.map(([v, label]) => h('option', { value: v }, label)),
        )
      : null;
    const choose = (v) => {
      kind.value = v;
      if (menu) menu.value = v;
      kindButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(kinds[i][0] === v)));
      kind.dispatchEvent(new Event('change'));
    };
    const kindButtons = plain
      ? []
      : kinds.map(([v, label]) =>
          h('button', { type: 'button', 'aria-pressed': String(v === 'comment'), onclick: () => choose(v) }, label),
        );
    const kindSwitch = menu || h('div', { class: 'segmented', role: 'group', 'aria-label': 'Kind of post' }, kindButtons);
    const body = h('textarea', {
      name: 'body',
      rows: 3,
      maxlength: 4000,
      required: true,
      placeholder: say,
    });
    // Three rows to start, growing with the post up to about ten.
    let rows3 = 0;
    body.addEventListener('input', () => {
      rows3 ||= body.offsetHeight;
      body.style.height = '';
      body.style.height = `${Math.min(Math.max(body.scrollHeight, rows3), rows3 * 3.3)}px`;
    });
    // A poll's options (two to start, up to six) and when it closes.
    const optionInput = (i) =>
      h('input', { name: `option${i}`, maxlength: 100, placeholder: `Option ${i + 1}`, 'aria-label': `Option ${i + 1}` });
    const optionList = h('div', { class: 'poll-inputs' }, optionInput(0), optionInput(1));
    const addOption = h(
      'button',
      {
        type: 'button',
        class: 'link-button tap',
        onclick: () => {
          const n = optionList.children.length;
          if (n >= 6) return;
          const input = optionInput(n);
          optionList.append(input);
          input.focus();
          addOption.hidden = n + 1 >= 6;
        },
      },
      '+ Add an option',
    );
    const closes = h(
      'select',
      { name: 'closes' },
      [
        ['', 'No end date'],
        ['1', 'In a day'],
        ['3', 'In 3 days'],
        ['7', 'In a week'],
      ].map(([v, label]) => h('option', { value: v, selected: v === '3' }, label)),
    );
    const pollFields = h('div', { class: 'poll-fields' }, optionList, addOption, field('Closes', closes));
    pollFields.hidden = true;
    kind.addEventListener('change', () => {
      pageField.hidden = kind.value !== 'quote';
      pollFields.hidden = kind.value !== 'poll';
      optionList.querySelectorAll('input').forEach((i, n) => (i.required = kind.value === 'poll' && n < 2));
      body.maxLength = kind.value === 'poll' ? 300 : 4000;
      body.placeholder =
        kind.value === 'quote'
          ? book
            ? `A passage from ${book.title}, word for word`
            : 'The passage, word for word'
          : kind.value === 'poll'
            ? 'Ask the club a question'
            : kind.value === 'announcement'
              ? 'Tell everyone'
              : say;
    });
    // C7 (Juno's audit): a gathering's one writing box can pin a post for the group, as a note the host brings up
    // (and marks when it's from someone who's away). Notes are shorter than talk.
    const pin = pinNote ? h('input', { type: 'checkbox', name: 'pin', value: '1' }) : null;
    pin?.addEventListener('change', () => (body.maxLength = pin.checked ? 600 : 4000));
    const pinField = pin
      ? h(
          'label',
          { class: 'pin-note' },
          pin,
          h('span', {}, 'Pin it for the group', h('span', { class: 'muted small' }, 'The host brings it up at the gathering.')),
        )
      : null;
    const composer = form(
      { class: 'composer' },
      [
        field('Your post', body),
        pinField,
        pollFields,
        h(
          'div',
          { class: 'composer-row' },
          kind,
          kinds.length > 1 ? kindSwitch : null,
          pageField,
          h('button', { type: 'submit' }, 'Post'),
        ),
      ],
      async (d) => {
        const poll =
          d.kind === 'poll'
            ? {
                options: Object.keys(d)
                  .filter((k) => /^option\d$/.test(k))
                  .sort()
                  .map((k) => d[k].trim())
                  .filter(Boolean),
                closesAt: d.closes ? Date.now() + Number(d.closes) * 24 * 60 * 60 * 1000 : null,
              }
            : {};
        const from = d.kind === 'quote' && book && !quotes ? { bookId: book.id } : {};
        if (pin?.checked && (d.kind || 'comment') === 'comment') {
          await api('POST', '/api/posts', { on, kind: 'note', body: d.body });
          body.style.height = '';
          pin.checked = false;
          body.maxLength = 4000;
          await reload();
          await onPinned?.();
          return;
        }
        await api('POST', '/api/posts', {
          on,
          kind: d.kind || 'comment',
          body: d.body,
          page: d.page || undefined,
          ...poll,
          ...from,
        });
        body.style.height = '';
        await reload();
      },
    );
    // Starts a post from a starter or the week's question: the right kind, some words, the cursor in place.
    const start = (v, words = '', focus = body) => {
      choose(v);
      body.value = words;
      body.dispatchEvent(new Event('input'));
      composer.scrollIntoView({ block: 'center', behavior: 'smooth' });
      focus.focus({ preventScroll: true });
      if (focus === body) body.setSelectionRange(words.length, words.length);
    };
    // C6: on stoareads.com the starters are chips that fill in the box.
    // C5 (Nov 28): in the reading room they're plain lines, not pills.
    const starter = (label, onclick) =>
      h(
        'li',
        {},
        h(
          'button',
          {
            type: 'button',
            class: plain ? 'starter starter-chip' : 'starter',
            onclick,
            ...(spoilerSafe ? { class: 'link-button starter starter-line' } : {}),
          },
          label,
        ),
      );
    // An empty porch offers a few easy ways to begin, instead of a blank box.
    const starters =
      (on === 'club' && !posts.length) || (spoilerSafe && !posts.length)
        ? h(
            'div',
            { class: `porch-starters${spoilerSafe ? ' room-starters' : ''}` },
            h(
              'p',
              { class: 'muted' },
              spoilerSafe ? 'No talk yet. Start with one of these:' : 'Nothing here yet. Start with one of these:',
            ),
            h(
              'ul',
              { role: 'list' },
              book && kinds.some(([v]) => v === 'quote')
                ? starter(`Share a passage from ${book.title}`, () => start('quote'))
                : null,
              starter('Ask the club something', () => start('comment')),
              // Not when the next gathering already has a place (lifecycle #7).
              placed
                ? null
                : starter('Quick poll: where should we meet?', () =>
                    start('poll', 'Where should we meet?', optionList.querySelector('input')),
                  ),
            ),
          )
        : null;
    // The next gathering's first discussion question, saved by the organizer (no AI call here).
    const weekly =
      on === 'club' && prompt
        ? // A plain block, not an aside: it sits inside the page's talk, not beside it (S-J09).
          h(
            'div',
            { class: 'week-question' },
            h('p', { class: 'eyebrow' }, 'A question for this week'),
            h('p', { class: 'week-question-text' }, prompt),
            h(
              'button',
              { type: 'button', class: 'secondary', onclick: () => start('comment', `“${prompt}”\n\n`) },
              'Answer here',
            ),
          )
        : null;
    if (!write && !posts.length) {
      box.hidden = true;
      return box.replaceChildren();
    }
    box.hidden = false;
    const ctx = { me, reload, raise };
    // The room's fold: posts from further in than you wait behind one line until you choose to see them.
    const far = spoilerSafe && !everything ? posts.filter((p) => p.ahead) : [];
    const shown = far.length ? posts.filter((p) => !p.ahead) : posts;
    const scope =
      spoilerSafe && place !== null && posts.some((p) => p.ahead)
        ? h(
            'div',
            { class: 'segmented room-scope', role: 'group', 'aria-label': 'Which talk to show' },
            h(
              'button',
              {
                type: 'button',
                'aria-pressed': String(!everything),
                onclick: () => ((everything = false), (refocus = true), reload()),
              },
              'Up to where I am',
            ),
            h(
              'button',
              {
                type: 'button',
                'aria-pressed': String(everything),
                onclick: () => ((everything = true), (refocus = true), reload()),
              },
              'Everything',
            ),
          )
        : null;
    const fold = far.length
      ? h(
          'div',
          { class: 'room-fold' },
          h('p', {}, h('strong', {}, `${far.length} ${far.length === 1 ? 'post' : 'posts'}`), ' from further in'),
          h(
            'button',
            { type: 'button', class: 'link-button', onclick: () => ((everything = true), (refocus = true), reload()) },
            'Show anyway',
          ),
        )
      : null;
    box.replaceChildren(
      ...[
        spoilerSafe
          ? h(
              'div',
              { class: 'room-sec-head' },
              h('h2', { tabindex: '-1' }, title),
              scope,
              place !== null && !everything && place < 100 ? h('span', { class: 'muted room-upto' }, `Up to ${place}%`) : null,
            )
          : h('h2', {}, title),
        intro ? h('p', { class: 'muted' }, intro) : null,
        spoilerSafe && place === null && posts.length
          ? h('p', { class: 'muted small' }, 'Say where you are in the book and talk from further in folds away.')
          : null,
        weekly,
        starters ||
          (posts.length
            ? h(
                'ul',
                { class: 'posts' },
                shown.map((p) => postItem(p, ctx)),
              )
            : h('p', { class: 'muted empty' }, empty || 'No one has said anything yet. Start the conversation.')),
        fold,
        write ? composer : null,
      ].filter(Boolean),
    );
    if (refocus) {
      refocus = false;
      // The scope buttons aren't shown on a phone; then the first post that was folded, then the heading (Vera A).
      const ahead = everything ? box.querySelector('.posts > .post.ahead') : null;
      ahead?.setAttribute('tabindex', '-1');
      for (const el of [box.querySelector('.room-scope [aria-pressed="true"]'), ahead, box.querySelector('h2')]) {
        el?.focus();
        if (el && document.activeElement === el) break;
      }
    }
  };
  await reload();
  return box;
}

// ---- The Painted Wall ------------------------------------------------------------------------

export async function wallSection(cover, config = {}) {
  const { books } = await api('GET', '/api/wall');
  const rel = `noopener noreferrer${config.amazonAffiliate ? ' sponsored' : ''}`;
  return h(
    'section',
    { class: 'shelf-section shelf-read', 'data-find-section': true },
    h('h2', {}, labels().wall, countTag(books.length)),
    // UX-040: the Shelf used to name the Painted Wall without ever saying what it is.
    books.length
      ? h('p', { class: 'muted section-purpose' }, 'Every book the club has finished, with everyone’s reviews.')
      : null,
    books.length && !audit4Held()
      ? h(
          'ul',
          { class: 'pick-list-rows wall-list' },
          books.map((b) => wallRow(b, cover)),
        )
      : books.length
        ? h(
            'ul',
            { class: 'wall' },
            books.map((b) =>
              h(
                'li',
                { 'data-find': findText(b) },
                h(
                  'a',
                  { href: `/books/${b.id}`, 'data-link': true, title: b.title, class: 'wall-book' },
                  cover(b, 'L'),
                  h('span', { class: 'sr-only' }, b.title),
                  b.average !== null
                    ? h(
                        'span',
                        { class: 'wall-rating' },
                        clubLaurels(b.average, `Club average ${b.average} out of 5 laurels`),
                        h('span', { 'aria-hidden': 'true' }, String(b.average)),
                      )
                    : h(
                        'span',
                        { class: 'wall-rating' },
                        b.ratingsSealed
                          ? [
                              h('span', { class: 'wall-sealed-long' }, SEALED_LINE),
                              h('span', { class: 'wall-sealed-short' }, 'Sealed'),
                            ]
                          : 'Not rated yet',
                      ),
                  b.notes ? h('span', { class: 'wall-notes' }, `${b.notes} ${b.notes === 1 ? 'note' : 'notes'} pinned`) : null,
                ),
                b.amazonUrl
                  ? h(
                      'a',
                      {
                        href: b.amazonUrl,
                        class: 'wall-amazon',
                        rel,
                        target: '_blank',
                        'aria-label': `${b.title} on Amazon (opens a new tab)`,
                      },
                      'Amazon',
                      h('span', { class: 'out', 'aria-hidden': 'true' }, '\u2197'),
                    )
                  : null,
              ),
            ),
          )
        : h('p', { class: 'muted empty' }, 'Books you finish together are kept here.'),
    books.length && config.amazonAffiliate && audit4Held() ? h('p', { class: 'muted small wall-note' }, AFFILIATE_NOTE) : null,
  );
}

/** "Club rating 4.2, 1 note pinned", "Club rating 4.2" or "Not rated yet" (PA8, Juno): the wall row's one line. */
export function wallLine(b) {
  if (b.ratingsSealed) return SEALED_LINE;
  if (b.average === null || b.average === undefined) return 'Not rated yet';
  const notes = b.notes ? `, ${b.notes} ${b.notes === 1 ? 'note' : 'notes'} pinned` : '';
  return `Club rating ${b.average}${notes}`;
}

/**
 * Read together as a list (UX audit 2 PA8): the site's list row, a 64 px cover, the title, the author and the club's
 * line, with no actions (there's nothing to save) and no Amazon link (it's on the book page). Held on a club's own
 * address by DOOR_AUDIT4, which keeps the wall of covers.
 */
function wallRow(b, cover) {
  return h(
    'li',
    { class: 'list-row wall-row', 'data-find': findText(b) },
    h(
      'a',
      { href: `/books/${b.id}`, 'data-link': true, class: 'pick-row' },
      cover(b, 'S'),
      h(
        'span',
        { class: 'pick-row-body' },
        h('strong', {}, curly(b.title)),
        b.authors?.length ? h('span', { class: 'muted' }, authorList(b.authors, ', ')) : null,
        h('span', { class: 'list-row-line' }, wallLine(b)),
      ),
    ),
  );
}

/** What a search on the shelf matches a book against: title, authors and ISBN, lower case, no accents. */
export function findText(book) {
  return fold([book.title, ...(book.authors || []), book.isbn || ''].join(' '));
}

export const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
