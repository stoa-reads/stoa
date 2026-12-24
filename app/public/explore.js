// Explore: book clubs that chose to be public, for readers looking for people to read with
// (src/explore.js). Anyone can look; joining takes a Stoa account. A club is private unless its
// organizer makes it public, and a private club is never shown here.
//   /explore        the public clubs, with a search
//   /explore/:id    one club: what it reads, when it meets, and a Join button

import { h, api, ApiError, oneTitle, form, field } from './ui.js';
import { inviteCode } from './invite.js';
import { INVITE_LINE } from './invite-copy.js';
import { BASE } from './base.js';
import { cover } from './cover.js';

import { pendingClub, rememberClub } from './pending-club.js';
import { doorHeld, keepTime, verbD } from './door-hold.js';

export { pendingClub, rememberClub } from './pending-club.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const authorOf = (b) => b.authors?.[0] || '';

/** "Thu, Nov 6" in the club's own time zone (the one its page names); "Thu, Nov 6, 7:00 PM" with the time. */
const day = (ms, timeZone, withTime = false) =>
  keepTime(
    new Date(ms).toLocaleString(undefined, {
      timeZone: timeZone || undefined,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
    }),
  );

/** "Chicago time" from America/Chicago: a hint of where a club is, from the zone it keeps dates in. */
const zoneName = (tz = '') => (tz.includes('/') ? `${tz.split('/').pop().replace(/_/g, ' ')} time` : null);

/** Up to three covers, fanned like books on a table: what it's reading first, then recent reads. */
function coverFan(club) {
  const books = [club.reading, ...club.recent].filter(Boolean).slice(0, 3);
  if (!books.length)
    return h('span', { class: 'explore-fan explore-fan-empty', 'aria-hidden': 'true' }, h('span', {}, initial(club.name)));
  return h(
    'span',
    { class: `explore-fan n${books.length}`, 'aria-hidden': 'true' },
    books.map((b) => cover(b, 'S')),
  );
}

const initial = (name) => (name.trim()[0] || '?').toUpperCase();

function clubCard(club) {
  const facts = [
    plural(club.members, 'member'),
    club.next ? `Meets ${day(club.next.startsAt, club.timezone)}` : club.met ? `Met ${plural(club.met, 'time')}` : null,
    club.next?.online ? 'Online' : null,
  ].filter(Boolean);
  return h(
    'li',
    {},
    h(
      'a',
      { class: 'explore-card', href: `/explore/${club.id}`, 'data-link': true },
      coverFan(club),
      h(
        'span',
        { class: 'explore-card-body' },
        h(
          'strong',
          { class: 'explore-card-name' },
          club.name,
          club.you ? h('span', { class: 'explore-yours' }, 'Your club') : null,
        ),
        club.tagline ? h('span', { class: 'explore-card-tagline' }, club.tagline) : null,
        club.reading
          ? h(
              'span',
              { class: 'explore-card-reading' },
              h('span', { class: 'muted' }, 'Reading '),
              h('em', {}, club.reading.title),
            )
          : null,
        h(
          'span',
          { class: 'explore-card-facts' },
          facts.map((f) => h('span', {}, f)),
        ),
      ),
    ),
  );
}

export function explorePage(me, { render, navigate, config = {} }) {
  // Hidden until there are cards: an empty list still holds its margins, and taking them away when no club came back
  // moved the status up 50px on desktop (R3-114, CLS 0.007).
  const list = h('ul', { class: 'explore-list', 'aria-live': 'polite', hidden: true });
  const status = h('div', { class: 'muted explore-status' }, 'Opening the doors…');
  let asked = 0;
  let drawn = false;

  async function load(q = '') {
    const mine = ++asked;
    try {
      const { clubs } = await api('GET', `/api/explore${q ? `?q=${encodeURIComponent(q)}` : ''}`);
      if (mine !== asked) return;
      list.replaceChildren(...clubs.map(clubCard));
      list.hidden = !clubs.length;
      status.hidden = clubs.length > 0;
      // No public club at all (S-S08): no search to do, so say how people join and give a next step.
      const none = !q && !clubs.length;
      searchField.hidden = none;
      foot.hidden = none;
      // Nothing open (first-five F3, Juno): the head says so plainly, instead of "Clubs open to anyone" over nothing.
      title.textContent = none ? NO_OPEN.title : 'Clubs open to anyone';
      // With nothing open the page is every signed-out club tap's landing (UX-AUDIT-2 R3-17): "Clubs", with no eyebrow.
      eyebrow.hidden = none;
      // Juno's line takes the lede's place, so it sits at the page's usual distance under the h1.
      lede.textContent = none ? NO_OPEN.line : LEDE;
      status.classList.toggle('muted', !none);
      // Already drawn from the server's first paint: keep it, so an invite link being typed isn't wiped.
      if (none && drawn) return;
      drawn = false;
      status.replaceChildren(...(q ? [h('p', {}, `No public club matches “${q}”.`)] : emptyState(me, config, navigate)));
    } catch (e) {
      if (mine !== asked) return;
      status.hidden = false;
      status.textContent = e.message;
    }
  }

  let timer;
  const search = h('input', {
    type: 'search',
    name: 'q',
    placeholder: 'Search by name or topic',
    'aria-label': 'Search public clubs',
    autocomplete: 'off',
    enterkeyhint: 'search',
    oninput: (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => load(e.target.value.trim()), 250);
    },
  });

  const searchField = h('label', { class: 'shelf-find-field explore-search' }, search);
  const foot = h(
    'p',
    { class: 'discover-foot muted' },
    'Most clubs are private and only take people with their invite link. ',
    me && config.site
      ? [
          h('a', { href: '/clubs/join', 'data-link': true }, 'Use an invite link'),
          ' or ',
          h('a', { href: '/clubs/new', 'data-link': true }, 'start a club'),
          '.',
        ]
      : // Signed out, the way in is an account (S-A12).
        !me && config.site
        ? [
            h('a', { href: '/login', 'data-link': true }, 'Sign in'),
            ...(config.inviteOnly
              ? [' to join one.']
              : [' or ', h('a', { href: `${config.site}/start` }, 'create a free account'), ' to join one.']),
          ]
        : null,
  );

  // The server's first paint already said whether any club is open (share.js routeHead): start from it, so the head
  // doesn't read "Clubs open to anyone" for a moment and then "Clubs" (R3-107 follow-up).
  const none = globalThis.document?.querySelector('main .explore-head[data-open="0"]');
  const eyebrow = h('p', { class: 'eyebrow', hidden: Boolean(none) }, 'Explore');
  const title = h('h1', {}, none ? NO_OPEN.title : 'Clubs open to anyone');
  const lede = h('p', { class: 'lede' }, none ? NO_OPEN.line : LEDE);
  if (none) {
    searchField.hidden = foot.hidden = true;
    // The server said no club is open: draw the empty state in its final place now, not after the fetch (R3-114).
    status.classList.remove('muted');
    status.replaceChildren(...emptyState(me, config, navigate));
    drawn = true;
  }
  render(h('section', { class: 'discover-head explore-head' }, eyebrow, title, lede, searchField), list, status, foot);
  load();
}

/** Juno's words for Explore with no open club (first-five F3, then UX-AUDIT-2 R3-17: it reads as Clubs, not a dead end). */
const LEDE = 'These clubs are open to join. See what each is reading and when it meets.';

export const NO_OPEN = {
  title: 'Clubs',
  line: 'Read with friends. A club picks a book, or everyone brings their own, then you meet. No club is open to join yet.',
  badInvite: 'That invite link didn’t work. Ask the person who sent it for a new one.',
};

/**
 * What a visitor sees when no club is public yet: start one, or open the invite a friend sent. Spread into
 * replaceChildren, which writes a null as the text "null", so the parts that don't apply are filtered out (VA1).
 */
export function emptyState(me, config, navigate) {
  // Invite-only, signed out (Juno, R3-112): starting a club needs an invite, so Sign in leads, the invite line under it,
  // and the invite link field stays.
  if (!me && config.inviteOnly)
    return [
      h('p', { class: 'explore-next' }, h('a', { class: 'button', href: '/login', 'data-link': true }, 'Sign in')),
      h('p', { class: 'hint explore-invite-line' }, INVITE_LINE),
      openInvite(navigate),
    ];
  // R3-17: Start a club stands alone; Discover is one tap away in the header, so no book link beside it.
  return [
    h(
      'p',
      { class: 'explore-next' },
      // Signed out, starting a club begins with an account on the site, which then opens the start-a-club form, the
      // same as Discover's "Start a club" (P1 #1). A club's own address keeps its old link until the owner says yes.
      me || !config.site
        ? h('a', { class: 'button', href: '/clubs/new', 'data-link': true }, 'Start a club')
        : h('a', { class: 'button', href: `${config.site}/start${doorHeld() ? '' : '?to=%2Fclubs%2Fnew'}` }, 'Start a club'),
    ),
    openInvite(navigate),
    me ? null : h('p', { class: 'hint' }, 'Have an account? ', h('a', { href: '/login', 'data-link': true }, 'Sign in'), '.'),
  ].filter(Boolean);
}

/**
 * "Invite link" and "Open invite": a full link or just the code. One look at the invite first, so a link that
 * doesn't work says so here, in Juno's words, instead of on a join page; anything else the join page explains.
 */
function openInvite(navigate) {
  const el = form(
    { class: 'explore-invite' },
    [
      field(
        'Invite link',
        h('input', {
          name: 'link',
          required: true,
          autocomplete: 'off',
          autocapitalize: 'off',
          spellcheck: 'false',
          inputmode: 'url',
          enterkeyhint: 'go',
        }),
      ),
      h('button', { type: 'submit', class: 'secondary' }, 'Open invite'),
    ],
    async ({ link }) => {
      const code = inviteCode(link);
      if (!code) throw badInvite();
      try {
        await api('GET', `/api/invite/${code}`);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) throw badInvite(e);
      }
      const to = `/join/${code}`;
      return navigate ? navigate(to) : location.assign(to);
    },
  );
  // The error names the field (form() sets aria-invalid and aria-describedby on it); editing clears both (Juno).
  el.addEventListener('input', (e) => e.target.removeAttribute?.('aria-describedby'));
  return el;
}

/** Juno's "didn't work", naming the link field, so form() marks it. */
const badInvite = (cause) => Object.assign(new Error(NO_OPEN.badInvite, cause ? { cause } : undefined), { field: 'link' });

export async function exploreClubPage(me, id, { render, navigate, config = {}, signInForms }) {
  let club;
  try {
    ({ club } = await api('GET', `/api/explore/${encodeURIComponent(id)}`));
  } catch (e) {
    render(
      h(
        'section',
        { class: 'narrow' },
        h('p', { class: 'eyebrow' }, 'Explore'),
        h('h1', {}, 'This club isn’t open'),
        h('p', { class: 'lede' }, e.message),
        h('p', {}, h('a', { class: 'button', href: '/explore', 'data-link': true }, 'See public clubs')),
      ),
    );
    return;
  }
  // UX-11: on stoareads.com, "Harbour Readers, StoaReads".
  document.title = BASE ? oneTitle(club.name) : `${club.name} on Stoa`;

  const since = new Date(club.since).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const facts = [
    plural(club.members, 'member'),
    club.met ? `Met ${plural(club.met, 'time')}` : null,
    club.read ? `${plural(club.read, 'book')} read` : null,
    club.pickMode === 'organizer'
      ? verbD('Members suggest, an organizer picks', 'Members pitch, an organizer picks')
      : 'Members vote on the next book',
    zoneName(club.timezone),
    `On Stoa since ${since}`,
  ].filter(Boolean);

  render(
    h(
      'section',
      { class: 'narrow explore-club' },
      h(
        'header',
        { class: 'explore-club-head' },
        h('p', { class: 'eyebrow' }, h('a', { href: '/explore', 'data-link': true }, 'Explore clubs')),
        h('h1', {}, club.name),
        club.tagline ? h('p', { class: 'lede' }, club.tagline) : null,
        h(
          'ul',
          { class: 'explore-facts' },
          facts.map((f) => h('li', {}, f)),
        ),
      ),
      joinCard(club, me, { navigate, config, signInForms }),
      club.next || club.reading
        ? h(
            'div',
            { class: 'explore-now' },
            club.reading
              ? h(
                  'section',
                  { class: 'card explore-reading', 'aria-labelledby': 'x-reading' },
                  cover(club.reading, 'M'),
                  h(
                    'div',
                    {},
                    h('h2', { id: 'x-reading', class: 'explore-label' }, 'Reading now'),
                    h('p', { class: 'explore-book' }, club.reading.title),
                    h('p', { class: 'muted' }, authorOf(club.reading)),
                  ),
                )
              : null,
            club.next
              ? h(
                  'section',
                  { class: 'card explore-next', 'aria-labelledby': 'x-next' },
                  h('h2', { id: 'x-next', class: 'explore-label' }, 'Next gathering'),
                  h('p', { class: 'explore-when' }, day(club.next.startsAt, club.timezone, true)),
                  h(
                    'p',
                    { class: 'muted' },
                    club.next.online ? 'Online. Members get the link.' : 'In person. Members see where.',
                  ),
                )
              : null,
          )
        : null,
      club.recent.length
        ? h(
            'section',
            { class: 'explore-recent', 'aria-labelledby': 'x-recent' },
            h('h2', { id: 'x-recent' }, 'What they’ve read'),
            h(
              'ul',
              { class: 'explore-covers' },
              club.recent.map((b) =>
                h(
                  'li',
                  {},
                  cover(b, 'M'),
                  h('span', { class: 'explore-cover-title' }, b.title),
                  h('span', { class: 'muted' }, authorOf(b)),
                ),
              ),
            ),
          )
        : null,
      h('p', { class: 'hint explore-privacy' }, 'Members’ names, the club’s talk and where it meets are only for members.'),
    ),
  );
}

function joinCard(club, me, { navigate, config, signInForms }) {
  const status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  if (me && club.you) {
    const here = me.member?.id === club.you;
    return h(
      'div',
      { class: 'card explore-join is-member' },
      h('p', {}, h('strong', {}, 'You’re in this club.')),
      h(
        'button',
        {
          type: 'button',
          onclick: async () => {
            if (here) return navigate('/club');
            try {
              await api('POST', '/api/me/switch', { memberId: club.you });
              location.assign('/club');
            } catch (e) {
              status.textContent = e.message;
            }
          },
        },
        `Open ${club.name}`,
      ),
      status,
    );
  }
  if (me) {
    return h(
      'div',
      { class: 'card explore-join' },
      h(
        'button',
        {
          type: 'button',
          onclick: async (e) => {
            const button = e.currentTarget;
            button.disabled = true;
            status.textContent = '';
            status.classList.remove('error');
            try {
              await api('POST', `/api/explore/${club.id}/join`);
              pendingClub(); // joined: nothing left to come back to (S-A08)
              // A full load, so the club's own colors and name come with it.
              location.assign(BASE ? '/clubs?joined' : '/me?welcome');
            } catch (err) {
              button.disabled = false;
              status.textContent = err.message;
              status.classList.add('error');
              // Disabling the button dropped focus to the page; put it back where they were (S-A16).
              button.focus();
              if (err instanceof ApiError && err.code === 'member') location.reload();
            }
          },
        },
        `Join ${club.name}`,
      ),
      h(
        'p',
        { class: 'hint' },
        me.club
          ? `You stay in ${me.club.name} too, and switch between your clubs from Home.`
          : 'You’ll see its home page, its shelf and when it meets. You can leave any time.',
      ),
      status,
    );
  }
  // Signed out: an account first, then back here to join.
  const signIn = signInForms
    ? h(
        'details',
        { class: 'join-signin' },
        h('summary', {}, 'Have a Stoa account? Sign in'),
        signInForms({ after: `/explore/${club.id}`, inviteLine: true }),
      )
    : null;
  // Invite-only: the sign-in is the card's one way on, so it starts open (Juno, Dec 2).
  if (signIn && config.inviteOnly) {
    signIn.open = true;
  }
  signIn?.addEventListener('toggle', () => signIn.open && rememberClub(club.id));
  return h(
    'div',
    { class: 'card explore-join' },
    h(
      'p',
      {},
      config.inviteOnly
        ? 'Joining takes a Stoa account. Sign in and you’ll come back here to join.'
        : 'Joining takes a free Stoa account. You’ll come back here to join.',
    ),
    // Invite-only Stoa (Juno, Dec 2): no account on offer; the sign-in below is the one way on, the invite line under it.
    config.site && !config.inviteOnly
      ? h(
          'a',
          { class: 'button', href: `${config.site}/start?club=${club.id}`, onclick: () => rememberClub(club.id) },
          'Create free account',
        )
      : null,
    signIn,
  );
}
