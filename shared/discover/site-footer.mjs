// stoareads.com's footer, one source for every page in the mode (UX-14): the reading-room pages, sign-in and join,
// and the app shell (the App builder syncs this file byte-identical). Its rules are site-footer.css. Edit here, never
// the copies.

import { WORDMARK_USE } from './discover-parts.mjs';

/**
 * The footer markup: the wordmark, the line, Book of the month (SPEC-BOOK-OF-MONTH §3d), and About, Help, Privacy, Terms
 * and Contact, then Open source (owner, Dec 20: there, not loud): /open-source, which redirects to the public repo, so the
 * footer names no third party (the sign-in page allows none). `grades`: the Stoa grade is on (SPEC-STOA-GRADE), so "How Stoa grades" follows About; off, as it always was.
 */
export function siteFooter({ grades = false } = {}) {
  return `    <footer class="ft">
      <div class="ft-in"><a class="logo" href="/" aria-label="StoaReads">${WORDMARK_USE}</a><p class="ft-tag">Where great minds meet.</p>
        <nav aria-label="Footer"><a href="/book-of-the-month">Book of the month</a><a href="/about">About</a>${grades ? '<a href="/how-stoa-grades">How Stoa grades</a>' : ''}<a href="/help">Help</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="mailto:hello@stoareads.app">Contact</a><a href="/open-source">Open source</a></nav>
      </div>
    </footer>
`;
}
