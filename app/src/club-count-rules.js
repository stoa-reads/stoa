// Which clubs the "In clubs" batch never counts (SPEC-IN-CLUBS-BATCH). Its own file so club.js and signals.js can ask
// without importing the job. By club id, never people.

/**
 * Never counted: Books & Bourbon (gkqfrNGynQ, cltbb.com), whose picks are largely and the QA clubs
 * "QA Test Club" (jjvAuyhLgD) and "test club 1" (bhErs4riNp) (Rhea). Neither switch shows or saves for these.
 */
export const EXCLUDE_CLUBS = Object.freeze(['gkqfrNGynQ', 'jjvAuyhLgD', 'bhErs4riNp']);

/** Whether a club's books can ever count, so whether its switches show at all. */
export const countable = (clubId) => Boolean(clubId) && !EXCLUDE_CLUBS.includes(clubId);
