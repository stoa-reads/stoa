// Open mode stand-in for the private "If this one appeals" export. A keyless build has none, so the block never shows.
export const SIMILAR_TITLE = 'If this one appeals';
export const readSimilar = () => null;
export const authorKey = (by) =>
  String(by || '')
    .split(/\s*(?:,|;|&|\band\b)\s*/)[0]
    .trim()
    .toLowerCase();
export const similarRows = () => [];
