// Home for someone with a Stoa account but no club yet, and the "Start a club" page. Signing up
// (on the website, or with Google) makes an account first; the club comes after, here, or never.
// Home leads with your own books (reading.js): what you're reading, or a first nudge to add one.
// Then one small card for clubs, and a few hand-picked shelves to find something good (discover.js).

import { clubTile, imagePicker, saveClubImage } from './club-image.js';
import { myShelf, shelfPath } from './shelf-name.js';
import { rateNudge } from './welcome.js';
import { GOAL } from './onboarding/onboarding.js';

// Home's rating strip only for a reader under five ratings, decided from /api/me before the page draws, so a reader
// who has rated enough never sees space held and then given back (§E; Juno, CLS on a first visit in a new browser).
const homeNudge = (m, pages) => (Number(m.rated) >= GOAL ? null : rateNudge(pages));
import { homeTop } from './home-top.js';
import { h, api, form, field, authorList } from './ui.js';
import { installCard, icon, openSheet } from './mobile.js';
import { entryRow, byHandForm, placeSheet } from './reading.js';
import { loadShelves, yourShelfIndex, openPick, pickOneFor } from './discover.js';
import { cover } from './cover.js';
import { readIt } from './read-it.js';
import { keyOf } from './discover.js';
import { yourClubs, nextLabel, switchTo } from './clubs.js';
import { BASE, setPageClub } from './base.js';

const TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
/** stoareads.app's cover-led hero and sections (SPEC-HOME), or null on a club's own address. */
const hostedHome = (config, navigate, me) => (config.site && !config.home ? homeTop({ navigate, me }) : null);
const firstName = (name = '') => name.trim().split(/\s+/)[0] || 'there';

/** The club name and tagline form. On success the new organizer lands on their club's porch. */
/**
 * Private (invite link only) or public (listed on Explore, anyone with an account can join). Used
 * when starting a club and in Club settings. Private is the default.
 */
export function visibilityChoice(current = 'private', { legend = false } = {}) {
  const option = (value, title, detail) =>
    h(
      'label',
      { class: 'check pick-mode' },
      h('input', { type: 'radio', name: 'visibility', value, checked: current === value }),
      h('span', {}, h('strong', {}, title), h('span', { class: 'hint' }, detail)),
    );
  return h(
    'fieldset',
    { class: 'pick-modes visibility-choice' },
    h('legend', { class: legend ? 'visibility-legend' : 'sr-only' }, 'Who can join'),
    option('private', 'Private', 'Only people with your invite link can join. Nobody else sees the club.'),
    option(
      'public',
      'Public',
      'Listed on Explore. Anyone can see what you read and when you meet, and join. Members’ names, talk and places stay private.',
    ),
  );
}

/** "Club photo or logo (optional)" on Start a club (C1): picked here, saved once the club exists. */
function startImageField(onImage) {
  const status = h('p', { class: 'invite-status', role: 'status' });
  const preview = h('div', { class: 'club-image-preview' });
  const picker = imagePicker(
    'Choose an image',
    async (url, label) => {
      onImage(url);
      preview.replaceChildren(clubTile('', url, { cls: 'club-switch-initial', size: 32 }));
      label.textContent = 'Choose another';
      status.textContent = '';
    },
    { cls: 'button secondary small', status },
  );
  return h(
    'div',
    { class: 'field start-club-image' },
    h('p', { class: 'label' }, 'Club photo or logo'),
    h('div', { class: 'club-image-actions' }, preview, picker),
    h('p', { class: 'hint' }, 'Optional. A square image works best. You can change it in Club settings.'),
    status,
  );
}

function startClubForm({ navigate, site, pick = null }) {
  let image = null;
  return form(
    { class: 'start-club' },
    [
      field(
        'Club name',
        h('input', {
          name: 'clubName',
          required: true,
          maxlength: 80,
          placeholder: 'Thursday Readers',
          autocomplete: 'off',
          autocapitalize: 'words',
          enterkeyhint: 'next',
        }),
      ),
      field(
        'Tagline',
        h('input', {
          name: 'tagline',
          maxlength: 140,
          placeholder: 'Good books and good talk, once a month',
          autocomplete: 'off',
          enterkeyhint: 'go',
        }),
        'Optional. A line about what you read. You can change both later.',
      ),
      site ? startImageField((url) => (image = url)) : null,
      site ? visibilityChoice('private', { legend: true }) : null,
      h('button', { type: 'submit' }, 'Start the club'),
    ],
    async (data) => {
      if (!data.clubName?.trim()) throw new Error('Give your club a name first.');
      const { club } = await api('POST', '/api/me/clubs', { ...data, timezone: TIMEZONE });
      // One site: the new club is the open one now, so its pages are written at its address, /clubs/<id> (UX-01).
      // Without this, /club stayed /club, which stoareads.com has no page for.
      if (BASE && club?.id) setPageClub(club.id);
      // The new club is the open one, so its organizer can save its image now. A failure here leaves the club made;
      // Club settings and the setup steps still offer the image. saveClubImage reloads the club's look, so the new
      // club's header shows the image straight away, not its letter until a reload (Vera on #701).
      if (image) await saveClubImage(image).catch(() => {});
      // Started from a book on stoareads.com (S-005): it goes on the new club's Shelf straight away.
      if (pick) {
        try {
          await api('POST', '/api/books', { pickId: pick.id });
          return navigate(`/shelf?added=${encodeURIComponent(pick.id)}`);
        } catch {}
      }
      // Straight into the new club's own space (on a single-club Stoa, that's /).
      navigate(site ? '/club' : '/');
    },
  );
}

/** Takes an invite link (or just its code) and opens the join page for it. */
export function inviteCode(value) {
  const text = String(value || '').trim();
  const fromLink = text.match(/\/join\/([A-Za-z0-9]+)/);
  if (fromLink) return fromLink[1];
  return /^[A-Za-z0-9]{6,40}$/.test(text) ? text : null;
}

function joinForm({ navigate }) {
  return form(
    { class: 'join-link' },
    [
      field(
        'Invite link',
        h('input', {
          name: 'link',
          required: true,
          placeholder: 'https://stoareads.app/join/…',
          autocomplete: 'off',
          autocapitalize: 'off',
          spellcheck: 'false',
          inputmode: 'url',
          enterkeyhint: 'go',
        }),
        'Paste the link your organizer sent. Tapping it in your messages works too.',
      ),
      h('button', { type: 'submit', class: 'secondary' }, 'Open the invite'),
    ],
    async ({ link }) => {
      const code = inviteCode(link);
      if (!code) throw new Error('That doesn’t look like an invite link. It ends in /join/ and a code.');
      navigate(`/join/${code}`);
    },
  );
}

/** The join form in a sheet, for "I have an invite link" (and /#join, from the Start sheet). */
function openJoin(navigate) {
  openSheet(
    'Join a club',
    h('p', {}, 'Paste the invite link a member sent you and you’re in, as yourself.'),
    joinForm({ navigate: (to) => (document.querySelector('dialog[open]')?.close(), navigate(to)) }),
    h(
      'p',
      { class: 'hint' },
      'No link yet? Ask the organizer. It’s under ',
      h('strong', {}, 'Invite your club'),
      ' on their club’s Home.',
    ),
  );
}

/** What you're reading and the top of your list, or a first nudge when there's nothing yet. */
function homeBooks(navigate) {
  const box = h('div', { class: 'home-books' });
  const load = async () => {
    let books;
    try {
      ({ books } = await api('GET', '/api/me/books'));
    } catch (e) {
      box.replaceChildren(h('p', { class: 'error' }, e.message));
      return;
    }
    const reading = books.filter((b) => b.shelf === 'reading');
    const want = books.filter((b) => b.shelf === 'want');
    // One search on Home, the hero's (Juno, #266): adding a book opens My books' own Add sheet for Reading now. A book
    // no search finds still goes in by hand, and a new reader can still bring their books (WS-57, Vera).
    const placed = (added) => (added.shelf === 'read' ? navigate(`${shelfPath()}/${added.id}?finished`) : load());
    const byHand = () => {
      const sheet = openSheet(
        'Add it by hand',
        byHandForm((book) => {
          sheet.close();
          placeSheet(book, placed);
        }),
      );
      sheet.querySelector('input[name="title"]')?.focus();
    };
    const adds = () =>
      h(
        'div',
        { class: 'home-adds' },
        h(
          'button',
          { type: 'button', class: 'link-button home-add', onclick: () => navigate(`${shelfPath()}?add=reading`) },
          'Add a book',
        ),
        h('button', { type: 'button', class: 'link-button home-add home-hand', onclick: byHand }, 'Add it by hand'),
      );
    if (!books.length) {
      box.replaceChildren(
        h(
          'section',
          { class: 'home-start', 'aria-labelledby': 'home-start-h' },
          h('h2', { id: 'home-start-h' }, 'What are you reading?'),
          adds(),
          h(
            'a',
            { class: 'home-import', href: '/me/import', 'data-link': true },
            'Bring your books from Goodreads or The StoryGraph',
          ),
        ),
      );
      return;
    }
    const row = (b, action) =>
      entryRow(b, [
        b.shelf === 'reading' ? h('p', { class: 'next-tag' }, 'Reading now') : null,
        action ? h('div', { class: 'row-actions' }, action) : null,
      ]);
    const next = want[0];
    box.replaceChildren(
      h(
        'section',
        { class: 'home-desk', 'aria-labelledby': 'home-desk-h' },
        h(
          'div',
          { class: 'my-shelf-head' },
          h('h2', { id: 'home-desk-h' }, 'Reading now'),
          h('a', { href: shelfPath(), 'data-link': true, class: 'see-all' }, `${myShelf()} (${books.length})`),
        ),
        h(
          'ul',
          { class: 'book-list' },
          reading.map((b) => row(b, readIt(b, new Map(books.map((x) => [keyOf(x), x])), { onSettle: () => load() }))),
          next
            ? h(
                'li',
                { class: 'home-next' },
                h('p', { class: 'eyebrow' }, 'Next on your list'),
                h(
                  'ul',
                  { class: 'book-list' },
                  row(
                    next,
                    h(
                      'button',
                      {
                        type: 'button',
                        class: reading.length ? 'small secondary' : 'small',
                        onclick: async () => {
                          await api('PATCH', `/api/me/books/${next.id}`, { shelf: 'reading' });
                          load();
                        },
                      },
                      'Start reading',
                    ),
                  ),
                ),
                want.length > 1
                  ? h(
                      'p',
                      { class: 'muted' },
                      `Then ${want
                        .slice(1, 3)
                        .map((b) => b.title)
                        .join(' and ')}${want.length > 3 ? `, and ${want.length - 3} more` : ''}.`,
                    )
                  : null,
              )
            : null,
        ),
        !reading.length && !next ? h('p', { class: 'muted empty' }, 'Nothing on the go.') : null,
        adds(),
      ),
    );
  };
  // Settled once the first draw is in, so Home can show what sits under it without moving it (CLS).
  box.ready = load();
  return box;
}

/**
 * Everything under your books, held back until they have drawn (SPEC-HOME §9: CLS ≤ 0.01). Your books' height isn't
 * known until /api/me/books answers, and on a wide screen the sections under them are on the first screen.
 */
function underBooks(books, ...children) {
  // Laid out but not shown while it waits, so the footer starts below the fold rather than moving there.
  const after = h('div', { class: 'home-after home-wait' }, ...children);
  books.ready.finally(() => after.classList.remove('home-wait'));
  return after;
}

/**
 * Under the shared rails: every topic, and "Pick one for me". The hand-picked shelf rows these sat under are gone,
 * replaced by the rails (WS-57); these two ways in have no replacement there, so they stay.
 */
function homeMore(navigate) {
  const box = h('div', { class: 'home-shelves-foot' });
  Promise.all([loadShelves(), yourShelfIndex()])
    .then(([shelves, mine]) => {
      const open = (book) => openPick(book, mine, { navigate, surface: 'home', onChange: () => navigate('/') });
      box.replaceChildren(
        h('a', { class: 'home-all', href: '/discover', 'data-link': true }, `All ${shelves.length} topics`),
        h(
          'button',
          { type: 'button', class: 'link-button tap', onclick: () => pickOneFor(shelves, mine, open) },
          'Pick one for me',
        ),
      );
    })
    .catch(() => box.remove());
  return box;
}

/** Home for an account with no club: your books, good books to find, and the way into a club. */
export function noClubHome(me, { render, navigate, config = {} }) {
  const m = me.member;
  const fresh = new URLSearchParams(location.search).has('welcome');
  if (fresh) history.replaceState(null, '', '/');
  const next = (href, iconName, title, text) =>
    h(
      'li',
      {},
      h(
        'a',
        { href, 'data-link': true, class: 'lobby-next-link' },
        h('span', { class: 'lobby-next-icon', 'aria-hidden': 'true' }, icon(iconName)),
        h('span', {}, h('strong', {}, title), h('span', { class: 'muted' }, text)),
      ),
    );
  // The cover-led home is stoareads.app's (SPEC-HOME); a club's own address keeps its plain head.
  const { top, rest } = hostedHome(config, navigate, me) || {
    top: h(
      'section',
      { class: 'porch-head beam lobby-head' },
      h('p', { class: 'eyebrow' }, fresh ? 'Your account is ready' : `Hi, ${firstName(m.name)}`),
      h('h1', {}, fresh ? `Welcome to Stoa, ${firstName(m.name)}` : 'What’s next?'),
      h('span', { class: 'ornament', 'aria-hidden': 'true' }),
    ),
    rest: null,
  };
  const books = homeBooks(navigate);
  render(
    // SPEC-HOME §1: the hero, then your own books and the rating strip, then Stoa's best, Ways in and Subjects.
    top,
    books,
    underBooks(
      books,
      // Under five ratings: a few books to rate, so the picks know you (SPEC-PRE-SPRINT §E). Gone at five.
      homeNudge(m, { navigate, config }),
      rest,
      // The topics and "Pick one for me", after the rails (which replaced the hand-picked shelves, WS-57).
      h('section', { class: 'home-discover', 'aria-label': 'More ways in' }, homeMore(navigate)),
      // The way into a club, after your reading: it never leads for someone new (SPEC-PRE-SPRINT §I.1, Vera S1).
      h(
        'section',
        { class: 'card club-invite', id: 'club', 'aria-labelledby': 'club-h' },
        h('h2', { id: 'club-h' }, 'Read with others'),
        h(
          'div',
          { class: 'club-invite-actions' },
          h('a', { class: 'button', href: '/clubs/new', 'data-link': true }, 'Start a club'),
          h('button', { type: 'button', class: 'secondary', onclick: () => openJoin(navigate) }, 'Use an invite link'),
          config.site ? h('a', { href: '/explore', 'data-link': true, class: 'club-invite-explore' }, 'Explore clubs') : null,
        ),
      ),
      installCard(),
      h(
        'section',
        { class: 'lobby-meanwhile', 'aria-labelledby': 'lobby-meanwhile' },
        h('h2', { id: 'lobby-meanwhile' }, 'While you’re here'),
        h(
          'ul',
          { class: 'lobby-next' },
          // The profile form itself, which every site serves (/me isn't a page on stoareads.com; dead-ends walk, Nov 14).
          next('/me/edit', 'person', m.bio || m.photo ? 'Your profile' : 'Introduce yourself', 'A photo and a line about you'),
          next(shelfPath(), 'book', 'Your reading page', 'Share what you read at your own address, or keep it private'),
          next('/help', 'shelf', 'How Stoa works', 'Clubs, gatherings, votes and your privacy'),
        ),
      ),
    ),
  );
  if (location.hash === '#join') {
    history.replaceState(null, '', '/');
    openJoin(navigate);
  }
}

/**
 * Home for a member (app UX sprint, PR 1): you across your clubs. Your clubs first, each one tap into
 * its own space, then what you're reading. On a club's own address (`config.home`) the other clubs are
 * one link back to the main app, as in the club sheet.
 */
/**
 * Your clubs, each one tap in (switching club if needed), with when it next meets. On Home and on
 * Your page. withRole adds your role in each ("Organizer, Next: Nov 18") for Your page.
 */
export function clubsCard(me, { config = {}, withRole = false } = {}) {
  const m = me.member;
  const hosted = Boolean(config.site) && !config.home;
  const clubPath = hosted ? '/club' : '/';
  const list = h('ul', { class: 'home-clubs-list' });
  const status = h('p', { class: 'form-status error', role: 'status', 'aria-live': 'polite' });
  const role = (c) => (c.role === 'organizer' ? (withRole ? 'Organizer' : 'You organize it') : 'Member');
  // With a gathering set, its date gets its own link below the row (PR 7), so the row says the role.
  const detail = (c) => (c.nextId ? role(c) : withRole && nextLabel(c) ? `${role(c)}, ${nextLabel(c)}` : nextLabel(c) || role(c));
  const open = async (c, path) => {
    try {
      await api('POST', '/api/me/switch', { memberId: c.memberId });
      // A full load, so the club's own colors and name come with it.
      location.assign(path);
    } catch (e) {
      status.textContent = e.message;
    }
  };
  // The next gathering, one tap from Home: straight there in this club, or switch first (PR 7).
  const nextLink = (c) => {
    if (!c.nextId) return null;
    const path = `/gatherings/${c.nextId}`;
    const label = `${nextLabel(c).replace('Next:', 'Next gathering:')} ›`;
    return c.current
      ? h('a', { class: 'home-club-next', href: path, 'data-link': true }, label)
      : h('button', { type: 'button', class: 'link-button home-club-next', onclick: () => open(c, path) }, label);
  };
  const row = (c) => {
    const inner = [
      // stoareads.app, on Me: your club with its logo, the only place outside the club it shows (Juno).
      // C1: any club's photo or logo, where its organizer set one, in every row.
      hosted && withRole && c.current && !c.image
        ? h('img', { class: 'home-club-logo', src: '/api/brand/logo.svg?scope=club', alt: '', width: 32, height: 32 })
        : clubTile(c.club, c.image, { cls: 'club-switch-initial', size: 32 }),
      h(
        'span',
        { class: 'home-club-text' },
        h('strong', {}, c.club),
        // When it next meets, one tap from here (PR 2); before the list loads, your role.
        h('span', { class: 'muted' }, detail(c)),
      ),
      h('span', { class: 'home-club-go', 'aria-hidden': 'true' }, '›'),
    ];
    if (c.current) return h('li', {}, h('a', { class: 'home-club', href: clubPath, 'data-link': true }, inner), nextLink(c));
    return h('li', {}, h('button', { type: 'button', class: 'home-club', onclick: () => open(c, '/club') }, inner), nextLink(c));
  };
  list.replaceChildren(row({ club: me.club.name, role: m.role, current: true }));
  yourClubs(m).then((clubs) => {
    const here = clubs.find((c) => c.current) || { club: me.club.name, role: m.role, current: true };
    const others = clubs.filter((c) => !c.current);
    list.replaceChildren(
      row(here),
      ...(config.home
        ? others.length
          ? [
              h(
                'li',
                {},
                h(
                  'a',
                  { class: 'home-club-away', href: config.home.app },
                  `${others.length === 1 ? 'Your other club is' : `Your ${others.length} other clubs are`} on ${new URL(config.home.app).host}`,
                ),
              ),
            ]
          : []
        : others.map(row)),
    );
  });
  return h(
    'section',
    { class: 'card home-clubs', 'aria-labelledby': 'home-clubs-h' },
    h('h2', { id: 'home-clubs-h' }, 'Your clubs'),
    list,
    status,
  );
}

/**
 * To do, across your clubs (app UX sprint, PR 5): votes you haven't cast and gatherings you haven't
 * answered, from /api/me/today. One tap opens it, switching club first when it's another one's.
 * On a club's own address only that club's are listed; the others live on the main app.
 */
export function todayCard(me, { navigate, config = {} }) {
  const list = h('ul', { class: 'home-clubs-list' });
  const status = h('p', { class: 'form-status error', role: 'status', 'aria-live': 'polite' });
  const box = h(
    'section',
    { class: 'card home-clubs home-today', 'aria-labelledby': 'home-today-h', hidden: true },
    h('h2', { id: 'home-today-h' }, 'To do'),
    list,
    status,
  );
  const day = (t, tz) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: tz || undefined });
  const open = async (item) => {
    if (item.current) return navigate(item.path);
    try {
      await api('POST', '/api/me/switch', { memberId: item.memberId });
      location.assign(item.path);
    } catch (e) {
      status.textContent = e.message;
    }
  };
  api('GET', '/api/me/today')
    .then(({ items }) => {
      const shown = config.home ? items.filter((i) => i.current) : items;
      // Nothing to do: no card at all (Juno on the owner's 21:55 note). It starts hidden, so nothing moves. A club's own
      // site keeps its "up to date" line until the owner decides (club-look rule).
      if (!shown.length && !config.home) return box.remove();
      list.replaceChildren(
        ...(shown.length
          ? shown
              .slice(0, 5)
              .map((i) =>
                h(
                  'li',
                  {},
                  h(
                    'button',
                    { type: 'button', class: 'home-club', onclick: () => open(i) },
                    h(
                      'span',
                      { class: 'home-club-text' },
                      h('strong', {}, `${i.kind === 'vote' ? 'Vote' : 'Reply'}: ${i.title}`),
                      h(
                        'span',
                        { class: 'muted' },
                        [
                          config.home ? null : i.club,
                          i.kind === 'vote'
                            ? i.closesAt
                              ? `closes ${day(i.closesAt, i.timezone)}`
                              : null
                            : day(i.startsAt, i.timezone),
                        ]
                          .filter(Boolean)
                          .join(', '),
                      ),
                    ),
                    h('span', { class: 'home-club-go', 'aria-hidden': 'true' }, '›'),
                  ),
                ),
              )
          : [h('li', { class: 'home-today-empty muted' }, 'Nothing to do. You’re up to date.')]),
      );
      box.hidden = false;
    })
    .catch(() => box.remove());
  return box;
}

export function memberHome(me, { render, navigate, config = {} }) {
  const m = me.member;
  const { top, rest } = hostedHome(config, navigate, me) || {
    top: h(
      'section',
      { class: 'porch-head lobby-head home-head' },
      h('p', { class: 'eyebrow' }, `Hi, ${firstName(m.name)}`),
      h('h1', {}, 'Home'),
    ),
    rest: null,
  };
  const books = homeBooks(navigate);
  render(
    top,
    // Your next book first, straight under the hero (SPEC-HOME §1; Juno on the app home), then your clubs and what
    // needs you, then the rating strip.
    books,
    underBooks(
      books,
      clubsCard(me, { config }),
      todayCard(me, { navigate, config }),
      homeNudge(m, { navigate, config }),
      rest,
      // Books picked from your own reading, one tap from Home (PR 7).
      config.forYou
        ? h(
            'p',
            { class: 'home-foryou' },
            h('a', { href: '/for-you', 'data-link': true }, 'For you: picks based on your books ›'),
          )
        : null,
      installCard(),
    ),
  );
}

/** The Club tab with no club yet: the three ways into one, on one page. */
export function noClubPage(me, { render, navigate, config = {} }) {
  const next = (attrs, iconName, title, text) =>
    h(
      'li',
      {},
      h(
        attrs.href ? 'a' : 'button',
        { class: 'lobby-next-link', ...(attrs.href ? { 'data-link': true } : { type: 'button' }), ...attrs },
        h('span', { class: 'lobby-next-icon', 'aria-hidden': 'true' }, icon(iconName)),
        h('span', {}, h('strong', {}, title), h('span', { class: 'muted' }, text)),
      ),
    );
  render(
    h(
      'section',
      { class: 'porch-head lobby-head' },
      h('h1', {}, 'Clubs'),
      h('p', { class: 'lede' }, 'You’re not in a club yet. Start one, join with an invite link, or find one open to anyone.'),
    ),
    h(
      'ul',
      { class: 'lobby-next' },
      next({ href: '/clubs/new' }, 'porch', 'Start a club', 'Name it, then invite your people'),
      next({ onclick: () => openJoin(navigate) }, 'link', 'Join with an invite link', 'Paste the link a member sent you'),
      config.site ? next({ href: '/explore' }, 'compass', 'Explore clubs', 'Public clubs anyone can join') : null,
    ),
  );
}

/**
 * Your clubs (Juno's audit C9): /clubs on stoareads.com, for anyone in a club. Each club with its image, what it is
 * reading and its next date; the club's row opens its home (another club is switched to first, as the menu does).
 */
export async function yourClubsPage(me, { render }) {
  const [clubs, reading] = await Promise.all([
    yourClubs(me.member),
    api('GET', '/api/me/clubs-reading').then(
      (r) => r.clubs || [],
      () => [],
    ),
  ]);
  const read = new Map(reading.map((r) => [r.memberId, r.reading]));
  const status = h('p', { class: 'form-status error', role: 'status', 'aria-live': 'polite' });
  const row = (c) => {
    const book = read.get(c.memberId);
    const next = nextLabel(c);
    const body = [
      clubTile(c.club, c.image, { cls: 'your-club-tile', size: 56 }),
      h(
        'span',
        { class: 'your-club-text' },
        h('strong', { class: 'your-club-name' }, c.club),
        book ? h('span', { class: 'your-club-fact' }, 'Reading ', h('cite', {}, book.title)) : null,
        next ? h('span', { class: 'your-club-fact' }, next) : null,
      ),
      book?.cover
        ? h('img', { class: 'your-club-cover', src: book.cover, alt: '', width: 40, height: 60, loading: 'lazy' })
        : null,
    ];
    return h(
      'li',
      {},
      c.current
        ? h('a', { class: 'your-club', href: `/clubs/${c.clubId}`, 'data-link': true }, ...body)
        : h('button', { type: 'button', class: 'your-club', onclick: () => switchTo(c, status) }, ...body),
    );
  };
  render(
    h(
      'section',
      { class: 'narrow your-clubs-page' },
      h('h1', {}, 'Your clubs'),
      h('ul', { class: 'your-clubs' }, [...clubs].sort((a, b) => Number(b.current) - Number(a.current)).map(row)),
      status,
      h('p', { class: 'your-clubs-more' }, h('a', { href: '/clubs/new', 'data-link': true }, 'Start a club')),
    ),
  );
}

/** "Start a club", on its own page, for anyone signed in (including someone already in a club). */
export async function newClubPage(me, { render, navigate, config = {} }) {
  // Just signed up from "Start a club" on the website: pick up where they left off.
  const query = new URLSearchParams(location.search);
  const welcome = !me.club && query.has('welcome');
  // Started from "Read with a club" on a book (S-005): show the book, and shelve it once the club exists.
  let pick = null;
  if (/^[a-z0-9-]{1,80}$/.test(query.get('pick') || '')) {
    try {
      pick = (await api('GET', `/api/picks/${query.get('pick')}`)).book;
    } catch {}
  }
  if (welcome) history.replaceState(null, '', pick ? `/clubs/new?pick=${pick.id}` : '/clubs/new');
  render(
    h(
      'section',
      { class: 'narrow' },
      h(
        'p',
        { class: 'eyebrow' },
        me.club ? 'Another club' : welcome ? `Welcome, ${firstName(me.member?.name)}` : 'Start a club',
      ),
      h('h1', {}, welcome ? 'Name your club' : me.club ? 'Start another club' : 'Start your club'),
      h(
        'p',
        { class: 'lede' },
        me.club
          ? `You’ll be its organizer, and you stay in ${me.club.name} too. Switch clubs from the Clubs menu.`
          : welcome
            ? 'Your account is ready. Name your club, then you’ll get a link to invite everyone.'
            : 'You’ll be its organizer. Your club gets a home page and a link to invite everyone.',
      ),
      pick
        ? h(
            'div',
            { class: 'club-starts-with' },
            cover({ ...pick, cover: pick.cover }, 'S'),
            h(
              'p',
              {},
              h('span', { class: 'club-starts-label' }, 'Your club starts with'),
              h('strong', {}, pick.title),
              h('span', { class: 'club-starts-by' }, authorList(pick.authors, ' and ')),
              h('span', { class: 'club-starts-note' }, 'It goes on the Shelf, the books up for the next pick.'),
            ),
          )
        : null,
      h('div', { class: 'card' }, startClubForm({ navigate, site: Boolean(config.site), pick })),
      me.club
        ? h(
            'p',
            { class: 'not-now' },
            'Have an invite link instead? ',
            h('a', { href: '/clubs/join', 'data-link': true }, 'Join a club'),
          )
        : h('p', { class: 'not-now' }, h('a', { href: '/', 'data-link': true }, 'Not now, show me books')),
    ),
  );
}
