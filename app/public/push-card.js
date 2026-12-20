// Settings' "Notifications on this device" card, off the first load: loaded only when this Stoa can push (config.push, the
// server's public VAPID key) and the page is on stoareads.com. The server side is src/push.js; stoareads.com's /sw.js
// shows what arrives. The device side below is Venn's (public/push-client.js in the owner's Venn repo), with Stoa's words.
import { h, api } from './ui.js';

/** { ios, app, supported }: an iPhone or iPad; opened from the Home Screen; this browser can be notified. */
export function pushSupport(nav = globalThis.navigator, win = globalThis.window) {
  const ios = /iP(hone|ad|od)/.test(nav.userAgent) || (/Mac/.test(nav.userAgent) && nav.maxTouchPoints > 1);
  const app = Boolean(win.matchMedia?.('(display-mode: standalone)').matches || nav.standalone);
  const supported = 'serviceWorker' in nav && 'PushManager' in win && 'Notification' in win;
  return { ios, app, supported };
}

/** This device's subscription, if it has one. */
async function currentSub() {
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) || null;
}

/** Ask, then subscribe with the server's public key (base64url). */
async function subscribe(key) {
  if ((await Notification.requestPermission()) !== 'granted')
    throw new Error('Notifications weren’t allowed. You can allow them in your browser’s settings.');
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(() => navigator.serviceWorker.ready);
  return (
    (await reg.pushManager.getSubscription()) ||
    reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
    })
  );
}

/** Signing out: this device stops getting the account's notifications. Best effort, never longer than a second. */
export function dropPush() {
  const go = (async () => {
    const sub = await currentSub();
    if (!sub) return;
    await api('PUT', '/api/me/push', { pushRemove: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  })().catch(() => {});
  return Promise.race([go, new Promise((r) => setTimeout(r, 1000))]);
}

/** The card, or null where this browser can't be notified at all. */
export function pushCard({ config }) {
  const support = pushSupport();
  const key = config.push;
  if (!key) return null;
  const status = h('span', { class: 'invite-status', role: 'status' });
  const body = h('div', {});
  const card = h(
    'section',
    { class: 'card', id: 'phone-notifications', 'aria-labelledby': 'push-title' },
    h('h2', { id: 'push-title' }, 'Notifications on this device'),
    h(
      'p',
      { class: 'hint' },
      config.email
        ? 'Get club dates, reminders, votes and announcements on this device too. The switches under Email updates choose which.'
        : 'Get club dates, reminders, votes and announcements on this device.',
    ),
    body,
    status,
  );
  // An iPhone or iPad notifies only from the Home Screen (iOS 16.4 or later), as Venn's panel says.
  if (support.ios && !support.app) {
    body.append(
      h(
        'p',
        { class: 'hint' },
        'On iPhone, add Stoa to your Home Screen first: tap Share, then Add to Home Screen, and open Stoa from there, then turn this on.',
      ),
    );
    return card;
  }
  if (!support.supported) {
    body.append(h('p', { class: 'hint' }, 'This browser can’t show notifications.'));
    return card;
  }
  const draw = async () => {
    const sub = await currentSub().catch(() => null);
    const denied = Notification.permission === 'denied';
    const label = h(
      'label',
      { class: 'check' },
      h('input', {
        type: 'checkbox',
        checked: Boolean(sub),
        disabled: denied && !sub,
        onchange: async (e) => {
          const box = e.target;
          box.disabled = true;
          status.textContent = '';
          try {
            if (box.checked) {
              const fresh = await subscribe(key);
              await api('PUT', '/api/me/push', { push: fresh.toJSON() });
              status.textContent = 'On. A first notification is on its way.';
            } else {
              const old = await currentSub();
              if (old) {
                await api('PUT', '/api/me/push', { pushRemove: old.endpoint });
                await old.unsubscribe().catch(() => {});
              }
              status.textContent = 'Off on this device.';
            }
          } catch (err) {
            box.checked = !box.checked;
            status.textContent = err.message;
          }
          box.disabled = false;
        },
      }),
      ' Notify me on this device',
    );
    body.replaceChildren(
      label,
      denied && !sub
        ? h(
            'p',
            { class: 'hint' },
            `Notifications are blocked for ${location.hostname} in this browser’s settings. Allow them there, then come back.`,
          )
        : '',
    );
  };
  draw();
  return card;
}
