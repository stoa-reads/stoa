// Your page (/me): you, your clubs and your reading, in one place, for every account, club or no club
// (app UX sprint, PR 3). It is yours alone: nothing here is shown to anyone else, and it reads only
// your own memberships (/api/me/clubs) and your own books (/api/me/books). Editing the profile is a
// quiet link to /me/edit.

import { myShelf, shelfPath } from './shelf-name.js';
import { h, api, avatar } from './ui.js';
import { entryRow } from './reading.js';
import { clubsCard } from './lobby.js';
import { yourClubs } from './clubs.js';
import { sinceLine, shelfCounts } from './me-lines.js';

export async function mePage(me, { render, config = {} }) {
  const m = me.member;
  const [{ books }, clubs] = await Promise.all([
    api('GET', '/api/me/books').catch(() => ({ books: [] })),
    me.club ? yourClubs(m).catch(() => []) : [],
  ]);
  const joined = Math.min(...[m.joinedAt, ...clubs.map((c) => c.joinedAt)].filter(Boolean).map((t) => new Date(t).getTime()));
  const reading = books.filter((b) => b.shelf === 'reading');
  const favourites = books.filter((b) => b.shelf === 'read' && b.favourite);
  const bare = !m.bio && !m.photo;
  render(
    h(
      'section',
      { class: 'me-head' },
      avatar(m, 72),
      h(
        'div',
        { class: 'me-head-text' },
        h('h1', {}, m.name),
        h(
          'p',
          { class: 'muted' },
          sinceLine(Number.isFinite(joined) ? joined : null, books.filter((b) => b.shelf === 'read').length),
        ),
        m.bio ? h('p', { class: 'me-bio' }, m.bio) : null,
        // One way to the form: the prompt below while the profile is bare, this link once it isn't (Juno, #189).
        bare ? null : h('p', { class: 'me-edit' }, h('a', { href: '/me/edit', 'data-link': true }, 'Edit your profile')),
      ),
    ),
    // The profile step after joining is this one quiet line now, not a form in the way (Juno, PR 3).
    bare
      ? h(
          'p',
          { class: 'me-prompt' },
          me.club
            ? 'Add a photo and a line about what you read, so your club knows who you are. '
            : 'Add a photo and a line about what you read. ',
          h('a', { href: '/me/edit', 'data-link': true }, 'Add them'),
        )
      : null,
    me.club
      ? clubsCard(me, { config, withRole: true })
      : h(
          'section',
          { class: 'card home-clubs', 'aria-labelledby': 'home-clubs-h' },
          h('h2', { id: 'home-clubs-h' }, 'Your clubs'),
          h(
            'p',
            { class: 'muted' },
            'You’re not in a club yet. ',
            h(
              'a',
              { href: config.site && !config.home ? '/club' : '/', 'data-link': true },
              'Find one, join with an invite link, or start one',
            ),
            '.',
          ),
        ),
    h(
      'section',
      { class: 'me-reading', 'aria-labelledby': 'me-reading-h' },
      h('h2', { id: 'me-reading-h' }, 'Reading now'),
      reading.length
        ? h(
            'ul',
            { class: 'book-list' },
            reading.slice(0, 3).map((b) => entryRow(b)),
          )
        : h(
            'p',
            { class: 'muted' },
            'Nothing yet. ',
            h('a', { href: shelfPath(), 'data-link': true }, 'Add what you’re reading'),
            '.',
          ),
    ),
    favourites.length
      ? h(
          'section',
          { class: 'me-reading', 'aria-labelledby': 'me-fav-h' },
          h('h2', { id: 'me-fav-h' }, 'Favorites'),
          h(
            'ul',
            { class: 'book-list' },
            favourites.slice(0, 3).map((b) => entryRow(b)),
          ),
        )
      : null,
    h(
      'section',
      { class: 'me-books', 'aria-labelledby': 'me-books-h' },
      h('h2', { id: 'me-books-h' }, h('a', { href: shelfPath(), 'data-link': true }, myShelf())),
      h(
        'ul',
        { class: 'me-shelf-counts' },
        shelfCounts(books).map(([label, count]) =>
          h('li', {}, h('a', { href: shelfPath(), 'data-link': true }, h('strong', {}, String(count)), h('span', {}, label))),
        ),
      ),
    ),
  );
}
