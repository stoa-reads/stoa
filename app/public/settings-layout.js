/**
 * Settings, laid out (Juno, UX audit Dec 9, P1 #4): one page of sections in a fixed order, each an h2 under a rule,
 * with a list of them beside the page on a wide screen and a row of jump links at its top on a phone. Your profile
 * (photo, name, bio) leads it, as the first thing a member looks for in Settings, and Your taste is a section like the
 * rest instead of a bare link over the page. Loaded with the page (not in the first load: test/first-load.test.js).
 */
import { h, api, avatar, form, field } from './ui.js';
import { doorHeld } from './door-hold.js';

/** Your profile: how others see you, with the way to change it. */
export function profileSection(me) {
  const m = me.member;
  return h(
    'section',
    { class: 'settings-section sl-profile', 'aria-labelledby': 'profile' },
    h('h2', { id: 'profile' }, 'Your profile'),
    h(
      'div',
      { class: 'sl-who' },
      avatar(m, 56),
      h(
        'div',
        { class: 'sl-who-text' },
        h('p', { class: 'sl-name' }, m.name),
        h('p', { class: 'hint' }, m.bio || 'No bio yet. A line or two about what you like to read.'),
      ),
    ),
    h('a', { href: doorHeld() ? '/me' : '/me/edit', 'data-link': true, class: 'button secondary' }, 'Edit profile'),
  );
}

/** Your taste: a section with one way on, where the bare link over the page was. */
export function tasteSection() {
  return h(
    'section',
    { class: 'settings-section', 'aria-labelledby': 'taste' },
    h('h2', { id: 'taste' }, 'Your taste'),
    h('p', { class: 'hint' }, 'Rate what you’ve read, the subjects you like, the ranking’s dials, and a reset.'),
    h('a', { href: '/taste', 'data-link': true, class: 'button secondary' }, 'Open Your taste'),
  );
}

/** A heading's id: its own, or one made from its words. */
const idFor = (h2, taken) => {
  if (h2.id) return h2.id;
  let id = `s-${h2.textContent
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')}`;
  while (taken.has(id)) id += '-2';
  h2.id = id;
  return id;
};

/** Short names for the list, where a heading is long. */
const SHORT = { 'Where you’re signed in': 'Devices', 'Your reading page': 'Reading page' };

/**
 * The page's sections, listed: a nav built from the h2s the body ended up with (some parts come and go with clubs,
 * keys and sign-in providers), so the list never names a section that isn't there. A jump scrolls without touching
 * the address's history (a fragment move would fire popstate and the router would draw the page again).
 */
export function sectionList(body) {
  const taken = new Set();
  const heads = [...body.querySelectorAll('h2')].filter((x) => x.textContent.trim());
  const nav = h('nav', { class: 'sl-toc', 'aria-label': 'Settings sections' });
  const list = h('ul', {});
  for (const x of heads) {
    const id = idFor(x, taken);
    taken.add(id);
    const name = SHORT[x.textContent.trim()] || x.textContent.trim();
    list.append(
      h(
        'li',
        {},
        h(
          'a',
          {
            href: `#${id}`,
            onclick: (e) => {
              e.preventDefault();
              x.scrollIntoView({
                block: 'start',
                behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
              });
              history.replaceState(history.state, '', `#${id}`);
            },
          },
          name,
        ),
      ),
    );
  }
  nav.append(list);
  return nav;
}

/** Password: set, change or stop using one. Here, off the first load (it was app.js's). */
export function passwordCard(m, { route, loadDevices, newPasswordField }) {
  const has = m.hasPassword;
  const current = has
    ? field(
        'Current password',
        h('input', { name: 'currentPassword', type: 'password', autocomplete: 'current-password', maxlength: 200 }),
        'Forgot it? Sign out, sign in another way, and you can set a new one here without it for 15 minutes.',
      )
    : null;
  return form(
    { class: 'card password-card', 'aria-labelledby': 'password-title' },
    [
      h('h2', { id: 'password-title' }, 'Password'),
      h(
        'p',
        { class: 'hint' },
        has
          ? 'You can sign in with your email and password.'
          : m.email
            ? 'Optional. Sign in with your email and a password instead of an emailed link.'
            : 'Add your email above first: you sign in with your email and password.',
      ),
      h('input', { type: 'email', name: 'username', autocomplete: 'username', value: m.email || '', hidden: true }),
      current,
      m.email || has ? newPasswordField(has ? 'New password' : 'Password', 'At least 8 characters.') : null,
      h(
        'div',
        { class: 'actions' },
        m.email || has ? h('button', { type: 'submit', class: 'secondary' }, has ? 'Change password' : 'Set password') : null,
        has
          ? h(
              'button',
              {
                type: 'button',
                class: 'link-button',
                onclick: async (e) => {
                  const el = e.target.closest('form');
                  const status = el.querySelector('.form-status');
                  try {
                    await api('DELETE', '/api/me/password', { currentPassword: el.currentPassword?.value || undefined });
                    route();
                  } catch (err) {
                    status.textContent = err.message;
                    status.classList.add('error');
                  }
                },
              },
              'Stop using a password',
            )
          : null,
      ),
    ],
    async ({ password, currentPassword }, status) => {
      if (!password) throw new Error('Type the new password');
      await api('POST', '/api/me/password', { password, currentPassword: currentPassword || undefined });
      status.textContent = has ? 'Password changed. Your other devices are signed out.' : 'Password set.';
      if (!has) setTimeout(route, 1200);
      else loadDevices();
    },
  );
}
