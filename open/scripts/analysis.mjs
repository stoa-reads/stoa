// Open mode stand-in for the private ranking analysis. A keyless build has no analysis, so book pages show none.
export const readAnalysis = () => null;
export const defaultUnranked = () => '';
export const whyLine = () => null;
export const rankLine = () => '';
export const shortStanding = (p) => String(p?.standing_short || p?.standing || '');
export const SHELF_UNRANKED = Object.freeze({ heading: 'On Stoa’s shelf', line: 'Chosen for the shelf.' });
export const PICKS_PENDING = '';
export const analysisBlock = () => '';
