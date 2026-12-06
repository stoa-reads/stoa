import { BASE, clubHref, pageClub } from './base.js';

// Small helpers for building the page without a framework.

/** Creates an element: h('p', { class: 'x', onclick }, 'text', child...). */
/** Stoa's reviewed questions for a picked book (SP-02): one heading and source line everywhere they show. */
export const STOA_QUESTIONS_TITLE = 'Stoa’s questions for this book';
export const STOA_QUESTIONS_SOURCE =
  'From this book’s page on Stoa. They work before the ending, so come even if you haven’t finished.';

/** Amazon's disclosure, next to every tagged Amazon link (Associates Operating Agreement; FTC). */
export const AFFILIATE_NOTE = 'As an Amazon Associate, Stoa earns from qualifying purchases.';

/** Said when a change is refused because another of the person's clubs is open in another tab. */
export const CLUB_MOVED = 'You opened a different club in another tab. Reload this page, then try again.';

/** The request header that carries the page's club id as a guard (one site; src/api.js). */
export const CLUB_HEADER = 'x-stoa-club';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v === true) el.setAttribute(k, '');
    // One site: a link to a club page is written as its address on stoareads.com (base.js); unchanged elsewhere.
    else if (k === 'href' && tag === 'a') el.setAttribute(k, clubHref(v));
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

export class ApiError extends Error {
  constructor(status, message, code = null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Calls Stoa's API and returns the JSON, or throws an ApiError with the server's message. */
// Discover's recent searches; every sign-out forgets them first (SP-08f, #239).
export const RECENT_KEY = 'stoa.recent';
// The rate strip's skips go too (.com #359).
export const SKIPPED_KEY = 'stoa.rate-nudge.skipped';
export function forgetRecent(store = globalThis.localStorage) {
  // stoa:shelf-subjects: My Shelf's kept subjects (reading.js), by the reader's own book ids.
  for (const key of [RECENT_KEY, SKIPPED_KEY, 'stoa:shelf-subjects'])
    try {
      store?.removeItem(key);
    } catch {}
}

/**
 * Account reads that never carry the page's club id: they answer for the person, not for the club the page shows, so a
 * club switched in another tab can't turn them into a reload (the Clubs menu, P0 Nov 13). Each one's family is in
 * src/club-guard.js ACCOUNT_FAMILIES (test/clubs-load.test.js).
 */
export const ACCOUNT_READS = new Set(['/api/me/clubs', '/api/me/reader']);

/** Said when a read took longer than its deadline. */
export const TOO_SLOW = 'That took too long. Try again.';

/**
 * `timeoutMs`: a deadline for this call (every GET has one, READ_DEADLINE unless it says). Past it the request is aborted and the call rejects with an ApiError
 * (status 0, code 'timeout'), so nothing waits for ever on one stalled request.
 */
/** Every other read's deadline: generous, so search and For you keep their headroom, but nothing spins for ever. */
export const READ_DEADLINE = 15000;

/** The answer early.js started for this read as the page began, taken once; null when there is none. */
export function early(path, w = globalThis.window) {
  if (!w) return null;
  const all = (w.__stoaEarly ??= {}); // if early.js has not run yet, it now never asks
  const answer = all[path];
  if (!answer) return null;
  delete all[path];
  return answer;
}

/**
 * Reads a page starts before it knows it will need them (a gathering's talk, notes and shelf, while the gathering
 * itself is read): the next api() GET of the same path takes the answer, once. Any change clears them, and one not
 * taken within SOON_MS is dropped, so a later read never gets an answer from before a change.
 */
const SOON = new Map();
export const SOON_MS = 5000;
export function readSoon(path) {
  if (SOON.has(path)) return;
  const read = api('GET', path);
  read.catch(() => {});
  const timer = setTimeout(() => SOON.get(path)?.read === read && SOON.delete(path), SOON_MS);
  SOON.set(path, { read, timer });
}
/** Drops every read started early: for a change that goes out without api() (a keepalive delete as the page closes). */
export function clearSoon() {
  for (const { timer } of SOON.values()) clearTimeout(timer);
  SOON.clear();
}
function takeSoon(method, path, body) {
  if (method !== 'GET' || body !== undefined) {
    clearSoon();
    return null;
  }
  const kept = SOON.get(path);
  if (!kept) return null;
  SOON.delete(path);
  clearTimeout(kept.timer);
  return kept.read;
}

export async function api(method, path, body, { timeoutMs = method === 'GET' ? READ_DEADLINE : 0 } = {}) {
  if (path === '/api/logout') forgetRecent();
  const soon = takeSoon(method, path, body);
  if (soon) return soon;
  const headers = body === undefined ? {} : { 'content-type': 'application/json' };
  // One site: each call says which club this page is showing, so the server can refuse when the session has moved to
  // another club in another tab (src/api.js clubGuard). The session still chooses the club; this never does.
  // Switching clubs and signing out say nothing about a club: a tab left on another club can still do both.
  if (BASE && pageClub() && path !== '/api/me/switch' && path !== '/api/logout' && !(method === 'GET' && ACCOUNT_READS.has(path)))
    headers[CLUB_HEADER] = pageClub();
  const abort = timeoutMs > 0 ? new AbortController() : null;
  const timer = abort ? setTimeout(() => abort.abort(), timeoutMs) : null;
  // A read early.js already started with the same credentials and the same club header (or none), as this call would
  // send it: the club's own reads on its first page are kept under the header (src/share.js clubReadsAhead).
  const ahead =
    method === 'GET' && body === undefined ? early(headers[CLUB_HEADER] ? `${headers[CLUB_HEADER]} ${path}` : path) : null;
  let res, data;
  try {
    // Past the deadline the early answer is let go, and the fetch below, already aborted, says it took too long.
    if (ahead) res = await Promise.race([ahead, new Promise((ok) => abort?.signal.addEventListener('abort', () => ok(null)))]);
    res ||= await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      signal: abort?.signal,
    });
    data = await res.json().catch(() => ({}));
  } catch (e) {
    if (abort?.signal.aborted) throw new ApiError(0, TOO_SLOW, 'timeout');
    throw e;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    // One site: this page shows one club and the session has moved to another (a second tab). A read loads the page
    // again, which opens this page's club; a change is never sent twice, so it says what to do (Forge, SPEC-CLUBS §A7).
    if (res.status === 409 && data.code === 'club_mismatch') {
      // The read still rejects, so nothing that waits on it waits for ever if the reload is slow or doesn't happen.
      if (method === 'GET') location.reload();
      throw new ApiError(409, CLUB_MOVED, 'club_mismatch');
    }
    // A session that ended mid-use (expired, or signed out elsewhere): the app says so once, with a
    // way back in (SP08-02). A wrong password or a signed-out visitor keeps the server's own words.
    if (res.status === 401 && data.error === 'Please sign in' && !(method === 'GET' && path === '/api/me') && signedOut()) {
      throw new ApiError(401, SIGNED_OUT, 'signed-out');
    }
    throw new ApiError(res.status, data.error || 'Something went wrong', data.code || null);
  }
  // Signing out on purpose drops anything kept from a form (SP08-i), so the next person never sees it.
  if (path === '/api/logout') dropDraft();
  return data;
}

/**
 * A failed save or undo in words a reader can act on. The browser's own "Failed to fetch" means the
 * request never reached Stoa (Vera, #165); anything the server said is kept as it is.
 */
export function plainError(err, what = 'save') {
  if (err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(err?.message || ''))
    return `Couldn’t ${what === 'undo' ? 'undo that' : 'save'}. Check your connection and try again.`;
  return err?.message || 'Something went wrong';
}

// ---- What was typed when a session ended (SP08-i) ------------------------------------------------

// A form that fails because the session ended keeps what was typed (never a password or a file) for
// the same person on the same page, for two hours. Signing back in and returning to that page puts
// it back once. Anyone else signing in on the device, or signing out on purpose, drops it.

const DRAFT = 'stoa.draft';
const DRAFT_MS = 2 * 60 * 60 * 1000;
let draftOwner = null;

const store = () => {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
};

export function dropDraft() {
  try {
    store()?.removeItem(DRAFT);
  } catch {}
}

/** Who is signed in now. A different person than the one a kept form belongs to drops it. */
export function setDraftOwner(id, now = Date.now()) {
  draftOwner = id || null;
  // Every page load sweeps, signed in or not, so a draft left on a shared computer doesn't outlive
  // its two hours even when nobody signs in again.
  const kept = readDraft();
  if (!kept) return;
  if (!(now - kept.at <= DRAFT_MS && now >= kept.at)) return dropDraft();
  if (draftOwner && kept.owner !== draftOwner) dropDraft();
}

function readDraft() {
  try {
    const v = JSON.parse(store()?.getItem(DRAFT) || 'null');
    return v && typeof v === 'object' && v.values && typeof v.values === 'object' ? v : null;
  } catch {
    return null;
  }
}

const SKIP = new Set(['password', 'hidden', 'file', 'submit', 'button', 'reset', 'image']);
const keptFields = (el) =>
  [...el.elements].filter((c) => c.name && !c.disabled && /^(INPUT|TEXTAREA|SELECT)$/.test(c.tagName) && !SKIP.has(c.type));
const shape = (el) => [...new Set(keptFields(el).map((c) => c.name))].sort().join('|');

/** Keeps a form's typed values for its owner and this page. True when something was kept. */
export function keepDraft(el, path = location.pathname + location.search, now = Date.now()) {
  // Confirmations (delete, remove) opt out: nothing in them is worth keeping.
  if (!draftOwner || el.hasAttribute?.('data-no-draft')) return false;
  const values = {};
  for (const c of keptFields(el)) {
    if (c.type === 'checkbox') values[`${c.name}=${c.value}`] = c.checked;
    else if (c.type === 'radio') {
      if (c.checked) values[c.name] = c.value;
    } else values[c.name] = c.value;
  }
  // Only when something differs from how the page made it: a default left alone isn't worth keeping.
  const changed = (c) =>
    c.type === 'checkbox' || c.type === 'radio' ? c.checked !== Boolean(c.defaultChecked) : c.value !== (c.defaultValue ?? '');
  if (!keptFields(el).some(changed)) return false;
  try {
    store()?.setItem(DRAFT, JSON.stringify({ owner: draftOwner, path, shape: shape(el), values, at: now }));
    return true;
  } catch {
    return false;
  }
}

/** Puts kept values back into the same form on the same page for the same person, once. */
export function restoreDraft(el, path = location.pathname + location.search, now = Date.now()) {
  const kept = readDraft();
  if (!kept || !draftOwner) return false;
  if (kept.owner !== draftOwner || now - kept.at > DRAFT_MS || now < kept.at) return (dropDraft(), false);
  if (kept.path !== path || kept.shape !== shape(el)) return false;
  for (const c of keptFields(el)) {
    if (c.type === 'checkbox') {
      const v = kept.values[`${c.name}=${c.value}`];
      if (typeof v === 'boolean') c.checked = v;
    } else if (c.type === 'radio') {
      if (c.name in kept.values) c.checked = kept.values[c.name] === c.value;
    } else if (typeof kept.values[c.name] === 'string') c.value = kept.values[c.name];
  }
  dropDraft();
  return true;
}

export const SIGNED_OUT = 'You’ve been signed out. Sign in again to carry on.';

/** Tells the app the session has gone. True when a signed-in page took it and showed a way back in. */
function signedOut() {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return false;
  return !window.dispatchEvent(new CustomEvent('stoa:signedout', { cancelable: true }));
}

/** An error's message, except the browser's own "Failed to fetch": Stoa was never reached. */
function inPlainWords(err) {
  if (/failed to fetch|networkerror|load failed/i.test(err?.message || ''))
    return 'Couldn’t reach Stoa. Check your connection and try again.';
  return err.message;
}

/**
 * A book's authors joined for display, each once: a source can list one author twice ("Charles T. Munger, Charles T.
 * Munger"; Juno, lifecycle #4). Every page joins authors through this.
 */
export const authorList = (authors, sep = ', ') =>
  [...new Set((authors || []).map((a) => String(a).trim()).filter(Boolean))].join(sep);

/** What an empty writing box says on submit, everywhere (Juno, lifecycle #9). */
export const WRITE_FIRST = 'Write something first.';

/**
 * A form whose submit handler shows errors next to the button and disables it while saving. `saveOnChange`: a form of
 * choices only (radios) saves as each is tapped, with no Save button (audit C3: one Save on Club settings).
 */
export function form(attrs, children, onsubmit, saveOnChange = false) {
  const status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  status.id = `s-${Math.random().toString(36).slice(2, 8)}`;
  // POST, so a submit that runs before its handler never puts what was typed in the address (Vera, Nov 13).
  const el = h('form', { method: 'post', ...attrs, novalidate: true }, children, status);
  // A sticky submit bar keeps its message just above the button, where a phone can see it.
  el.querySelector('.form-submit')?.prepend(status);
  el.addEventListener('input', (e) => e.target.removeAttribute?.('aria-invalid'));
  // A failed auto-save puts the choice back (Vera, #703).
  const picks = () => [...el.querySelectorAll('input[type=radio],input[type=checkbox]')];
  let saved = saveOnChange ? picks().map((i) => i.checked) : null;
  const putBack = () => saved && picks().forEach((i, n) => (i.checked = saved[n]));
  if (saveOnChange) el.addEventListener('change', () => el.requestSubmit());
  el.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = el.querySelector('button[type=submit]');
    status.textContent = '';
    status.classList.remove('error', 'quiet');
    status.setAttribute('role', 'status');
    for (const c of el.querySelectorAll('[aria-invalid]')) c.removeAttribute('aria-invalid');
    if (button) button.disabled = true;
    try {
      // An empty share, note or post box says what to do, not "Note is required" (Juno, lifecycle #9).
      const blank = [...el.querySelectorAll('textarea[required]')].find((t) => !t.value.trim());
      if (blank) throw Object.assign(new Error(WRITE_FIRST), { field: blank.name });
      await onsubmit(Object.fromEntries(new FormData(el)), status);
      if (saved) saved = picks().map((i) => i.checked);
    } catch (err) {
      putBack();
      if (err.code === 'signed-out') {
        // The app's signed-out alert says why and has focus; here, only that nothing was saved.
        status.textContent = saved
          ? 'Not saved. Sign in again and choose again.'
          : keepDraft(el)
            ? 'Not saved. What you typed is kept for when you sign in again.'
            : 'Not saved.';
        status.classList.add('quiet');
        if (button) button.disabled = false;
        return;
      }
      // An alert, so a screen reader says why it failed, read before the text lands.
      status.setAttribute('role', 'alert');
      status.textContent = inPlainWords(err);
      status.classList.add('error');
      if (button) button.disabled = false;
      // Focus the field the message is about, not <body> (S-J02): the one whose label the server named
      // ("Your name is required"), or else one the browser finds invalid.
      const bad = invalidField(el, err.message, err.field);
      if (bad) {
        bad.setAttribute('aria-invalid', 'true');
        const ids = (bad.getAttribute('aria-describedby') || '').split(' ').filter((id) => id && id !== status.id);
        bad.setAttribute('aria-describedby', [...ids, status.id].join(' '));
        bad.focus();
      } else if (document.activeElement === document.body || document.activeElement === button) {
        // The disabled button dropped focus; give it back, unless the handler moved it on purpose.
        button?.focus();
      }
      showMessage(status);
    } finally {
      if (button) button.disabled = false;
    }
  });
  // Back after the session ended mid-form: once the page is up, put back what was typed (SP08-i).
  if (readDraft()) {
    let tries = 0;
    const restore = () => {
      if (!el.isConnected) return ++tries < 40 && setTimeout(restore, 50); // the page may still be loading
      if (restoreDraft(el)) pageNotice(el, 'We kept what you typed before you were signed out. Check it, then save.');
    };
    setTimeout(restore, 0);
  }
  return el;
}

/** A "here's what just happened" line at the top of the page, like the app's other page notices. */
function pageNotice(el, text) {
  const main = el.closest('main') || document.querySelector('main');
  if (!main) return;
  const note = h('p', { class: 'page-notice', role: 'status' });
  main.prepend(note);
  // Filled a moment after it is in the page, so a screen reader announces it.
  setTimeout(() => (note.textContent = text), 50);
}

/** The control an error is about: the one the message names, else the first the browser finds invalid. */
export function invalidField(el, message = '', field = null) {
  const controls = [...el.querySelectorAll('input, select, textarea')].filter(
    (c) => c.type !== 'hidden' && !c.disabled && c.offsetParent !== null,
  );
  // A page's own check can name its field outright (an Error with `field`), whatever its message says.
  const asked = field && controls.find((c) => c.name === field);
  if (asked) return asked;
  const text = message.toLowerCase();
  const named = controls.find((c) => {
    const label = c.id && el.querySelector(`label[for="${c.id}"]`)?.textContent.trim().toLowerCase();
    return label && text.startsWith(label);
  });
  return named || controls.find((c) => !c.validity.valid) || null;
}

/** Scrolls a form's error into view when it landed off-screen, so a tap never seems to do nothing. */
export function showMessage(status) {
  const r = status.getBoundingClientRect();
  const bar = status.closest('form')?.querySelector('.form-submit');
  const barTop = bar && !bar.contains(status) ? bar.getBoundingClientRect().top : innerHeight;
  if (r.top < 0 || r.bottom > Math.min(innerHeight, barTop)) status.scrollIntoView({ block: 'center' });
}

export function field(label, input, hint) {
  // The label names the control itself, even when it sits in a wrapper (a prefix, a button beside it).
  const control = input.matches('input, select, textarea') ? input : input.querySelector('input, select, textarea') || input;
  const id = control.id || `f-${Math.random().toString(36).slice(2, 8)}`;
  control.id = id;
  return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('p', { class: 'hint' }, hint) : null);
}

export function initials(name = '') {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('') || '?'
  );
}

/** One of four pigments for a member's initials, always the same for the same name. */
export function pigment(name = '') {
  let n = 0;
  for (const ch of name) n = (n * 31 + ch.codePointAt(0)) >>> 0;
  return n % 4;
}

export function avatar(member, size = 56) {
  return member.photo
    ? h('img', { class: 'avatar', src: member.photo, alt: '', width: size, height: size, style: `--size:${size}px` })
    : h(
        'span',
        {
          class: 'avatar avatar-initials',
          'data-pigment': pigment(member.name),
          style: `--size:${size}px`,
          'aria-hidden': 'true',
        },
        initials(member.name),
      );
}

/** Copies text, falling back to selecting it. Returns true when it was copied. */
export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * P2 8 (Juno): what a Copy tap says, in the panel's role="status" line. "Link copied" for 3 s, and a second copy
 * starts the 3 s again; when the browser refuses the clipboard, how to copy it by hand, until the next try.
 */
const COPIED_MS = 3000;
export function copied(status, ok) {
  clearTimeout(status._copiedTimer);
  status.classList.toggle('invite-status-error', !ok);
  status.textContent = ok ? 'Link copied' : 'Couldn’t copy. Press and hold the link to copy it.';
  if (ok) status._copiedTimer = setTimeout(() => (status.textContent = ''), COPIED_MS);
}

/** Shrinks a chosen image to a square data: URL (JPEG unless asked for PNG), small enough to store. */
export function resizePhoto(file, size = 256, type = 'image/jpeg') {
  // Read the file as a data: URL, not a blob: URL: the Content-Security-Policy allows data: images only.
  return new Promise((resolve, reject) => {
    const unreadable = () => reject(new Error('That image couldn’t be read. Try a JPG or PNG.'));
    const reader = new FileReader();
    reader.onerror = unreadable;
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        canvas.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL(type, 0.85));
      };
      img.onerror = unreadable;
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/** A tab title, page first: titleFor('Shelf', 'Porch Readers') is "Shelf, Porch Readers". */
export function titleFor(page, place) {
  const name = (page || '').replace(/\s+/g, ' ').trim();
  return name && name !== place ? `${name}, ${place}` : place;
}

/** The brand every tab title ends with on stoareads.com (UX-11). */
export const ONE_BRAND = 'StoaReads';
/** The home page's title on stoareads.com, exactly as .com's own / (Juno, #407). */
export const ONE_HOME = 'StoaReads: nonfiction worth your time';

/**
 * A tab title on stoareads.com (UX-11, Juno): one pattern, "<Page>, StoaReads", a plain comma between parts. A club's
 * room keeps its club, "Gatherings, Harbour Readers, StoaReads", and the club's home is "Harbour Readers, StoaReads".
 * An account page names no club. No page at all is .com's home title, ONE_HOME.
 */
export function oneTitle(page, club = '') {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const parts = [clean(page), clean(club)].filter(Boolean);
  return parts.length ? [...new Set(parts), ONE_BRAND].join(', ') : ONE_HOME;
}

/**
 * The number after a heading ("Members 5"). A hidden comma keeps a screen reader from running the
 * two together ("Members5"); it reads "Members, 5".
 */
export const countTag = (n) => h('span', { class: 'count' }, h('span', { class: 'sr-only' }, ', '), String(n));
