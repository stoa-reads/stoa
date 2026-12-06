// Notes for the table: short ideas, and answers to the gathering's questions, pinned around a
// gathering or a book. They're how someone who can't come still has a voice at the table: the host
// sees whose notes came from members who are away, and marks each one when it's brought up.

import { door } from './door-hold.js';
import { h, api, form, field, avatar, countTag } from './ui.js';
import { ago, reactionBar } from './talk.js';

const NOTE_MAX = 600;

/** The question chips above the note box: one per question, then "Something else". */
function promptPicker(prompts, chosen) {
  if (!prompts.length) return { el: null, value: () => null };
  let value = chosen ?? null;
  const choices = [...prompts.map((q) => [q, q]), [null, 'Something else']];
  const buttons = choices.map(([v, label]) =>
    h(
      'button',
      {
        type: 'button',
        class: 'prompt-chip',
        'aria-pressed': String(v === value),
        onclick: () => {
          value = v;
          buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(choices[i][0] === value)));
        },
      },
      label,
    ),
  );
  return {
    el: h(
      'div',
      { class: 'prompt-pick' },
      h('p', { class: 'prompt-pick-label', id: 'prompt-pick' }, 'Answer a question, or share your own idea'),
      h('div', { role: 'group', 'aria-labelledby': 'prompt-pick' }, buttons),
    ),
    value: () => value,
  };
}

function noteTile(n, ctx) {
  const { me, canRaise, reload, upcoming, readOnly = false, afterwards = false } = ctx;
  // Shared after the gathering (P1 #4): no "Couldn’t make it". It told the host what to raise; afterwards it only
  // singles out who was absent (Juno).
  const away = (p) => p.away && !afterwards;
  const mine = n.member?.id === me.member.id;
  const organizer = me.member.role === 'organizer';
  const el = h('li', { class: `note${n.raised ? ' is-raised' : ''}${away(n) ? ' is-away' : ''}` });

  const draw = (p) => {
    const replies = p.replies?.length
      ? h(
          'ul',
          { class: 'note-replies' },
          p.replies.map((r) =>
            h(
              'li',
              {},
              h('strong', {}, r.member?.name ?? 'A former member'),
              ' ',
              r.body,
              (readOnly ? organizer || r.member?.id === me.member.id : mine || organizer || r.member?.id === me.member.id)
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'link-button small',
                      'aria-label': 'Remove this reply',
                      onclick: async () => {
                        if (!confirm('Remove this reply?')) return;
                        await api('DELETE', `/api/posts/${r.id}`);
                        reload();
                      },
                    },
                    'Remove',
                  )
                : null,
            ),
          ),
        )
      : null;

    const replyButton = h(
      'button',
      {
        type: 'button',
        class: 'link-button small',
        onclick: () => {
          if (el.querySelector('.reply-form')) return el.querySelector('.reply-form textarea').focus();
          const f = form(
            { class: 'reply-form' },
            [
              field(
                `Reply to ${p.member?.name ?? 'this note'}`,
                h('textarea', { name: 'body', rows: 2, maxlength: 4000, required: true }),
              ),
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
    );

    const raise = canRaise
      ? h(
          'button',
          {
            type: 'button',
            class: `raise${p.raised ? ' on' : ''}`,
            'aria-pressed': String(Boolean(p.raised)),
            onclick: async () => {
              const { post } = await api('PATCH', `/api/posts/${p.id}`, { raised: !p.raised });
              draw({ ...p, raised: post.raised });
            },
          },
          p.raised ? 'Raised at the gathering' : 'Mark as raised',
        )
      : p.raised
        ? h(
            'span',
            { class: 'raised-seal' },
            p.raised.by ? `Raised at the gathering by ${p.raised.by}` : 'Raised at the gathering',
          )
        : null;

    const removeButton =
      mine || organizer
        ? h(
            'button',
            {
              type: 'button',
              class: 'link-button small',
              onclick: async () => {
                if (!confirm('Remove this note?')) return;
                await api('DELETE', `/api/posts/${p.id}`);
                reload();
              },
            },
            'Remove',
          )
        : null;
    el.className = `note${p.raised ? ' is-raised' : ''}${away(p) ? ' is-away' : ''}`;
    el.replaceChildren(
      ...[
        p.prompt ? h('p', { class: 'note-prompt' }, p.prompt) : null,
        h('p', { class: 'note-body' }, p.body),
        h(
          'p',
          { class: 'note-by' },
          p.member ? avatar(p.member, 24) : null,
          h('span', { class: 'note-name' }, p.member?.name ?? 'A former member'),
          away(p) ? h('span', { class: 'badge away' }, upcoming ? 'Can’t make it' : 'Couldn’t make it') : null,
          h('time', { class: 'muted small', datetime: new Date(p.createdAt).toISOString() }, ago(p.createdAt)),
        ),
        p.gathering ? h('p', { class: 'muted small note-from' }, `Left for ${p.gathering.title}`) : null,
        replies,
        // Notes from before the gathering are kept as they were once it has met (P1 #4): no raise, reactions or reply.
        // Their author (and an organiser) can still remove them: members can always delete their own notes (Forge).
        readOnly
          ? removeButton
            ? h('div', { class: 'note-tools' }, removeButton)
            : null
          : h(
              'div',
              { class: 'note-tools' },
              raise,
              reactionBar(p, ({ post }) => draw({ ...p, reactions: post.reactions })),
              replyButton,
              removeButton,
            ),
      ].filter(Boolean),
    );
  };
  draw(n);
  return el;
}

/**
 * After a gathering has met (FINISH-PLAN P1 #4): the wall asks one thing, "What stuck with you?", with what people
 * shared since, and keeps the notes pinned before it read-only under "Notes before we met".
 */
function afterWall(box, me, on, data, endedAt, reload, { write = true, onShared } = {}) {
  const body = h('textarea', {
    name: 'body',
    id: 'stuck-body',
    rows: 4,
    maxlength: NOTE_MAX,
    required: true,
    placeholder: 'What stuck with you?',
    'aria-labelledby': 'wall-h',
  });
  const count = h('span', { class: 'muted small note-count', 'aria-live': 'polite' }, `0 of ${NOTE_MAX}`);
  body.addEventListener('input', () => (count.textContent = `${body.value.length} of ${NOTE_MAX}`));
  const composer = form(
    { class: 'note-composer stuck-composer' },
    [body, h('div', { class: 'composer-row' }, count, h('button', { type: 'submit' }, 'Share'))],
    async (d) => {
      await api('POST', '/api/posts', { on, kind: 'note', body: d.body });
      await (onShared ? onShared() : reload());
    },
  );
  const since = data.notes.filter((n) => n.createdAt >= endedAt);
  const before = data.notes.filter((n) => n.createdAt < endedAt);
  // Own-pick rounds: no second writing box (Juno, lifecycle #14); notes already written still show.
  // VA4 (Vera A): an empty wall isn't drawn at all, so no named section is left without its heading (axe
  // aria-prohibited-attr). When there is something, the section is named by the heading it actually has.
  if (!write && !since.length && !before.length) {
    box.hidden = true;
    box.removeAttribute('aria-labelledby');
    return box.replaceChildren();
  }
  box.hidden = false;
  box.setAttribute('aria-labelledby', write || since.length ? 'wall-h' : 'wall-before-h');
  const ctx = { me, canRaise: false, reload, upcoming: false };
  box.replaceChildren(
    ...[
      write || since.length
        ? h('h2', { id: 'wall-h' }, 'What stuck with you', since.length ? countTag(since.length) : null)
        : null,
      write ? composer : null,
      since.length
        ? h(
            'ul',
            { class: 'notes' },
            since.map((n) => noteTile(n, { ...ctx, afterwards: true })),
          )
        : null,
      before.length
        ? h(
            'section',
            { class: 'notes-before', 'aria-labelledby': 'wall-before-h' },
            h('h3', { id: 'wall-before-h' }, 'Notes before we met', countTag(before.length)),
            h(
              'ul',
              { class: 'notes' },
              before.map((n) => noteTile(n, { ...ctx, readOnly: true })),
            ),
          )
        : null,
    ].filter(Boolean),
  );
}

/**
 * The wall for a gathering or a book.
 * @param {string} on "gathering:<id>" or "book:<id>"
 * @param {{ away?: boolean, upcoming?: boolean, host?: string, intro?: string, endedAt?: number | null }} opts
 *   `away`: the member said they can't come, so the wall asks them first. `upcoming`: the gathering
 *   hasn't happened yet. `endedAt`: the gathering has met, at this time (afterWall).
 */
export async function wallNotesSection(
  me,
  on,
  { away = false, upcoming = false, host, intro, endedAt = null, write = true, onShared, pinBelow = false } = {},
) {
  const box = h('section', { class: 'painted-wall', id: 'wall', 'aria-labelledby': 'wall-h' });

  const reload = async () => {
    const data = await api('GET', `/api/notes?on=${encodeURIComponent(on)}`);
    if (endedAt != null) return afterWall(box, me, on, data, endedAt, reload, { write, onShared });
    const picker = promptPicker(data.prompts);
    const body = h('textarea', {
      name: 'body',
      rows: 4,
      maxlength: NOTE_MAX,
      required: true,
      placeholder: data.prompts.length ? 'What would you say if you were there?' : 'A question or a thought for the group',
    });
    const count = h('span', { class: 'muted small note-count', 'aria-live': 'polite' }, `0 of ${NOTE_MAX}`);
    body.addEventListener('input', () => (count.textContent = `${body.value.length} of ${NOTE_MAX}`));
    const composer = form(
      { class: 'note-composer' },
      [
        picker.el,
        field('Your note', body),
        h('div', { class: 'composer-row' }, count, h('button', { type: 'submit' }, 'Pin your note')),
      ],
      async (d) => {
        await api('POST', '/api/posts', { on, kind: 'note', body: d.body, prompt: picker.value() || undefined });
        await reload();
      },
    );
    const mineCount = data.notes.filter((n) => n.member?.id === me.member.id).length;
    const awayNotes = data.notes.filter((n) => n.away);
    const unraised = awayNotes.filter((n) => !n.raised).length;

    const invite =
      away && upcoming
        ? h(
            'div',
            { class: 'wall-invite' },
            h('p', { class: 'wall-invite-title' }, mineCount ? 'Your note is pinned' : 'Can’t make it? You can still be heard.'),
            h(
              'p',
              {},
              mineCount
                ? `${host ? `${host} will` : 'The host will'} ${door('see it marked as from someone who’s away, and bring it up. You’ll see here when they do.')}`
                : `${pinBelow ? 'Post below and tick “Pin it for the group”.' : 'Answer a question or share an idea below.'} ${host ? `${host} will` : 'The host will'} ${door('bring it up at the gathering, and you’ll see when they do.')}`,
            ),
          )
        : null;

    const hostNote =
      data.canRaise && awayNotes.length
        ? h(
            'p',
            { class: 'wall-host-note' },
            unraised
              ? `${unraised} ${unraised === 1 ? 'note is' : 'notes are'} ${door('from members who can’t be there. Mark each one when you bring it up, so they know.')}`
              : 'Every note from members who couldn’t come has been raised. Thank you.',
          )
        : null;

    // C7 (Juno's audit): with the one talk box doing the writing (pinBelow), the wall only shows what was pinned, and
    // isn't there at all until something is, unless it has to tell a member who's away how to be heard.
    if (pinBelow && !data.notes.length && !invite) {
      box.hidden = true;
      box.replaceChildren();
      return;
    }
    box.hidden = false;
    box.replaceChildren(
      ...[
        h(
          'h2',
          { id: 'wall-h' },
          pinBelow ? 'Pinned for the group' : 'Notes for the gathering',
          data.notes.length ? countTag(data.notes.length) : null,
        ),
        h(
          'p',
          { class: 'muted' },
          pinBelow
            ? 'Questions and thoughts pinned for the group. The host brings them up, and marks the ones from members who are away.'
            : intro || 'Ideas and answers pinned up for the group, from everyone, whether or not they can come.',
        ),
        invite,
        hostNote,
        data.notes.length
          ? h(
              'ul',
              { class: 'notes' },
              data.notes.map((n) => noteTile(n, { me, canRaise: data.canRaise, reload, upcoming })),
            )
          : null,
        pinBelow ? null : composer,
      ].filter(Boolean),
    );
  };
  await reload();
  return box;
}
