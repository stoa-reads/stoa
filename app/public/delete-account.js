// Deleting your account (/settings/delete), Juno's SPEC-DELETE-ACCOUNT (sprint 6; the owner 03:06 and 04:28 UTC Nov 14).
// Four steps on one page, one showing at a time: softer exits first, what goes in each club (with real counts from
// GET /api/me/delete-preview), confirm it's you, then done. "Keep my account" is on every step and changes nothing.
// Deleting hides the account at once and erases it after 7 days; any sign-in before then brings it all back.
// The page is personal, so it wears Stoa's look; club names are plain text. No email is sent.

import { h, api, ApiError, avatar, authorList } from './ui.js';

const STEPS = 4;
export const PHRASE = 'delete my account';

/** Whether what someone typed is the phrase: any case, spaces at either end ignored. */
export const phraseMatches = (typed) =>
  String(typed ?? '')
    .trim()
    .toLowerCase() === PHRASE;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Saturday, 21 November", in the reader's own time zone. */
export function erasedOn(at) {
  const d = new Date(at);
  const weekday = d.toLocaleDateString('en-GB', { weekday: 'long' });
  const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  // Day and month never part at a line end (Juno: "21 / November" at 375).
  return `${weekday}, ${date.replace(' ', '\u00a0')}`;
}

// ---- Download my books (CSV) ------------------------------------------------------------------------------------

const COLUMNS = ['Title', 'Author', 'Year', 'Shelf', 'Rating', 'Date finished', 'Notes'];
const SHELF = { want: 'Want to read', reading: 'Reading now', read: 'Read', dnf: 'Did not finish' };

/**
 * One CSV cell: always quoted, quotes doubled, and a cell a spreadsheet could run as a formula (starting with = + - @,
 * tab or CR) starts with ' instead (Forge §7).
 */
export function csvCell(value) {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** My Shelf as CSV, built here from the books this browser already reads. Nothing new leaves the server. */
export function booksCsv(books) {
  const rows = books.map((b) => [
    b.title,
    authorList(b.authors, ', '),
    b.year ?? '',
    SHELF[b.shelf] || b.shelf || '',
    b.rating ?? '',
    b.finishedOn ? (b.finishedYearOnly ? String(b.finishedOn).slice(0, 4) : String(b.finishedOn).slice(0, 10)) : '',
    b.note ?? '',
  ]);
  return [COLUMNS, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

async function downloadBooks() {
  const { books = [] } = await api('GET', '/api/me/books');
  const url = URL.createObjectURL(new Blob([booksCsv(books)], { type: 'text/csv;charset=utf-8' }));
  const a = h('a', { href: url, download: 'my-shelf.csv', hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- The lines in step 2 ----------------------------------------------------------------------------------------

/** What deleting removes in one club, only what is true for this person. */
export function clubLines(c) {
  const { reviews, posts, openVotes, rsvps, picks, sharebacks } = c.counts;
  const lines = [];
  if (reviews || posts) {
    const what = [reviews && plural(reviews, 'review'), posts && plural(posts, 'post')].filter(Boolean).join(' and ');
    lines.push(`Your ${what}${posts ? ', with the replies under them,' : ''} ${reviews + posts === 1 ? 'is' : 'are'} erased.`);
  }
  if (openVotes) lines.push('Your votes in the open round are removed. Closed results stay as they are.');
  if (picks || sharebacks)
    lines.push(
      picks && sharebacks
        ? 'Your pick and share-back for this round are erased.'
        : picks
          ? 'Your pick for this round is erased.'
          : 'Your share-back for this round is erased.',
    );
  if (rsvps) lines.push(`Your ${plural(rsvps, 'RSVP')} ${rsvps === 1 ? 'is' : 'are'} removed.`);
  if (!lines.length) lines.push('Your membership is removed.');
  return lines;
}

const STAYS = 'Books you suggested and gatherings you hosted stay with the club, without your name.';

/** The one reason the button can't continue yet, said next to it (never hidden behind the disabled state). */
export function blockReason(clubs, closing) {
  const organiser = clubs.find((c) => c.blocker === 'only-organiser');
  if (organiser) return `Choose an organizer for ${organiser.name} first.`;
  const alone = clubs.find((c) => c.blocker === 'only-member' && !closing.has(c.clubId));
  if (alone) return `Select “Close ${alone.name} with my account” first.`;
  return '';
}

// ---- Step 4, after a full load signed out ----------------------------------------------------------------------

const DONE_KEY = 'stoa.account-deleted';

/** "A", "A and B", "A, B and C". */
const listNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/**
 * Step 3's line about clubs, naming them (Juno 13:10): the clubs left, the clubs that close with the account, or both.
 * Empty when there are none.
 */
export function clubsLine(clubs, closing) {
  const leave = clubs.filter((c) => !closing.has(c.clubId)).map((c) => c.name);
  const close = clubs.filter((c) => closing.has(c.clubId)).map((c) => c.name);
  const closes = close.length === 1 ? `${close[0]} closes` : `${listNames(close)} close`;
  if (leave.length && close.length) return `You’ll leave ${listNames(leave)}, and ${closes}.`;
  if (leave.length === 1) return `You’ll leave ${leave[0]}.`; // no count for one (Juno, #466)
  if (leave.length) return `You’ll leave ${leave.length} clubs: ${listNames(leave)}.`;
  if (close.length === 1) return `${close[0]} closes with your account.`;
  if (close.length) return `${close.length} clubs close with your account: ${listNames(close)}.`;
  return '';
}

/** The note step 3 leaves for step 4, once, and only for a few minutes. */
export function takeDone(store = globalThis.sessionStorage, now = Date.now()) {
  try {
    const raw = store.getItem(DONE_KEY);
    store.removeItem(DONE_KEY);
    const done = raw ? JSON.parse(raw) : null;
    return done && now - done.at < 10 * 60 * 1000 ? done : null;
  } catch {
    return null;
  }
}

export function donePage(done, { render }) {
  render(
    h(
      'section',
      { class: 'narrow delete-flow', 'aria-labelledby': 'delete-title' },
      h('p', { class: 'eyebrow' }, `Step ${STEPS} of ${STEPS}`),
      h('h1', { id: 'delete-title', tabindex: '-1' }, done.dueAt ? 'Your account is hidden' : 'Your account is deleted'),
      done.dueAt
        ? h(
            'p',
            { class: 'lede' },
            `It will be erased on ${erasedOn(done.dueAt)}. Until then, signing in brings everything back, just as it was.`,
          )
        : h('p', { class: 'lede' }, 'Your account is erased.'),
      h('p', {}, 'Thank you for reading with us.'),
      h('p', { class: 'delete-done-actions' }, h('a', { class: 'button secondary', href: '/' }, 'Go to StoaReads')),
      // A separate, plain path back (Atlas, Vera on #421): never where this page leads by itself.
      done.dueAt
        ? h('p', { class: 'delete-changed hint' }, 'Changed your mind? ', h('a', { href: '/login' }, 'Sign in'), '.')
        : null,
    ),
  );
}

// ---- The page -----------------------------------------------------------------------------------------------------

export async function deleteAccountPage(me, { render, navigate, signOut, signedOut = () => {} }) {
  let preview = await api('GET', '/api/me/delete-preview');
  const fromHash = Number(/^#step-([1-3])$/.exec(location.hash)?.[1]);
  let step = fromHash || 1;
  let downloaded = false;
  const closing = new Set();
  const openClubId = me.club?.id ?? null;
  // The open club's members, for "Make organizer" when you're its only one.
  let openMembers = null;

  const keep = () => navigate('/settings');
  const go = (n) => {
    document.querySelector('.toast.delete-toast')?.remove();
    step = n;
    history.replaceState(history.state, '', `/settings/delete${n > 1 ? `#step-${n}` : ''}`);
    draw();
    document.querySelector('.delete-flow h1')?.focus();
  };
  const refresh = async () => {
    preview = await api('GET', '/api/me/delete-preview');
    for (const id of [...closing])
      if (!preview.clubs.some((c) => c.clubId === id && c.blocker === 'only-member')) closing.delete(id);
  };
  const status = (el, text, error = true) => {
    el.textContent = text;
    el.classList.toggle('error', error);
  };

  async function loadMembers() {
    if (!openClubId || !preview.clubs.some((c) => c.clubId === openClubId && c.blocker === 'only-organiser')) return;
    const club = await api('GET', '/api/club').catch(() => null);
    openMembers = club ? club.members.filter((m) => m.id !== me.member.id) : [];
  }

  /** Leaving one club: today's Leave, for that club only. Another club opens first, then leaves. */
  async function leaveClub(c, e) {
    if (!confirm(`Leave ${c.name}? Your account and your own books stay. The club’s invite link brings you back.`)) return;
    try {
      if (c.clubId !== openClubId) await api('POST', '/api/me/switch', { memberId: c.memberId });
      await api('DELETE', `/api/members/${c.memberId}`);
      try {
        sessionStorage.setItem('stoa.notice', `You left ${c.name}. Your account is still here.`);
      } catch {}
      location.assign('/settings');
    } catch (err) {
      e.target.closest('li')?.append(h('p', { class: 'form-status error', role: 'status' }, err.message));
    }
  }

  /** Another club of yours where you're the only organiser: open it here, so its members can be listed. */
  async function openToHandOver(c) {
    await api('POST', '/api/me/switch', { memberId: c.memberId });
    location.assign('/settings/delete#step-2');
  }

  const row = (label, hint, onclick, extra = {}) =>
    h(
      'li',
      {},
      h(
        'button',
        { type: 'button', class: 'delete-row', onclick, ...extra },
        h('span', {}, label),
        hint ? h('span', { class: 'hint' }, hint) : null,
      ),
    );

  const footer = (primary, secondary) => h('div', { class: 'delete-actions' }, primary, secondary);
  const keepButton = (cls = 'primary') => h('button', { type: 'button', class: cls, onclick: keep }, 'Keep my account');
  const continueLink = (onclick, { disabled = false, reason = '' } = {}) =>
    h(
      'span',
      { class: 'delete-continue' },
      h(
        'button',
        { type: 'button', class: 'link-button', onclick, disabled, 'aria-describedby': reason ? 'delete-reason' : null },
        'Continue to delete',
      ),
      reason ? h('span', { id: 'delete-reason', class: 'hint delete-reason' }, reason) : null,
    );

  function frame(title, ...body) {
    return h(
      'section',
      { class: 'narrow delete-flow', 'aria-labelledby': 'delete-title' },
      step < 4 ? h('p', { class: 'eyebrow' }, `Step ${step} of ${STEPS}`) : null,
      h('h1', { id: 'delete-title', tabindex: '-1' }, title),
      ...body,
      step > 1 && step < 4
        ? h(
            'p',
            { class: 'delete-back' },
            h('button', { type: 'button', class: 'link-button', onclick: () => go(step - 1) }, 'Back'),
          )
        : null,
    );
  }

  function stepOne() {
    const rows = [];
    for (const c of preview.clubs)
      if (!c.blocker) rows.push(row(`Leave ${c.name}`, 'Your account stays.', (e) => leaveClub(c, e)));
    rows.push(row('Sign out on this device', null, () => signOut()));
    rows.push(
      row('Sign out everywhere', null, async () => {
        await api('POST', '/api/me/sessions/sign-out-others');
        signOut();
      }),
    );
    if (preview.books)
      rows.push(
        row('Download my books', `A CSV of My Shelf: ${plural(preview.books, 'book')}`, async (e) => {
          await downloadBooks();
          downloaded = true;
          e.currentTarget.querySelector('.hint').textContent = 'Downloaded.';
        }),
      );
    if (preview.publicPage)
      rows.push(
        row('Make my reading page private', null, async (e) => {
          const b = e.currentTarget;
          await api('PATCH', '/api/me/reader', { public: false });
          preview.publicPage = false;
          b.replaceChildren(h('span', {}, 'Your reading page is private.'));
          b.disabled = true;
        }),
      );
    return frame(
      'Before you go',
      h('p', { class: 'lede' }, 'If you want a break rather than a goodbye, one of these may fit better.'),
      h('ul', { class: 'delete-rows' }, rows),
      footer(
        keepButton(),
        continueLink(() => go(2)),
      ),
    );
  }

  function organiserBlocker(c) {
    const here = c.clubId === openClubId;
    const list =
      here && openMembers
        ? h(
            'ul',
            { class: 'delete-handover' },
            openMembers.map((m) =>
              h(
                'li',
                {},
                h('span', { class: 'member' }, avatar(m, 32), h('span', {}, m.name)),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'secondary',
                    onclick: async (e) => {
                      const say = e.currentTarget.closest('.delete-club').querySelector('[data-say]');
                      try {
                        await api('PATCH', `/api/members/${m.id}`, { role: 'organizer' });
                        await refresh();
                        draw();
                        toast(`${m.name} is an organizer of ${c.name}.`, async () => {
                          await api('PATCH', `/api/members/${m.id}`, { role: 'member' });
                          await refresh();
                          await loadMembers();
                          draw();
                        });
                      } catch (err) {
                        status(say, err.message);
                      }
                    },
                  },
                  'Make organizer',
                ),
              ),
            ),
          )
        : h(
            'p',
            {},
            h('button', { type: 'button', class: 'secondary', onclick: () => openToHandOver(c) }, `Open ${c.name} to choose`),
          );
    return h(
      'div',
      { class: 'delete-blocker', role: 'note' },
      h('p', {}, `You’re the only organizer of ${c.name}. Choose who looks after it before you go.`),
      list,
      h(
        'p',
        {},
        h(
          'a',
          {
            href: '/club/settings#delete-club',
            'data-link': here ? true : null,
            onclick: here
              ? null
              : async (e) => {
                  e.preventDefault();
                  await api('POST', '/api/me/switch', { memberId: c.memberId });
                  location.assign('/club/settings#delete-club');
                },
          },
          'Close the club for everyone instead',
        ),
      ),
      h('p', { class: 'form-status', role: 'status', 'data-say': true }),
    );
  }

  function memberBlocker(c) {
    return h(
      'div',
      { class: 'delete-blocker', role: 'note' },
      h('p', {}, `You’re the only member of ${c.name}. It closes when you delete your account.`),
      h(
        'label',
        { class: 'check' },
        h('input', {
          type: 'checkbox',
          checked: closing.has(c.clubId),
          onchange: (e) => {
            if (e.target.checked) closing.add(c.clubId);
            else closing.delete(c.clubId);
            draw({ keepFocus: true });
          },
        }),
        ` Close ${c.name} with my account`,
      ),
    );
  }

  function stepTwo() {
    const clubs = preview.clubs.map((c) =>
      h(
        'section',
        { class: 'card delete-club', 'aria-label': c.name },
        h('h2', {}, c.name),
        c.blocker === 'only-organiser' ? organiserBlocker(c) : c.blocker === 'only-member' ? memberBlocker(c) : null,
        h(
          'ul',
          { class: 'delete-lines' },
          [...clubLines(c), STAYS].map((t) => h('li', {}, t)),
        ),
        c.blocker
          ? null
          : h(
              'p',
              {},
              h('button', { type: 'button', class: 'link-button', onclick: (e) => leaveClub(c, e) }, 'Leave this club instead'),
            ),
      ),
    );
    const you = h(
      'section',
      { class: 'card delete-club', 'aria-label': 'You' },
      h('h2', {}, 'You'),
      h(
        'ul',
        { class: 'delete-lines' },
        h('li', {}, `My Shelf: ${plural(preview.books, 'book')}, with your ratings and notes.`),
        h('li', {}, 'Your taste settings and your reading page.'),
        h('li', {}, 'Your name, photo, email, password and sign-in methods.'),
      ),
      preview.unlinked
        ? h(
            'p',
            { class: 'muted' },
            'You also have a separate sign-in that isn’t linked to this account. Deleting here doesn’t affect it.',
          )
        : null,
      preview.books && !downloaded
        ? h(
            'p',
            {},
            h(
              'button',
              {
                type: 'button',
                class: 'link-button',
                onclick: async (e) => {
                  await downloadBooks();
                  downloaded = true;
                  e.currentTarget.replaceWith(h('span', { class: 'hint' }, 'Downloaded.'));
                },
              },
              'Download my books',
            ),
          )
        : null,
    );
    const reason = blockReason(preview.clubs, closing);
    return frame(
      'What deleting removes',
      h(
        'p',
        { class: 'lede' },
        preview.clubs.length
          ? 'Deleting your account takes you out of every club you’re in. Here is what that means for each one.'
          : 'Here is what deleting your account removes.',
      ),
      ...clubs,
      you,
      footer(
        keepButton(),
        continueLink(() => go(3), { disabled: Boolean(reason), reason }),
      ),
    );
  }

  function stepThree() {
    const n = preview.clubs.length;
    const days = preview.graceDays || 0;
    const input = h('input', {
      type: 'text',
      name: 'phrase',
      id: 'delete-phrase',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      oninput: () => sync(),
    });
    const say = h('p', { class: 'form-status', role: 'status' });
    const reasonEl = h('span', { id: 'delete-phrase-reason', class: 'hint delete-reason' });
    const button = h(
      'button',
      { type: 'submit', class: 'danger', 'aria-describedby': 'delete-phrase-reason' },
      'Delete my account',
    );
    function sync() {
      const ok = preview.confirmed && phraseMatches(input.value);
      button.disabled = !ok;
      reasonEl.textContent = !preview.confirmed ? 'Confirm it’s you above first.' : ok ? '' : 'Type the words above to continue.';
    }
    const reauth = preview.confirmed
      ? null
      : preview.hasPassword
        ? (() => {
            const pw = h('input', {
              type: 'password',
              name: 'password',
              id: 'delete-password',
              autocomplete: 'current-password',
            });
            const pwSay = h('p', { class: 'form-status', role: 'status' });
            return h(
              'form',
              {
                class: 'card delete-reauth',
                'data-no-draft': true,
                onsubmit: async (e) => {
                  e.preventDefault();
                  try {
                    await api('POST', '/api/me/reauth', { password: pw.value });
                    preview.confirmed = true;
                    draw();
                    document.getElementById('delete-phrase')?.focus();
                  } catch (err) {
                    status(pwSay, err.message);
                  }
                },
              },
              h('label', { for: 'delete-password' }, 'Your password'),
              pw,
              h('button', { type: 'submit', class: 'secondary' }, 'Confirm'),
              pwSay,
            );
          })()
        : h(
            'div',
            { class: 'card delete-reauth' },
            h('p', {}, 'You signed in a while ago. Sign in again to confirm it’s you, and you’ll come back here.'),
            h(
              'button',
              {
                type: 'button',
                class: 'secondary',
                onclick: async () => {
                  await api('POST', '/api/logout').catch(() => {});
                  location.assign(`/login?to=${encodeURIComponent('/settings/delete')}`);
                },
              },
              'Sign in again',
            ),
          );
    const clubsClause = n
      ? `${clubsLine(preview.clubs, closing)} Your books and writing will be erased then.`
      : 'Your books and writing will be erased then.';
    const line = days
      ? `Your account will be hidden now and erased in ${days} days. ${clubsClause} Sign in before then to keep everything.`
      : 'Your account and everything in it will be erased now.';
    const formEl = h(
      'form',
      {
        class: 'delete-confirm',
        'data-no-draft': true,
        onsubmit: async (e) => {
          e.preventDefault();
          if (button.disabled) return;
          button.disabled = true;
          try {
            const done = await api('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [...closing] });
            // Signed out everywhere now. Step 4 is drawn here, from this answer: a full load of /settings/delete has no
            // session, and stoareads.com sends that to sign-in, where signing in would undo this (Vera, #421). The
            // shell drops the account's header and tabs first; a reload on the app finds the note and draws it again.
            const note = { dueAt: done.dueAt ?? null, at: Date.now() };
            try {
              sessionStorage.setItem(DONE_KEY, JSON.stringify(note));
            } catch {}
            signedOut();
            donePage(note, { render });
            document.querySelector('.delete-flow h1')?.focus();
          } catch (err) {
            if (err instanceof ApiError && err.status === 403) {
              preview.confirmed = false;
              draw();
              return;
            }
            if (err instanceof ApiError && err.status === 409) {
              // A blocker came back (someone left meanwhile): step 2 shows it in place, with nothing lost.
              await refresh();
              await loadMembers();
              go(2);
              return;
            }
            status(say, err.message);
            sync();
          }
        },
      },
      h('label', { for: 'delete-phrase' }, 'Type ', h('strong', {}, PHRASE), ' to confirm'),
      input,
      h('p', { class: 'delete-final' }, line),
      h('div', { class: 'delete-actions' }, button, reasonEl),
      say,
    );
    queueMicrotask(sync);
    return frame('Confirm it’s you', reauth, formEl, footer(keepButton('secondary'), null));
  }

  function toast(text, undo) {
    document.querySelector('.toast.delete-toast')?.remove();
    const t = h(
      'div',
      { class: 'toast delete-toast', role: 'status' },
      h('span', {}, text),
      h(
        'button',
        {
          type: 'button',
          class: 'link-button',
          onclick: async () => {
            t.remove();
            await undo();
          },
        },
        'Undo',
      ),
    );
    document.body.append(t);
    setTimeout(() => t.remove(), 8000);
  }

  function draw({ keepFocus = false } = {}) {
    const active = keepFocus ? document.activeElement?.closest?.('.delete-club')?.getAttribute('aria-label') : null;
    render([stepOne, stepTwo, stepThree][step - 1]());
    if (active) document.querySelector(`.delete-club[aria-label="${CSS.escape(active)}"] input[type=checkbox]`)?.focus();
  }

  await loadMembers();
  draw();
}
