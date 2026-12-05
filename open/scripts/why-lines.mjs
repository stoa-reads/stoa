// Open mode stand-in for the private why-line picker. A keyless build has no why lines.
export const WHY_FILE = new URL('../data/catalog/why-lines.jsonl', import.meta.url);
export const MAX = 160;
export const HOLD = new Set();
export const readWhyLines = () => new Map();
