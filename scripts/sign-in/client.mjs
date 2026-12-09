// The light sign-in page (SPEC-LIGHT-SIGN-IN): sign in and create an account on stoareads.com without the app.
// One small module, no imports: the build serves it under a content-hash name (/si/<hash>.js), cached for good.
// The page's HTML is the same for everyone (Forge, §5); everything that depends on the reader (the mode, ?to=,
// signed in already, the device shelf) is decided here. Nothing is sent before the reader acts, except one
// GET /api/me when this browser's stoa_state hint says it's signed in.

// ---- Pure rules (tested in node) ------------------------------------------------------------------------------

// The app's own safePath (stoareads-app public/safe-path.js): a path on this site, and nothing else.
const SHAPE = /^\/(?![/\\])[A-Za-z0-9\-._~/@%]*(?:\?[A-Za-z0-9\-._~=&%]*)?$/;

/** The path if it's safe to send someone to after sign-in, or null. */
export function safePath(path, max = 200) {
  if (typeof path !== 'string' || path.length > max || !SHAPE.test(path) || path.includes('//')) return null;
  let decoded = path;
  for (let i = 0; i < 4; i++) {
    let next;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      return null;
    }
    if (next === decoded) break;
    decoded = next;
  }
  if (decodeURIComponent(decoded) !== decoded) return null;
  if (!decoded.startsWith('/') || decoded.includes('//') || decoded.includes('\\')) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(decoded)) return null;
  if (/^\/[^/?]*:/.test(decoded)) return null;
  return path;
}

/** Where to go after signing in: ?to= (or today's ?next=) when it's a safe path on this site, otherwise home. */
export function targetOf(search) {
  const q = new URLSearchParams(search);
  return safePath(q.get('to') || '') || safePath(q.get('next') || '') || '/';
}

/** Start a club (PROPOSAL-CLUBS-CONNECTED P1 #1, SPEC-MY-SHELF-AND-CLUBS §3d): the sign-up on the way to /clubs/new. */
export const START_CLUB = { title: 'Start a club', lede: 'First, a free account. Then name your club and invite people.' };
export const clubBound = (to) => to === '/clubs/new' || String(to).startsWith('/clubs/new?');
/**
 * On the way to saving a book or marking it read (the book page's "Want to read" / "I've read it", signed out): the
 * sign-up says what it's for, close to the old /start?save= page's words (first-five loop F1). ?to= then saves it.
 */
export const BOOK_BOUND = {
  save: { title: 'Save it to My Shelf', lede: 'A free account keeps it on your shelf.' },
  finished: { title: 'Mark it as read', lede: 'A free account keeps track of what you’ve read.' },
};
export const bookBound = (to) => /^\/(save|finished)\/[a-z0-9-]{1,80}(?:\?|$)/.exec(String(to))?.[1] || null;

/**
 * Where a reader lands once they've joined (PROPOSAL-CLUBS-CONNECTED P1 #3): the club, marked as just joined, so the
 * club page shows "You're in {club}. It's always under Clubs." once. The id is the app's own; nothing else is echoed.
 */
export const joinedHref = (id) => `/clubs/${encodeURIComponent(id)}?joined=1`;

/** 'create' or 'signin', from the address: /start or ?new=1 (or ?keep=1) is create; anything else signs in. */
export function modeOf(pathname, search) {
  const q = new URLSearchParams(search);
  return /^\/start\/?$/.test(pathname) || q.get('new') === '1' || q.get('keep') === '1' ? 'create' : 'signin';
}

/** The address of the other mode: /login and /start swap; on any other path, ?new=1 comes and goes. */
export function otherMode(pathname, search, mode) {
  const q = new URLSearchParams(search);
  q.delete('new');
  q.delete('keep');
  if (/^\/(login|start)\/?$/.test(pathname)) {
    const s = q.toString();
    return `${mode === 'create' ? '/login' : '/start'}${s ? `?${s}` : ''}`;
  }
  if (mode === 'signin') q.set('new', '1');
  const s = q.toString();
  return `${pathname}${s ? `?${s}` : ''}`;
}

/** The emailed code as the server keeps it, XXXX-XXXX, from what was typed (any case, spaces, with or without the dash). */
export function codeOf(typed) {
  const c = String(typed || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : null;
}

/** An old emailed link (/login#<token>) goes on to the shell's link page with its query and hash (Forge). */
export function linkForward(pathname, search, hash) {
  const token = hash.replace(/^#/, '');
  if (!token || /^choose=/.test(token) || !/^[A-Za-z0-9_-]{16,}$/.test(token)) return null;
  return `/login/link${search}${hash}`;
}

/** The token at the end of the app's signInUrl (".../login?x#<token>"), or null. */
export function tokenOf(signInUrl) {
  const m = /#([A-Za-z0-9_-]{16,})$/.exec(String(signInUrl || ''));
  return m ? m[1] : null;
}

/**
 * Google, as a plain link to the server's start (§3 state 5): no Google script on this page. Keep mode comes back
 * through `to` itself, to this page with keep=1 and the reader's own `to` (App builder, app #341).
 */
export function googleHref(mode, to, keepPage = null) {
  const back = keepPage ? `${keepPage}?keep=1${to !== '/' ? `&to=${encodeURIComponent(to)}` : ''}` : to;
  return `/api/auth/google/start?${new URLSearchParams({ intent: mode === 'create' ? 'signup' : 'signin', to: back })}`;
}

/** Keep mode's one-tab flag for the app's sign-up step (app #400). */
export const KEEP_FLAG = 'stoa:keep-shelf';

/** The device shelf ("Keep my shelf", §4): the books in stoa:kept, read here and never sent. */
export function keptBooks(raw) {
  let data;
  try {
    data = JSON.parse(raw || '{}');
  } catch {
    return [];
  }
  const books = Array.isArray(data?.books) ? data.books : [];
  return books
    .filter((b) => b && /^[a-z0-9-]{1,80}$/.test(b.id))
    .map((b) => ({ id: b.id, title: typeof b.title === 'string' ? b.title.slice(0, 120) : '' }));
}

/**
 * The light club invite page (SPEC-LIGHT-JOIN): the page's invite code (body data-join, the app's shape), or null.
 * There the form opens on sign-up and ?in=1 is sign-in; Google joins through the app's own join intent.
 */
export const joinOf = (doc) => (/^[A-Za-z0-9]{1,40}$/.test(doc.body?.dataset.join || '') ? doc.body.dataset.join : null);
export const joinModeOf = (search) => (new URLSearchParams(search).get('in') === '1' ? 'signin' : 'create');
export const joinOther = (pathname, mode) => (mode === 'create' ? `${pathname}?in=1` : pathname);
export const joinGoogleHref = (code) => `/api/auth/google/start?${new URLSearchParams({ intent: 'join', invite: code })}`;

/**
 * A member's Stoa invite (invite-only Stoa): the page's code (body data-invite, 12 letters and digits), or null. The
 * page pairs like a club invite (sign-up first, ?in=1 is sign-in); the sign-up carries the code, and Google signs up
 * with it (the app's intent=signup&invite=<code>).
 */
export const inviteOf = (doc) => (/^[A-Za-z0-9]{12}$/.test(doc.body?.dataset.invite || '') ? doc.body.dataset.invite : null);
export const inviteGoogleHref = (code) => `/api/auth/google/start?${new URLSearchParams({ intent: 'signup', invite: code, to: '/' })}`;
/** Invite-only Stoa with no invite on the page: the sign-up says so (the Worker marks the body). */
export const inviteOnlyOf = (doc) => doc.body?.dataset.inviteOnly === '1';

/**
 * Sign up on invite-only Stoa (/start, Seph Dec 9): where a pasted invite goes. A member's invite link
 * (…/invite/<code>) or its bare 12-character code opens the invite page; a club's invite link (…/join/<code>)
 * opens the club's, as a club invite is a way in too. Anything else is null, so the field says so instead.
 */
export function inviteHref(typed) {
  const text = String(typed ?? '').trim();
  const stoa = /(?:^|\/)invite\/([A-Za-z0-9]{12})\/?(?:[?#].*)?$/.exec(text);
  if (stoa) return `/invite/${stoa[1]}`;
  const club = /(?:^|\/)join\/([A-Za-z0-9]{1,40})\/?(?:[?#].*)?$/.exec(text);
  if (club) return `/join/${club[1]}`;
  return /^[A-Za-z0-9]{12}$/.test(text) ? `/invite/${text}` : null;
}
export const INVITE_BAD = 'That doesn’t look like an invite. Paste the whole link a member sent you, or its 12-character code.';

export const OFFLINE = 'We couldn’t reach Stoa. Check your connection and try again.';

// ---- The page -------------------------------------------------------------------------------------------------

/** POST JSON to the API; resolves { ok, status, body }, rejects only when Stoa can't be reached. */
async function post(path, data) {
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

// .com's header behaviour (the Discover panel, the phone menu), once the page's forms work, so it is never in the way of
// them (Forge's budget). Signed out it fetches nothing until a menu opens; if it can't load, the header's links and its
// search (a plain GET to /browse) still work.
const wireHeader = (doc) =>
  import('/site-header.js')
    .then((m) => m.wireSiteHeader(doc))
    .catch(() => {});

function start(doc, win) {
  const $ = (sel) => doc.querySelector(sel);
  // A page with no form (the invite link that doesn't work): only the header.
  if (!$('[data-mode]')) return wireHeader(doc);
  const { pathname, search, hash } = win.location;

  const forward = linkForward(pathname, search, hash);
  if (forward) return win.location.replace(forward);

  const join = joinOf(doc);
  const invite = join ? null : inviteOf(doc);
  // A club invite and a Stoa invite share the paired card: sign-up first, ?in=1 for sign-in.
  const paired = Boolean(join || invite);
  const to = join ? `/join/${join}` : invite ? '/' : targetOf(search);
  const keep = !paired && new URLSearchParams(search).get('keep') === '1';
  // On the way to starting a club, the sign-up says so; the button stays "Create free account", and ?to= returns the
  // reader to /clubs/new once the account is made.
  const club = !paired && !keep && clubBound(to);
  const book = !paired && !keep && !club ? bookBound(to) : null;
  const lede = $('[data-mode="create"] .auth-lede');
  if (club) {
    $('[data-create-title]').textContent = START_CLUB.title;
    if (lede) lede.textContent = START_CLUB.lede;
  } else if (book) {
    $('[data-create-title]').textContent = BOOK_BOUND[book].title;
    if (lede) lede.textContent = BOOK_BOUND[book].lede;
  }
  const modeHere = () => (paired ? joinModeOf(win.location.search) : modeOf(win.location.pathname, win.location.search));
  let mode = modeHere();
  const desktop = win.matchMedia('(hover: hover) and (pointer: fine)').matches;

  const panes = { signin: $('[data-mode="signin"]'), create: $('[data-mode="create"]') };
  const code = $('[data-step="code"]');
  // On an invite, the club and both forms share one card; the code step takes the card's place.
  const card = paired ? $('.join-card') : null;
  let email = '';

  // Every Google link carries the safe ?to= (never written into the HTML) and, in Keep mode, keep=1.
  for (const a of doc.querySelectorAll('a[data-google]'))
    a.href = join ? joinGoogleHref(join) : invite && a.dataset.google === 'create' ? inviteGoogleHref(invite) : googleHref(a.dataset.google, to, keep ? pathname : null);
  // Invite-only with no invite here: the sign-up form gives way to what to do instead (the app would refuse it).
  if (!paired && inviteOnlyOf(doc)) {
    const pane = $('[data-mode="create"]');
    for (const el of pane.querySelectorAll('.providers, .or, form, .kept')) el.hidden = true;
    pane.querySelector('[data-invite-only]').hidden = false;
    // Its own Sign in is the way on, so the switch under the card would say it twice.
    const below = pane.closest('section')?.querySelector('.auth-switch');
    if (below) below.hidden = true;
    $('[data-create-title]').textContent = 'Stoa is invite-only';
    if (lede) lede.hidden = true;
    // Under Sign in, "New here?" says how to get in (Juno, Dec 2), with no way to a sign-up that would be refused.
    const signin = $('[data-mode="signin"]');
    const newHere = signin?.querySelector('.auth-switch:not([data-invite-only])');
    const invited = signin?.querySelector('.auth-switch[data-invite-only]');
    if (newHere && invited) {
      newHere.hidden = true;
      invited.hidden = false;
    }
    // Sign up with the invite a member sent: its link or code opens the invite page, which makes the account.
    const go = pane.querySelector('form.invite-go');
    if (go) {
      go.hidden = false;
      // Ships disabled and posts nowhere useful (/si/held), so nothing typed is sent before this module runs.
      go.querySelector('button[type="submit"]').disabled = false;
      const field = go.querySelector('input');
      const status = go.querySelector('.form-status');
      field.addEventListener('input', () => {
        status.textContent = '';
        status.classList.remove('error');
        field.removeAttribute('aria-invalid');
      });
      go.addEventListener('submit', (e) => {
        e.preventDefault();
        const href = inviteHref(field.value);
        if (href) return win.location.assign(href);
        status.textContent = INVITE_BAD;
        status.classList.add('error');
        field.setAttribute('aria-invalid', 'true');
        field.focus();
      });
    }
  }
  // The link to the other mode keeps ?to=.
  const swap = (m) => {
    mode = m;
    panes.signin.hidden = m !== 'signin';
    panes.create.hidden = m !== 'create';
    code.hidden = true;
    if (card) card.hidden = false;
    for (const p of doc.querySelectorAll('[data-switch]')) p.hidden = p.dataset.switch !== m;
    // The tab says what the card's heading says: invite-only, never a sign-up it would refuse (Juno, R3-111).
    const created = !paired && inviteOnlyOf(doc) ? 'Stoa is invite-only' : club ? START_CLUB.title : 'Create free account';
    if (!paired) doc.title = m === 'create' ? `${created}, StoaReads` : 'Sign in to StoaReads';
    for (const a of doc.querySelectorAll('a[data-swap]')) a.href = paired ? joinOther(win.location.pathname, m) : otherMode(win.location.pathname, win.location.search, m);
  };
  for (const a of doc.querySelectorAll('a[data-swap]'))
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      win.history.pushState(null, '', a.getAttribute('href'));
      swap(modeHere());
      if (desktop) panes[mode].querySelector('form:not([hidden]) input[type="email"], form:not([hidden]) input[name="name"], form.invite-go:not([hidden]) input')?.focus();
    });
  win.addEventListener('popstate', () => swap(modeHere()));

  // Keep my shelf (§4): the headline, and the device shelf drawn small. Nothing is sent before the reader acts.
  if (keep) {
    // The one-tab flag the app reads after sign-up (app #400), used once and cleared there. Any tab that opens a keep=1
    // address sets it; sessionStorage never copies it to another tab, and it only moves this device's own shelf (Forge).
    try {
      win.sessionStorage.setItem(KEEP_FLAG, '1');
    } catch {}
    $('[data-create-title]').textContent = 'Keep your shelf.';
    let books = [];
    try {
      books = keptBooks(win.localStorage.getItem('stoa:kept'));
    } catch {}
    if (books.length) {
      const box = $('[data-kept]');
      const ul = box.querySelector('ul');
      for (const b of books.slice(0, 6)) {
        const li = doc.createElement('li');
        const span = doc.createElement('span');
        span.textContent = b.title;
        li.append(span);
        ul.append(li);
      }
      box.querySelector('p').textContent = `${books.length} ${books.length === 1 ? 'book' : 'books'} on this phone`;
      box.hidden = false;
    }
  }
  swap(mode);

  const status = (form) => form.querySelector('.form-status');
  const say = (form, text, error = false) => {
    const s = status(form);
    s.classList.toggle('error', error);
    s.textContent = text;
  };
  // While sending, the button keeps its width and says what's happening (§3 state 2).
  const busy = (button, text) => {
    const was = button.textContent;
    button.style.minWidth = `${button.getBoundingClientRect().width}px`;
    button.textContent = text;
    button.disabled = true;
    return () => {
      button.textContent = was;
      button.disabled = false;
      button.style.minWidth = '';
    };
  };
  // On an invite, signing in is half the step: the club is joined as this account, then the reader lands in it. If
  // the join can't finish here, the app's own invite page (signed in now) says why and offers it again.
  const done = async () => {
    if (!join) return win.location.assign(to);
    const r = await post('/api/join', { code: join }).catch(() => null);
    win.location.assign(r?.ok && r.body?.club?.id ? joinedHref(r.body.club.id) : to);
  };

  // The code step replaces the form in the same space (§3 state 4): the 8-character code finishes here, in this tab.
  const showCode = (address) => {
    email = address;
    panes.signin.hidden = true;
    panes.create.hidden = true;
    if (card) card.hidden = true;
    code.hidden = false;
    code.querySelector('[data-email]').textContent = address;
    const form = code.querySelector('form');
    form.reset();
    say(form, '');
    code.querySelector('h2').focus();
  };
  const sendLink = (address) => post('/api/login/email', to !== '/' ? { email: address, to } : { email: address });

  const run = (form, label, work) =>
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      say(form, '');
      if (!form.reportValidity()) return;
      const restore = busy(form.querySelector('button[type="submit"]'), label);
      try {
        await work(Object.fromEntries(new FormData(form)), form);
      } catch {
        say(form, OFFLINE, true);
      }
      restore();
    });

  // Sign in: with a password, or with no password, the emailed link and code.
  const signin = panes.signin.querySelector('form');
  run(signin, 'Signing in', async ({ email: address, password }) => {
    if (!password) {
      const r = await sendLink(address);
      return r.ok ? showCode(address) : say(signin, r.body.error || OFFLINE, true);
    }
    const r = await post('/api/login/password', { email: address, password });
    if (r.ok && r.body.choose) return win.location.assign(`/auth#choose=${encodeURIComponent(r.body.choose)}`);
    if (r.ok) return done();
    say(signin, r.body.error || OFFLINE, true);
  });
  signin.querySelector('.signin-link').addEventListener('click', () => {
    signin.elements.password.value = '';
    if (!signin.elements.email.value) {
      signin.elements.email.focus();
      return say(signin, 'Type your email first, then choose Email me a sign-in link.');
    }
    signin.requestSubmit();
  });
  signin.querySelector('.forgot-link').addEventListener('click', async () => {
    const address = signin.elements.email.value;
    if (!address) {
      signin.elements.email.focus();
      return say(signin, 'Type your email first, then choose Forgot password.');
    }
    try {
      const r = await post('/api/password/forgot', { email: address });
      say(signin, r.ok ? 'If that email belongs to a member, a link to choose a new password is on its way.' : r.body.error || OFFLINE, !r.ok);
    } catch {
      say(signin, OFFLINE, true);
    }
  });

  // Sign in with a code from another device (today's details row).
  const other = $('.signin-code form');
  if (other) run(other, 'Signing in', async ({ code: typed }) => {
    const r = await post('/api/login', { token: codeOf(typed) || typed });
    if (r.ok) return done();
    say(other, r.body.error || OFFLINE, true);
  });

  // Create an account. A new one signs in here with the app's one-time link token, in this tab; an email that has an
  // account already gets the same "Check your email" step, with a sign-in link and code (§3 state 3).
  const create = panes.create.querySelector('form.signin-password');
  run(create, join ? 'Joining' : 'Creating account', async (data, form) => {
    if (!data.password) delete data.password;
    if (join) {
      // A new reader joins in one step (the app's POST /api/join signs them in). An email with an account already is
      // sent to sign in, then joins as themself (the app's own rule: never a second account under one email).
      const { website, ...fields } = data;
      if (website) return;
      const j = await post('/api/join', { ...fields, code: join });
      if (j.ok && j.body?.club?.id) return win.location.assign(joinedHref(j.body.club.id));
      if (j.status === 409) {
        win.history.pushState(null, '', joinOther(win.location.pathname, 'create'));
        swap('signin');
        signin.elements.email.value = data.email || '';
        say(signin, j.body.error || OFFLINE, true);
        return signin.elements.password.focus();
      }
      return say(form, j.body.error || OFFLINE, true);
    }
    const r = await post('/api/accounts', invite ? { ...data, invite } : data);
    if (r.status === 409) {
      const s = await sendLink(data.email);
      return s.ok ? showCode(data.email) : say(form, s.body.error || OFFLINE, true);
    }
    const token = r.ok && tokenOf(r.body.signInUrl);
    if (!token) return say(form, r.body.error || OFFLINE, true);
    const s = await post('/api/login', { token });
    if (s.ok) return done();
    // The account is made; the emailed welcome link signs in too.
    showCode(data.email);
  });

  // The code step.
  const step = code.querySelector('form');
  run(step, 'Signing in', async ({ code: typed }) => {
    const c = codeOf(typed);
    if (!c) return say(step, 'Enter the 8 letters and numbers from the email.', true);
    const r = await post('/api/login', { token: c });
    if (r.ok) return done();
    say(step, r.body.error || OFFLINE, true);
  });
  code.querySelector('[data-resend]').addEventListener('click', async () => {
    try {
      const r = await sendLink(email);
      say(step, r.ok ? 'A new code is on its way.' : r.body.error || OFFLINE, !r.ok);
    } catch {
      say(step, OFFLINE, true);
    }
  });
  code.querySelector('[data-again]').addEventListener('click', () => {
    swap(mode);
    panes[mode].querySelector('input[type="email"]').focus();
  });

  // Every form is wired now: its submit button may work (each ships disabled, so nothing submits natively before this).
  for (const b of doc.querySelectorAll('main form button[type="submit"]')) b.disabled = false;

  wireHeader(doc);

  // The invite's book cover (worker/join.js): one that can't load goes, so no broken-image icon shows (Vera on #711).
  for (const img of doc.querySelectorAll('img.join-cover')) {
    if (img.complete && !img.naturalWidth) img.remove();
    else img.addEventListener('error', () => img.remove(), { once: true });
  }

  // The email field takes focus on desktop only; on phones the keyboard stays down (§3 state 1).
  if (desktop) panes[mode].querySelector('form:not([hidden]) input[type="email"], form:not([hidden]) input[name="name"], form.invite-go:not([hidden]) input')?.focus();

  // Signed in already (§3 state 6): only with the stoa_state hint, confirmed by the first /api call.
  if (/(?:^|; )stoa_state=in(?:;|$)/.test(doc.cookie))
    fetch('/api/me', { credentials: 'same-origin' })
      .then((r) => r.ok && done())
      .catch(() => {});
}

if (typeof document !== 'undefined') start(document, window);
