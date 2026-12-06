/**
 * Settings › Developer keys (docs/DEVELOPER-API.md): make a key for the Stoa SDK, see the ones you have, revoke one.
 * Drawn only when the server says the developer API is on (config.devApi). A new key is shown once, here, and never
 * again: Stoa keeps only its hash. Its own module, so Settings doesn't load it when the API is off.
 */
import { h, api, copy } from './ui.js';

const DAY_FMT = { day: 'numeric', month: 'short', year: 'numeric' };
const when = (ms) => new Date(ms).toLocaleDateString(undefined, DAY_FMT);

/** The keys, read before the page is drawn so nothing below moves when they land (UX-02). Null when it fails. */
export const devKeysRead = () => api('GET', '/api/me/keys').catch(() => null);

/** The section. `me` says whether this account has a password, for the "confirm it's you" step. */
export function devKeysSection(me, data) {
  if (!data) return null;
  const box = h('div', { id: 'keys' });
  const state = { keys: data.keys, max: data.max, fresh: null, confirm: false };
  const draw = () => box.replaceChildren(card(me, state, draw));
  draw();
  return box;
}

function card(me, state, draw) {
  const say = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const fail = (e) => {
    say.textContent = e.message;
    say.classList.add('error');
  };
  const name = h('input', { name: 'key-name', id: 'key-name', maxlength: 60, autocomplete: 'off', placeholder: 'My website' });
  const make = async (e) => {
    e?.preventDefault();
    say.textContent = '';
    say.classList.remove('error');
    try {
      const res = await api('POST', '/api/me/keys', { name: name.value.trim() || undefined });
      state.keys = [res.key, ...state.keys];
      state.fresh = res.secret;
      state.confirm = false;
      draw();
      document.getElementById('key-secret')?.focus();
    } catch (err) {
      if (err.code === 'reauth') {
        state.confirm = true;
        state.pending = name.value;
        draw();
        // The step replaces the form: focus goes to what it asks for, not to the page (Vera on #725).
        return (document.getElementById('key-password') || document.getElementById('key-again'))?.focus();
      }
      fail(err);
    }
  };
  if (state.pending !== undefined) {
    name.value = state.pending;
    delete state.pending;
  }
  const full = state.keys.length >= state.max;

  return h(
    'section',
    { class: 'card keys-card', 'aria-labelledby': 'keys-h' },
    h('h2', { id: 'keys-h' }, 'Developer keys'),
    h(
      'p',
      {},
      'Use Stoa from your own code. A key reads your whole shelf, your reading goal and Stoa’s books. Never your ratings, notes or clubs.',
    ),
    state.fresh ? freshKey(state, draw) : null,
    state.keys.length
      ? h(
          'ul',
          { class: 'keys-list' },
          state.keys.map((k) => keyRow(k, state, draw, fail)),
        )
      : null, // No keys yet: the scope line and the name field, nothing between (Juno on #725).
    state.confirm ? confirmStep(me, state, draw, make, name) : null,
    full
      ? h('p', { class: 'hint' }, `You have ${state.max} keys, the most you can have. Revoke one to make another.`)
      : state.fresh || state.confirm
        ? null
        : h(
            'form',
            { class: 'keys-new', 'data-no-draft': true, onsubmit: make },
            h('label', { for: 'key-name' }, 'Name it for where you’ll use it'),
            name,
            h('button', { type: 'submit', class: 'secondary' }, 'Make a key'),
          ),
    say,
  );
}

/** The new key, once: copy it now or lose it. */
function freshKey(state, draw) {
  const copied = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  let timer = null;
  const copyButton = h(
    'button',
    {
      type: 'button',
      class: 'secondary key-copy',
      onclick: async (e) => {
        const b = e.currentTarget;
        // "Copied" for 2 seconds, in the button's own width, so nothing beside it moves (Juno on #725).
        b.style.minWidth = `${b.offsetWidth}px`;
        const ok = await copy(state.fresh);
        copied.textContent = ok ? 'Key copied' : 'Select the key above and copy it.';
        if (!ok) return;
        b.textContent = 'Copied';
        clearTimeout(timer);
        timer = setTimeout(() => (b.textContent = 'Copy key'), 2000);
      },
    },
    'Copy key',
  );
  return h(
    'div',
    { class: 'key-fresh' },
    h('p', { class: 'key-fresh-lead' }, 'Copy your key now. Stoa won’t show it again.'),
    h('code', { id: 'key-secret', class: 'key-secret', tabindex: '0', 'aria-label': 'Your new key' }, state.fresh),
    h(
      'div',
      { class: 'actions' },
      copyButton,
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
    copied,
    h('p', { class: 'hint' }, 'Keep it on a server. Anyone with the key can read what it reads.'),
  );
}

/** How long an armed Revoke waits for its second tap (Juno on #725). */
export const ARMED_MS = 6000;

function keyRow(k, state, draw, fail) {
  const actions = h('div', { class: 'key-actions' });
  let timer = null;
  const disarm = () => {
    clearTimeout(timer);
    actions.replaceChildren(revoke);
  };
  // The first tap asks; "Revoke now" revokes. A revoked key stops at once and can't come back. Cancel, Escape, moving
  // away or 6 seconds put it back. Both states sit in the same reserved space, so the row never reflows.
  const revoke = h(
    'button',
    {
      type: 'button',
      class: 'link-button tap key-revoke',
      'aria-label': `Revoke ${k.name}`,
      onclick: () => {
        actions.replaceChildren(now, cancel);
        now.focus();
        timer = setTimeout(disarm, ARMED_MS);
      },
    },
    'Revoke',
  );
  const now = h(
    'button',
    {
      type: 'button',
      class: 'link-button tap key-revoke key-revoke-now',
      'data-armed': '1',
      'aria-label': `Revoke ${k.name} now. This can’t be undone.`,
      onclick: async () => {
        clearTimeout(timer);
        try {
          await api('DELETE', `/api/me/keys/${encodeURIComponent(k.id)}`);
          state.keys = state.keys.filter((x) => x.id !== k.id);
          draw();
        } catch (err) {
          disarm();
          fail(err);
        }
      },
    },
    'Revoke now',
  );
  const cancel = h(
    'button',
    {
      type: 'button',
      class: 'link-button tap key-cancel',
      onclick: () => {
        disarm();
        revoke.focus();
      },
    },
    'Cancel',
  );
  actions.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && actions.contains(now)) {
      disarm();
      revoke.focus();
    }
  });
  actions.addEventListener('focusout', (e) => {
    if (actions.contains(now) && !actions.contains(e.relatedTarget)) disarm();
  });
  actions.append(revoke);
  return h(
    'li',
    { class: 'key-row' },
    h('div', { class: 'key-what' }, h('span', { class: 'key-name' }, k.name), h('span', { class: 'key-prefix' }, `${k.prefix}…`)),
    h(
      'p',
      { class: 'hint key-when' },
      h('span', {}, `Made ${when(k.createdAt)}`),
      h('span', {}, k.lastUsedAt ? `Last used ${when(k.lastUsedAt)}` : 'Not used yet'),
    ),
    actions,
  );
}

/** A key outlives this sign-in, so making one needs a fresh one: a password, or signing in again. */
function confirmStep(me, state, draw, make, name) {
  const hasPassword = Boolean(me?.member?.hasPassword);
  const say = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const back = h(
    'button',
    {
      type: 'button',
      class: 'link-button tap',
      onclick: () => {
        state.confirm = false;
        state.pending = name.value;
        draw();
        document.getElementById('key-name')?.focus();
      },
    },
    'Cancel',
  );
  const again = h(
    'button',
    {
      type: 'button',
      id: 'key-again',
      class: hasPassword ? 'link-button tap' : 'secondary',
      onclick: async () => {
        await api('POST', '/api/logout').catch(() => {});
        location.assign(`/login?to=${encodeURIComponent('/settings')}`);
      },
    },
    'Sign in again',
  );
  if (!hasPassword)
    return h(
      'div',
      { class: 'key-confirm' },
      h('p', { class: 'key-confirm-lead' }, 'Confirm it’s you to make a key.'),
      h('p', {}, 'You signed in a while ago. Sign in again, and you’ll come back here to make it.'),
      h('div', { class: 'actions' }, again, back),
    );
  const pw = h('input', {
    type: 'password',
    id: 'key-password',
    name: 'password',
    autocomplete: 'current-password',
    'aria-describedby': 'key-password-say',
  });
  say.id = 'key-password-say';
  return h(
    'form',
    {
      class: 'key-confirm',
      'data-no-draft': true,
      onsubmit: async (e) => {
        e.preventDefault();
        say.textContent = '';
        say.classList.remove('error');
        try {
          await api('POST', '/api/me/reauth', { password: pw.value });
          state.confirm = false;
          await make();
        } catch (err) {
          say.textContent = err.message;
          say.classList.add('error');
          pw.focus();
        }
      },
    },
    h('p', { class: 'key-confirm-lead' }, 'Confirm it’s you to make a key.'),
    h('p', {}, 'A key keeps working after you sign out, so Stoa asks for your password first.'),
    h('label', { for: 'key-password' }, 'Your password'),
    pw,
    say,
    h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'secondary' }, 'Confirm'), again, back),
  );
}
