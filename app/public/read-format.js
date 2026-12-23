// "How your club reads" in Club settings (owner 13:21Z Dec 9 2026): one book together, or each member their own.
// Its own file, imported when Club settings opens, so the first load doesn't carry it.
import { h, api, form } from './ui.js';

/**
 * Organizers: how the club reads (owner 13:21Z Dec 9 2026). "Each reads their own" makes Your own pick the first choice
 * on the pick sheet and Home; a club can still pick one book together for any round, and the other way round.
 */
export function readFormatSection(club) {
  const option = (value, title, detail) =>
    h(
      'label',
      { class: 'check pick-mode' },
      h('input', { type: 'radio', name: 'readFormat', value, checked: club.readFormat === value }),
      h('span', {}, h('strong', {}, title), h('span', { class: 'hint' }, detail)),
    );
  return h(
    'section',
    { class: 'settings-section read-format', id: 'read-format' },
    h('h2', {}, 'How your club reads'),
    // The section's lede, above the choices, so it isn't read as part of the second one (Juno, #11).
    h('p', { class: 'muted section-purpose' }, 'Your club’s usual way. Any round can still go the other way.'),
    form(
      {},
      [
        h(
          'fieldset',
          { class: 'pick-modes' },
          h('legend', { class: 'sr-only' }, 'How your club reads'),
          option('one', 'One book together', 'Everyone reads the same book, then rates and ranks it.'),
          option(
            'own',
            'Each reads their own',
            'Everyone picks a book, then the club meets to talk about them. Each member rates theirs.',
          ),
        ),
      ],
      async (data, status) => {
        const { club: saved } = await api('PATCH', '/api/club', { readFormat: data.readFormat === 'own' ? 'own' : null });
        club.readFormat = saved.readFormat;
        status.textContent = 'Saved';
      },
      true,
    ),
  );
}
