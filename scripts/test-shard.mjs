// Which test files one CI shard runs (.github/workflows/test.yml). `node --test-shard` deals files out by their
// place in the list, so the slow files that walk every built page could land together (W3d2: shard 4/4 took
// 12 min while the others took 4). This deals them by weight instead: heaviest first, each to the lightest shard
// so far, from test/shard-weights.json; a file it doesn't list weighs 5. Same files in, same shards out.
//   node scripts/test-shard.mjs 2 4   prints shard 2's files, one per line
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
export const DEFAULT_WEIGHT = 5;

/** Every shard's files, as arrays, for the given files and weights. */
export function deal(files, weights, n) {
  const load = Array(n).fill(0);
  const out = Array.from({ length: n }, () => []);
  const w = (f) => weights[f.split('/').pop()] ?? DEFAULT_WEIGHT;
  const order = [...files].sort((a, b) => w(b) - w(a) || (a < b ? -1 : a > b ? 1 : 0));
  for (const f of order) {
    let k = 0;
    for (let i = 1; i < n; i++) if (load[i] < load[k]) k = i;
    out[k].push(f);
    load[k] += w(f);
  }
  return out.map((s) => s.sort());
}

export const testFiles = () => readdirSync(`${root}test`).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `test/${f}`);
export const shardWeights = () => JSON.parse(readFileSync(`${root}test/shard-weights.json`, 'utf8')).weights;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [i, n] = process.argv.slice(2).map(Number);
  if (!(Number.isInteger(i) && Number.isInteger(n) && i >= 1 && i <= n)) {
    console.error('usage: node scripts/test-shard.mjs <shard> <of>');
    process.exit(2);
  }
  console.log(deal(testFiles(), shardWeights(), n)[i - 1].join('\n'));
}
