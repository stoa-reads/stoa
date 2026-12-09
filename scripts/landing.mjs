// The signed-out landing page (Dec 2 2026): with Stoa invite-only, someone who isn't signed in gets this
// at / instead of the member's Home. It says what Stoa is and how it works, teases Today's book and the Book of the Month,
// and offers Sign up (/start: the invite link or code a member sent) beside Sign in (Seph, Dec 9). Every other page stays readable signed out (the pick on the
// decision card, 14:33 UTC Dec 2): book, list, people and genre pages still open from search and shared links.
//
// One page per Today's book candidate, site/_welcome/NN.txt, in the same order as site/_home/NN.txt, so the Worker serves
// the UTC day's (worker/site.js todaysLanding) and the landing and Home never disagree on today's book. Never served on
// its own address. Nothing personal is in it: the same bytes for every signed-out visitor.

import { readingRoomHead, readingRoomHeader, readingRoomFooter, todayCard, botmCard, homeParts } from './reading-room.mjs';

export { LANDING_DIR } from '../worker/invite.js';
import { LANDING_DIR } from '../worker/invite.js';
import { INVITE_LINE } from '../shared/discover/discover-parts.mjs';
export const LANDING_CSS = '/css/landing.css';

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** A rows.json cover token as its address: an Open Library id, or g<zoom>:<volume> for Google Books. */
export function coverUrl(token) {
  const t = String(token || '');
  if (/^[1-9]\d{0,9}$/.test(t)) return `https://covers.openlibrary.org/b/id/${t}-M.jpg?default=false`;
  const g = t.match(/^g([12]):([A-Za-z0-9_-]{6,20})$/);
  return g ? `https://books.google.com/books/content?id=${g[2]}&printsec=frontcover&img=1&zoom=${g[1]}` : null;
}

/**
 * The two teasers drawn with Home's own cards (Juno on #749: one card component): Today's book and Stoa's book of the
 * month, cover, title and author, with no tools (saving needs an account). A home-rows row is { id, title, by, path, cover }.
 */
const asBuildRow = (row) => ({ id: row.id, title: row.title, by: row.by, path: row.path, coverSrc: coverUrl(row.cover) });
const TEASER_PARTS = () => ({ ...homeParts(), acts: () => '' });

const STEPS = [
  [
    'We gather the evidence',
    'Picks from founders, operators, investors, scientists and writers: podcasts, interviews, letters and their own year-end lists. Every pick links to where they said it.',
  ],
  [
    'We rank it in the open',
    'Who recommends a book counts most, then how well it has lasted, what readers think and how often it is cited. Prizes buy no place. Every shelved book gets a rank and a Stoa grade.',
  ],
  ['You read with people', 'Keep a shelf, rate what you finish, set a goal for the year, and read with a club that plans its own gatherings.'],
];

const GETS = [
  ['My Shelf', 'Want to read, reading, read. Rate in laurels; your ratings are only ever shown to you.'],
  ['Ask Stoa', 'Say what you want to learn, in plain words, and get a short list from Stoa’s shelves with the reasons.'],
  ['Clubs', 'Start one or join with its invite link. Pick the next book together, plan gatherings, reveal everyone’s ratings at once.'],
  ['People', 'See what a founder or scientist recommends, with the source for every pick.'],
  ['Best of lists', 'The year’s best books and the lists by topic and by role, each ranked on evidence we can cite.'],
  ['Ten invites', 'Stoa is invite-only for now. Every member can bring in ten people.'],
];

/**
 * The two ways in, the same pair at the top and the end: Sign up (the invite flow at /start, which takes the link or
 * code a member sent) and Sign in, the word the header, the bar and every sign-in page use.
 */
const GO = `
          <a class="wl-btn" href="/start">Sign up</a>
          <a class="wl-btn wl-btn-2" href="/login">Sign in</a>
        `;

/** The page's <main>, for one Today's book. `botm` is { row, month } or null; `count` is the books Stoa knows. */
export function landingMain({ today, botm, count }) {
  const parts = TEASER_PARTS();
  const cards = [
    today ? todayCard(asBuildRow(today), parts) : '',
    botm ? botmCard(asBuildRow(botm.row), botm.month, parts) : '',
  ].filter(Boolean);
  return `    <main id="main" class="wl">
      <section class="wl-hero" aria-labelledby="wl-h1">
        <h1 id="wl-h1" class="wl-h1">The best nonfiction, ranked in the open.</h1>
        <p class="wl-lede">Stoa ranks the books that founders, operators, investors and scientists actually recommend, shows you who recommends each one and why, and gives you the people to read them with.</p>
        <div class="wl-go">${GO}</div>
        <p class="wl-note">${INVITE_LINE} Or <a href="/discover">look around first</a>.</p>
      </section>
${cards.length ? `      <div class="wl-teaser">
        ${cards.join('\n        ')}
      </div>
` : ''}      <section class="wl-how" aria-labelledby="wl-how-h">
        <h2 id="wl-how-h" class="wl-h2">How Stoa works</h2>
        <ol class="wl-steps">
${STEPS.map(([t, p]) => `          <li><h3>${esc(t)}</h3><p>${esc(p)}</p></li>`).join('\n')}
        </ol>
        <p class="wl-more"><a href="/how-stoa-grades">How Stoa grades books</a></p>
      </section>
      <section class="wl-gets" aria-labelledby="wl-gets-h">
        <h2 id="wl-gets-h" class="wl-h2">What members get</h2>
        <ul class="wl-grid">
${GETS.map(([t, p]) => `          <li><h3>${esc(t)}</h3><p>${esc(p)}</p></li>`).join('\n')}
        </ul>
      </section>
      <section class="wl-end" aria-labelledby="wl-end-h">
        <h2 id="wl-end-h" class="wl-h2">Stoa is invite-only for now</h2>
        <p>${count ? `${count.toLocaleString('en-US')} books, and ` : ''}a small group of readers who want the best of them. Members each have ten invites: if someone sent you one, sign up with it.</p>
        <div class="wl-go">${GO}</div>
      </section>
    </main>
`;
}

/**
 * The files: one page per Today's book candidate and n.txt. `homeRows` is site/home-rows.json as built; `botm` is this
 * month's entry ({ month, book }) or null; `rowOf(id)` finds the Book of the Month's row when Home's rows don't have it.
 */
export function landingFiles({ homeRows, botm = null, rowOf = () => null, count = 0, image }) {
  const rows = homeRows?.rows || {};
  const homes = homeRows?.homes || [];
  const pick = botm ? rows[botm.book] || rowOf(botm.book) : null;
  const head = readingRoomHead({
    title: 'Stoa: the best nonfiction, ranked in the open',
    description: 'Stoa ranks the nonfiction that founders, operators, investors and scientists recommend, with the source for every pick. Invite-only for now.',
    path: '/',
    image,
    extra: `\n    <link rel="stylesheet" href="${LANDING_CSS}" />`,
  });
  const files = {};
  homes.forEach((h, i) => {
    const today = rows[h.lead] || null;
    files[`site${LANDING_DIR}/${String(i).padStart(2, '0')}.txt`] =
      `${head}${readingRoomHeader({ current: '', tab: 'home' })}${landingMain({ today, botm: pick ? { row: pick, month: botm.month } : null, count })}${readingRoomFooter()}`;
  });
  files[`site${LANDING_DIR}/n.txt`] = `${homes.length}\n`;
  return files;
}

