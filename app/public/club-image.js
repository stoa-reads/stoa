// A club's photo or logo (Juno's audit C1, owner 23:53 UTC Nov 23 2026). Organizers set it in Club settings, from the
// setup steps, when starting a club, or by tapping the club's tile in the header; every place the club appears shows
// it (the header, the club switcher, Your clubs, the join page). Colours and fonts stay on a club's own address.
//
// Stored as the club's uploaded logo (src/club-image.js): PUT /api/brand/image { image } and read back as a public,
// versioned address (/api/brand/club/<id>.png?v=…).

import { h, api, resizePhoto } from './ui.js';
import { clubTile, loadBrand } from './brand.js';

export { clubTile };

/** The server's limit for a stored image is 200 KB of data: URL (src/brand.js). Keep a margin. */
const MAX = 190_000;

/**
 * A chosen file as a square data: URL the server accepts: PNG first (a logo keeps its transparent edges), then WebP,
 * then JPEG for a photo too detailed to fit as PNG.
 */
export async function imageFromFile(file) {
  if (!file) return null;
  for (const [size, type] of [
    [256, 'image/png'],
    [256, 'image/webp'],
    [256, 'image/jpeg'],
    [192, 'image/jpeg'],
  ]) {
    const url = await resizePhoto(file, size, type);
    // A browser that can't write WebP hands back a PNG instead: only keep what was asked for.
    if (url.startsWith(`data:${type};`) && url.length <= MAX) return url;
  }
  throw new Error('That image is too detailed to store. Try a simpler one or a smaller file.');
}

/** Saves the club's image (or null to remove it), then refreshes the club's look so the header follows. */
export async function saveClubImage(image) {
  const { image: path } = await api('PUT', '/api/brand/image', { image });
  await loadBrand().catch(() => null);
  for (const tile of document.querySelectorAll('[data-club-tile="current"]'))
    tile.replaceWith(clubTile(tile.dataset.name, path, { current: true, cls: JSON.parse(tile.dataset.cls || '""') }));
  return path;
}

/** A hidden file input in a label that looks like a button. `onPicked(dataUrl)` runs with the prepared image. */
export function imagePicker(text, onPicked, { cls = 'button secondary', status = null } = {}) {
  const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'sr-only' });
  const label = h('span', {}, text);
  const pick = h('label', { class: `${cls} photo-pick club-image-pick` }, input, label);
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    try {
      await onPicked(await imageFromFile(file), label);
    } catch (e) {
      if (status) {
        status.textContent = e.message;
        status.classList.add('invite-status-error');
        status.setAttribute('role', 'alert');
      }
    }
  });
  return pick;
}

/** "Club photo or logo" in Club settings (C1): a preview, Upload or Change, and Remove. */
export function clubImageSection(club) {
  let image = club.image || null;
  const status = h('p', { class: 'invite-status', role: 'status' });
  const preview = h('div', { class: 'club-image-preview' });
  const remove = h(
    'button',
    {
      type: 'button',
      class: 'link-button club-image-remove',
      onclick: async () => {
        remove.disabled = true;
        try {
          image = await saveClubImage(null);
          say('Removed. The club shows its first letter again.');
          draw();
        } catch (e) {
          say(e.message, true);
        } finally {
          remove.disabled = false;
        }
      },
    },
    'Remove',
  );
  // Forge on #701: the image is cached for good once seen, so Remove can't call back copies.
  const removeHint = h(
    'p',
    { class: 'hint club-image-own' },
    'Removing it stops new views. People who already saw it may still have a copy.',
  );
  const say = (text, error = false) => {
    status.textContent = text;
    status.classList.toggle('invite-status-error', error);
    status.setAttribute('role', error ? 'alert' : 'status');
  };
  const picker = imagePicker(
    image ? 'Change' : 'Upload a photo or logo',
    async (url, label) => {
      say('Saving…');
      image = await saveClubImage(url);
      label.textContent = 'Change';
      say('Saved. Members see it next time they open the club.');
      draw();
    },
    { status },
  );
  const draw = () => {
    preview.replaceChildren(clubTile(club.name, image, { cls: 'club-image-tile', size: 96 }));
    remove.hidden = !image;
    removeHint.hidden = !image;
    picker.querySelector('span').textContent = image ? 'Change' : 'Upload a photo or logo';
  };
  draw();
  return h(
    'section',
    { class: 'card club-image', id: 'club-image', 'aria-labelledby': 'club-image-title' },
    h('h2', { id: 'club-image-title' }, 'Club photo or logo'),
    h(
      'div',
      { class: 'club-image-row' },
      preview,
      h(
        'div',
        { class: 'club-image-body' },
        h(
          'p',
          { class: 'hint' },
          'Shown beside the club’s name, on its invite and in everyone’s list of clubs. A square image works best.',
        ),
        ownHint(club.ownAddress),
        removeHint,
        h('div', { class: 'club-image-actions' }, picker, remove),
      ),
    ),
    status,
  );
}

/** On a club with its own address, what a change here does there (Juno on #701). */
function ownHint(own) {
  if (!own?.host) return null;
  return h(
    'p',
    { class: 'hint club-image-own' },
    own.keepsLogo
      ? `${own.host} keeps its own logo. This photo shows on stoareads.com.`
      : `This also changes the logo on ${own.host}.`,
  );
}

/**
 * The organizer's camera badge on the header tile (C1): one tap opens the picker and saves. It sits beside the
 * masthead button, never inside it, since the masthead itself opens Your clubs.
 */
export function tileBadge() {
  const status = h('span', { class: 'sr-only', role: 'status' });
  const badge = imagePicker(
    h('span', { class: 'sr-only' }, 'Change the club’s photo or logo'),
    async (url) => {
      badge.classList.add('busy');
      try {
        await saveClubImage(url);
        status.textContent = 'Club image saved.';
      } finally {
        badge.classList.remove('busy');
      }
    },
    { cls: 'club-tile-badge', status },
  );
  badge.append(cameraIcon(), status);
  return badge;
}

function cameraIcon() {
  const span = h('span', { class: 'club-tile-cam', 'aria-hidden': 'true' });
  span.innerHTML =
    '<svg viewBox="0 0 20 20" width="14" height="14" focusable="false"><path d="M7.2 4.5 6.3 6H4a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 4 16h12a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 16 6h-2.3l-.9-1.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="10" cy="10.8" r="2.8" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  return span;
}
