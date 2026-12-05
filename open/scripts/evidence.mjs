// Open mode stand-in for the private evidence reader. A keyless build has no published picks, so no "Recommended on".
export const PERSON_GROUPS = new Set(['founder', 'operator', 'engineer', 'product', 'investor', 'writer', 'academic', 'other']);
export const RECOMMENDED = { explicit_recommendation: 'Recommended', editorial_pick: 'Recommended' };
export const READ = { stated_reading: 'Said they read it' };
export const DISCUSSED = { neutral_discussion: 'Discussed', author_interview: 'Author interview', criticism: 'Critical' };
export const MIN_CONFIDENCE = 0.8;
export const LIMIT = 3;
export const parseEvidence = () => ({ byWork: new Map() });
export const readEvidence = () => ({ byWork: new Map() });
export const clock = () => '';
export const sourceLabel = (l) => l?.show || l?.title || null;
export const evidenceLine = () => '';
export const evidenceBlocks = () => '';
export const recommendationItems = () => [];
