// Explore's club to come back to after signing in, on its own so the sign-in page and the router can read it without
// loading Explore (first-visit weight, speed audit). explore.js re-exports both.

// Signed out, the club to come back to after signing in, even by an emailed link (app.js picks it up).
const PENDING_CLUB = 'stoa:club';
const PENDING_FOR = 60 * 60 * 1000;

export function rememberClub(id) {
  try {
    localStorage.setItem(PENDING_CLUB, JSON.stringify({ id, at: Date.now() }));
  } catch {
    // Private browsing: they can find the club again on Explore.
  }
}

/** The public club to go back to after signing in, at most once and within the hour. */
export function pendingClub() {
  try {
    const saved = JSON.parse(localStorage.getItem(PENDING_CLUB) || 'null');
    localStorage.removeItem(PENDING_CLUB);
    return saved && Date.now() - saved.at < PENDING_FOR && /^[A-Za-z0-9]+$/.test(saved.id) ? saved.id : null;
  } catch {
    return null;
  }
}
