// One rating picker for a member's own rating: "How was it?", the club review form and a book's edit page (R3-99).
// It stays free of discover.js, so a club page can load it without the Discover code.
import { h } from './ui.js';
import { ratingWords, stars as laurelPicker } from './onboarding/stars.js';

/**
 * "How was it?": the shared laurel radiogroup, whole laurels only (Juno, R3-99). A stored half (an old 3.5) checks no
 * laurel and nothing is written unless one is picked. The "Now:" line above keeps its slot in every state, so nothing
 * jumps on a pick: it says the rating in words, or holds the slot empty when there is none (Juno on #655).
 * `onPick(value, { keyboard })` gets the laurels, or null when the shown laurel is tapped again.
 */
export function laurelRate(title, current, opts, onPick) {
  // Older callers pass (title, current, onPick). `prefix` replaces "Now" ("Your rating: Liked it", rounds.js).
  if (typeof opts === 'function') [opts, onPick] = [{}, opts];
  const { prefix = 'Now' } = opts || {};
  const half = current > 0 && !Number.isInteger(current);
  const now = h('p', { class: 'laurel-now muted small' });
  const say = (v) => (now.textContent = v ? `${prefix}:\u00A0${ratingWords(v)}` : prefix === 'Now' ? '\u00A0' : prefix);
  say(current);
  let pointer = false;
  const row = laurelPicker(title, half ? 0 : current || 0, (next) => {
    say(next);
    const keyboard = !pointer;
    pointer = false;
    onPick(next, { keyboard });
  });
  row.addEventListener('pointerdown', () => (pointer = true));
  return { el: h('div', { class: 'laurel-rate' }, now, row), row };
}
