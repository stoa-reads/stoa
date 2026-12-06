// A cloth cover's title fits its cover without breaking a word where no hyphen shows (Juno's ruling on #424, P2 12):
//   1. the browser's own hyphenation (hyphens: auto, lang="en"), at least 3 letters either side (styles.css);
//   2. if the longest word still runs over, the title shrinks, down to 80% of its size at most;
//   3. if it still runs over, one soft hyphen nearest the middle of its longest unbroken run, at least 3 letters from
//      each end (the known breaks, COVER_BREAKS, are already in the text), and again for a run that still won't fit.
// overflow-wrap is normal, so a word never breaks anywhere else. Pure: `fits(text, scale)` is the page's measure.

export const SCALES = [1, 0.95, 0.9, 0.85, 0.8];
const SHY = '­';
const MAX_BREAKS = 4;

/** The word with one soft hyphen nearest its middle, at least 3 letters from each end; null for a word under 6. */
export function middleBreak(word) {
  const ch = [...word];
  if (ch.length < 6) return null;
  const at = Math.min(Math.max(Math.round(ch.length / 2), 3), ch.length - 3);
  return ch.slice(0, at).join('') + SHY + ch.slice(at).join('');
}

const largest = (text, fits) => SCALES.find((s) => fits(text, s));

/** { text, scale } for the title: the largest scale it fits at, with as few added soft hyphens as it takes. */
export function fitTitle(title, fits) {
  let text = String(title);
  let scale = largest(text, fits);
  for (let i = 0; scale === undefined && i < MAX_BREAKS; i += 1) {
    const longest = (text.match(/\p{L}+/gu) || []).sort((a, b) => [...b].length - [...a].length)[0];
    const broken = longest && middleBreak(longest);
    if (!broken) break;
    text = text.replace(longest, broken);
    scale = largest(text, fits);
  }
  return { text, scale: scale ?? SCALES.at(-1) };
}

// The page side: each cloth title is fitted once it has a width (it may be drawn before it's on the page, or while
// hidden). The scale is a custom property, so the title still follows its cover's size (cqi) after.
const observer =
  typeof ResizeObserver === 'function'
    ? new ResizeObserver((entries) => {
        for (const { target } of entries) {
          if (!target.clientWidth) continue;
          observer.unobserve(target);
          fitCover(target);
        }
      })
    : null;

function fitCover(el) {
  const fits = (text, scale) => {
    if (el.textContent !== text) el.textContent = text;
    el.style.setProperty('--fit', String(scale));
    return el.scrollWidth <= el.clientWidth + 0.5;
  };
  const { text, scale } = fitTitle(el.textContent, fits);
  fits(text, scale);
}

/** Fits this cloth title once it's laid out. */
export function fitWhenShown(el) {
  observer?.observe(el);
  return el;
}
