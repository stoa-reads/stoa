// What a reader was doing when they left to sign in, kept on this device until they come back (save, read, finish,
// a kept list, the page they opened). Shared by the shell (app.js) and the signed-out pages (signed-out.js).
import { safePath } from './safe-path.js';

// ---- Saving a book from stoareads.com --------------------------------------------------------------

// "Save to your list" on a book at stoareads.com/books links here (/save/meditations). Signed in,
// the book goes on Want to read at once. Signed out, this page names the book and offers an account
// or a sign-in, and every way in comes back here to finish. A book already on your list stays where
// it is. An unknown book quietly does nothing.

export const SAVE_ID = /^[a-z0-9-]{1,80}$/;

/** The book someone was saving when they left to sign in, for the ways in that can't carry it. */
export const pendingSave = {
  key: 'stoa.save',
  // Long enough for an emailed link or a Google round trip; a save is never kept waiting for a day.
  ttl: 30 * 60e3,
  put(id) {
    try {
      localStorage.setItem(this.key, JSON.stringify({ id, at: Date.now() }));
    } catch {}
  },
  take() {
    try {
      const v = JSON.parse(localStorage.getItem(this.key) || 'null');
      localStorage.removeItem(this.key);
      return v && SAVE_ID.test(v.id) && Date.now() - v.at < this.ttl ? v.id : null;
    } catch {
      return null;
    }
  },
};

// ---- "I've read it" from stoareads.com (WS-36) -------------------------------------------------

// "I've read it" on a book at stoareads.com links here (/finished/meditations) when the visitor isn't signed
// in there. (/read/ already means reading a book with a club.) Signed out, this page names the book and offers
// an account or a sign-in, and every way in comes back here. Signed in, nothing is written until a tap: the
// page's own "I've read it", which marks it read and opens the rating prompt (read-it.js). Only a reader who
// chose it on this page, or in the sign-up that carried it, gets that tap made for them (as with /save/:id).

export const pendingFinished = Object.create(pendingSave, { key: { value: 'stoa.finished' } });

// ---- Saving a kept list from stoareads.com (web sprint G1) --------------------------------------

// stoareads.com's /kept page keeps books in the visitor's browser only. "Save them to your Stoa list" links
// here with their ids (/save?ids=a,b,c, at most 50). Each one Stoa lists goes on Want to read, a book already
// on the list stays where it is, and anything Stoa doesn't list is left out and counted. Signed out, the page
// asks for a sign-in and comes back here afterwards (pendingPath), by whichever way in.

export const SAVE_IDS = /^[a-z0-9-]{1,80}(,[a-z0-9-]{1,80}){0,49}$/;

/** The kept list someone was saving when they left to sign in: too long for pendingPath, so kept on its own. */
export const pendingSaveList = {
  key: 'stoa.save-list',
  put(ids) {
    try {
      localStorage.setItem(this.key, JSON.stringify({ ids, at: Date.now() }));
    } catch {}
  },
  take() {
    try {
      const v = JSON.parse(localStorage.getItem(this.key) || 'null');
      localStorage.removeItem(this.key);
      return v && SAVE_IDS.test(v.ids) && Date.now() - v.at < pendingSave.ttl ? v.ids : null;
    } catch {
      return null;
    }
  },
};

// ---- Reading a book with a club, from stoareads.com (S-005) ------------------------------------

// "Read with a club" on a book at stoareads.com links here (/read/spqr). In no club yet, this goes
// straight to "Name your club" with the book; once the club exists the book is on its Shelf. In a
// club already: suggest it there, or start a new club with it. Signed out, this page names the book
// and offers an account or a sign-in, and every way in comes back here (as with /save/:id).

/** The book someone was starting a club with when they left to sign in. */
export const pendingRead = Object.create(pendingSave, { key: { value: 'stoa.read' }, ttl: { value: 864e5 } });

/**
 * An app page opened signed out (/shelf, /discover, /clubs/new…), opened again once signed in, by
 * whichever way in (I-06). Only a path on this site (safe-path.js, W3-8).
 */
export const pendingPath = {
  key: 'stoa.next',
  put(path) {
    try {
      if (safePath(path) && path !== '/') localStorage.setItem(this.key, JSON.stringify({ path, at: Date.now() }));
    } catch {}
  },
  /** The kept page, left in place. */
  peek() {
    try {
      const v = JSON.parse(localStorage.getItem(this.key) || 'null');
      return v && safePath(v.path) ? v.path : null;
    } catch {
      return null;
    }
  },
  take() {
    try {
      const v = JSON.parse(localStorage.getItem(this.key) || 'null');
      localStorage.removeItem(this.key);
      return v && safePath(v.path) && Date.now() - v.at < PENDING_FOR ? v.path : null;
    } catch {
      return null;
    }
  },
};
export const PENDING_FOR = 60 * 60 * 1000;
