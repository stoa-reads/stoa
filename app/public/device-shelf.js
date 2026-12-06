// The books on this phone, moved to an account (SPEC-FIRST-FIVE §3.5, §6). One site only: the device shelf is
// stoareads.com's (`stoa:kept`, site/keep.js), and the app's pages share its address only in the one-site mode.
//
// - Read: the site's own store, every entry checked again here; anything malformed is left out, never trusted. A
//   loved tap is the entry's `loved: true` (§6 rule 2: one store, so the Kept page and the grid can't disagree).
// - Ask (§6 rules 4, 5): a sign-in never takes the shelf without a question, unless the reader chose "Keep my shelf"
//   in this tab (`stoa:keep-shelf` in sessionStorage, set by the site's button) and the account has no books yet.
//   "Not now" isn't asked again in this tab.
// - Write: POST /api/me/device-shelf in batches, which merges and changes nothing already there (src/device-shelf.js).
// - Clear (§6 rule 6): only the books the account now has (the reply's `taken`), and only once every batch has
//   succeeded. A book Stoa doesn't list stays on the device, for the site's own pages, and isn't offered again
//   (`stoa:kept-left`, Vera on #400). The write is safe to repeat.
//
// Nothing here goes to analytics or anywhere but the reader's own account (§6 rule 9).

export const KEY = 'stoa:kept';
export const CHOSE = 'stoa:keep-shelf';
const NOT_NOW = 'stoa:keep-shelf-not-now';
export const LEFT = 'stoa:kept-left';
const BATCH = 100;
const MAX = 500;
const ID = /^[a-z0-9-]{1,80}$/;

const local = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};
const session = () => {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
};

/** The ids an account write left on the device (Stoa doesn't list them): not offered again. */
function left(store) {
  try {
    const ids = JSON.parse(store?.getItem(LEFT) || '[]');
    return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string').slice(0, MAX) : []);
  } catch {
    return new Set();
  }
}

function raw(store) {
  try {
    const data = JSON.parse(store?.getItem(KEY) || '{}');
    return Array.isArray(data?.books) ? data : null;
  } catch {
    return null;
  }
}

/** The device shelf as the account write wants it: [{ id, loved }], each book once, at most 500. */
export function readDeviceShelf(store = local()) {
  const data = raw(store);
  if (!data) return [];
  const seen = left(store);
  return data.books
    .filter((b) => b && typeof b.id === 'string' && ID.test(b.id) && !seen.has(b.id) && seen.add(b.id))
    .slice(0, MAX)
    .map((b) => ({ id: b.id, loved: b.loved === true }));
}

const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 300) : '');

/**
 * The same books as the question shows them (Juno, #400): [{ id, loved, title, author }], in the shelf's order. The
 * title and author are the site's own copy on this device, shown as text and never sent; a book without a title shows
 * its id. Only readDeviceShelf's ids and loved flags go to the account.
 */
export function shownDeviceShelf(store = local()) {
  const data = raw(store);
  if (!data) return [];
  const byId = new Map();
  for (const b of data.books) if (b && typeof b.id === 'string' && !byId.has(b.id)) byId.set(b.id, b);
  return readDeviceShelf(store).map((b) => {
    const e = byId.get(b.id);
    return { ...b, title: text(e.title) || b.id, author: text(e.author) };
  });
}

/** Takes the books the account took off the device, keeping anything kept since and anything the store holds besides. */
function clearTaken(taken, rest, store) {
  const data = raw(store);
  if (!data) return;
  try {
    store.setItem(KEY, JSON.stringify({ ...data, books: data.books.filter((b) => !taken.has(b?.id)) }));
    if (rest.length) store.setItem(LEFT, JSON.stringify([...left(store), ...rest].slice(-MAX)));
  } catch {}
}

/** Writes the shelf to the signed-in account. Throws if any batch fails, and then leaves the device as it was. */
export async function keepDeviceShelf(api, store = local()) {
  const books = readDeviceShelf(store);
  const total = { added: 0, already: 0, unknown: 0, full: 0 };
  const taken = new Set();
  let told = true;
  for (let i = 0; i < books.length; i += BATCH) {
    const got = await api('POST', '/api/me/device-shelf', { books: books.slice(i, i + BATCH) });
    for (const k of Object.keys(total)) total[k] += Number(got?.[k]) || 0;
    if (!Array.isArray(got?.taken)) told = false;
    for (const id of Array.isArray(got?.taken) ? got.taken : []) taken.add(id);
  }
  // Past the cap (`full`) isn't Stoa not listing it: it stays, and is offered again once there's room.
  const rest = total.full || !told ? [] : books.map((b) => b.id).filter((id) => !taken.has(id));
  clearTaken(taken, rest, store);
  return total;
}

/**
 * What the account would do with the shelf, asked of the server without writing (`dry`), in the same batches as the
 * write: { adds, taken, full, told }. `told` is false when any reply lacked the lists.
 */
export async function previewDeviceShelf(api, store = local()) {
  const books = readDeviceShelf(store);
  const seen = { adds: [], taken: [], full: 0, told: true };
  for (let i = 0; i < books.length; i += BATCH) {
    const got = await api('POST', '/api/me/device-shelf', { books: books.slice(i, i + BATCH), dry: true });
    if (!Array.isArray(got?.adds) || !Array.isArray(got?.taken)) seen.told = false;
    for (const k of ['adds', 'taken'])
      if (Array.isArray(got?.[k])) seen[k].push(...got[k].filter((id) => typeof id === 'string'));
    seen.full += Number(got?.full) || 0;
  }
  return { ...seen, ids: books.map((b) => b.id) };
}

/**
 * Once after a sign-in on the one site: keep, ask or leave the shelf, over only the books the account would add
 * (Juno, #400): none, and nothing is asked. `ask({ n, books, keep, asked })` draws them, runs `keep` on Add (again on
 * Try again) and resolves its counts, or null for Not now. `asked` is false when the reader chose "Keep my shelf" in
 * this tab and the account is empty: it is kept straight away, with the same status line. Returns null when there was
 * nothing to do, else { kept, chose, ...counts }.
 */
export async function deviceShelfStep({ api, ask, store = local(), tab = session() }) {
  // The flag is used once, whatever happens next, so a later sign-in in this tab can't pick it up (Iris).
  let chose = false;
  try {
    chose = tab?.getItem(CHOSE) === '1';
    tab?.removeItem(CHOSE);
  } catch {}
  if (!readDeviceShelf(store).length) return null;
  try {
    if (!chose && tab?.getItem(NOT_NOW) === '1') return null;
  } catch {}
  const preview = await previewDeviceShelf(api, store);
  const adds = new Set(preview.adds);
  if (!adds.size) {
    // Nothing to add: everything is on the account already, or isn't Stoa's. Settle the device now, as a write would,
    // so the next page load doesn't ask the server again (Forge, #400).
    const taken = new Set(preview.taken);
    if (preview.told) clearTaken(taken, preview.full ? [] : preview.ids.filter((id) => !taken.has(id)), store);
    return null;
  }
  const asked = chose ? ((await api('GET', '/api/me/books'))?.books?.length ?? 0) > 0 : true;
  const books = shownDeviceShelf(store).filter((b) => adds.has(b.id));
  const got = await ask({ n: adds.size, books, keep: () => keepDeviceShelf(api, store), asked });
  if (!got) {
    try {
      tab?.setItem(NOT_NOW, '1');
    } catch {}
    return { kept: false, chose };
  }
  return { kept: true, chose, ...got };
}
