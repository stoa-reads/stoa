import { POLL_CLOSE_ON_CLUB_SITES } from './poll-close.js';

// P2 7, 8, 12 and 13 (PROPOSAL-CLUBS-CONNECTED) on a club's own address (cltbb.com, config.home): its look and copy never
// change without the owner (Atlas, 05:39 UTC Nov 14). Until he says yes, the club door keeps the old empty-calendar lines,
// the old Copy feedback, the old cloth-cover hyphens and the straight marks in the strings #424 changed. On his yes, set DOOR_P2 to true.
export const DOOR_P2 = true;

// Item D on the owner's card (owner-bundle notes): the book slot's verbs, Pick and Suggest (P1 #5). Held on the club door
// with the rest until he says yes; on his yes, set DOOR_D to true.
export const DOOR_D = true;

// P1 #6 (PROPOSAL-CLUBS-CONNECTED): on a phone, the Next book slot moves up under the next gathering. The club door keeps
// its order until the owner says yes (not yet on his card); on his yes, set DOOR_P1_6 to true.
export const DOOR_P1_6 = true;

// Juno's nit 2 (#449 review): "1:45 PM" never splits across two lines, so the space before AM or PM is a no-break one.
// The owner said yes on cltbb card 2 (20:03 UTC Nov 14), so it's on at the club door too.
export const DOOR_TIME_NBSP = true;

// Audit VB4: Settings' "Delete my account" link is a 44 px tap target. On the club door it adds about 14 px under the
// link, so it waits for the owner there (Juno, #492). On his yes, set DOOR_VB4 to true.
export const DOOR_VB4 = false;

// UX audit 2 polish (sprint-6/UX-AUDIT-2.md): the owner said yes on cltbb card 3 (23:14 UTC Nov 14), so it's on at the club door too.
export const DOOR_AUDIT2 = true;

// The club walk fixes (sprint-6/club-e2e, app #512, #514, #516): the owner said yes on cltbb card 4 (00:32 UTC Nov 15), so
// they're on at the club door too.
export const DOOR_AUDIT3 = true;

// Work after card 4 (UX audit 2 PA8's list rows, personal sweep F2): on at the club door too, under the owner's standing rule
// "always keep Books and Bourbon aligned" (00:32 UTC Nov 15). New club feature and UX work gets no hold of its own; only
// a change to a club's look (fonts, theme, brand, logo) still waits for the owner.
export const DOOR_AUDIT4 = true;

let held = false;
let heldD = false;
let heldT = false;
let heldPC = false;
let heldA2 = false;
let heldA3 = false;
let heldA4 = false;
let heldParts = false;
let heldExtras = false;

// S5 day grid: on for club addresses too (the owner's yes, 20:05 UTC Nov 14).
export const DOOR_PARTS = true;

// S6/S7 (+ .door-held-px CSS): on for club addresses too (the owner's yes, 20:05 UTC Nov 14).
export const DOOR_POLL_EXTRAS = true;

/** Called once the app's config is known. */
export function holdDoor(config = {}) {
  held = Boolean(config.home) && !DOOR_P2;
  heldD = Boolean(config.home) && !DOOR_D;
  heldT = Boolean(config.home) && !DOOR_TIME_NBSP;
  heldPC = Boolean(config.home) && !POLL_CLOSE_ON_CLUB_SITES;
  heldA2 = Boolean(config.home) && !DOOR_AUDIT2;
  heldA3 = Boolean(config.home) && !DOOR_AUDIT3;
  heldA4 = Boolean(config.home) && !DOOR_AUDIT4;
  heldParts = Boolean(config.home) && !DOOR_PARTS;
  heldExtras = Boolean(config.home) && !DOOR_POLL_EXTRAS;
  // P2 12's cover CSS (styles.css .door-held .cover-title) keys off this.
  // P1 #6's phone order (styles.css :root:not(.door-held-6)) keys off this.
  if (typeof document !== 'undefined') {
    document.documentElement?.classList?.toggle('door-held', held);
    document.documentElement?.classList?.toggle('door-held-6', Boolean(config.home) && !DOOR_P1_6);
    // VB4's 44 px delete link (styles.css :root:not(.door-held-vb4)) keys off this.
    document.documentElement?.classList?.toggle('door-held-vb4', Boolean(config.home) && !DOOR_VB4);
    document.documentElement?.classList?.toggle('door-held-a2', heldA2);
    document.documentElement?.classList?.toggle('door-held-px', heldExtras);
  }
}

/** True on a club's own address while the P2 copy waits for the owner. */
export const doorHeld = () => held;

/** A string #424 gave curly apostrophes, as the club door had it before (straight) while it's held. */
export const door = (s) => (held ? s.replaceAll('’', "'") : s);

/** P1 #5's words (`now`), or the club door's old ones (`before`) while item D is held there. Read when drawn, not at load. */
export const verbD = (now, before) => (heldD ? before : now);

/** A formatted time with a no-break space before AM or PM ("1:45\u00a0PM"), except on the held club door. */
export const keepTime = (s) => (heldT ? s : s.replace(/[ \u2009](?=(?:[AP]M|[ap]m|[ap]\.m\.)(?![\p{L}]))/gu, '\u00a0'));

/** True on a club's own address while a date poll's "Answers close" waits for the owner (poll-close.js). */
export const pollCloseHeld = () => heldPC;

export const partsHeld = () => heldParts;

export const audit2Held = () => heldA2;
/** True on a club's own address while the club walk fixes wait for the owner (DOOR_AUDIT3). */
export const audit3Held = () => heldA3;
/** True on a club's own address while work after card 4 is held (DOOR_AUDIT4, now off). */
export const audit4Held = () => heldA4;
export const pollExtrasHeld = () => heldExtras;
