// "My books" is now "My Shelf" (SPEC-MY-SHELF-AND-CLUBS §1, owner 02:54 UTC Nov 14). On a club's own address
// (cltbb.com, config.home) the whole rename waits for the owner's yes, so the nav, the tab bar, the page's h1 and its title
// never disagree there (Juno, Vera 04:04). The address moves everywhere: /me/shelf (routes.js shelfMove).

// The owner said yes on his card (12:17 UTC Nov 14): the club door takes My Shelf and /me/shelf too. False holds it again.
export const SHELF_ON_CLUB_SITES = true;

let held = false;

/** Called once the app's config is known. */
export function holdShelfName(config = {}) {
  held = Boolean(config.home) && !SHELF_ON_CLUB_SITES;
}

/** The reader's own shelf, by name: "My Shelf", or "My books" while it's held on a club's own address. */
export const myShelf = () => (held ? 'My books' : 'My Shelf');

/** "Go to your shelf", or the old words where the name is held. */
export const goToShelf = () => (held ? 'Go to your books' : 'Go to your shelf');

/** The shelf's address: /me/shelf, or /me/books where the rename is held, so a club's own address stays exactly as it was
 * (Forge, Atlas 04:48). Both addresses open the shelf on every host. */
export const shelfPath = () => (held ? '/me/books' : '/me/shelf');
