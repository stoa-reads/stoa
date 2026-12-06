// The Stoa Society (/society, /society/edition/<n>): this week's short edition of books worth reading, each with
// the evidence for it, for signed-in members (Juno's SPEC-SOCIETY.md §2). The edition is the same for every
// member (src/society.js); only For you, from the existing For you engine, is the reader's own. No streaks,
// badges, countdowns, member counts or "exclusive" words. Never called a club, never "Society" alone.

import { h, api, plainError, AFFILIATE_NOTE, authorList } from './ui.js';
import { cover } from './cover.js';
import { cardTitles, leadAndRows } from './society-lead.js';
import { addPick, amazonSearch, amazonTagged, coverCard, keyOf, openPick, yourShelfIndex } from './discover.js';
import { readIt, isRead } from './read-it.js';

export const NAME = 'The Stoa Society';
export const INTRO = 'A few books worth your time this week, each with the evidence for it.';
export const NO_EDITION = 'The first edition is on its way.';
export const UNTIL_THEN = 'Until then, a few picks for you.';
export const FOR_YOU_EMPTY = 'Save a few books and picks for you appear here.';
const FOR_YOU_MAX = 5;

/** "9 November 2026" from a YYYY-MM-DD, as a date with no time zone. */
export const weekOf = (week) =>
  new Date(`${week}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const editionLabel = (e) => `Edition ${e.n}, week of ${weekOf(e.week)}`;

const byline = (b) => [b.authors?.length ? authorList(b.authors, ', ') : b.by, b.year ?? ''].filter((x) => x !== '').join(', ');

const ext = (text) => [
  text,
  h('span', { 'aria-hidden': 'true' }, ' ↗'),
  h('span', { class: 'sr-only' }, ' (opens in a new tab)'),
];

/** Save, or "Saved" when it already is (R3-78). Primary on the lead, outlined on the rows. */
function saveButton(book, mine, { primary = false } = {}) {
  const wrap = h('div', { class: 'soc-save' });
  const have = () => h('span', { class: 'pick-row-have' }, h('span', { 'aria-hidden': 'true' }, '✓ '), 'Saved');
  if (!book.canSave) return null;
  if (mine.get(keyOf(book))) return (wrap.append(have()), wrap);
  const button = h(
    'button',
    {
      type: 'button',
      class: primary ? 'soc-save-button' : 'secondary small soc-save-button',
      'aria-label': `Save ${book.title} to Want to read`,
      onclick: async () => {
        button.disabled = true;
        button.textContent = 'Saving…';
        wrap.querySelector('.error')?.remove();
        try {
          await addPick(book, 'want', mine, 'society');
          const done = have();
          done.tabIndex = -1;
          wrap.replaceChildren(done);
          done.focus();
        } catch (err) {
          button.disabled = false;
          button.textContent = 'Save';
          wrap.append(h('p', { class: 'error', role: 'alert' }, plainError(err, 'save')));
        }
      },
    },
    'Save',
  );
  wrap.append(button);
  return wrap;
}

/** Save and "I've read it" side by side (WS-36); Save hides while the book is read. */
function saveAndRead(book, mine, opts) {
  const save = saveButton(book, mine, opts);
  if (!book.canSave) return null;
  if (save) save.hidden = isRead(book, mine);
  return h('div', { class: 'soc-save-read' }, save, readIt(book, mine, { onRead: (r) => save && (save.hidden = r) }));
}

/** The book's sheet, with the trust line as its proof. */
const opener = (mine, navigate) => (book) => openPick({ ...book, prize: book.trust }, mine, { navigate, surface: 'society' });

function leadPick(book, mine, open) {
  let leadSave = null;
  const article = h(
    'article',
    { class: 'soc-lead', 'aria-labelledby': `soc-${book.id}` },
    h(
      'button',
      { type: 'button', class: 'plain soc-lead-cover', tabindex: '-1', 'aria-hidden': 'true', onclick: () => open(book) },
      cover(book, 'L'),
    ),
    h(
      'div',
      { class: 'soc-lead-body' },
      h(
        'h2',
        { id: `soc-${book.id}` },
        h('button', { type: 'button', class: 'link-button soc-title', onclick: () => open(book) }, book.title),
      ),
      h('p', { class: 'muted soc-by' }, byline(book)),
      book.why ? h('p', { class: 'soc-why soc-why-lead' }, book.why) : null,
      h('p', { class: 'soc-trust' }, book.trust),
      h(
        'div',
        { class: 'soc-actions' },
        (leadSave = book.canSave ? saveButton(book, mine, { primary: true }) : null),
        book.authors.length
          ? h(
              'a',
              {
                class: 'button secondary',
                href: amazonSearch(book),
                target: '_blank',
                rel: amazonTagged() ? 'noopener sponsored' : 'noopener',
              },
              ...ext('Search Amazon'),
            )
          : null,
      ),
      amazonTagged() && book.authors.length ? h('p', { class: 'muted small soc-note' }, AFFILIATE_NOTE) : null,
      book.canSave
        ? null
        : h('p', { class: 'small' }, h('a', { href: book.path, target: '_blank', rel: 'noopener' }, ...ext('Full page'))),
    ),
  );
  if (leadSave) leadSave.hidden = isRead(book, mine);
  // WS-36: its own line under Save and Buy, quieter than Save; Save hides once the book is read. It sits under the
  // whole lead (not in the text column), so five 48 px stars fit beside a phone's narrow cover.
  if (book.canSave)
    article.append(
      h('div', { class: 'soc-lead-read' }, readIt(book, mine, { onRead: (r) => leadSave && (leadSave.hidden = r) })),
    );
  return article;
}

function pickLine(book, mine, open) {
  return h(
    'li',
    { class: 'soc-row' },
    h(
      'button',
      { type: 'button', class: 'plain soc-row-cover', tabindex: '-1', 'aria-hidden': 'true', onclick: () => open(book) },
      cover(book, 'M'),
    ),
    h(
      'div',
      { class: 'soc-row-body' },
      h('h3', {}, h('button', { type: 'button', class: 'link-button soc-title', onclick: () => open(book) }, book.title)),
      h('p', { class: 'muted soc-by' }, byline(book)),
      book.why ? h('p', { class: 'soc-why' }, book.why) : null,
      h('p', { class: 'soc-trust' }, book.trust),
      saveAndRead(book, mine),
    ),
  );
}

/** For you, from the existing engine (/api/me/for-you), without this edition's books. */
async function forYouRail(edition, mine, navigate) {
  const shown = new Set((edition?.picks || []).map((b) => b.id));
  const box = h('section', { class: 'soc-for-you', 'aria-labelledby': 'soc-fy' }, h('h2', { id: 'soc-fy' }, 'For you'));
  const empty = () =>
    box.append(
      h('p', { class: 'muted' }, FOR_YOU_EMPTY),
      h('p', {}, h('a', { href: '/discover', 'data-link': true, class: 'button secondary' }, 'Find a book')),
    );
  try {
    const answer = await api('GET', '/api/me/for-you');
    // Stoa's shared order for an empty profile (basis 'best', M4) isn't For you: the rail says what fills it.
    const picks = answer.basis === 'best' ? [] : (answer.picks || []).filter((b) => !shown.has(b.id)).slice(0, FOR_YOU_MAX);
    if (!picks.length) empty();
    else {
      // No edition yet: say why the rail is here (Juno).
      if (!edition) box.append(h('p', { class: 'muted' }, UNTIL_THEN));
      const open = (book) => openPick(book, mine, { navigate, surface: 'society-for-you' });
      box.append(
        h(
          'ul',
          { class: 'cover-scroll soc-rail' },
          picks.map((b) => coverCard(b, mine, open)),
        ),
      );
    }
  } catch (err) {
    // For you switched off (404) reads like no picks yet; anything else says so.
    if (err?.status === 404) empty();
    else box.append(h('p', { class: 'error', role: 'alert' }, plainError(err, 'load')));
  }
  return box;
}

function pastList(past) {
  if (!past.length) return null;
  return h(
    'section',
    { class: 'soc-past', 'aria-labelledby': 'soc-past' },
    h('h2', { id: 'soc-past' }, 'Past editions'),
    h(
      'ul',
      {},
      past.map((e) => h('li', {}, h('a', { href: `/society/edition/${e.n}`, 'data-link': true }, editionLabel(e)))),
    ),
  );
}

/** /society (n null) and /society/edition/<n>, which has no For you. */
export function societyPage(me, { render, navigate }, n = null) {
  // Its room is held while the edition loads (soc-wait), so the footer starts below the fold and nothing jumps (V16).
  const body = h('div', { class: 'soc-body soc-wait' }, h('p', { class: 'muted' }, 'Opening this week’s edition…'));
  const kicker = h('p', { class: 'muted soc-edition' });
  render(
    h(
      'section',
      { class: 'soc-mast', 'aria-labelledby': 'soc-h' },
      h('h1', { id: 'soc-h' }, NAME),
      kicker,
      h('p', { class: 'lede soc-intro' }, INTRO),
    ),
    body,
  );
  (async () => {
    try {
      const [answer, mine] = await Promise.all([
        api('GET', n === null ? '/api/society' : `/api/society/edition/${n}`),
        yourShelfIndex(),
      ]);
      const e = answer.edition;
      const open = opener(mine, navigate);
      kicker.textContent = e ? editionLabel(e) : '';
      const { lead, rows } = e ? leadAndRows(e.picks) : { lead: null, rows: [] };
      const parts = e
        ? [
            lead ? leadPick(lead, mine, open) : null,
            rows.length
              ? h(
                  'ul',
                  { class: 'soc-rows', 'aria-label': lead ? 'More this week' : 'This week' },
                  rows.map((b) => pickLine(b, mine, open)),
                )
              : null,
          ]
        : [h('p', { class: 'soc-none' }, NO_EDITION)];
      body.replaceChildren(...parts.filter(Boolean));
      if (n === null) body.append(await forYouRail(e, mine, navigate));
      else body.append(h('p', {}, h('a', { href: '/society', 'data-link': true }, 'This week’s edition')));
      const past = pastList(answer.past || []);
      if (past) body.append(past);
      body.classList.remove('soc-wait');
    } catch (err) {
      body.classList.remove('soc-wait');
      body.replaceChildren(
        h('p', { class: 'error', role: 'alert' }, err?.status === 404 ? err.message : plainError(err, 'load')),
      );
    }
  })();
}

/** Home's "This week in the Stoa Society" card (phone has no Society tab). */
export function societyCard() {
  const text = h('p', { class: 'muted' }, NO_EDITION);
  let link;
  const card = h(
    'section',
    { class: 'card soc-card', 'aria-labelledby': 'soc-card-h' },
    h('h2', { id: 'soc-card-h' }, 'This week in the Stoa Society'),
    text,
    h('p', {}, (link = h('a', { href: '/society', 'data-link': true }, 'Open the Stoa Society ›'))),
  );
  api('GET', '/api/society')
    .then(({ edition: e }) => {
      if (!e) return;
      link.textContent = 'Open this week’s edition ›';
      text.textContent = `${editionLabel(e)}: ${cardTitles(e.picks)}.`;
    })
    .catch(() => {});
  return card;
}
