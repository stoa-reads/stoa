/**
 * Settings › Your reading page (SPEC-LIBRARY §10.4), on its own so Settings draws without loading My Shelf's
 * modules (sprint-6 speed-app: Settings waited 1.9 s on a throttled phone for reading.js and its imports).
 */
import { h, api, form, field, copy } from './ui.js';
import { devKeysRead, devKeysSection } from './dev-keys.js';
import { invitesRead, invitesSection } from './stoa-invites.js';

/**
 * Settings › Your reading page: who can see your books, its address, and a link to it (SPEC-LIBRARY §10.4). With it,
 * Settings › Developer keys, read at the same time: null unless the server has the developer API on (404 otherwise).
 * Both live here so app.js, at its first-load budget, doesn't grow.
 */
export const readingPageReader = () =>
  Promise.all([
    api('GET', '/api/me/reader')
      .then((r) => r.reader)
      .catch(() => null),
    devKeysRead(),
    invitesRead(),
  ]).then(([reader, keys, invites]) => reader && { ...reader, devKeys: keys, invites });

/**
 * The section, from the reader readingPageReader() gave before the page was drawn, so nothing below it moves when it
 * comes (UX-02: Account dropped 405 px on desktop). None when that call failed, as before.
 */
export function readingPageSection(me, reader) {
  if (!reader) return null;
  const box = h('div', { id: 'your-page' });
  const show = (r) => box.replaceChildren(pageCard(me, r, show));
  show(reader);
  const keys = devKeysSection(me, reader.devKeys);
  // Invite friends comes first (Settings#invites, from the welcome email): Stoa is invite-only (src/invites.js).
  const invites = invitesSection(reader.invites);
  return invites || keys ? h('div', { class: 'settings-cards' }, invites, box, keys) : box;
}

/** Your reading page: who can see it, its address, and a link to look at it. */
function pageCard(me, reader, onChange) {
  const status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const set = async (change) => {
    status.textContent = '';
    status.classList.remove('error');
    try {
      const res = await api('PATCH', '/api/me/reader', change);
      onChange(res.reader);
    } catch (e) {
      status.textContent = e.message;
      status.classList.add('error');
    }
  };
  const seg = (on, text) =>
    h(
      'button',
      { type: 'button', 'aria-pressed': String(Boolean(reader.public) === on), onclick: () => set({ public: on }) },
      text,
    );
  const address = `${location.host}/@`;
  return h(
    'section',
    { class: 'card page-card', 'aria-labelledby': 'page-h' },
    h('h2', { id: 'page-h' }, 'Your reading page'),
    h(
      'p',
      {},
      reader.public
        ? 'Anyone with the link can see your shelf: your name, photo and bio, and what you’re reading, have read and want to read. Never your ratings, your email or your clubs.'
        : 'Only you and people in your clubs can see your shelf. Never your ratings or your email.',
    ),
    h(
      'div',
      { class: 'segmented', role: 'group', 'aria-label': 'Who can see your shelf' },
      seg(true, 'Public'),
      seg(false, 'Only my clubs'),
    ),
    // What you wrote about each book stays yours until you turn this on (SPEC-PUBLIC-SHELF §3).
    h(
      'label',
      { class: 'check page-notes' },
      h('input', {
        type: 'checkbox',
        checked: Boolean(reader.shareNotes),
        'aria-describedby': 'notes-hint',
        onchange: (e) => set({ shareNotes: e.target.checked }),
      }),
      ' Show what I wrote about each book',
    ),
    h(
      'p',
      { class: 'hint', id: 'notes-hint' },
      reader.shareNotes
        ? 'People who can see your shelf read what you wrote.'
        : 'Turn on to let people who can see your shelf read what you wrote. Off: only you see it.',
    ),
    form(
      { class: 'handle-form' },
      [
        field(
          'Page address',
          h(
            'span',
            { class: 'prefixed' },
            h('span', { class: 'prefix', 'aria-hidden': 'true' }, address),
            h('input', {
              name: 'handle',
              value: reader.handle || '',
              maxlength: 30,
              autocapitalize: 'off',
              autocomplete: 'off',
              spellcheck: 'false',
              'aria-describedby': 'handle-hint',
            }),
          ),
        ),
        h('p', { class: 'hint', id: 'handle-hint' }, 'Letters, numbers and dashes.'),
        h('button', { type: 'submit', class: 'secondary' }, 'Save address'),
      ],
      async ({ handle }, s) => {
        const res = await api('PATCH', '/api/me/reader', { handle });
        onChange(res.reader);
        s.textContent = 'Saved';
      },
    ),
    h(
      'div',
      { class: 'actions' },
      reader.handle && reader.saved !== false
        ? h('a', { href: `/@${reader.handle}`, class: 'tap', 'data-link': true }, 'View your page')
        : null,
      reader.public && reader.url
        ? h(
            'button',
            {
              type: 'button',
              class: 'link-button tap',
              onclick: async (e) => {
                const done = await copy(reader.url);
                e.target.textContent = done ? 'Copied' : reader.url;
              },
            },
            'Copy the link',
          )
        : null,
    ),
    status,
  );
}
