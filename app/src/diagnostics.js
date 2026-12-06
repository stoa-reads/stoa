// A one-off live check that each model provider answers from production, for the people running
// Stoa (discovery-loop/platform/RUNTIME.md). It is off unless AI_DIAGNOSTICS is "on", and only until
// the AI_DIAGNOSTICS_UNTIL date.
//
//   - The prompt is fixed and the request is ignored, so the route can't be used to reach a model.
//   - At most 50 output tokens, one call per provider per run, and a few runs a day.
//   - It writes nothing to the database: the daily cap is per Cloudflare location, in the Cache API.
//   - The answer is provider, configured model, status, time and whether the reply checked out. Never
//     a key, and never what the model said.

import { AiUnavailable, aiEnabled, askJson, fastModel } from './ai.js';
import { decide, jevEnabled, jevKeyPresent, jevModel } from './jev.js';

export const RUNS_PER_DAY = 5;
let memoryRuns = { day: '', n: 0 };

/**
 * On only when AI_DIAGNOSTICS is "on" and today is on or before AI_DIAGNOSTICS_UNTIL (YYYY-MM-DD),
 * so a forgotten "on" switches itself off.
 */
export function diagnosticsOn(env = {}, now = Date.now()) {
  if (env.AI_DIAGNOSTICS !== 'on') return false;
  const until = typeof env.AI_DIAGNOSTICS_UNTIL === 'string' ? env.AI_DIAGNOSTICS_UNTIL : '';
  return /^\d{4}-\d{2}-\d{2}$/.test(until) && new Date(now).toISOString().slice(0, 10) <= until;
}

/** Counts a run, or returns false once today's runs are used. Best effort, per location. */
async function takeRun(now, origin) {
  // Cached under this Stoa's own address: the Cache API keeps entries per zone.
  const CAP_URL = `${origin}/api/diagnostics/ai/__runs`;
  const day = new Date(now).toISOString().slice(0, 10);
  const cache = globalThis.caches?.default;
  let n = memoryRuns.day === day ? memoryRuns.n : 0;
  if (cache) {
    const hit = await cache.match(CAP_URL).catch(() => null);
    const saved = hit ? await hit.json().catch(() => null) : null;
    if (saved?.day === day) n = Math.max(n, Number(saved.n) || 0);
  }
  if (n >= RUNS_PER_DAY) return false;
  memoryRuns = { day, n: n + 1 };
  if (cache)
    await cache
      .put(CAP_URL, new Response(JSON.stringify(memoryRuns), { headers: { 'cache-control': 'max-age=86400' } }))
      .catch(() => {});
  return true;
}

/** For tests: forget today's runs. */
export const resetDiagnostics = () => (memoryRuns = { day: '', n: 0 });

async function checkAnthropic(env, fetchImpl) {
  const model = fastModel(env);
  if (!aiEnabled(env)) return { provider: 'anthropic', model, status: 'off' };
  const started = Date.now();
  try {
    const out = await askJson(env, {
      model,
      system: 'You are a health check. Answer with JSON only.',
      prompt: 'Reply with {"ok": true}.',
      schema: {
        type: 'object',
        properties: { ok: { type: 'boolean' } },
        required: ['ok'],
        additionalProperties: false,
      },
      maxTokens: 50,
      timeoutMs: 8000,
      fetchImpl,
    });
    return { provider: 'anthropic', model, status: 'ok', latencyMs: Date.now() - started, valid: out?.ok === true };
  } catch (e) {
    if (!(e instanceof AiUnavailable)) throw e;
    return { provider: 'anthropic', model, status: 'failed', latencyMs: Date.now() - started, valid: false };
  }
}

async function checkJev(env, fetchImpl) {
  const model = jevModel(env);
  if (!jevEnabled(env)) return { provider: 'jev', model, status: 'off', keyPresent: jevKeyPresent(env) };
  const started = Date.now();
  try {
    const { answers } = await decide(env, {
      state: { check: 'health' },
      questions: {
        ok: {
          type: 'noul',
          instructions: 'Is this a health check? Answer yes.',
          criteria: { true: 'It is a health check', false: 'It is not' },
        },
      },
      timeoutMs: 8000,
      fetchImpl,
    });
    return { provider: 'jev', model, status: 'ok', latencyMs: Date.now() - started, valid: 'ok' in answers };
  } catch (e) {
    if (!(e instanceof AiUnavailable)) throw e;
    return { provider: 'jev', model, status: 'failed', latencyMs: Date.now() - started, valid: false };
  }
}

/** GET /api/diagnostics/ai. Returns null when the route is off, so the caller answers 404. */
export async function runDiagnostics(env, { now = Date.now(), fetchImpl, origin = 'https://stoa.invalid' } = {}) {
  if (!diagnosticsOn(env, now)) return null;
  if (!(await takeRun(now, origin))) return { status: 429, body: { error: 'Today’s checks are used up.' } };
  const results = [await checkAnthropic(env, fetchImpl), await checkJev(env, fetchImpl)];
  return { status: 200, body: { checkedAt: new Date(now).toISOString(), results } };
}
