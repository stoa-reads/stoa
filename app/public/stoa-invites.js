/**
 * Settings › Invite friends (src/invites.js): Stoa is invite-only, and each member has ten one-time invite links (the
 * admins have no limit). Make one, copy or share it, see who joined with it, cancel one nobody has used. Its own
 * module, loaded with Settings' reading page card, so the first load doesn't grow. Anchored at #invites, where the
 * welcome email's "Invite friends" lands.
 */
import { h, api, copy } from './ui.js';

const DAY_FMT = { day: 'numeric', month: 'short' };
const when = (ms) => new Date(ms).toLocaleDateString(undefined, DAY_FMT);

/** The invites, read before the page is drawn so nothing below moves when they land (UX-02). Null when it fails. */
export const invitesRead = () => api('GET', '/api/me/invites').catch(() => null);

/** How many are left, in words, for the card's first line. */
export function leftLine(data) {
  if (data.unlimited) return 'You can send as many invites as you like. Each link works once.';
  if (data.left === 0) return `You’ve sent all ${data.each} of your invites. Cancel one nobody has used to make another.`;
  return `You have ${data.left} of ${data.each} invites left. Each link works once.`;
}

/** The section, or null when the read failed (a self-hosted Stoa has none). */
export function invitesSection(data) {
  if (!data) return null;
  const box = h('div');
  const state = { ...data, fresh: null };
  const draw = () => box.replaceChildren(card(state, draw));
  draw();
  return box;
}

function card(state, draw) {
  const say = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const fail = (e) => {
    say.textContent = e.message;
    say.classList.add('error');
  };
  const note = h('input', {
    name: 'invite-note',
    id: 'invite-note',
    maxlength: 60,
    autocomplete: 'off',
    'aria-describedby': 'invite-note-hint',
  });
  const make = async (e) => {
    e.preventDefault();
    say.textContent = '';
    say.classList.remove('error');
    try {
      const res = await api('POST', '/api/me/invites', { note: note.value.trim() || undefined });
      state.invites = [res.invite, ...state.invites];
      state.left = res.left;
      state.fresh = res.invite;
      draw();
      document.getElementById('invite-fresh-url')?.focus();
    } catch (err) {
      fail(err);
    }
  };
  const canMake = state.unlimited || state.left > 0;
  return h(
    'section',
    { class: 'card keys-card invites-card', 'aria-labelledby': 'invites' },
    // The welcome email's /settings#invites lands on this heading, so nothing is focused on arrival: a focused note
    // would hide .com's bottom bar and open a phone's keyboard (Vera, #748).
    h('h2', { id: 'invites' }, 'Invite friends'),
    h('p', {}, state.inviteOnly ? 'Stoa is invite-only. ' : '', leftLine(state)),
    state.fresh ? freshInvite(state, draw) : null,
    canMake && !state.fresh
      ? h(
          'form',
          { class: 'keys-new', 'data-no-draft': true, onsubmit: make },
          h('label', { for: 'invite-note' }, 'Who it’s for'),
          note,
          h('p', { class: 'hint', id: 'invite-note-hint' }, 'Optional, so you remember. Only you see it.'),
          h('button', { type: 'submit', class: 'secondary' }, 'Make an invite link'),
        )
      : null,
    state.invites.length
      ? h(
          'ul',
          { class: 'keys-list invites-list' },
          state.invites.map((i) => inviteRow(i, state, draw, fail)),
        )
      : null,
    say,
  );
}

/** Copies the link, saying so in the button's own width so nothing beside it moves (as Copy key, Juno on #725). */
function copyButton(url, label = 'Copy link') {
  let timer = null;
  return h(
    'button',
    {
      type: 'button',
      class: 'secondary key-copy',
      onclick: async (e) => {
        const b = e.currentTarget;
        b.style.minWidth = `${b.offsetWidth}px`;
        if (!(await copy(url))) return;
        b.textContent = 'Copied';
        clearTimeout(timer);
        timer = setTimeout(() => (b.textContent = label), 2000);
      },
    },
    label,
  );
}

/** The link's pieces, each up to and including a slash, with a break opportunity after each slash. */
export const breakAfterSlash = (url) =>
  String(url)
    .split(/(?<=\/)/)
    .flatMap((part, i) => (i ? [h('wbr', {}), part] : [part]));

/** The link just made: copy it, or share it where the phone can. */
function freshInvite(state, draw) {
  const url = state.fresh.url;
  const share =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function'
      ? h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            onclick: () =>
              navigator
                .share({ title: 'Join me on Stoa', text: 'An invite to Stoa, for the best nonfiction:', url })
                .catch(() => {}),
          },
          'Share',
        )
      : null;
  return h(
    'div',
    { class: 'key-fresh' },
    h('p', { class: 'key-fresh-lead' }, state.fresh.note ? `Your invite for ${state.fresh.note}` : 'Your invite link'),
    // The link may break only after a slash, never mid-word (Juno on #734).
    h(
      'code',
      { id: 'invite-fresh-url', class: 'key-secret', tabindex: '0', 'aria-label': 'Your new invite link' },
      ...breakAfterSlash(url),
    ),
    h(
      'div',
      { class: 'actions' },
      copyButton(url),
      share,
      h(
        'button',
        {
          type: 'button',
          class: 'link-button tap',
          onclick: () => {
            state.fresh = null;
            draw();
          },
        },
        'Done',
      ),
    ),
    h('p', { class: 'hint' }, 'Send it however you like. It works once, until you cancel it.'),
  );
}

const ARMED_MS = 6000;

function inviteRow(i, state, draw, fail) {
  const name = i.note || 'Invite link';
  const status = i.usedAt
    ? i.usedBy
      ? `${i.usedBy.name} joined ${when(i.usedAt)}`
      : `Used ${when(i.usedAt)}`
    : `Made ${when(i.createdAt)}, not used yet`;
  if (i.usedAt)
    return h(
      'li',
      { class: 'key-row invite-row invite-used' },
      h('div', { class: 'key-what' }, h('span', { class: 'key-name' }, name)),
      h('p', { class: 'hint key-when' }, h('span', {}, status)),
    );
  // Cancel asks once more, like Revoke on a developer key: the first tap arms it, "Cancel invite" does it.
  const actions = h('div', { class: 'key-actions invite-actions' });
  let timer = null;
  const disarm = () => {
    clearTimeout(timer);
    actions.replaceChildren(copyIt, cancel);
  };
  const copyIt = copyButton(i.url);
  const cancel = h(
    'button',
    {
      type: 'button',
      class: 'link-button tap key-revoke',
      'aria-label': `Cancel the invite ${name}`,
      onclick: () => {
        actions.replaceChildren(now, keep);
        now.focus();
        timer = setTimeout(disarm, ARMED_MS);
      },
    },
    'Cancel',
  );
  const now = h(
    'button',
    {
      type: 'button',
      class: 'link-button tap key-revoke key-revoke-now',
      'data-armed': '1',
      'aria-label': `Cancel ${name} now. The link stops working.`,
      onclick: async () => {
        clearTimeout(timer);
        try {
          const res = await api('DELETE', `/api/me/invites/${encodeURIComponent(i.code)}`);
          Object.assign(state, { invites: res.invites, left: res.left, unlimited: res.unlimited });
          if (state.fresh?.code === i.code) state.fresh = null;
          draw();
        } catch (err) {
          disarm();
          fail(err);
        }
      },
    },
    'Cancel invite',
  );
  const keep = h(
    'button',
    {
      type: 'button',
      class: 'link-button tap key-cancel',
      onclick: () => {
        disarm();
        cancel.focus();
      },
    },
    'Keep it',
  );
  actions.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && actions.contains(now)) {
      disarm();
      cancel.focus();
    }
  });
  actions.addEventListener('focusout', (e) => {
    if (actions.contains(now) && !actions.contains(e.relatedTarget)) disarm();
  });
  actions.append(copyIt, cancel);
  return h(
    'li',
    { class: 'key-row invite-row' },
    h('div', { class: 'key-what' }, h('span', { class: 'key-name' }, name)),
    h('p', { class: 'hint key-when' }, h('span', {}, status)),
    actions,
  );
}
