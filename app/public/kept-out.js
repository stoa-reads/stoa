// Kept out (S-S01), moved off the first load (audit C4): loaded by the Members page only when organizers have kept
// someone out.
import { h, api, countTag } from './ui.js';

/** Who the organizers kept out (S-S01), so a block made by mistake can be seen and undone. */
export function keptOut(blocks) {
  if (!blocks.length) return null;
  const since = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const section = h(
    'section',
    { class: 'roster-group kept-out' },
    h('h2', {}, 'Kept out', countTag(blocks.length)),
    h('p', { class: 'hint' }, 'They can’t rejoin with that email. Letting someone back in lets them use your invite link again.'),
    h(
      'ul',
      { class: 'member-list roster kept-out-list' },
      blocks.map((b) => {
        const status = h('span', { class: 'muted', role: 'status' });
        const row = h(
          'li',
          {},
          h(
            'span',
            { class: 'kept-out-who' },
            h('strong', {}, b.name || 'Someone you kept out'),
            h(
              'span',
              { class: 'muted' },
              b.name ? `Since ${since(b.since)}` : `Since ${since(b.since)}, before names were saved`,
            ),
            status,
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'secondary small',
              onclick: async (e) => {
                e.currentTarget.disabled = true;
                try {
                  await api('DELETE', `/api/blocks/${b.id}`);
                  // Say what happened where it happened, then the row is done.
                  const done = h(
                    'p',
                    { class: 'muted', role: 'status', tabindex: '-1' },
                    `${b.name || 'They'} can join again with your invite link.`,
                  );
                  row.replaceChildren(done);
                  // The button is gone: keep the keyboard here, on what just happened.
                  done.focus();
                  row.classList.add('let-in');
                  const left = section.querySelectorAll('li:not(.let-in)').length;
                  section.querySelector('.count').replaceWith(countTag(left));
                } catch (err) {
                  e.currentTarget.disabled = false;
                  status.textContent = err.message;
                }
              },
            },
            'Let back in',
          ),
        );
        return row;
      }),
    ),
  );
  return section;
}
