// Builds src/eval/interpret-bundle.json: the search query interpretation eval (Nova). Each body is exactly the
// production call (interpret.js): state { search: q } and the subject choice question. Visitor-style search
// text only, no reader, member or club data. The gold answers live with the eval report, not in the Worker.
//
//   node scripts/interpret-bundle.js < queries.txt   (one query per line)
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { SUBJECT_QUESTION, rulesInterpret, wantsModel } from '../src/interpret.js';

const queries = readFileSync(0, 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter(Boolean);
const bodies = queries.map((q, i) => {
  if (!wantsModel(rulesInterpret(q))) throw new Error(`Rules answer "${q}" without the model; it isn't an interpretation case.`);
  const state = { search: q };
  const questions = { subject: SUBJECT_QUESTION };
  return { body_id: `q${String(i + 1).padStart(2, '0')}`, bytes: JSON.stringify({ state, questions }).length, state, questions };
});
const bundle_id = createHash('sha256').update(JSON.stringify(bodies)).digest('hex').slice(0, 16);
const out = { bundle_id, kind: 'interpret', worst_case_usd: 0.001, smoke_min_usd: 0.0002, bodies };
writeFileSync(new URL('../src/eval/interpret-bundle.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`${bodies.length} bodies, bundle ${bundle_id}`);
