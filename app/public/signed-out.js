// The pages someone sees before they're signed in, and the ways in: the signed-out welcome, a club's door, saving a
// book from stoareads.com, sign-in and its emailed links, joining a club, setting up a Stoa (first-visit weight, step 10).
// A member's first page doesn't need any of it, so it loads when one of these pages opens; with no session cookie the
// server preloads it with the shell (src/share.js), so a newcomer's first page waits for nothing more.
import { audit3Held, door, doorHeld, verbD } from './door-hold.js';
import { goToShelf, shelfPath } from './shelf-name.js';
import { h, api, form, field, avatar, ApiError, authorList } from './ui.js';
import { appName, appTagline } from './brand.js';
import { choice, icon, paths } from './mobile.js';
import { cover } from './cover.js';
import { pendingClub } from './pending-club.js';
import { inviteCode } from './invite.js';
import { safePath } from './safe-path.js';
import { INVITE_LINE, INVITE_NEW_HERE } from './invite-copy.js';
import { BASE, asset, clubHref } from './base.js';
import { readDeviceShelf } from './device-shelf.js';
import {
  SAVE_ID,
  pendingSave,
  pendingFinished,
  SAVE_IDS,
  pendingSaveList,
  pendingRead,
  pendingPath,
  PENDING_FOR,
} from './pending.js';

// The shell's own parts these pages use, handed over once when this module loads (app.js, outMod).
let discoverMod,
  lobbyMod,
  readItMod,
  main,
  landing,
  config,
  TIMEZONE,
  tellNext,
  render,
  signOut,
  DOOR,
  joined,
  doorTo,
  navigate,
  hosted,
  onSite,
  loadMe,
  route,
  PROVIDER_NAMES,
  providerIcon,
  newPasswordField;
export function wire(shell) {
  ({
    discoverMod,
    lobbyMod,
    readItMod,
    main,
    landing,
    config,
    TIMEZONE,
    tellNext,
    render,
    signOut,
    DOOR,
    joined,
    doorTo,
    navigate,
    hosted,
    onSite,
    loadMe,
    route,
    PROVIDER_NAMES,
    providerIcon,
    newPasswordField,
  } = shell);
}

/**
 * A sign-up prompt's button (save, finished, kept, read): Create free account. Invite-only Stoa (Juno, Dec 2): none, as
 * the form's own Sign in is the one button, with the invite line under it (signInForms inviteLine).
 */
export function createOrSignIn(href) {
  if (config?.inviteOnly) return null;
  return h('p', { class: 'save-create' }, h('a', { class: 'button', href }, 'Create free account'));
}

/** The rule over the sign-in under a prompt, while there is an account to make; none when invite-only. */
const orSignIn = () => (config?.inviteOnly ? null : h('p', { class: 'or' }, h('span', {}, 'Already have an account? Sign in')));

/** Under a sign-in, the way to a new account; invite-only, how to get one instead, with no link (Juno, Dec 2). */
function newHere(lead) {
  if (config?.inviteOnly) return h('p', { class: 'auth-switch inline' }, INVITE_NEW_HERE);
  return h(
    'p',
    { class: 'auth-switch' },
    lead,
    h('a', { class: 'button secondary', href: onSite('/start') }, 'Create free account'),
  );
}

/**
 * One site: a club's address someone isn't a member of, or isn't signed in for (SPEC-CLUBS §A7). The same page for a
 * club that exists and one that doesn't: nothing here asks the server about the id. Plain, no card.
 */
export function clubDoor(me) {
  render(
    h(
      'section',
      { class: 'narrow club-door' },
      h('h1', {}, 'This club is for members'),
      h('p', {}, 'If you were invited, open your invite link to join.'),
      h(
        'p',
        {},
        me ? h('a', { href: '/clubs', 'data-link': true }, 'Your clubs') : h('a', { href: DOOR, 'data-link': true }, 'Sign in'),
      ),
    ),
  );
}

// ---- Signed out -------------------------------------------------------------------------------

export function welcome() {
  if (config.site && !config.home) return hostedWelcome();
  if (config.site || config.private) {
    // A hosted Stoa or a private club: no pitch here, just a calm way in. The website does the
    // welcoming on a hosted Stoa; a private club shows its own name.
    const hosted = Boolean(config.site) && !config.home;
    render(
      h(
        'section',
        { class: 'auth', 'aria-labelledby': 'welcome' },
        h(
          'div',
          { class: 'auth-panel' },
          h(
            'header',
            { class: 'auth-head' },
            h('img', { class: 'auth-mark', src: '/api/brand/icon.svg', alt: '', width: 48, height: 48 }),
            // Newcomers land here too (a typed address, a shared link): no "Welcome back" (S-A04).
            h('h1', { id: 'welcome' }, hosted ? 'Sign in to Stoa' : appName()),
            hosted ? null : h('p', { class: 'auth-sub' }, appTagline() || 'Sign in to your book club.'),
          ),
          signInForms(),
        ),
        hosted ? newHere('New to Stoa? ') : null,
        hosted
          ? [
              h('p', { class: 'auth-note' }, 'Joining a club? Open the invite link your organizer sent you.'),
              h('p', { class: 'auth-explore' }, h('a', { href: '/explore', 'data-link': true }, 'Explore clubs')),
            ]
          : newMemberForm(),
        !hosted && config.about ? aboutClub(config.about) : null,
        config.home?.app ? oneAccount() : null,
      ),
    );
    return;
  }
  main.innerHTML = landing;
  main.append(h('div', { class: 'card signin' }, h('h2', {}, 'Already a member?'), signInForms()));
}

// The tour's old words, for the club door while P1 #5 (item D) is held there (door-hold.js).
const TOUR_BEFORE = {
  'Members rank the suggestions; the club picks the next book.': 'Members rank the nominations; the club picks the next book.',
  'A vote: members rank the suggested books': 'A vote: members rank the nominated books',
};

// What a club looks like inside, for the signed-out page (PR 6). Demo data only: a made-up club
// ("Elm Street Readers") seeded locally, never a real member's. Files are in public/img/tour/.
const TOUR = [
  [
    'porch',
    'Home',
    'What’s next for your club, on one page.',
    'A club’s home page: the club, its members and the next gathering',
  ],
  [
    'gathering',
    'Gatherings',
    'The date, the place, the book and who’s coming.',
    'A gathering: date, place, the book and replies',
  ],
  ['shelf', 'Shelf', 'What the club has read, and its next book.', 'The club shelf with an open vote and the next book'],
  ['vote', 'Votes', 'Members rank the suggestions; the club picks the next book.', 'A vote: members rank the suggested books'],
  [
    'book',
    'Books',
    'Each book the club reads, with room for everyone’s review.',
    'A book page in the club: the cover, author and year',
  ],
  ['talk', 'Talk', 'Notes and replies about the book, between gatherings.', 'Members planning the next gathering, with replies'],
];

/** One screenshot, light or dark to match the reader's setting. Below the fold, so lazy. */
function tourShot(name, alt, size = 'phone') {
  const [w, hgt] = size === 'phone' ? [780, 1688] : [1440, 900];
  const shot = (theme) => asset(`/img/tour/${name}-${size}-${theme}.webp`);
  return h(
    'picture',
    {},
    h('source', { srcset: shot('dark'), media: '(prefers-color-scheme: dark)', type: 'image/webp' }),
    h('img', { src: shot('light'), alt, width: w, height: hgt, loading: 'lazy', decoding: 'async' }),
  );
}

/**
 * Signed out on stoareads.app (PR 6, UX-04): the way in first, then a look inside a club. Sign-in stays
 * at the top so it takes no more taps than before.
 */
function hostedWelcome() {
  // The sign-in code is for the few who need it: below the main ways in, not between them.
  const codeLine = h('div', { class: 'auth-code' });
  render(
    h(
      'div',
      { class: 'hosted-welcome' },
      h(
        'section',
        { class: 'auth', 'aria-labelledby': 'welcome' },
        h(
          'div',
          { class: 'auth-panel' },
          h(
            'header',
            { class: 'auth-head' },
            // UX-04: one account for readers and clubs, so the way in names the brand and pitches nothing.
            // The clubs line is the "Joining a club?" note below. Same as stoareads.com/sign-in.
            h('h1', { id: 'welcome' }, 'Sign in to StoaReads'),
          ),
          signInForms({ codeIn: codeLine }),
        ),
        newHere('New here? '),
        h('p', { class: 'auth-note' }, 'Joining a club? Open the invite link your organizer sent you.'),
        h('p', { class: 'auth-explore' }, h('a', { href: '/explore', 'data-link': true }, 'Explore clubs')),
        codeLine,
      ),
      h(
        'section',
        { class: 'tour', 'aria-labelledby': 'tour-title' },
        h('h2', { id: 'tour-title' }, 'Inside a club'),
        h('p', { class: 'tour-note' }, 'An example club with sample members.'),
        h(
          'figure',
          { class: 'tour-wide' },
          tourShot('porch', 'Stoa on a laptop: a club’s home page with the next gathering and the current book', 'desktop'),
        ),
        h(
          'ul',
          // It scrolls sideways on a phone, so it takes keyboard focus and a name (axe scrollable-region-focusable).
          { class: 'tour-list', tabindex: '0', 'aria-label': 'Screens from the example club' },
          TOUR.map(([name, title, caption, alt]) =>
            h(
              'li',
              {},
              h(
                'figure',
                {},
                tourShot(name, verbD(alt, TOUR_BEFORE[alt] ?? alt)),
                h('figcaption', {}, h('strong', {}, title), ' ', verbD(caption, TOUR_BEFORE[caption] ?? caption)),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

/** On a club's own address: the account here is the person's Stoa account, there too. */
function oneAccount() {
  // C-1 (owner, 20:09 UTC Nov 13): the one site is stoareads.com, so the club's door names it, not stoareads.app.
  const site = config.site || config.home.app;
  return h(
    'p',
    { class: 'auth-note' },
    'One account for this club and ',
    h('a', { href: site }, new URL(site).host),
    ': sign in with the same email, password or Google account.',
  );
}

/** Signed in on a club's own address with an account that isn't in the club (yet). */
export function notInThisClub(me) {
  render(
    h(
      'section',
      { class: 'auth', 'aria-labelledby': 'not-here' },
      h(
        'div',
        { class: 'auth-panel' },
        h(
          'header',
          { class: 'auth-head' },
          h('img', { class: 'auth-mark', src: '/api/brand/icon.svg', alt: '', width: 48, height: 48 }),
          h('h1', { id: 'not-here' }, appName()),
          h('p', { class: 'auth-sub' }, `You’re signed in as ${me.member.name}, but you’re not a member here yet.`),
        ),
        inviteForm('This club is invite only. Ask the organizer for the invite link, then open it or paste it here.'),
        h(
          'p',
          { class: 'auth-switch' },
          config.home.app ? [h('a', { href: config.home.app }, `Go to ${new URL(config.home.app).host}`), ', or '] : null,
          h('button', { type: 'button', class: 'link-button', onclick: signOut }, config.home.app ? 'sign out' : 'Sign out'),
        ),
      ),
    ),
  );
}

/** New members of a private club make their account from the invite link the organizer sent. */
function newMemberForm() {
  return h(
    'details',
    { class: 'auth-new' },
    h('summary', {}, 'New member? Create your account'),
    inviteForm('This club is invite only. Paste the invite link from your organizer to set up your account.'),
  );
}

/** A field for an invite link (or its code), opening its join page. */
function inviteForm(hint) {
  return form(
    {},
    [
      hint ? h('p', { class: 'hint' }, hint) : null,
      field(
        'Invite link',
        h('input', {
          name: 'invite',
          required: true,
          autocomplete: 'off',
          spellcheck: 'false',
          placeholder: 'https://…/join/…',
        }),
      ),
      h('button', { type: 'submit', class: 'secondary' }, 'Continue'),
    ],
    async ({ invite }) => {
      const code = inviteCode(invite);
      if (!code) throw new Error('That doesn’t look like an invite link. It ends in /join/ and a code.');
      navigate(`/join/${code}`);
    },
  );
}

/** A private club's About, from the ABOUT setting: plain text, paragraphs split on blank lines. */
function aboutClub(text) {
  return h(
    'section',
    { class: 'auth-about', 'aria-labelledby': 'about-club' },
    h('h2', { id: 'about-club' }, 'About the club'),
    text.split(/\n\s*\n/).map((para) => h('p', {}, para.replace(/\s+/g, ' ').trim())),
  );
}

/** The signed-out ways back in: Google or GitHub, email and password (or an emailed link when email
    is on), and a code from another device. */
export function signInForms({ after = null, save = null, read = null, finished = null, codeIn = null, inviteLine = false } = {}) {
  // On the door, the page Sign in was tapped on (?to=), unless the caller already knows where this goes.
  const to = after ? null : doorTo();
  after = after || to || '/';
  const emailInput = h('input', {
    name: 'email',
    type: 'email',
    autocomplete: 'username',
    inputmode: 'email',
    autocapitalize: 'none',
    spellcheck: 'false',
    required: true,
  });
  const passwordInput = h('input', {
    name: 'password',
    type: 'password',
    autocomplete: 'current-password',
    maxlength: 200,
  });
  passwordInput.id = 'signin-password';
  const forgot = config.email
    ? h(
        'button',
        {
          type: 'button',
          // A club's own site keeps its Nov 11 look: the link beside the Password label (club-look rule).
          class: hosted() ? 'link-button forgot-link' : 'link-button',
          onclick: async (e) => {
            const status = e.target.closest('form').querySelector('.form-status');
            status.classList.remove('error');
            if (!emailInput.value) {
              emailInput.focus();
              status.textContent = 'Type your email first, then choose Forgot password.';
              return;
            }
            try {
              await api('POST', '/api/password/forgot', { email: emailInput.value });
              status.textContent = 'If that email belongs to a member, a link to choose a new password is on its way.';
            } catch (err) {
              status.textContent = err.message;
              status.classList.add('error');
            }
          },
        },
        'Forgot password?',
      )
    : null;
  // No password to hand: an explicit way to get a link by email, not only an empty password field.
  const emailLink = config.email
    ? h(
        'button',
        {
          type: 'button',
          class: 'link-button signin-link',
          onclick: (e) => {
            const f = e.target.closest('form');
            passwordInput.value = '';
            if (!emailInput.value) {
              emailInput.focus();
              const status = f.querySelector('.form-status');
              status.classList.remove('error');
              status.textContent = 'Type your email first, then choose Email me a sign-in link.';
              return;
            }
            f.requestSubmit();
          },
        },
        'Email me a sign-in link instead',
      )
    : null;
  const byPassword = form(
    { class: 'signin-password' },
    [
      field('Email', emailInput),
      h(
        'div',
        { class: 'field' },
        ...(hosted()
          ? [
              h('label', { for: 'signin-password' }, 'Password'),
              passwordInput,
              // On its own 44px row under the field (Juno, Vera's tap-target find, Nov 12).
              forgot,
            ]
          : [h('div', { class: 'label-row' }, h('label', { for: 'signin-password' }, 'Password'), forgot), passwordInput]),
      ),
      h('button', { type: 'submit' }, 'Sign in'),
      emailLink,
    ],
    async ({ email, password }, status) => {
      if (!password) {
        // No password: the emailed link, as before.
        if (!config.email) throw new Error('Type your password, or sign in with a code below.');
        // The emailed link comes back to this page, even opened in another browser (SP08-05).
        const to = after !== '/' ? after : pendingPath.peek();
        await api('POST', '/api/login/email', to ? { email, to } : { email });
        status.textContent = 'If that email belongs to a member, a sign-in link is on its way. It works for an hour.';
        return;
      }
      const res = await api('POST', '/api/login/password', { email, password });
      if (res.choose) {
        history.pushState(null, '', `/auth#choose=${res.choose}`);
        return route();
      }
      navigate(after);
    },
  );
  const byCode = h(
    'details',
    { class: 'signin-code' },
    h('summary', {}, 'Sign in with a code'),
    form(
      {},
      [
        h(
          'p',
          { class: 'hint' },
          'On a device where you’re signed in, open Settings and choose ',
          h('strong', {}, 'Sign in on another device'),
          '. No other device? Ask your organizer for a sign-in link.',
        ),
        field(
          'Sign-in code',
          h('input', {
            name: 'code',
            required: true,
            autocomplete: 'one-time-code',
            autocapitalize: 'characters',
            spellcheck: 'false',
            placeholder: 'ABCD-EFGH',
            maxlength: 11,
          }),
        ),
        h('button', { type: 'submit', class: 'secondary' }, 'Sign in with code'),
      ],
      async ({ code }) => {
        await api('POST', '/api/login', { token: code });
        navigate(after);
      },
    ),
  );
  const providers = providerButtons(
    save
      ? { intent: 'signin', save }
      : read
        ? { intent: 'signin', read }
        : finished
          ? { intent: 'signin', finished }
          : to
            ? { intent: 'signin', to }
            : { intent: 'signin' },
  );
  return h(
    'div',
    { class: 'signin-ways' },
    providers,
    providers ? h('p', { class: 'or' }, h('span', {}, 'or')) : null,
    byPassword,
    // Invite-only Stoa (Juno, Dec 2): under the one Sign in, how a new reader gets in, before Sign in with a code.
    inviteLine && config?.inviteOnly ? h('p', { class: 'auth-note signin-invite' }, INVITE_LINE) : null,
    codeIn ? (codeIn.append(byCode), null) : byCode,
  );
}

/**
 * A book stoareads.com can save: a pick first, else any public catalog book (web sprint G1). null only when
 * both lookups say 404; any other failure (offline, a 5xx) throws, so it is never reported as "not found".
 */
async function savableBook(id) {
  for (const path of [`/api/picks/${id}`, `/api/catalog/${id}`]) {
    try {
      return (await api('GET', path)).book;
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) throw e;
    }
  }
  return null;
}

/** "Couldn't save just now": the lookup or the save failed for a reason other than a missing book. */
function saveFailed(what, again) {
  render(
    h(
      'section',
      { class: 'narrow' },
      h('h1', {}, `Couldn’t save ${what} just now`),
      h('p', { class: 'lede' }, 'Check your connection and try again.'),
      h(
        'p',
        {},
        h('a', { class: 'button', href: again, 'data-link': true }, 'Try again'),
        ' ',
        h('a', { href: shelfPath(), 'data-link': true }, goToShelf()),
      ),
    ),
  );
}

/**
 * Remember a save only once the reader acts on the signed-out save page: a sign-in, a code, Google or
 * "Create free account". Just opening the page (a link from anywhere) remembers nothing, so a later
 * ordinary sign-in can't save books the reader never chose (Forge, #176).
 */
function rememberOnChoice(remember) {
  const panel = main.querySelector('.auth-panel');
  if (!panel) return;
  const once = () => remember();
  panel.addEventListener('click', (e) => e.target.closest('a, button') && once(), true);
  panel.addEventListener('submit', once, true);
}

/** "Save <title>" with one tap: a signed-in visit from a link someone else made writes nothing until then. */
function confirmSave(title, sub, label, onSave) {
  const button = h('button', { class: 'button', type: 'button' }, label);
  button.addEventListener('click', () => {
    button.disabled = true;
    onSave();
  });
  render(
    h(
      'section',
      { class: 'narrow save-confirm' },
      title,
      h('p', { class: 'lede' }, sub),
      h('p', {}, button, ' ', h('a', { href: shelfPath(), 'data-link': true }, goToShelf())),
    ),
  );
}

/** Where on stoareads.com a save came from (?from=/book/x), so the saved note can offer the way back. */
const saveFrom = () => safePath(new URLSearchParams(location.search).get('from') || '') || pendingFrom.take();

/** The page a signed-out save started on, kept across sign-in like pendingSave. */
const pendingFrom = {
  key: 'stoa.save-from',
  put(path) {
    try {
      if (safePath(path || '')) localStorage.setItem(this.key, JSON.stringify({ path, at: Date.now() }));
    } catch {}
  },
  take() {
    try {
      const v = JSON.parse(localStorage.getItem(this.key) || 'null');
      localStorage.removeItem(this.key);
      return v && safePath(v.path) && Date.now() - v.at < pendingSave.ttl ? v.path : null;
    } catch {
      return null;
    }
  },
};

export async function savePage(id, me) {
  const from = saveFrom();
  let book;
  try {
    book = await savableBook(id);
  } catch {
    return saveFailed('that book', `/save/${id}`);
  }
  if (me) {
    // Started here signed out (or in the sign-up that carried it): the reader already chose to save it.
    const chosen = pendingSave.take() === id;
    // A link to a book Stoa no longer lists (G4): say so on the list instead of doing nothing.
    if (!book) return navigate(`${shelfPath()}?missing=1`);
    const save = async () => {
      try {
        // No shelf: a new book goes on Want to read, and one you already have stays where it is.
        await api('POST', '/api/me/books', { title: book.title, authors: book.authors, year: book.year });
        // Record where the save came from (G5). Best-effort; the server records nothing when the reader
        // has turned learning off.
        api('POST', '/api/me/signals', {
          events: [{ kind: 'saved', book: `${book.catalog ? 'w' : 'p'}:${id}`, surface: 'site' }],
        }).catch(() => {});
        return navigate(`${shelfPath()}?saved=${id}${from ? `&from=${encodeURIComponent(from)}` : ''}`);
      } catch {
        return saveFailed(book.title, `/save/${id}`);
      }
    };
    if (chosen) return save();
    return confirmSave(
      h('h1', {}, 'Save ', h('em', {}, book.title), '?'),
      'It goes on Want to read. If it’s already on your list, it stays where it is.',
      'Save to your list',
      save,
    );
  }
  if (!book) {
    history.replaceState(null, '', '/');
    return welcome();
  }
  const back = `/save/${id}`;
  render(
    h(
      'section',
      { class: 'auth', 'aria-labelledby': 'save-title' },
      h(
        'div',
        { class: 'auth-panel' },
        h(
          'header',
          { class: 'auth-head save-head' },
          cover({ ...book, cover: book.cover }, 'M'),
          h('h1', { id: 'save-title' }, 'Save ', h('em', {}, book.title)),
          h(
            'p',
            { class: 'auth-sub' },
            // Invite-only (Juno, Dec 2): no account on offer, so the line says what signing in does.
            config.site && !config.inviteOnly
              ? doorHeld()
                ? 'Create a free account to keep it on your list.'
                : 'A free account keeps it on your list.'
              : 'Sign in to keep it on your list.',
          ),
        ),
        config.site ? createOrSignIn(onSite(`/start?save=${id}`)) : null,
        config.site ? orSignIn() : null,
        signInForms({ after: back, save: id, inviteLine: true }),
      ),
    ),
  );
  rememberOnChoice(() => (pendingSave.put(id), pendingFrom.put(from)));
}

export async function finishedPage(id, me) {
  let book;
  try {
    book = await savableBook(id);
  } catch {
    return saveFailed('that book', `/finished/${id}`);
  }
  if (!book) {
    if (me) return navigate(`${shelfPath()}?missing=1`);
    history.replaceState(null, '', '/');
    return welcome();
  }
  const from = saveFrom();
  if (me) {
    const chosen = pendingFinished.take() === id;
    // Fresh from the server, so a book already on a list moves to Read instead of being added twice.
    const mine = await (await discoverMod()).yourShelfIndex();
    const control = (await readItMod()).readIt(book, mine, { rateLink: true });
    render(
      h(
        'section',
        { class: 'narrow save-confirm finished-confirm' },
        h('h1', {}, 'Mark ', h('em', {}, book.title), ' as read.'),
        h('p', { class: 'lede' }, 'It goes on Read. You can rate it too, and only you see your rating.'),
        control,
        h(
          'p',
          { class: 'finished-links' },
          h('a', { href: shelfPath(), 'data-link': true }, goToShelf()),
          // Every book the app can mark has a page at stoareads.com/book/<id>, so the way back is there even when
          // the reader came through sign-up and the page they started on wasn't carried (Juno, Vera).
          config.site ? h('a', { href: onSite(from || `/book/${id}`) }, 'Back to the book') : null,
        ),
      ),
    );
    if (chosen) control.querySelector('.read-it-button')?.click();
    return;
  }
  const back = `/finished/${id}`;
  render(
    h(
      'section',
      { class: 'auth', 'aria-labelledby': 'finished-title' },
      h(
        'div',
        { class: 'auth-panel' },
        h(
          'header',
          { class: 'auth-head save-head' },
          cover({ ...book, cover: book.cover }, 'M'),
          h('h1', { id: 'finished-title' }, 'Mark ', h('em', {}, book.title), ' as read.'),
          h(
            'p',
            { class: 'auth-sub' },
            config.inviteOnly
              ? 'Sign in to keep track of what you’ve read, here and in the app.'
              : 'A free Stoa account keeps track of what you’ve read, here and in the app.',
          ),
        ),
        config.site ? createOrSignIn(onSite(`/start?finished=${id}`)) : null,
        config.site ? orSignIn() : null,
        signInForms({ after: back, finished: id, inviteLine: true }),
      ),
    ),
  );
  rememberOnChoice(() => (pendingFinished.put(id), pendingFrom.put(from)));
}

export async function saveListPage(ids, me) {
  if (!SAVE_IDS.test(ids)) return navigate(me ? shelfPath() : '/');
  const back = `/save?ids=${ids}`;
  let books;
  try {
    books = (await api('GET', `/api/catalog?ids=${ids}`)).books;
  } catch {
    return saveFailed('your kept books', back);
  }
  const asked = new Set(ids.split(',')).size;
  if (me) {
    const chosen = pendingSaveList.take() === ids;
    if (!books.length) return navigate(`${shelfPath()}?missing=1`);
    const save = async () => {
      const status = h('p', { class: 'lede', role: 'status' }, `Saving ${books.length} books…`);
      render(h('section', { class: 'narrow' }, h('h1', {}, 'Saving your kept books'), status));
      const saved = [];
      const failed = [];
      for (const book of books) {
        try {
          // No shelf: a new book goes on Want to read, and one you already have stays where it is.
          await api('POST', '/api/me/books', { title: book.title, authors: book.authors, year: book.year });
          saved.push(book);
        } catch {
          failed.push(book);
        }
      }
      // One batch for the whole list (at most 50, the signals limit), not one call per book.
      if (saved.length)
        api('POST', '/api/me/signals', {
          events: saved.map((book) => ({ kind: 'saved', book: `${book.pick ? 'p' : 'w'}:${book.id}`, surface: 'site-kept' })),
        }).catch(() => {});
      const done = saved.length;
      if (!failed.length) return navigate(`${shelfPath()}?kept=${done}${asked > done ? `&left=${asked - done}` : ''}`);
      return render(
        h(
          'section',
          { class: 'narrow' },
          h('h1', {}, failed.length === books.length ? 'Couldn’t save your kept books' : `Saved ${done} of ${books.length}`),
          h(
            'p',
            { class: 'lede' },
            `These didn’t save: ${failed.map((b) => b.title).join(', ')}. Check your connection and try again.`,
          ),
          h(
            'p',
            {},
            h('a', { class: 'button', href: back, 'data-link': true }, 'Try again'),
            ' ',
            h('a', { href: shelfPath(), 'data-link': true }, goToShelf()),
          ),
        ),
      );
    };
    if (chosen) return save();
    const left = asked - books.length;
    return confirmSave(
      h('h1', {}, books.length === 1 ? 'Save your kept book?' : `Save your ${books.length} kept books?`),
      `They go on Want to read, and any already on your list stay where they are.${
        left ? ` ${left} couldn’t be found on Stoa’s list, so ${left === 1 ? 'it' : 'they'}’ll be left out.` : ''
      }`,
      books.length === 1 ? 'Save it to your list' : `Save ${books.length} books`,
      save,
    );
  }
  // Nothing in it Stoa lists: say so now, rather than ask for a sign-in to save nothing.
  if (!books.length)
    return render(
      h(
        'section',
        { class: 'narrow' },
        h('h1', {}, 'Nothing to save'),
        h('p', { class: 'lede' }, 'We couldn’t find these books on Stoa’s list, so there’s nothing to save.'),
        config.site ? h('p', {}, h('a', { href: onSite('/') }, 'Back to stoareads.com')) : null,
      ),
    );
  render(
    h(
      'section',
      { class: 'auth', 'aria-labelledby': 'save-list-title' },
      h(
        'div',
        { class: 'auth-panel' },
        h(
          'header',
          { class: 'auth-head' },
          h('h1', { id: 'save-list-title' }, books.length === 1 ? 'Save your kept book' : `Save your ${books.length} kept books`),
          h(
            'p',
            { class: 'auth-sub' },
            config.site && !config.inviteOnly
              ? doorHeld()
                ? 'Sign in and they go on your Stoa list, on any device. New to Stoa? Create a free account in this browser and they’re saved when you first sign in.'
                : 'Sign in and they go on your Stoa list, on any device. New to Stoa? They wait in this browser until you create your account.'
              : 'Sign in and they go on your Stoa list, on any device.',
          ),
        ),
        config.site ? createOrSignIn(onSite(`/start?kept=1`)) : null,
        config.site ? orSignIn() : null,
        // Signed in, Home finishes the save (pendingSaveList): the list is too long for a sign-in ?after=.
        signInForms({ after: '/', inviteLine: true }),
      ),
    ),
  );
  rememberOnChoice(() => pendingSaveList.put(ids));
}

export async function readPage(id, me) {
  let book = null;
  try {
    book = (await api('GET', `/api/picks/${id}`)).book;
  } catch {}
  if (!book) {
    pendingRead.take();
    history.replaceState(null, '', '/');
    return me ? navigate('/') : welcome();
  }
  if (me) {
    pendingRead.take();
    // Just signed up to read this book: the same welcome as a plain sign-up (qa-j2 F8).
    const fresh = new URLSearchParams(location.search).has('welcome');
    if (!me.club) return navigate(`/clubs/new?pick=${id}${fresh ? '&welcome' : ''}`);
    if (fresh) history.replaceState(null, '', `/read/${id}`);
    return render(
      h(
        'section',
        { class: 'narrow read-with' },
        h(
          'header',
          { class: 'read-head' },
          cover({ ...book, cover: book.cover }, 'M'),
          h('h1', {}, 'Read ', h('em', {}, book.title), ' with a club'),
        ),
        h('p', { class: 'lede' }, `${authorList(book.authors, ' and ')}, ${book.yearLabel}. Where should it go?`),
        book.questions?.length
          ? h('p', { class: 'muted' }, 'Stoa’s three questions for it come too, ready for your gathering.')
          : null,
        h(
          'ul',
          { class: 'sheet-list read-choices' },
          choice({
            icon: icon('porch'),
            text: `Suggest it to ${me.club.name}`,
            detail: 'It goes on the Shelf, the books up for the next pick',
            href: `/shelf/nominate?pick=${id}`,
          }),
          choice({
            icon: icon('plus'),
            text: 'Start a new club with it',
            detail: `You stay in ${me.club.name} too`,
            href: `/clubs/new?pick=${id}`,
          }),
        ),
      ),
    );
  }
  pendingRead.put(id);
  render(
    h(
      'section',
      { class: 'auth', 'aria-labelledby': 'read-title' },
      h(
        'div',
        { class: 'auth-panel' },
        h(
          'header',
          { class: 'auth-head save-head' },
          cover({ ...book, cover: book.cover }, 'M'),
          h('h1', { id: 'read-title' }, 'Read ', h('em', {}, book.title), ' with a club'),
          h(
            'p',
            { class: 'auth-sub' },
            config.inviteOnly
              ? 'Sign in and name your club. The book goes on its Shelf, the books up for the next pick.'
              : book.questions?.length
                ? 'Make a free account and name your club. The book goes on its Shelf, the books up for the next pick, with Stoa’s three questions for it.'
                : 'Make a free account and name your club. The book goes on its Shelf, the books up for the next pick.',
          ),
        ),
        config.site ? createOrSignIn(onSite(`/start?read=${id}`)) : null,
        config.site ? orSignIn() : null,
        signInForms({ after: `/read/${id}`, read: id, inviteLine: true }),
      ),
    ),
  );
}

/** "Continue with Google" style buttons, one for each provider this Stoa has keys for. */
function providerButtons(query, verb = 'Continue') {
  const providers = (config.providers || []).filter((p) => PROVIDER_NAMES[p]);
  if (!providers.length) return null;
  return h(
    'div',
    { class: 'providers' },
    providers.map((p) =>
      h(
        'a',
        { class: `button provider provider-${p}`, href: `/api/auth/${p}/start?${new URLSearchParams(query)}` },
        providerIcon(p),
        `${verb} with ${PROVIDER_NAMES[p]}`,
      ),
    ),
  );
}

const AUTH_PROBLEMS = {
  off: 'Signing in that way isn’t set up here.',
  cancelled: 'Signing in was cancelled. Nothing changed.',
  state: 'That sign-in took too long, or finished in a different browser from the one it started in. Please try again.',
  provider: 'We couldn’t confirm your account. Please try again in a minute.',
  'no-member':
    'No club here knows that account’s email address. If you have an invite link, open it to join. Already a member under another address? Sign in that way, then connect this account in Settings.',
  'no-email': 'That account has no verified email address we can use. Verify one there, or sign in another way.',
  invite: 'This invite link doesn’t work. It may have expired or been replaced. Ask your organizer for a new one.',
  'invite-only': 'Stoa is invite-only for now. Ask a member for an invite link, then open it to join.',
  'invite-used': 'That invite link has been used or cancelled. Ask the person who sent it for a new one.',
  'signed-out': 'Sign in first, then connect the account in Settings.',
  ticket: 'Starting your club took too long. Please fill in the form again.',
  taken: 'Another member of this club already signs in with that account.',
  unknown: 'Something went wrong. Please try again.',
};

/** Where Google and GitHub send people back to when signing in needs a word or a choice. */
export async function authPage() {
  const params = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', '/auth'); // keep one-time tokens out of history
  const page = (title, ...children) => render(h('section', { class: 'narrow' }, h('h1', {}, title), ...children));

  if (params.get('linked')) {
    const name = PROVIDER_NAMES[params.get('linked')] || 'Your account';
    return page(
      `${name} is connected`,
      h('p', { class: 'lede' }, `Next time, sign in with ${name}: no email or code needed.`),
      h('p', {}, h('a', { href: '/settings', 'data-link': true }, 'Back to Settings')),
    );
  }

  const token = params.get('choose');
  if (token) {
    let choices;
    try {
      ({ choices } = await api('POST', '/api/auth/choose', { token }));
    } catch (e) {
      return page(door('That didn’t work'), h('p', { class: 'lede' }, e.message));
    }
    const status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
    return page(
      'Which club?',
      h('p', { class: 'lede' }, 'You belong to more than one club here. Choose one to open.'),
      h(
        'ul',
        { class: 'club-choices' },
        choices.map((c) =>
          h(
            'li',
            {},
            h(
              'button',
              {
                type: 'button',
                class: 'secondary',
                onclick: async () => {
                  try {
                    await api('POST', '/api/auth/choose', { token, memberId: c.id });
                    // Signed in from an invite page: back to it, to join as yourself.
                    const invite = pendingInvite();
                    navigate(invite ? `/join/${invite}` : '/');
                  } catch (e) {
                    status.textContent = e.message;
                    status.classList.add('error');
                  }
                },
              },
              h('strong', {}, c.club),
              h('span', { class: 'muted' }, ` as ${c.name}`),
            ),
          ),
        ),
      ),
      status,
    );
  }

  const code = params.get('error') || 'unknown';
  const again =
    code === 'ticket' && config.site
      ? h('a', { href: onSite('/start') }, 'Start a club')
      : h('a', { href: '/', 'data-link': true }, 'Back to sign in');
  // A short public reason code from the server (such as invalid_client), for whoever fixes it.
  const why = /^[a-z0-9_-]{1,40}$/.test(params.get('why') || '') ? params.get('why') : null;
  return page(
    door('That didn’t work'),
    h('p', { class: 'lede' }, AUTH_PROBLEMS[code] || AUTH_PROBLEMS.unknown),
    why ? h('p', { class: 'muted' }, `Reason: ${why}`) : null,
    h('p', {}, again),
  );
}

export function setupPage(needsToken) {
  render(
    h(
      'section',
      { class: 'narrow' },
      h('p', { class: 'eyebrow' }, `Welcome to ${appName()}`),
      h('h1', {}, 'Start your club'),
      h('p', { class: 'lede' }, 'Name your club and yourself. You can invite everyone next.'),
      form(
        { class: 'card' },
        [
          field('Club name', h('input', { name: 'clubName', required: true, maxlength: 80, placeholder: 'Thursday Readers' })),
          field(
            'Tagline',
            h('input', { name: 'tagline', maxlength: 140, placeholder: 'Good books and good talk, once a month' }),
            'Optional',
          ),
          field('Your name', h('input', { name: 'name', required: true, maxlength: 60, autocomplete: 'name' })),
          field(
            'Your email',
            h('input', { name: 'email', type: 'email', autocomplete: 'email' }),
            config.email
              ? 'Optional. Used only to send you sign-in links and reminders.'
              : 'Optional. With a password, lets you sign in on another device.',
          ),
          newPasswordField(),
          needsToken
            ? field(
                'Setup code',
                h('input', { name: 'setupToken', required: true }),
                'The SETUP_TOKEN this Stoa was deployed with.',
              )
            : null,
          h('button', { type: 'submit' }, 'Start the club'),
        ],
        async (data) => {
          passwordWithEmail(data);
          await api('POST', '/api/setup', { ...data, timezone: TIMEZONE });
          navigate('/');
        },
      ),
    ),
  );
}

export async function newClubPage(me) {
  return (await lobbyMod()).newClubPage(me, { render, navigate, config });
}

/** Joining another club while in one: paste its invite link (opening the link itself works too). */
export function joinAnotherPage(me) {
  render(
    h(
      'section',
      { class: 'narrow' },
      // Dead-ends walk (Nov 14): someone in no club reaches this from the menu's "Join with an invite link" and from
      // Explore, so it reads as joining a first club for them rather than sending them to a page with no way in.
      h('p', { class: 'eyebrow' }, me.club ? 'Another club' : 'Clubs'),
      h('h1', {}, me.club ? 'Join another club' : 'Join a club'),
      h(
        'p',
        { class: 'lede' },
        me.club
          ? `Open the invite link a member sent you, or paste it here. You stay in ${me.club.name} too, and switch between your clubs from Home.`
          : 'Open the invite link a member sent you, or paste it here.',
      ),
      h('div', { class: 'card' }, inviteForm()),
      h(
        'p',
        { class: 'not-now' },
        'No invite? ',
        h('a', { href: '/explore', 'data-link': true }, 'Explore clubs open to anyone'),
        ', or ',
        h('a', { href: '/clubs/new', 'data-link': true }, 'start one'),
        '.',
      ),
    ),
  );
}

// An invite opened while signed out, waiting for a sign-in that may come back by an emailed link.
const PENDING_INVITE = 'stoa:invite';

function rememberInvite(code) {
  try {
    localStorage.setItem(PENDING_INVITE, JSON.stringify({ code, at: Date.now() }));
  } catch {
    // Private browsing: they can open the invite link again after signing in.
  }
}

/** The invite to go back to after signing in, at most once and within the hour. */
function pendingInvite() {
  try {
    const saved = JSON.parse(localStorage.getItem(PENDING_INVITE) || 'null');
    localStorage.removeItem(PENDING_INVITE);
    return saved && Date.now() - saved.at < PENDING_FOR && /^[A-Za-z0-9]+$/.test(saved.code) ? saved.code : null;
  } catch {
    return null;
  }
}

export async function joinPage(code, me = null) {
  let invite;
  try {
    // A mangled link (/join/abc-def, /join#) gets the same page as an expired one (S-A12).
    if (!/^[A-Za-z0-9]+$/.test(code)) throw Object.assign(new Error('Not found'), { status: 404 });
    invite = await api('GET', `/api/invite/${encodeURIComponent(code)}`);
  } catch (e) {
    // Unknown, expired or removed alike (src/club.js INVITE_GONE): the page never tells them apart.
    const gone = e.status === 404;
    render(
      h(
        'section',
        { class: 'narrow invite-gone' },
        h('h1', {}, gone ? 'This invite link doesn’t work' : 'Something went wrong'),
        h(
          'p',
          { class: 'lede' },
          gone ? 'It may be incomplete, expired or replaced. Ask your organizer to send it again.' : e.message,
        ),
        me
          ? h('p', {}, h('a', { class: 'button secondary', href: '/', 'data-link': true }, 'Back home'))
          : h(
              'p',
              { class: 'invite-gone-actions' },
              h('a', { class: 'button', href: '/', 'data-link': true }, 'Sign in'),
              config.site && !config.home
                ? h('a', { href: '/explore', 'data-link': true }, 'Explore clubs open to anyone')
                : null,
            ),
      ),
    );
    return;
  }
  const others = invite.members === 1 ? '1 member has' : `${invite.members} members have`;
  // F13 (club-e2e): "Started by Noah Reyes." for a club of one, "{n} members so far." after; held club addresses keep
  // "{n} members have joined."
  const joinedLine = audit3Held()
    ? `${others} joined.`
    : invite.members === 1 && invite.startedBy
      ? `Started by ${invite.startedBy}.`
      : `${invite.members} ${invite.members === 1 ? 'member' : 'members'} so far.`;
  if (me && invite.you) {
    // Already a member (opening the old invite link again): nothing to join.
    const here = invite.you === 'here';
    render(
      h(
        'section',
        { class: 'narrow' },
        h('p', { class: 'eyebrow' }, 'Your club'),
        h('h1', {}, `You’re already in ${invite.club.name}`),
        h(
          'p',
          { class: 'lede' },
          here
            ? 'This is the invite link for your club. Share it with anyone you’d like to bring along.'
            : invite.switchTo
              ? 'It’s one of your clubs. Open it here; your other clubs stay on Home.'
              : 'You’re in it with this email. To open it, sign out, then sign in and choose it.',
        ),
        here
          ? h('p', {}, h('a', { class: 'button', href: paths(hosted()).club, 'data-link': true }, 'Open the club'))
          : invite.switchTo
            ? h(
                'p',
                {},
                h(
                  'button',
                  {
                    type: 'button',
                    onclick: async () => {
                      await api('POST', '/api/me/switch', { memberId: invite.switchTo });
                      // A full load, so the club's own colors and name come with it.
                      location.assign(paths(hosted()).club);
                    },
                  },
                  `Open ${invite.club.name}`,
                ),
              )
            : h(
                'p',
                {},
                h(
                  'button',
                  {
                    type: 'button',
                    onclick: signOut,
                  },
                  'Sign out',
                ),
              ),
      ),
    );
    return;
  }
  if (me) {
    // Signed in already: join as yourself, no form to fill in.
    pendingInvite(); // back here after signing in: nothing left to come back to
    const m = me.member;
    render(
      h(
        'section',
        { class: 'narrow' },
        h('p', { class: 'eyebrow' }, 'You’re invited'),
        h('h1', {}, `Join ${invite.club.name}`),
        invite.club.tagline ? h('p', { class: 'lede' }, invite.club.tagline) : null,
        h('p', {}, joinedLine),
        form(
          { class: 'card join-as' },
          [
            h(
              'div',
              { class: 'join-as-who' },
              avatar(m, 44),
              h(
                'p',
                {},
                h('span', { class: 'muted' }, 'Joining as'),
                h('strong', {}, m.name),
                m.email ? h('span', { class: 'muted' }, m.email) : null,
              ),
            ),
            h('button', { type: 'submit' }, `Join ${invite.club.name}`),
            me.club ? h('p', { class: 'hint' }, `You stay in ${me.club.name} too. Switch clubs from the Clubs menu.`) : null,
          ],
          async () => {
            await api('POST', '/api/join', { code });
            joined();
          },
        ),
        h(
          'p',
          { class: 'hint' },
          'Not you? ',
          h(
            'button',
            {
              type: 'button',
              class: 'link-button',
              onclick: async () => {
                await api('POST', '/api/logout');
                route();
              },
            },
            'Sign out',
          ),
          ' and join as someone else.',
        ),
      ),
    );
    return;
  }
  // Members on a new device often tap the old invite link: give them a way in from here.
  // Someone with a Stoa account (in another club, say) signs in here and comes back to join as themself.
  const signIn = h(
    'details',
    { class: 'join-signin' },
    h('summary', {}, config.site ? 'Already have a Stoa account? Sign in' : 'Already in this club? Sign in'),
    signInForms({ after: `/join/${code}` }),
  );
  signIn.addEventListener('toggle', () => signIn.open && rememberInvite(code));
  render(
    h(
      'section',
      { class: 'narrow' },
      h('p', { class: 'eyebrow' }, 'You’re invited'),
      h('h1', {}, `Join ${invite.club.name}`),
      invite.club.tagline ? h('p', { class: 'lede' }, invite.club.tagline) : null,
      h('p', {}, joinedLine),
      providerButtons({ intent: 'join', invite: code }, 'Join'),
      config.providers?.length
        ? h('p', { class: 'or' }, h('span', {}, sameJoin() ? 'or use your email' : 'or join with your name'))
        : null,
      form(
        { class: 'card' },
        [
          field('Your name', h('input', { name: 'name', required: true, maxlength: 60, autocomplete: 'name' })),
          sameJoin()
            ? field(
                'Your email',
                h('input', {
                  name: 'email',
                  type: 'email',
                  autocomplete: 'email',
                  required: true,
                  // Once there's text, the error no longer describes the field (Juno, #423).
                  oninput: (e) => {
                    const ids = (e.target.getAttribute('aria-describedby') || '').split(' ');
                    const kept = ids.filter((id) => id && !id.startsWith('s-'));
                    if (kept.length !== ids.filter(Boolean).length) e.target.setAttribute('aria-describedby', kept.join(' '));
                  },
                }),
                'For sign-in links and reminders. Never shared, never sold.',
              )
            : field(
                'Your email',
                h('input', { name: 'email', type: 'email', autocomplete: 'email' }),
                config.email
                  ? 'Optional. Lets you sign in on another device and get reminders.'
                  : 'Optional. With a password, lets you sign in on another device.',
              ),
          newPasswordField(),
          h('button', { type: 'submit' }, 'Join the club'),
          // The same agreement the StoaReads sign-up shows, for people who join straight from an invite.
          config.site
            ? h(
                'p',
                { class: 'hint' },
                'By joining you agree to the ',
                h('a', { href: onSite('/terms') }, 'terms'),
                ' and ',
                h('a', { href: onSite('/privacy') }, 'privacy policy'),
                '.',
              )
            : null,
        ],
        async (data) => {
          // The form skips the browser's own checks, so the required email is checked here, before anything is sent.
          if (sameJoin() && !String(data.email || '').trim())
            throw Object.assign(new Error('Enter your email to join.'), { field: 'email' });
          passwordWithEmail(data);
          try {
            await api('POST', '/api/join', { ...data, code });
          } catch (e) {
            // Already a member (a new phone, the old invite link), or already has a Stoa account
            // elsewhere: sign in right here instead, then join as yourself.
            if (!(e instanceof ApiError) || e.status !== 409) throw e;
            signIn.open = true;
            const email = signIn.querySelector('input[name=email]');
            if (email && data.email) email.value = data.email;
            signIn.querySelector('input[name=password]')?.focus();
            throw new Error(
              e.code === 'sign-in'
                ? 'You already have a Stoa account with that email. Sign in below, then join as yourself.'
                : 'That email is already in this club. Sign in below.',
              { cause: e },
            );
          }
          joined();
        },
      ),
      signIn,
    ),
  );
}

/**
 * Joining reads the same from either door (PROPOSAL-CLUBS-CONNECTED item 3): "Join the club", email required with one
 * help line, Google where it's set up. On a club's own address (cltbb.com) it waits for the owner's yes: set this true then.
 */
const SAME_JOIN_ON_CLUB_SITES = true;
const sameJoin = () => (SAME_JOIN_ON_CLUB_SITES || !config.home) && Boolean(config.email);

/**
 * Without email, an email on its own is no way back in: no link can be sent to it (SP08-08). So
 * joining or setting up with an email needs a password too. A name alone still joins, and an
 * organizer can copy that member a sign-in link.
 */
function passwordWithEmail(data) {
  if (!config.email && data.email?.trim() && !data.password)
    throw new Error(
      'Password needed with an email. This Stoa can’t send email, so your email and password are how you sign back in.',
    );
}

/** Where the "reset your password" email lands. */
export async function resetPasswordPage() {
  const token = location.hash.slice(1);
  history.replaceState(null, '', '/reset-password'); // keep the one-time token out of history
  // A used, expired or missing link says so before anyone types a new password (S-A05).
  const works =
    token &&
    (await api('POST', '/api/password/reset/check', { token }).then(
      () => true,
      () => false,
    ));
  if (!works) {
    render(
      h(
        'section',
        { class: 'narrow' },
        h('h1', {}, 'This reset link doesn’t work'),
        h(
          'p',
          { class: 'lede' },
          'It expired or was already used. On the sign-in page, choose “Forgot password?” for a new one.',
        ),
        h('p', {}, h('a', { class: 'button', href: '/', 'data-link': true }, 'Go to sign in')),
      ),
    );
    return;
  }
  render(
    h(
      'section',
      { class: 'narrow' },
      h('h1', {}, 'Choose a new password'),
      h('p', { class: 'lede' }, 'You’ll be signed in here, and signed out everywhere else.'),
      form(
        { class: 'card' },
        [
          h('input', { type: 'email', name: 'username', autocomplete: 'username', hidden: true }),
          newPasswordField('New password', 'At least 8 characters.'),
          h('button', { type: 'submit' }, 'Save and sign in'),
        ],
        async ({ password }) => {
          await api('POST', '/api/password/reset', { token, password });
          tellNext('Your password is changed, and you’re signed out everywhere else.');
          navigate('/');
        },
      ),
    ),
  );
}

export async function loginPage() {
  const token = location.hash.slice(1);
  const query = new URLSearchParams(location.search);
  const start = query.get('next') === 'start';
  const save = SAVE_ID.test(query.get('save') || '') ? query.get('save') : null;
  const read = SAVE_ID.test(query.get('read') || '') ? query.get('read') : null;
  const finished = !save && !read && SAVE_ID.test(query.get('finished') || '') ? query.get('finished') : null;
  // Signed up from a public club's page (S-A07): back to that club, to join it.
  const joining = /^[A-Za-z0-9]{6,40}$/.test(query.get('club') || '') ? query.get('club') : null;
  // The page they asked for the link from, carried in the emailed link itself (SP08-05).
  const to = query.get('to');
  const back = safePath(to) && to !== '/' ? to : null;
  history.replaceState(null, '', '/login'); // keep the one-time token out of history
  const onward = () => {
    const invite = pendingInvite();
    const remembered = pendingClub(); // used or not, it's done with once someone signs in
    const club = joining || (!save && !read && !finished && !start && !invite ? remembered : null);
    return save
      ? `/save/${save}`
      : finished
        ? `/finished/${finished}`
        : read
          ? `/read/${read}?welcome`
          : start
            ? '/clubs/new?welcome'
            : invite
              ? `/join/${invite}`
              : club
                ? `/explore/${club}`
                : back
                  ? (pendingPath.take(), back)
                  : '/';
  };
  try {
    const signed = await api('POST', '/api/login', { token });
    // A brand-new account with nothing else in mind starts with its first run: subjects, a few ratings, then Home
    // (SPEC-PRE-SPRINT §I.1, Vera S1). New means made in the last 15 minutes, so an emailed link opened later doesn't.
    const fresh = !signed.club && Date.now() - (signed.member?.joinedAt || 0) < 15 * 60 * 1000;

    // A real sign-in that carried a save (sign-up or an emailed link): the reader chose it, so it saves
    // without another tap. An already-signed-in visit to this link gets the tap.
    if (save) pendingSave.put(save);
    if (finished) pendingFinished.put(finished);
    // A reader who arrives with books on this phone has nothing to set up first (SPEC-FIRST-FIVE §3.5).
    const to = onward();
    const next = fresh && to === '/' && !(BASE && readDeviceShelf().length) ? '/welcome/subjects' : to;
    // One site: the header is the server's, drawn signed out for this page and never redrawn here, so the onward page
    // is loaded fresh to get the signed-in one (Juno, #400). "/" there is the door, which goes on from there signed in.
    if (BASE) return location.replace(clubHref(next === '/' ? DOOR : next));
    navigate(next);
  } catch (e) {
    // The same link opened again while still signed in (SP08-04): carry on, it isn't a failure.
    if (await loadMe().catch(() => null)) {
      tellNext('You’re already signed in.');
      return navigate(onward());
    }
    render(
      h(
        'section',
        { class: 'narrow' },
        h('h1', {}, door('That link didn’t work')),
        h('p', { class: 'lede' }, e.message),
        h('p', {}, h('a', { class: 'button', href: '/', 'data-link': true }, 'Back to sign in')),
      ),
    );
  }
}

export async function confirmEmailPage() {
  // A link opened before signing in comes back here afterwards, its token kept in this tab only.
  let token = location.hash.slice(1);
  try {
    token ||= sessionStorage.getItem('stoa.confirm') || '';
    sessionStorage.removeItem('stoa.confirm');
  } catch {}
  history.replaceState(null, '', '/confirm-email');
  try {
    const { email } = await api('POST', '/api/email/confirm', { token });
    render(
      h(
        'section',
        { class: 'narrow' },
        h('h1', {}, 'Email confirmed'),
        h('p', { class: 'lede' }, `Sign-in links and reminders now go to ${email}.`),
        h('p', {}, h('a', { href: paths(hosted()).club, 'data-link': true }, 'Go to your club')),
      ),
    );
  } catch (e) {
    // A signed-in account's new address is confirmed only on a device signed in to it (SP-08).
    const signIn = e.status === 401;
    if (signIn) {
      try {
        sessionStorage.setItem('stoa.confirm', token);
      } catch {}
      pendingPath.put('/confirm-email');
    }
    render(
      h(
        'section',
        { class: 'narrow' },
        h('h1', {}, signIn ? 'Sign in to finish' : door('That link didn’t work')),
        h('p', { class: 'lede' }, e.message),
        signIn ? h('p', {}, h('a', { class: 'button', href: '/', 'data-link': true }, 'Sign in')) : null,
      ),
    );
  }
}

// New emails link /unsubscribe#<token>&kind=<kind>: the token stays out of server logs and Referer headers.
export async function unsubscribeLinkPage() {
  // Once read, the token leaves the address bar and location.href (Forge on #459). It stays in this entry's history
  // state, so a reload or a restored tab still opens the page (Juno on #464); it never reaches a URL, Referer or log.
  const raw = location.hash.slice(1) || (typeof history.state?.unsub === 'string' ? history.state.unsub : '');
  if (location.hash) history.replaceState({ ...(history.state || {}), unsub: raw }, '', '/unsubscribe');
  const [token = '', ...rest] = raw.split('&');
  if (/^[A-Za-z0-9]{32}$/.test(token)) return await unsubscribePage(token, new URLSearchParams(rest.join('&')).get('kind'));
  return render(
    h(
      'section',
      { class: 'narrow' },
      h('h1', {}, door('That link didn’t work')),
      h('p', { class: 'lede' }, 'Open the link from the email again, or choose your emails in Settings.'),
    ),
  );
}

// From the link at the bottom of a club email: stop that kind of email, or all of them, without
// signing in. Nothing changes until a button is pressed, so link checkers in mail apps can't do it.
export async function unsubscribePage(token, kind = new URLSearchParams(location.search).get('kind')) {
  const q = kind ? `?kind=${encodeURIComponent(kind)}` : '';
  let state;
  try {
    state = await api('GET', `/api/unsubscribe/${token}${q}`);
  } catch (e) {
    return render(
      h('section', { class: 'narrow' }, h('h1', {}, door('That link didn’t work')), h('p', { class: 'lede' }, e.message)),
    );
  }
  // The first name, as the emails greet (SPEC-CLUB-EMAILS §3; Vera B on #552).
  // With no name, no greeting (Juno on #464).
  const first = (state.name || '').trim().split(/\s+/)[0];
  const hi = first ? `Hi ${first}. ` : '';
  const settingsLine = h(
    'p',
    {},
    'To choose exactly which emails you get, sign in and open ',
    h('a', { href: '/settings', 'data-link': true }, 'Settings'),
    '.',
  );
  const act = async (path, all) => {
    state = await api('POST', `/api/unsubscribe/${token}${path}${all ? '' : q}`);
    done(all, path === '');
  };
  const button = (label, onclick, cls) => h('button', { type: 'button', class: cls, onclick }, label);

  function ask() {
    render(
      h(
        'section',
        { class: 'narrow' },
        h('p', { class: 'eyebrow' }, state.club),
        h('h1', {}, 'Fewer emails'),
        h(
          'p',
          { class: 'lede' },
          state.kindLabel
            ? `${hi}Stop getting “${state.kindLabel.toLowerCase()}” emails from ${state.club}?`
            : `${hi}Stop all club emails from ${state.club}?`,
        ),
        h(
          'div',
          { class: 'actions' },
          state.kindLabel ? button('Stop these emails', () => act('', false)) : null,
          button(`Stop all emails from ${state.club}`, () => act('', true), state.kindLabel ? 'secondary' : null),
        ),
        h('p', { class: 'hint unsub-hint' }, 'Sign-in links you ask for still come.'),
        settingsLine,
      ),
    );
  }

  function done(all, stopped) {
    const what = all ? `club emails from ${state.club}` : `“${state.kindLabel.toLowerCase()}” emails`;
    render(
      h(
        'section',
        { class: 'narrow' },
        h('p', { class: 'eyebrow' }, state.club),
        h('h1', {}, stopped ? 'Done' : 'Back on'),
        h('p', { class: 'lede' }, stopped ? `You won’t get ${what} any more.` : `You’ll get ${what} again.`),
        h(
          'div',
          { class: 'actions' },
          button(stopped ? 'Undo' : 'Stop them again', () => act(stopped ? '/undo' : '', all), 'secondary'),
        ),
        settingsLine,
      ),
    );
  }

  ask();
}

// For the person who runs this Stoa: sign an organizer back in when email isn't set up.
export function recoverPage() {
  const result = h('div', { class: 'recover-links' });
  render(
    h(
      'section',
      { class: 'narrow' },
      h('p', { class: 'eyebrow' }, 'For whoever runs this Stoa'),
      h('h1', {}, 'Sign an organizer back in'),
      h(
        'p',
        { class: 'lede' },
        'Use the RECOVERY_TOKEN (or SETUP_TOKEN) this Stoa was deployed with. You get a sign-in link that works once, for an hour.',
      ),
      form(
        { class: 'card' },
        [
          field('Recovery code', h('input', { name: 'recoveryToken', type: 'password', required: true, autocomplete: 'off' })),
          field('Their email', h('input', { name: 'email', type: 'email' }), 'Or leave it empty and give an organizer’s name.'),
          field('Or their name', h('input', { name: 'name', maxlength: 60 })),
          h('button', { type: 'submit' }, 'Make a sign-in link'),
        ],
        async (data) => {
          const { links } = await api('POST', '/api/recover', data);
          result.replaceChildren(
            h(
              'ul',
              {},
              links.map((l) =>
                h('li', {}, `${l.name}, ${l.club}: `, h('a', { href: l.url }, 'sign in'), ' ', h('code', {}, l.url)),
              ),
            ),
          );
        },
      ),
      result,
    ),
  );
}
