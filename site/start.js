// The sign-up form. It makes a Stoa account on the app (stoareads.app) and sends the new person
// there with a one-time sign-in link, because this site can't sign anyone in to the app. It's the
// reading-list sign-up (WS-23): the app's "Create a free account" and signed-out Save links open it.
// The app's club flows still use it (?read= and ?club=). When the app has Google (or GitHub) sign-in
// switched on, "Continue with Google" goes straight to the app, which makes the account itself.
import { decodeRow } from './index-rows.js';
import { coverBox, coverSrc } from './cover-box.js';

const APP = document.querySelector('meta[name="stoa-app"]').content.replace(/\/+$/, '');
const form = document.getElementById('start');
const status = form.querySelector('.status');
const button = form.querySelector('button[type="submit"]');

function say(message, isError = false, link = null) {
  // Errors interrupt; progress and success wait their turn (Juno, I-09). The role goes on before
  // the text, so screen readers announce the new message with it.
  status.setAttribute('role', isError ? 'alert' : 'status');
  status.textContent = message;
  status.classList.toggle('error', isError);
  if (link) {
    const a = document.createElement('a');
    a.href = link.href;
    a.textContent = link.text;
    status.append(' ', a);
  }
  // On a tall desktop page the status line can sit under the fold (QA1-04): bring it into view.
  if (isError && status.getBoundingClientRect().bottom > innerHeight) {
    status.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
}


form.addEventListener('submit', async (event) => {
  event.preventDefault();
  // A new attempt starts clean: an old server error shouldn't outlive the fix it asked for (S-A06).
  status.textContent = '';
  status.classList.remove('error');
  status.setAttribute('role', 'status');
  for (const field of form.querySelectorAll('[aria-describedby="start-status"]')) field.removeAttribute('aria-describedby');
  if (!form.reportValidity()) return;
  const data = Object.fromEntries(new FormData(form));
  if (!data.password) delete data.password;
  // Someone saving a book goes back to save it; someone reading one with a club goes on to start one.
  // Someone joining a public club goes back to that club's page to join it (S-A07).
  // Everyone else came for a reading list and lands on Home, never "Name your club" (WS-23); so does
  // someone who kept books on this device, which Home saves (IA §8, Wren).
  if (saving?.read) data.read = saving.id;
  else if (saving?.finished) data.finished = saving.id;
  else if (saving) data.save = saving.id;
  else if (joining) data.club = joining;
  // From the Stoa Society preview: after signing in, the app's /society (SPEC-SOCIETY.md §3).
  else if (society) data.society = true;
  button.disabled = true;
  say('Making your account…');
  try {
    const res = await fetch(`${APP}/api/accounts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 409 && body.signIn) {
      // One sentence with the way forward as its link, named for what the person came to do.
      const text = saving
        ? saving.read
          ? 'Sign in and start a club with it'
          : saving.finished
            ? 'Sign in and mark it read'
            : 'Sign in and save it'
        : joining
          ? 'Sign in and join the club'
          : society
            ? 'Sign in to the Stoa Society'
            : 'Sign in';
      say(String(body.error).replace(/\s*Sign in instead\.?$/, ''), true, { href: body.signIn, text: `${text}.` });
      // The error is about the email, so that's where focus goes, with the message attached.
      pointAt(form.elements.email);
      button.disabled = false;
      return;
    }
    if (!res.ok) throw new Error(body.error || 'Something went wrong on our side. Please try again.');
    if (!body.signInUrl) throw new Error('Something went wrong on our side. Please try again.');
    say('Your account is ready. Taking you to Stoa…');
    location.assign(body.signInUrl);
  } catch (e) {
    say(e instanceof TypeError ? "We couldn't reach Stoa. Check your connection and try again." : e.message, true);
    // An error about one field (an email the app won't take, a short password) sends focus there.
    pointAt(fieldFor(e.message));
    button.disabled = false;
  }
});

// The form is wired: its button may work now. It ships disabled (pages/start.html), so a tap before this module ran
// can't submit natively (Vera, Forge, Nov 13).
button.disabled = false; // wired

/** The form field an error message is about, if it names one. */
function fieldFor(message = '') {
  if (/email/i.test(message)) return form.elements.email;
  if (/password/i.test(message)) return form.elements.password;
  if (/\bname\b/i.test(message)) return form.elements.name;
  return null;
}

/** Moves focus to the field with the problem and ties the status message to it. */
function pointAt(field) {
  if (!field) return;
  if (!status.id) status.id = 'start-status';
  field.setAttribute('aria-describedby', status.id);
  field.focus({ preventScroll: true });
}

// ---- Continue with Google ----------------------------------------------------------------------

const PROVIDERS = {
  google: {
    name: 'Google',
    icon: '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>',
  },
  github: {
    name: 'GitHub',
    icon: '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>',
  },
};

// The app makes the account for anyone it doesn't know yet, and signs in anyone it does.
// No "next" of start (WS-23): a new reader lands on Home, not "Name your club". Joining a club: the app
// remembers the club and goes back to it after sign-in.
const startUrl = (provider) =>
  `${APP}/api/auth/${provider}/start?intent=signup${saving ? `&${saving.kind}=${saving.id}` : society ? '&next=society' : ''}`;

function addProviders(providers) {
  const box = form.querySelector('[data-providers]');
  if (box.childElementCount) return;
  for (const p of providers) {
    const a = document.createElement('a');
    a.className = 'button provider';
    a.href = startUrl(p);
    a.innerHTML = PROVIDERS[p].icon;
    a.append(`Continue with ${PROVIDERS[p].name}`);
    box.append(a);
  }
  const or = document.createElement('p');
  or.className = 'or';
  or.textContent = 'or use your email';
  box.append(or);
  box.hidden = false;
}

async function showProviders() {
  let providers = [];
  try {
    // /api/clubs answers the website (CORS) with the providers the app has keys for.
    const res = await fetch(`${APP}/api/clubs`);
    if (res.ok) providers = ((await res.json()).providers || []).filter((p) => PROVIDERS[p]);
  } catch {}
  if (providers.length) addProviders(providers);
}

// ---- Saving a book -----------------------------------------------------------------------------

// "Save to your list" on a book at /books goes to the app, which sends anyone without an account
// here (/start?save=meditations). The page names the book, and after sign-up the app saves it.
// "Read with a club" does the same with /start?read=spqr (S-005): after sign-up, the app opens
// "Name your club" with the book, and puts it on the new club's Shelf.
let saving = null;
// /start?for=society: joining the Stoa Society, so the new account lands on the app's /society.
const society = new URLSearchParams(location.search).get('for') === 'society';

async function showSaving() {
  const query = new URLSearchParams(location.search);
  const read = !query.get('save') && Boolean(query.get('read'));
  // "I've read it" (WS-36): /start?finished=<id>; after sign-up the app's /finished/<id> marks it read.
  const finished = !query.get('save') && !read && Boolean(query.get('finished'));
  const kind = read ? 'read' : finished ? 'finished' : 'save';
  const id = query.get('save') || query.get('read') || query.get('finished') || '';
  if (!/^[a-z0-9-]{1,80}$/.test(id)) return;
  try {
    // The small search index (scripts/index.mjs), not the whole of books.json: only these fields are needed.
    const index = await (await fetch('/search-index.json')).json();
    // Only picks can be saved or read with a club, and the core file carries every pick's row.
    const book = index.rows.map((r) => decodeRow(index.fields, r)).find((b) => b.id === id);
    if (!book) return;
    saving = { id, title: book.title, author: book.authors, year: book.year, read, finished, kind, cover: book.cover, subjects: book.subjects };
  } catch {
    return;
  }
  const title = document.getElementById('title');
  const em = document.createElement('em');
  em.textContent = saving.title;
  title.replaceChildren(
    ...(read ? ['Read ', em, ' with a club.'] : finished ? ['Mark ', em, ' as read.'] : ['Save ', em, ' to your reading list.']),
  );
  document.querySelector('.form-page .lede').textContent = read
    ? 'Create a free account, then name your club. The book goes on its Shelf, the books up for the next pick.'
    : finished
      ? 'A free Stoa account keeps track of what you’ve read, here and in the app.'
      : 'Create a free account and it’s saved straight away.';
  // The book itself, so it's clear what carries over.
  const card = document.createElement('p');
  card.className = 'start-book';
  // The shared cover (Juno's N1-5): the real cover when there is one, over the subject's tone, never a plain cloth.
  const cloth = coverBox({ src: coverSrc(saving.cover || ''), title: saving.title, by: saving.author, subjects: saving.subjects || [], width: 44, cls: 'cv-box' });
  cloth.setAttribute('aria-hidden', 'true');
  const words = document.createElement('span');
  words.className = 'start-book-words';
  const t = document.createElement('strong');
  t.textContent = saving.title;
  words.append(t, saving.year ? `${saving.author}, ${saving.year}` : String(saving.author));
  card.append(cloth, words);
  document.querySelector('.form-page .lede').after(card);
  const signIn = document.querySelector('[data-signin]');
  if (signIn) {
    signIn.href = `${APP}/${kind}/${saving.id}`;
    if (read) signIn.textContent = 'Sign in and start a club with it';
    if (finished) signIn.textContent = 'Sign in and mark it read';
  }
  document.title = read ? `Read ${saving.title} with a club` : finished ? `Mark ${saving.title} as read` : `Save ${saving.title}`;
}

// ---- Joining a public club ---------------------------------------------------------------------

// "Create an account" on a public club's page in the app sends people here as /start?club=<id>
// (S-A07). They came to join that club, not to start one: the page says so, and after sign-up the
// app opens the club's page, one tap from joining.
const startQuery = new URLSearchParams(location.search);
const joining =
  !startQuery.get('save') && !startQuery.get('read') && !startQuery.get('finished') && /^[A-Za-z0-9]{6,40}$/.test(startQuery.get('club') || '')
    ? startQuery.get('club')
    : null;

function showJoining() {
  if (!joining) return;
  document.getElementById('title').textContent = 'Join the club.';
  document.querySelector('.form-page .lede').textContent =
    'Make your free Stoa account. Then you’re back on the club’s page, one tap from joining.';
  const signIn = document.querySelector('[data-signin]');
  if (signIn) {
    signIn.href = `${APP}/explore/${joining}`;
    signIn.textContent = 'Sign in and join the club';
  }
  document.title = 'Join the club on Stoa';
}

showJoining();
showSaving().then(showProviders);
