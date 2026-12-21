// Text messages: Settings' "Text messages" card and an organizer's "Phone for texts" sheet, off the first load.
// Loaded only when this Stoa can text (config.sms). The server side is src/sms.js: a number gets one
// "Reply YES" text, and nothing else until it answers.
import { h, api, form, field } from './ui.js';
import { openSheet } from './mobile.js';

const STATUS = {
  pending: (who) => `Waiting for ${who} to reply YES. No text? Save the number again in 10 minutes.`,
  on: () => 'Texts are on.',
  stopped: () => 'This number replied STOP, so Stoa won’t text it. Texting START to Stoa’s number turns texts back on.',
};

/** "(415) 555-0142" for a US number, as Settings shows it; anything else is left as typed. */
const tidy = (value) => {
  const d = String(value || '').replace(/\D/g, '');
  const n = d.length === 11 && d[0] === '1' ? d.slice(1) : d;
  return n.length === 10 ? `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}` : value || '';
};

const phoneInput = (value) =>
  h('input', {
    name: 'phone',
    type: 'tel',
    autocomplete: 'tel',
    inputmode: 'tel',
    placeholder: '(555) 123-4567',
    value: tidy(value),
    required: true,
    onblur: (e) => (e.target.value = tidy(e.target.value)),
  });

/** Settings: your own number for this club's texts. */
export function smsCard({ clubName }) {
  const state = h('p', { class: 'hint', role: 'status' });
  const remove = h('button', { type: 'button', class: 'link-button', hidden: true }, 'Stop texts');
  const input = phoneInput('');
  const show = (r) => {
    input.value = r.phone || '';
    state.textContent = r.status ? STATUS[r.status]('you') : '';
    remove.hidden = !r.phone;
  };
  remove.onclick = async () => {
    remove.disabled = true;
    try {
      show(await api('DELETE', '/api/me/phone'));
      state.textContent = 'Removed. No more texts.';
    } catch (e) {
      state.textContent = e.message;
    }
    remove.disabled = false;
  };
  const card = form(
    { class: 'card', id: 'text-messages' },
    [
      h('h2', {}, 'Text messages'),
      field(
        'Mobile number',
        input,
        `${clubName} texts club news. The switches above choose which. Organizers can see your number. US numbers only.`,
      ),
      state,
      h('div', { class: 'row-actions' }, h('button', { type: 'submit', class: 'secondary' }, 'Save number'), remove),
    ],
    async ({ phone }, status) => {
      const r = await api('PUT', '/api/me/phone', { phone });
      show(r);
      if (r.status === 'pending') state.textContent = 'Saved. Reply YES to the text we just sent.';
      status.textContent = r.status === 'pending' ? '' : 'Saved';
    },
  );
  api('GET', '/api/me/phone')
    .then(show)
    .catch(() => {});
  return card;
}

/** An organizer adds or changes a member's number. They get one text and must reply YES. */
export async function phoneSheet(member) {
  const now = await api('GET', `/api/members/${member.id}/phone`).catch(() => ({}));
  const state = h('p', { class: 'hint', role: 'status' }, now.status ? STATUS[now.status](member.name) : '');
  const sheet = openSheet(
    `Texts for ${member.name}`,
    form(
      { class: 'add-member', 'data-no-draft': true },
      [
        field(
          'Mobile number',
          phoneInput(now.phone),
          `${member.name} gets one text asking them to reply YES. Nothing else is sent until they do, and STOP ends it. US numbers only.`,
        ),
        state,
        h(
          'div',
          { class: 'row-actions' },
          h('button', { type: 'submit' }, now.phone ? 'Save number' : 'Add number'),
          now.phone
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'link-button',
                  onclick: async () => {
                    await api('DELETE', `/api/members/${member.id}/phone`);
                    sheet.close();
                  },
                },
                'Remove number',
              )
            : null,
        ),
      ],
      async ({ phone }, status) => {
        const r = await api('PUT', `/api/members/${member.id}/phone`, { phone });
        state.textContent = r.status === 'pending' ? `Sent. ${member.name} needs to reply YES.` : STATUS[r.status](member.name);
        status.textContent = r.status === 'pending' ? '' : 'Saved';
      },
    ),
  );
  return sheet;
}
