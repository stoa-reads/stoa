// The site's few pieces of life: lines from the Stoics, a month in a club told step by step, and the porch's light and
// bays. Everything reads fine without this file; it only adds. No libraries.

import { inScope, loadScope } from './ask-scope.js';
import { curl } from './typo.js';
import { initReadIt } from './read-it.js';
import { initStatus } from './status.js';
import { wireFields, wirePanel } from './search-field.js';
import { fetchClubs, postSwitch } from './clubs-menu.js';
import { wireSiteHeader } from './site-header.js';
import { wireRowArrows } from './row-arrows.js';
import { hideStaleBotm, markStale } from './botm-stale.js';

document.documentElement.classList.replace('no-js', 'js');

try {
  if (hideStaleBotm()) markStale();
} catch {
  // An old browser without Intl time zones keeps the section; the next build replaces it anyway.
}

// ---- Sign out, first of all (the button on .com once did nothing, then was slow) -------
// Bound before anything else in this file, once, on the document: nothing that fails further down, and no Sign out
// drawn later in a menu, can leave the button dead. The tap signs this page out at once (the hints go, the header
// redraws as signed out), then the app's POST /api/logout ends the session here and on stoareads.app (keepalive, so it
// finishes even if the page moves on). The page reloads when the app has answered, or after 2.5 seconds at most, so
// nothing a member saw stays on it.
const LOGOUT_WAIT = 2500;
const signOutHere = () => {
  document.cookie = 'stoa_state=; Path=/; SameSite=Lax; Max-Age=0';
  document.documentElement.removeAttribute('data-signed-in');
  // The rating strip's flags are this member's (Not now, five rated, Haven't read it), so the next member here starts
  // clean (Forge on #355 and #359).
  try {
    for (const k of ['stoa.rate-nudge.done', 'stoa.rate-nudge.snoozed', 'stoa.rate-nudge.skipped']) localStorage.removeItem(k);
  } catch {}
};

addEventListener('click', async (e) => {
  const b = e.target instanceof Element ? e.target.closest('[data-signout]') : null;
  if (!b || b.disabled) return;
  e.preventDefault();
  b.disabled = true;
  // In one-site mode (the mirror, or the last /api answer's mark): a top-level POST to this site's /logout, which ends
  // the session server-side, clears every cookie with its own attributes and goes on with no-store (Atlas, Forge:
  // Safari half-applied the fetch). No fetch, no keepalive; the page's hints go first so nothing draws signed in.
  if (/(?:^|; )stoa_one_on=1(?:;|$)/.test(document.cookie) || document.documentElement.hasAttribute('data-one')) {
    signOutHere();
    const f = Object.assign(document.createElement('form'), { method: 'post', action: '/logout' });
    f.hidden = true;
    document.body.append(f);
    f.submit();
    return;
  }
  // The app is asked first (Forge: a tap never clears the hints without sending the POST), then this page is signed out
  // at once, on purpose: no quiet sign-in (session-state.js) brings it back.
  const out = fetch('/api/logout', { method: 'POST', credentials: 'same-origin', keepalive: true }).catch(() => {});
  document.cookie = 'stoa_seen=; Path=/; SameSite=Lax; Max-Age=0';
  signOutHere();
  await Promise.race([out, new Promise((done) => setTimeout(done, LOGOUT_WAIT))]);
  location.reload();
});
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---- A cover Open Library can't serve is dropped ---------------------------------------------------
// With ?default=false a missing cover is a 404. Dropping the img leaves the drawn cover (book pages)
// or the plain row (lists), never a broken-image icon (Juno, UX pass). Capture catches covers that
// load later or arrive with search results.

// Reading Room covers (.cv-box img.cv) sit over their title-and-author block, which shows once the img is gone.
const COVER = 'img.book-cover, img.find-cover, .cover img, .cv-box img.cv';
const drop = (img) => img.parentNode?.removeChild(img);
addEventListener('error', (e) => e.target instanceof HTMLImageElement && e.target.matches(COVER) && drop(e.target), true);
for (const img of $$(COVER)) if (img.complete && img.naturalWidth === 0) drop(img);
// A cover still loading fades in over its title block (150 ms, DIRECTION §4), so nothing shifts or pops. The
// page's priority cover is never held back.
const fadeIn = (img) => {
  if (img.complete || img.fetchPriority === 'high' || !img.matches('.cv-box img.cv')) return;
  img.classList.add('cv-wait');
  const shown = () => img.classList.toggle('cv-wait', false);
  img.addEventListener('load', shown, { once: true });
  img.addEventListener('error', shown, { once: true });
};
for (const img of $$('.cv-box img.cv')) fadeIn(img);
new MutationObserver((list) => {
  for (const m of list)
    for (const n of m.addedNodes) if (n.nodeType === 1) for (const img of n.matches('img') ? [n] : n.querySelectorAll('img.cv')) fadeIn(img);
}).observe(document.body, { childList: true, subtree: true });

// The search field (shared/discover/search-field.js): the placeholder that fits, clear, and "/" to search.
wireFields(document, { open: () => panel?.openFull() });

// ---- Signed in on stoareads.com (WS-25) ----------------------------------------------------------
// One sign-in with stoareads.app: .com has its own session for the same account (the app's SiteGateway,
// reached through /api/*). session-state.js already drew the header from the stoa_state cookie; here
// /api/me confirms it, Sign in comes back to this page, Sign out ends both sites, and Save works in place.

const root = document.documentElement;
const signedIn = () => root.hasAttribute('data-signed-in');
const here = () => location.pathname + location.search;
// In one-site mode (the readable stoa_one_on mirror) Sign in is this site's own /login?to=, as the Worker's
// oneSiteSignIn would answer, so the tap skips the hop (Vera, canary). Otherwise the two-site hand-off, as before.
const oneOn = /(?:^|; )stoa_one_on=1(?:;|$)/.test(document.cookie);
const signInHref = (to) =>
  oneOn ? (to === '/' ? '/login' : `/login?to=${encodeURIComponent(to)}`) : `/api/session/start?to=${encodeURIComponent(to)}`;
for (const a of $$('a[data-session-signin]')) a.href = signInHref(here());

/** The line after a sign-in that cancelled a deletion (Juno checks the copy). */
export const RESTORED_LINE = 'Your account is back. Nothing was erased.';
if (signedIn()) {
  fetch('/api/me', { credentials: 'same-origin' })
    .then((res) => {
      if (res.status === 401 || res.status === 403 || res.status === 404) signOutHere();
      // In the one-site mode every /api answer says so (x-stoa-one); remembered for the next page (session-state.js).
      const one = res.headers.get('x-stoa-one') === '1';
      try {
        if (one) localStorage.setItem('stoa.one', '1');
        else localStorage.removeItem('stoa.one');
      } catch {}
      // Clubs shows for every signed-in reader from before paint (session-state.js); only its chevron (Your clubs) needs
      // the mode, and it follows this answer at once if the mode changed since the last page.
      if (res.ok) root.toggleAttribute('data-one', one);
      // Signed in during a deletion's grace period (SPEC-DELETE-ACCOUNT): the deletion is cancelled and the app says
      // restored until it hears the line was shown. One calm status line under the header, then DELETE /api/me/restored.
      if (res.ok)
        return res
          .json()
          .then((me) => {
            if (me?.restored !== true || document.querySelector('.hd-back')) return;
            const line = Object.assign(document.createElement('p'), { className: 'hd-back', textContent: RESTORED_LINE });
            line.setAttribute('role', 'status');
            (document.querySelector('header.hd') || document.body.firstElementChild)?.after(line);
            fetch('/api/me/restored', { method: 'DELETE', credentials: 'same-origin', keepalive: true }).catch(() => {});
          })
          .catch(() => {});
    })
    .catch(() => {});
}


// Save in Stoa: signed in here, the book goes on the list without leaving the page. The book's title,
// authors and year come from app-books.json, the same list the app saves from. Anything unexpected
// falls back to the app's own save page, which is where the link already goes.
let appBooks = null;
const allBooks = () => (appBooks ??= fetch('/app-books.json').then((r) => (r.ok ? r.json() : { rows: [] })).catch(() => ({ rows: [] })));
const bookFor = async (id) => {
  const row = (await allBooks()).rows.find((r) => r[0] === id);
  return row && { title: row[1], authors: row[2], ...(row[3] ? { year: row[3] } : {}) };
};
// The app matches a book on its list by title, any case, and authors; so does this.
const bookKey = (b) => `${String(b.title).toLowerCase()}\n${JSON.stringify(b.authors || [])}`;
let books = null;
// The member's own list, read once for the status control and "I've read it". Only their own; the app sends it no-store.
const myBooks = () =>
  (books ??= fetch('/api/me/books', { credentials: 'same-origin' })
    .then((res) => (res.ok ? res.json() : null))
    .then((m) => m?.books || [])
    .catch(() => []));
// One status control on every book (F3): Want to read saves in place; a book on My Shelf shows its state and opens one sheet.
initStatus({ signedIn, myBooks, bookFor, signOutHere });
// "Not read yet" (UX audit 4b): on a page with a ranked or genre list, for a member with books on Read. Its code
// loads only then.
if (signedIn() && document.querySelector('ul.grid, ul.rows, ol.rank, ul.rank, .find-list, [data-rr], .find-tools'))
  import('./unread.js')
    .then(({ initUnread }) => initUnread({ signedIn, myBooks, allBooks }))
    .catch(() => {});

// "I've read it" (WS-36): in place when signed in here, else the link goes to the app's /finished/<id>.
initReadIt({ signedIn, myBooks, bookFor, bookKey, signOutHere });
// List pages for a signed-in reader (SPEC-LIST-PAGES phase 2): shelved books last on a like page, loved books on Discover.
// Loaded only where one of those lists is on the page; app-books.json is fetched once, shared with Save.
if (signedIn() && document.querySelector('.lp-order, .lp-liked'))
  import('./list-reader.js')
    .then(({ initListReader }) => initListReader({ signedIn, myBooks, bookFor, bookKey, allBooks }))
    .catch(() => document.querySelectorAll('.lp-order, .lp-liked').forEach((el) => el.classList.add('lp-ready')));

// "Rate books you've read" on the signed-in home, for members with under five ratings (SPEC-PRE-SPRINT §E). The Worker
// marks the slot data-due when the member has under five, so its room is there from the first paint. Its code and
// books load only then, so a signed-out visit, or a member with five, costs nothing.
const rateSlot = document.querySelector('[data-rate-nudge]');
if (rateSlot?.hasAttribute('data-due') && signedIn())
  import('./rate-nudge.js')
    .then((m) => m.mountRateNudge(rateSlot, { myBooks }))
    .catch(() => rateSlot.classList.add('rn-done'));

// My books (SPEC-LIBRARY L4): the shared library module, drawn only for a member signed in here; its code loads only then.
const libSlot = document.querySelector('[data-library]');
if (libSlot && signedIn())
  import('./my-books.js')
    .then((m) => m.mountLibrary(libSlot, { signOutHere }))
    .catch(() => {});

// Your taste (SPEC-MYBOOKS-M §M3): rating, subjects and the dials, drawn only for a member signed in here.
const tasteSlot = document.querySelector('[data-taste]');
if (tasteSlot && signedIn())
  import('./my-books.js')
    .then((m) => m.mountTaste(tasteSlot, { signOutHere }))
    .catch(() => {});

// One-line bylines and cover surnames (shared/discover/fit.js): a byline steps down its ladder to the form that fits,
// and a surname that doesn't fit is hidden, never cut (Juno on #367). Search and Discover draw covers later; it fits those too.
import('./fit.js')
  .then((m) => {
    m.watchLines();
    m.watchMore();
  })
  .catch(() => {});

// ---- The mobile menu closes when you pick something or press Escape --------------------------------

const menu = $('.menu');
if (menu) {
  menu.addEventListener('click', (e) => {
    if (e.target.closest('.menu-sheet a')) menu.open = false;
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.open) {
      menu.open = false;
      $('summary', menu).focus();
    }
  });
}

// ---- Lines from the Stoics, at the top of the page -------------------------------------------------

// Each visit starts on a random line and walks the rest in a shuffled order, a new one every few
// seconds. Back and next step through them by hand, and once someone uses them the lines stop
// turning on their own. Pointing at or focusing the quote holds it; off screen or in a background
// tab nothing turns; with reduced motion they only change when asked.
const sayings = $('[data-sayings]');
if (sayings) {
  const lines = $$('figure', sayings);
  const nav = $('.sayings-nav', sayings);
  const every = 10000;
  // A shuffled order of every line (Fisher-Yates); `step` walks it.
  const order = lines.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  let step = 0;
  let timer = 0;
  let held = false; // pointer or focus is on it
  let manual = still; // someone has used back or next
  let seen = true; // on screen and the tab is visible

  const show = () => {
    const at = order[step];
    lines.forEach((l, n) => {
      l.classList.toggle('on', n === at);
      if (n === at) l.removeAttribute('aria-hidden');
      else l.setAttribute('aria-hidden', 'true');
    });
  };
  const go = (by) => {
    step = (step + by + order.length) % order.length;
    show();
  };
  const run = () => {
    clearTimeout(timer);
    if (!held && !manual && seen) timer = setTimeout(() => (go(1), run()), every);
  };

  show();
  nav.hidden = false;
  for (const b of $$('button', nav)) {
    b.addEventListener('click', () => {
      manual = true;
      $('.sayings-stack', sayings).setAttribute('aria-live', 'polite'); // announce lines asked for
      run();
      go(Number(b.dataset.step));
    });
  }
  sayings.addEventListener('pointerenter', () => ((held = true), run()));
  sayings.addEventListener('pointerleave', () => ((held = false), run()));
  sayings.addEventListener('focusin', () => ((held = true), run()));
  sayings.addEventListener('focusout', () => ((held = false), run()));
  document.addEventListener('visibilitychange', () => ((seen = !document.hidden), run()));
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([e]) => {
      seen = e.isIntersecting && !document.hidden;
      run();
    }).observe(sayings);
  }
  run();
}

// ---- How it works: one phone, the steps of a month scrolling past it ------------------------------

// The step crossing the middle of the screen is the one shown. Plain scrolling; this only swaps the
// picture and marks the step. Without this, each step carries its own screen.
const month = $('[data-month]');
if (month && 'IntersectionObserver' in window) {
  const steps = $$('.month-step', month);
  const shots = $$('[data-shot]', month);
  const dots = $$('.month-dots li', month);
  const show = (n) => {
    steps.forEach((s) => s.classList.toggle('on', s.dataset.step === n));
    shots.forEach((s) => s.classList.toggle('on', s.dataset.shot === n));
    dots.forEach((d, i) => d.classList.toggle('on', String(i + 1) === n));
  };
  // A thin band a little below the middle of the screen. On a phone the screen sits at the top and
  // the words scroll up under it, so the band is lower: a step takes over as soon as its heading is
  // well in view, not after it has passed the phone.
  const narrow = matchMedia('(max-width: 899px)');
  let watch = null;
  const observe = () => {
    watch?.disconnect();
    watch = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) show(e.target.dataset.step);
      },
      { rootMargin: narrow.matches ? '-76% 0px -22% 0px' : '-62% 0px -36% 0px' },
    );
    steps.forEach((s) => watch.observe(s));
  };
  observe();
  narrow.addEventListener('change', observe);
}

// ---- The porch: light through the colonnade -------------------------------------------------------

// The hero's bands of shade drift as you scroll, like the afternoon moving across a porch.
const light = $('[data-porch-light]');
if (light && !still) {
  let queued = false;
  const drift = () => {
    queued = false;
    const y = Math.min(scrollY, innerHeight);
    light.style.setProperty('--sun', `${(-y * 0.12).toFixed(1)}px`);
  };
  addEventListener(
    'scroll',
    () => {
      if (!queued) requestAnimationFrame(drift);
      queued = true;
    },
    { passive: true },
  );
}

// The stoa on the home page: point at a bay, or its description, and that bay takes the light.
const stoa = $('[data-stoa]');
if (stoa) {
  const show = (bay) => {
    if (bay) stoa.dataset.active = bay;
  };
  for (const el of $$('[data-bay]', stoa)) {
    el.addEventListener('pointerenter', () => show(el.dataset.bay));
    el.addEventListener('click', () => show(el.dataset.bay));
  }
  // The patch of sun in the porch bay slides across the floor as the section scrolls past.
  const sun = $('[data-sun]', stoa);
  if (sun && !still && 'IntersectionObserver' in window) {
    let on = false;
    let queued = false;
    const move = () => {
      queued = false;
      const box = stoa.getBoundingClientRect();
      const t = Math.max(0, Math.min(1, 1 - box.bottom / (innerHeight + box.height)));
      sun.setAttribute('transform', `translate(${(t * 60 - 30).toFixed(1)} 0)`);
    };
    const onScroll = () => {
      if (on && !queued) requestAnimationFrame(move);
      queued = true;
    };
    new IntersectionObserver(([e]) => {
      on = e.isIntersecting;
      if (on) move();
    }).observe(stoa);
    addEventListener('scroll', onScroll, { passive: true });
  }
}

// Open source: a Copy button under each command block (UX-003).
for (const pre of $$('pre[data-copy]')) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button secondary copy-code';
  button.textContent = 'Copy';
  button.setAttribute('aria-label', 'Copy these commands');
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(pre.textContent.replace(/\s+#.*$/gm, ''));
      button.textContent = 'Copied';
    } catch {
      button.textContent = 'Select and copy';
    }
    setTimeout(() => (button.textContent = 'Copy'), 2000);
  });
  pre.after(button);
}

// ---- On a phone the topic buttons scroll sideways: start with the current topic in view ------------

const topicRow = $('.topic-nav ul');
const currentTopic = topicRow && $('[aria-current="page"]', topicRow);
if (currentTopic && topicRow.scrollWidth > topicRow.clientWidth) {
  const box = topicRow.getBoundingClientRect();
  const r = currentTopic.getBoundingClientRect();
  if (r.left < box.left || r.right > box.right) topicRow.scrollLeft += r.left - box.left - (box.width - r.width) / 2;
}

// ---- Ask for a book: your words in, up to three books from our list out -----------------------------

// The app chooses from the same list (stoareads.app/api/picks/ask) and Claude writes a line on why
// each fits. Answers are honest about fit (S-004): a book that meets only part of the request says
// what's different, and when nothing fits the closest topics are offered. The request lives in the
// address (?q=), so reload and Back show the same answer (kept for this tab in sessionStorage).
const ask = $('[data-ask]');
if (ask && 'fetch' in window) {
  const app = ask.dataset.app;
  const results = $('.ask-results', ask);
  const input = $('input', ask);
  const button = $('button', ask);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  // The same cloth colour as the book's own page (scripts/books.mjs tone()).
  const tone = (title) => {
    let n = 0;
    for (const ch of title) n = (n * 31 + ch.codePointAt(0)) >>> 0;
    return String(n % 4);
  };
  const topicChips = (list) =>
    `<nav class="topic-nav ask-topics" aria-label="Topics"><ul role="list">${list
      .map((t) => `<li><a href="/books/${encodeURIComponent(t.id)}">${esc(t.label)}</a></li>`)
      .join('')}</ul></nav>`;
  const allTopics = $$('.topic-card').map((a) => ({ id: a.getAttribute('href').split('/').pop(), label: $('.topic-name', a).textContent }));
  // Where to go next when there's no good answer: the closest topics if we know them, else all.
  const nextSteps = (topics = []) => {
    if (topics.length)
      return `<p class="ask-next">Closest on our list:</p>${topicChips(topics)}<p class="ask-more"><a href="/books">See all topics</a></p>`;
    return allTopics.length ? topicChips(allTopics) : '<p class="ask-more"><a href="/books">Browse the topics</a></p>';
  };
  const retry = '<button type="button" class="button secondary ask-retry">Try again</button>';
  const fallback = (message, { topics, again = false } = {}) => {
    results.innerHTML = `<div class="ask-fallback"><p class="ask-note">${esc(message)}</p>${again ? retry : ''}${nextSteps(topics)}</div>`;
  };
  const row = (b) => {
    const author = b.authors.join(' and ');
    const partial = b.fit === 'partial';
    const notes = [
      b.lengthLabel ? `<span class="book-note book-length">${esc(b.lengthLabel)}</span>` : '',
      b.prize ? `<span class="book-note">${esc(b.prize)}</span>` : '',
      `<a class="book-note" href="/books/${encodeURIComponent(b.topic.id)}#${encodeURIComponent(b.id)}">More in ${esc(b.topic.label)}</a>`,
    ].join('');
    return `<li class="pick${partial ? ' pick-partial' : ''}">
      <span class="cloth" data-tone="${tone(b.title)}" aria-hidden="true"><span class="cloth-title"${b.title.split(/\s+/).some((w) => w.length > 11) ? ' data-long' : ''}>${esc(curl(b.title))}</span><span class="cloth-author">${esc(curl(author))}</span></span>
      <div class="pick-body">
        <div class="pick-head">
          <p class="pick-fit">${partial ? `Partly fits. ${esc(b.missing || '')}` : 'Fits what you asked'}</p>
          <h3 class="pick-title">${esc(curl(b.title))}</h3>
          <p class="pick-by">${esc(curl(author))}, ${esc(b.yearLabel)}</p>
        </div>
        <p class="pick-why">${esc(curl(b.reason))}</p>
        <p class="pick-notes">${notes}</p>
        <p class="pick-actions">
          <a class="pick-save" href="/save/${encodeURIComponent(b.id)}?from=ask" aria-label="Want to read ${esc(b.title)}">Want to read</a>
          <a class="pick-club" href="/read/${encodeURIComponent(b.id)}?from=ask" aria-label="Read ${esc(b.title)} with a club">Read with a club</a>
        </p>
      </div>
    </li>`;
  };
  const show = (q, data) => {
    if (!data.picks?.length) {
      fallback(data.note || 'Nothing on our list fits that yet.', { topics: data.topics });
      return results.firstElementChild.insertAdjacentHTML('afterbegin', `<p class="ask-for">For “${esc(q)}”</p>`);
    }
    results.innerHTML = `<p class="ask-for">For “${esc(q)}”</p>${data.note ? `<p class="ask-note">${esc(data.note)}</p>` : ''}<ol class="picks ask-picks" role="list">${data.picks
      .map(row)
      .join('')}</ol>${data.note && data.topics?.length ? nextSteps(data.topics) : ''}<p class="ask-fine ask-limits">Picks come only from our short list, so a very specific request may only partly fit. Reasons are written by AI and can be wrong.</p>`;
  };
  // This tab's last answer, so reload and Back don't ask again.
  const memo = {
    key: 'stoa.ask',
    get(q) {
      try {
        const v = JSON.parse(sessionStorage.getItem(this.key) || 'null');
        return v && v.q === q ? v.data : null;
      } catch {
        return null;
      }
    },
    put(q, data) {
      try {
        sessionStorage.setItem(this.key, JSON.stringify({ q, data }));
      } catch {}
    },
  };
  const setAddress = (q) => {
    const url = new URL(location.href);
    if (q) url.searchParams.set('q', q);
    else url.searchParams.delete('q');
    history.replaceState(null, '', url);
  };
  let busy = false;
  const run = async (q) => {
    if (busy) return;
    if (q.length < 3) {
      // Clear the old request too, so a reload doesn't bring its answer back (QA1-14).
      setAddress('');
      results.innerHTML = '<p class="ask-note">Tell us a little more, like “a short history of Rome” or “something calm for a hard week”.</p>';
      return input.focus();
    }
    setAddress(q);
    const kept = memo.get(q);
    if (kept) return show(q, inScope(kept, await loadScope()));
    busy = true;
    button.setAttribute('aria-disabled', 'true');
    button.textContent = 'Looking…';
    ask.setAttribute('aria-busy', 'true');
    results.innerHTML = '<p class="ask-busy"><span class="spinner" aria-hidden="true"></span>Looking through our list…</p>';
    // Never wait more than about eleven seconds: after that, the topics and a way to try again. The app waits up to 9 s
    // for Claude (app #617).
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 11000);
    try {
      const res = await fetch(`${app}/api/picks/ask`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ q }),
        signal: stop.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429) fallback(data.error || 'That’s a lot of asks for now. Try a topic, or ask again later.');
      else if (!res.ok) fallback(data.error || 'We couldn’t ask just now.', { again: true });
      else {
        memo.put(q, data);
        show(q, inScope(data, await loadScope()));
      }
    } catch (e) {
      fallback(e?.name === 'AbortError' ? 'That took too long. Try again, or pick a topic.' : 'We couldn’t reach Stoa just now. Check your connection and try again.', { again: true });
    } finally {
      clearTimeout(timer);
      busy = false;
      button.removeAttribute('aria-disabled');
      button.textContent = 'Ask';
      ask.removeAttribute('aria-busy');
    }
  };
  // Example asks, each mixing a subject with a length or form, and each one our list answers well
  // (checked against data/BOOKS.md: Thinking, Fast and Slow, The Demon-Haunted World; SPQR, Rubicon;
  // Superforecasting; Surely You're Joking, Mr. Feynman!, Entangled Life). Nonfiction only (N-010). Kept under ~24
  // characters so they fit the field on a 375px phone. A different one on each visit.
  const examples = ['How the mind fools us', 'Rome, for a long winter', 'How to think about risk', 'Science told as a story'];
  if (!input.value) input.placeholder = examples[Math.floor(Math.random() * examples.length)];
  ask.hidden = false;
  // The plain link it replaces stays for anyone without scripts.
  $$('[data-ask-instead]').forEach((el) => (el.hidden = true));
  ask.addEventListener('submit', (e) => {
    e.preventDefault();
    run(input.value.trim());
  });
  results.addEventListener('click', (e) => {
    if (e.target.closest('.ask-retry')) run(input.value.trim());
  });
  // Opened with ?q=: show that answer (from this tab's memory if we have it).
  const asked = new URLSearchParams(location.search).get('q');
  if (asked && asked.trim().length >= 3) {
    input.value = asked.trim().slice(0, 300);
    run(input.value);
  }
}

// L2-05: share a book page. Phones get the system share sheet; elsewhere the link is copied.
for (const button of document.querySelectorAll('[data-share]')) {
  const box = button.closest('.book-share');
  const status = box.querySelector('.book-share-status');
  const url = document.querySelector('link[rel="canonical"]')?.href || location.href;
  if (!navigator.share && !navigator.clipboard) continue;
  box.hidden = false;
  button.addEventListener('click', async () => {
    status.textContent = '';
    try {
      if (navigator.share) await navigator.share({ title: button.dataset.title, url });
      else {
        await navigator.clipboard.writeText(url);
        status.textContent = 'Link copied.';
      }
    } catch (e) {
      if (e?.name !== 'AbortError') status.textContent = `Couldn’t share. The link is ${url}`;
    }
  });
}

// ---- L2-03: the guide's step strip marks the step in view, and the questions can be copied ---------

const steps = $('.guide-steps');
if (steps && 'IntersectionObserver' in window) {
  const links = $$('a', steps);
  const mark = (id) => {
    for (const a of links) {
      if (a.hash === `#${id}`) {
        if (a.getAttribute('aria-current') === 'step') continue;
        a.setAttribute('aria-current', 'step');
        // On a phone the strip scrolls sideways: keep the current chip in view without moving the page.
        const row = a.closest('ol');
        if (row.scrollWidth > row.clientWidth) {
          const box = row.getBoundingClientRect();
          const r = a.getBoundingClientRect();
          if (r.left < box.left || r.right > box.right) {
            row.scrollTo({ left: row.scrollLeft + r.left - box.left - 16, behavior: still ? 'auto' : 'smooth' });
          }
        }
      } else a.removeAttribute('aria-current');
    }
  };
  // A one-pixel line just under the header and the strip: the step crossing it is the current one.
  const line = innerWidth >= 1000 ? 120 : 160;
  const watch = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) mark(e.target.id);
    },
    { rootMargin: `-${line}px 0px -${Math.max(innerHeight - line - 1, 0)}px 0px` },
  );
  $$('.guide-step').forEach((s) => watch.observe(s));
}

for (const button of $$('[data-copy-questions]')) {
  const box = button.closest('.guide-copy');
  const status = $('.guide-copy-status', box);
  if (!navigator.clipboard) continue;
  box.hidden = false;
  button.addEventListener('click', async () => {
    const list = $$('li', box.closest('.guide-questions'));
    const text = list.map((li, i) => `${i + 1}. ${li.textContent.trim()}`).join('\n');
    try {
      await navigator.clipboard.writeText(`Questions for any book\n\n${text}\n\nFrom ${location.origin}/guide`);
      status.textContent = 'Copied';
    } catch {
      status.textContent = 'Couldn’t copy. Select the questions to copy them.';
    }
    setTimeout(() => (status.textContent = ''), 4000);
  });
}

// ---- SP-02: take a book's questions to your club: copy them for a group chat, or print one sheet ----

for (const box of $$('.talk-prep')) {
  const copy = $('[data-copy-talk]', box);
  const status = $('.talk-prep-status', box);
  const say = (text) => {
    status.textContent = text;
    setTimeout(() => (status.textContent = ''), 4000);
  };
  box.hidden = false;
  if (!navigator.clipboard) copy.hidden = true;
  copy.addEventListener('click', async () => {
    const url = document.querySelector('link[rel="canonical"]')?.href || location.href;
    const qs = $$('li', box.closest('.talk')).map((li, i) => `${i + 1}. ${li.textContent.trim()}`);
    try {
      await navigator.clipboard.writeText(`${copy.dataset.title}\n\nQuestions to talk about:\n${qs.join('\n')}\n\n${url}`);
      say('Copied. Paste it into your club’s chat.');
    } catch {
      say('Couldn’t copy. Select the questions to copy them.');
    }
  });
  $('[data-print]', box).addEventListener('click', () => print());
}

// ---- The header: the Discover panel, "Your clubs" and the phone menu (shared/discover/site-header.js) ---------------
// Read with others (PROPOSAL-CLUBS-CONNECTED P1 #1): a member already in a club sees only "Start another club". One read
// of their clubs, signed in only, shared with the header's Your clubs; on any failure the section stays as it is.
const clubsDoor = document.querySelector('[data-with-others]');
let myClubs = null;
const loadMyClubs = () => {
  const mine = (myClubs ||= fetchClubs());
  mine.catch(() => {
    if (myClubs === mine) myClubs = null; // a failure is never kept (the header's Try again reads afresh)
  });
  return mine;
};
if (clubsDoor && signedIn())
  loadMyClubs()
    .then((clubs) => clubsDoor.toggleAttribute('data-in-a-club', clubs.length > 0))
    .catch((e) => e?.signedOut && signOutHere());
// A 401 from your clubs is a sign-in that ended: the list says so with Sign in, and this page signs itself out at once
//, as /api/me's 401 does.
// The bottom bar (site-header.mjs tabBar) steps aside while a field has the phone's keyboard, as the app's tab bar does
// on the app's own pages (public/mobile.js, body.typing).
{
  const f = 'input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=file],[type=range]),textarea,select';
  const set = () => document.documentElement.classList.toggle('nb-typing', !!document.activeElement?.matches?.(f));
  document.addEventListener('focusin', set);
  document.addEventListener('focusout', () => setTimeout(set, 50));
}
wireSiteHeader(document, {
  loadClubs: () => loadMyClubs(),
  switchTo: (c) => postSwitch(c),
  signIn: () => signInHref(here()),
  onSignedOut: () => signOutHere(),
});

// Previous and Next on the sideways rows at desktop (UX-AUDIT-2 PL15).
try {
  wireRowArrows(document);
} catch {}
// Home's topic chips (HOME-DISCOVER-V2 §v2.2): its code loads only where the chips are.
if (document.querySelector('[data-home-topics]'))
  import('./home-topics.js')
    .then(({ wireHomeTopics }) => wireHomeTopics(document))
    .catch(() => {});
// For you on Discover (DZ-3): a signed-in reader's own row, from the app's engine; signed out the frame stays hidden.
const forYouSec = document.querySelector('[data-for-you]');
if (forYouSec && signedIn())
  import('./discover-for-you.js')
    .then(({ forYouRow }) => forYouRow(forYouSec))
    .catch(() => forYouSec.remove());
else if (forYouSec) {
  forYouSec.remove();
  try {
    localStorage.removeItem('stoa.fy'); // signed out: the next sign-in starts without the row's room
    localStorage.removeItem('stoa.ycr'); // nor the clubs strip's (R3-23)
    localStorage.removeItem('stoa.club-act'); // nor a book page's club line (R3-42)
    localStorage.removeItem('stoa.ycrh'); // nor Home's (R3-92)
  } catch {}
}
// The club in your own Stoa (P1 #2): "Your club is reading" on Discover, and Suggest or your pick on a book page.
if (signedIn() && document.querySelector('main[data-discover], main.dh-home, .bk-acts'))
  import('./my-clubs.js')
    .then(({ initMyClubs }) => initMyClubs())
    .catch(() => {});

// ---- Search (SPEC-SEARCH-BAR §2, §3; shared/discover/search-field.js) --------------------------------------
// One behaviour for every bar: on a phone any bar or the header icon opens the full-screen search; on a wide screen
// the header's and the home's bars open the panel under themselves. Without JavaScript the icon is a link to /browse.
// Try (SPEC-SEARCH-BAR §3): the first-prompts bank's new-reader mix, picked fresh for this load by Stoa's engine,
// skipping lines already tapped in this browser; the ask box's own hint line is left to the ask box. Ids only kept.
const freshTries = async () => {
  const [{ pickPrompts }, data] = await Promise.all([import('/rec-web/prompts.js'), fetch('/prompts.json').then((r) => (r.ok ? r.json() : Promise.reject(r.status)))]);
  let tapped = [];
  try {
    const t = JSON.parse(localStorage.getItem('stoa.asks.tapped') || '[]');
    if (Array.isArray(t)) tapped = t.filter((x) => typeof x === 'string');
  } catch {}
  const seed = Math.random().toString(36).slice(2);
  return pickPrompts(data.bank || [], {}, { seed, tapped }).slice(1, 4);
};
// On My Shelf, search's modules wait for the shelf's first draw (or 8 s), so they don't share a slow line with it.
const shelfDrawn = libSlot && signedIn() ? new Promise((done) => { document.addEventListener('stoa:shelf-drawn', done, { once: true }); setTimeout(done, 8000); }) : null;
const panel = wirePanel(document, $('#ss'), {
  after: shelfDrawn,
  load: () => import('/search-sheet.js'),
  warm: () => import('/search.js').then((m) => m.sheetFind('', 0)).catch(() => {}),
  tries: freshTries,
});
