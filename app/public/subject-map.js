// stoareads.com's 13 subjects (WS-64) and the catalog subjects Reading preferences stores. Pure, no DOM.

/**
 * The 13 subjects (WS-64) as the catalog subjects Reading preferences stores (src/signals.js SUBJECTS). Every old id
 * lands in exactly one: Lives is Biography and memoir; Religion and belief and Philosophy are Philosophy and religion;
 * Work and craft is Design and the arts, as on stoareads.com (SUBJECT_OF craft→arts; Rhea, Nov 9); Travel and exploration
 * is Nature and travel.
 */
export const TO_CATALOG = {
  business: ['business'],
  technology: ['technology'],
  economics: ['economics'],
  mind: ['thinking'],
  history: ['history'],
  politics: ['politics'],
  science: ['science'],
  philosophy: ['philosophy', 'religion'],
  lives: ['biography'],
  society: ['society'],
  health: ['health'],
  nature: ['nature', 'travel'],
  arts: ['arts', 'craft'],
};
/** The 13 names, as stoareads.com showed them before Genres v2 (G4): kept here, the app's own, for "Not my subject". */
export const SUBJECT_LABEL_13 = {
  business: 'Business',
  technology: 'Technology',
  economics: 'Economics',
  mind: 'Psychology',
  history: 'History',
  politics: 'Politics and power',
  science: 'Science',
  philosophy: 'Philosophy and religion',
  lives: 'Biography and memoir',
  society: 'Society',
  health: 'Health and medicine',
  nature: 'Nature and travel',
  arts: 'Design and the arts',
};
/** The 13 a list of stored subjects shows as: one is on when any of its catalog subjects is. */
export const fromCatalog = (stored = []) =>
  Object.keys(TO_CATALOG).filter((id) => TO_CATALOG[id].some((c) => stored.includes(c)));
export const toCatalog = (ids) => [...new Set(ids.flatMap((id) => TO_CATALOG[id] || []))];
