// Pitches at the table: in a club where an organizer picks the next book, members pitch books out
// loud at a gathering. An organizer logs who pitched what, then picks one (shelf.js, pickSheet).

import { verbD } from './door-hold.js';
import { h, api, form, field, countTag } from './ui.js';
import { cover, byline, bookFinder, pitcherSelect, pickSheet, organizerPicks } from './shelf.js';

const STATE = { up_next: 'Picked', read: 'Read' };

/**
 * The books pitched at a gathering. Organizers log pitches and pick one; everyone sees the list.
 * Shown in a club where an organizer picks, or wherever pitches were logged.
 */
export async function pitchesSection(me, g, { navigate, reload }) {
  if (g.status === 'cancelled') return null;
  const organizer = me.member.role === 'organizer';
  const { books } = await api('GET', '/api/books');
  const pitched = books.filter((b) => b.pitchedAt === g.id).reverse();
  if (!pitched.length && !(organizerPicks(me) && organizer)) return null;

  const adder = h('div', { class: 'pitch-adder' });
  const openAdder = async () => {
    if (adder.firstChild) return adder.querySelector('input')?.focus();
    const { members } = await api('GET', '/api/club');
    const details = h('div');
    const { search, results, manual } = bookFinder((book) => {
      results.replaceChildren();
      search.value = '';
      details.replaceChildren(
        form(
          { class: 'card' },
          [
            h(
              'div',
              { class: 'picked' },
              cover(book, 'S'),
              h('div', {}, h('strong', {}, book.title), byline(book) ? h('p', { class: 'muted' }, byline(book)) : null),
            ),
            field(verbD('Suggested by', 'Pitched by'), pitcherSelect(members, me.member.id)),
            field(
              verbD('Why this book', 'The pitch'),
              h('textarea', { name: 'pitch', maxlength: 280, rows: 2, placeholder: 'Their case for it, in a line' }),
              'Optional.',
            ),
            h(
              'div',
              { class: 'actions' },
              h('button', { type: 'submit' }, verbD('Add it', 'Add the pitch')),
              h('button', { type: 'button', class: 'link-button', onclick: () => details.replaceChildren() }, 'Never mind'),
            ),
          ],
          async ({ pitchedBy, pitch }) => {
            await api('POST', '/api/books', { ...book, pitch, pitchedBy, gatheringId: g.id });
            reload();
          },
        ),
      );
      details.querySelector('select')?.focus();
    });
    adder.append(field('Find the book', search, 'Search by title or author, or add it by hand.'), results, details, manual);
    search.focus();
  };

  return h(
    'section',
    { class: 'pitches', id: 'pitches', 'aria-labelledby': 'pitches-title' },
    h('h2', { id: 'pitches-title' }, verbD('Books suggested', 'Books pitched'), countTag(pitched.length)),
    h(
      'p',
      { class: 'muted' },
      organizer
        ? verbD(
            'Log the books people suggest at the gathering, then pick the next read.',
            'Log the books people pitch at the gathering, then pick the next read.',
          )
        : verbD(
            'The books people suggested at the gathering. An organizer picks the next read.',
            'The books people pitched at the gathering. An organizer picks the next read.',
          ),
    ),
    pitched.length
      ? h(
          'ul',
          { class: 'book-list' },
          pitched.map((b) =>
            h(
              'li',
              { class: 'book' },
              cover(b, 'S'),
              h(
                'div',
                { class: 'book-body' },
                h(
                  'h3',
                  {},
                  h('a', { href: `/books/${b.id}`, 'data-link': true }, b.title),
                  STATE[b.status] ? h('span', { class: `badge ${b.status === 'up_next' ? 'new' : ''}` }, STATE[b.status]) : null,
                ),
                byline(b) ? h('p', { class: 'muted' }, byline(b)) : null,
                b.pitch
                  ? h('blockquote', {}, `“${b.pitch}”`, b.nominatedBy ? h('cite', {}, ` ${b.nominatedBy.name}`) : null)
                  : b.nominatedBy
                    ? h('p', { class: 'muted small' }, `${verbD('Suggested', 'Pitched')} by ${b.nominatedBy.name}`)
                    : null,
                organizer && b.status === 'nominated'
                  ? h(
                      'div',
                      { class: 'actions' },
                      h(
                        'button',
                        { type: 'button', class: 'secondary small', onclick: () => pickSheet(b, { navigate, except: g.id }) },
                        'Pick it',
                      ),
                    )
                  : null,
              ),
            ),
          ),
        )
      : h('p', { class: 'muted empty' }, verbD('No suggestions logged yet.', 'No pitches logged yet.')),
    organizer ? adder : null,
    organizer
      ? h(
          'div',
          { class: 'actions' },
          h('button', { type: 'button', class: 'secondary', onclick: openAdder }, verbD('Log a suggestion', 'Log a pitch')),
        )
      : null,
  );
}
