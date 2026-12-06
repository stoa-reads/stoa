// Settings' "Sign in with" card, off the first load (the budget, Nov 24): loaded only when this Stoa has providers.
import { h, api } from './ui.js';

/** The Google or GitHub accounts a member signs in with. Only shown when this Stoa has any. */
export function signInWithCard({ config, PROVIDER_NAMES, providerIcon }) {
  const providers = (config.providers || []).filter((p) => PROVIDER_NAMES[p]);
  if (!providers.length) return null;
  const list = h('ul', { class: 'identity-list' }, h('li', { class: 'muted' }, 'Loading…'));
  const status = h('p', { class: 'muted', role: 'status' });
  const load = async () => {
    let identities;
    try {
      ({ identities } = await api('GET', '/api/me/identities'));
    } catch (e) {
      list.replaceChildren(h('li', { class: 'muted' }, e.message));
      return;
    }
    list.replaceChildren(
      ...providers.map((p) => {
        const linked = identities.find((i) => i.provider === p);
        return h(
          'li',
          {},
          h(
            'span',
            {},
            providerIcon(p),
            h('strong', {}, PROVIDER_NAMES[p]),
            h('span', { class: 'muted' }, linked ? linked.email || 'Connected' : 'Not connected'),
          ),
          linked
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'secondary small',
                  onclick: async () => {
                    await api('DELETE', `/api/me/identities/${p}`);
                    status.textContent = `${PROVIDER_NAMES[p]} is disconnected.`;
                    load();
                  },
                },
                'Disconnect',
              )
            : h(
                'button',
                {
                  type: 'button',
                  class: 'secondary small',
                  onclick: () => location.assign(`/api/auth/${p}/start?intent=link`),
                },
                'Connect',
              ),
        );
      }),
    );
  };
  load();
  return h(
    'section',
    { class: 'card', 'aria-labelledby': 'signin-with-title' },
    h('h2', { id: 'signin-with-title' }, 'Sign in with'),
    h(
      'p',
      { class: 'hint' },
      'Skip the emailed link and sign in with an account you already have. Stoa only learns your name and email from it.',
    ),
    list,
    status,
  );
}
