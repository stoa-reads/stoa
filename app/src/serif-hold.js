// Literata as Stoa now uses it (sprint-6 speed-app, Juno's ruling): public/fonts/literata-text.woff2, weights 400 to
// 600 and optical sizes 10 to 44, 68 KB in place of 110. A club's own address (cltbb.com) looks exactly as it does
// today until the owner says yes: its shell preloads the full face and adds fonts/literata-full.css after styles.css, which
// declares the full face under the same name and descriptors, so it is the one used there. On set
// SERIF_TRIM_ON_CLUB_SITES to true in a one-line PR (the same pattern as DOOR_P2 and STUCK_ON_CLUB_SITES).
export const SERIF_TRIM_ON_CLUB_SITES = false;

const TRIMMED = '<link rel="preload" href="/fonts/literata-text.woff2" as="font" type="font/woff2" crossorigin />';
const FULL = '<link rel="preload" href="/fonts/literata.woff2" as="font" type="font/woff2" crossorigin />';
const STYLES = '<link rel="stylesheet" href="/styles.css" />';
export const FULL_SERIF_LINK = '<link rel="stylesheet" href="/fonts/literata-full.css" />';

// Stoa preloads Inter and the Literata its headings use, not Tenor Sans, which only clubs that choose it use (sprint-6
// speed-app). Inter stays preloaded because no stand-in holds dates and digits within 2 px when it swaps (Vera, Juno,
// #441); 'Inter Fallback' (styles.css) is only a backstop when it is late. A club's own address keeps today's three
// preloads until the owner says yes: FONT_PRELOADS_ON_CLUB_SITES true in a one-line PR.
export const FONT_PRELOADS_ON_CLUB_SITES = false;
const HELD_PRELOADS = ['<link rel="preload" href="/fonts/tenor-sans.woff2" as="font" type="font/woff2" crossorigin />'];

/** The shell for a club's own address: today's font preloads, and the full Literata declared after styles.css. */
export function holdSerif(html, env = {}) {
  if (!env.HOME_CLUB) return html;
  let out = html;
  if (!FONT_PRELOADS_ON_CLUB_SITES) out = out.replace(TRIMMED, (m) => `${HELD_PRELOADS.join('\n    ')}\n    ${m}`);
  if (!SERIF_TRIM_ON_CLUB_SITES) out = out.replace(TRIMMED, FULL).replace(STYLES, (m) => `${m}\n    ${FULL_SERIF_LINK}`);
  return out;
}
