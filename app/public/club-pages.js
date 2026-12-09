// A club's pages (Home's club parts, Gatherings, the Shelf, rounds and talk), loaded when a club page first opens
// rather than before every page (first-visit weight, speed audit). On a club page the server preloads this module
// and its imports with the shell (src/share.js CLUB_PRELOADS), so a club's first paint waits for nothing more.
export { gatheringsPage, newGatheringPage, gatheringPage, nextGatheringCard } from './gatherings.js';
export { shelfPage, nominatePage, bookPage, votePage } from './shelf.js';
export { loadRound, noRoundLine, roundCard, roundPickPage, roundsHere } from './rounds.js';
export { threadSection } from './talk.js';
export { roomHome } from './room.js';
export { setupCard } from './setup.js';
export { firstGatheringLine } from './first-gathering.js';
