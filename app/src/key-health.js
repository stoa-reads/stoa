// A daily check that each live model key still works (the owner, Dec 22 2026: "how would we ever know if it fails?").
// One free call per provider, to an endpoint that reads the key's own status and runs no model:
//   - jev (OpenRouter, JEV_API_KEY_OPENROUTER): GET /api/v1/key, which also gives the key's spend limit left.
//   - anthropic (Ask Stoa, ANTHROPIC_API_KEY): GET /v1/models?limit=1.
//   - xai (Grok, XAI_API_KEY): GET /v1/api-key, which says whether the key or its team is blocked.
//   - x (X's own API, X_BEARER_TOKEN; standing since Dec 23): GET /2/usage/tweets, the app's own usage, which reads
//     no post and so is not billed as one. 401/403 is a refused token and 402 no credit, as for the others.
// A provider whose key isn't set is "absent" and makes no call. The result keeps the provider, its status and, for
// OpenRouter, dollars left; never a key, a key label or a reply body. When any key is invalid, blocked, unreachable or
// low on credit, one email goes to KEY_HEALTH_EMAIL (a Worker var), at most once a day because the job runs daily.

import { sendEmail } from './email.js';
import { fromHeader, whenShort } from './mail.js';
import { isHosted } from './signup.js';

export const LOW_USD_DEFAULT = 10;
const TIMEOUT_MS = 8000;

const present = (env, name) => typeof env[name] === 'string' && env[name].length > 0;

export const PROVIDERS = [
  {
    provider: 'jev',
    secret: 'JEV_API_KEY_OPENROUTER',
    request: (key) => ['https://openrouter.ai/api/v1/key', { headers: { authorization: `Bearer ${key}` } }],
    read: (body) => {
      const left = Number(body?.data?.limit_remaining);
      return {
        remainingUsd: body?.data?.limit_remaining == null || !Number.isFinite(left) ? null : Math.round(left * 100) / 100,
      };
    },
  },
  {
    provider: 'anthropic',
    secret: 'ANTHROPIC_API_KEY',
    request: (key) => [
      'https://api.anthropic.com/v1/models?limit=1',
      { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } },
    ],
    read: () => ({}),
  },
  {
    provider: 'xai',
    secret: 'XAI_API_KEY',
    request: (key) => ['https://api.x.ai/v1/api-key', { headers: { authorization: `Bearer ${key}` } }],
    read: (body) => (body?.api_key_blocked || body?.api_key_disabled || body?.team_blocked ? { blocked: true } : {}),
  },
  {
    provider: 'x',
    secret: 'X_BEARER_TOKEN',
    request: (key) => ['https://api.x.com/2/usage/tweets', { headers: { authorization: `Bearer ${key}` } }],
    read: () => ({}),
  },
];

/** The dollars-left floor under which OpenRouter counts as low (KEY_HEALTH_LOW_USD, or $10). */
export function lowUsd(env = {}) {
  const n = Number(env.KEY_HEALTH_LOW_USD);
  return Number.isFinite(n) && n >= 0 && String(env.KEY_HEALTH_LOW_USD ?? '').trim() !== '' ? n : LOW_USD_DEFAULT;
}

/** Checks one provider. Never throws; the answer is { provider, status, http?, remainingUsd? }. */
export async function checkProvider(spec, env, fetchImpl = fetch) {
  if (!present(env, spec.secret)) return { provider: spec.provider, status: 'absent' };
  const [url, init] = spec.request(env[spec.secret]);
  let res;
  try {
    res = await fetchImpl(url, { method: 'GET', ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return { provider: spec.provider, status: 'unreachable' };
  }
  const http = res.status;
  if (http === 401 || http === 403) return { provider: spec.provider, status: 'invalid', http };
  if (http === 402) return { provider: spec.provider, status: 'no_credit', http };
  if (!res.ok) return { provider: spec.provider, status: 'error', http };
  const body = await res.json().catch(() => null);
  const extra = spec.read(body);
  if (extra.blocked) return { provider: spec.provider, status: 'blocked', http };
  const out = { provider: spec.provider, status: 'ok', http };
  if ('remainingUsd' in extra) {
    out.remainingUsd = extra.remainingUsd;
    if (extra.remainingUsd !== null && extra.remainingUsd < lowUsd(env)) out.status = 'low';
  }
  return out;
}

export const OK_STATUSES = new Set(['ok', 'absent']);

const LABEL = { jev: 'Jev (OpenRouter)', anthropic: 'Claude (Anthropic)', xai: 'Grok (xAI)', x: 'X API' };
const MEANING = {
  invalid: 'the key was refused. It may have been revoked or rotated.',
  blocked: 'the key or its team is blocked.',
  no_credit: 'the account is out of credit.',
  low: 'the key is close to its spending limit.',
  error: 'the provider answered with an error.',
  unreachable: 'the provider could not be reached.',
};

/** "Tue, Dec 22, 9 PM UTC" for the alert, or the value as given when it isn't a date. */
const readable = (iso) => {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? `${whenShort(ms, 'UTC')} UTC` : String(iso);
};

/** The alert email's text: one line per provider that isn't fine. No key, no label. */
export function alertText(results, checkedAt) {
  const bad = results.filter((r) => !OK_STATUSES.has(r.status));
  const lines = bad.map((r) => {
    const left = typeof r.remainingUsd === 'number' ? ` About $${r.remainingUsd.toFixed(2)} left.` : '';
    const code = r.http ? ` (HTTP ${r.http})` : '';
    return `- ${LABEL[r.provider] || r.provider}: ${MEANING[r.status] || r.status}${code}${left}`;
  });
  return [
    `Stoa's daily key check on ${readable(checkedAt)} found ${bad.length === 1 ? 'a problem' : 'problems'}:`,
    '',
    ...lines,
    '',
    'Features that use these keys may be failing or falling back. Replace or top up the key on the stoa Worker,',
    'then the next daily check (or https://stoareads.app/api/health) shows whether it works again.',
  ].join('\n');
}

export const keyHealthEnabled = (env = {}) => isHosted(env) && env.KEY_HEALTH !== 'off';

/** The scheduled job (schedule.js): checks every provider, emails on trouble, returns the result for job_runs. */
export async function runKeyHealth(db, { env = {}, now = Date.now(), fetchImpl = fetch } = {}) {
  const results = [];
  for (const spec of PROVIDERS) results.push(await checkProvider(spec, env, fetchImpl));
  const checkedAt = new Date(now).toISOString();
  const trouble = results.some((r) => !OK_STATUSES.has(r.status));
  let emailed = false;
  if (trouble && typeof env.KEY_HEALTH_EMAIL === 'string' && env.KEY_HEALTH_EMAIL.includes('@')) {
    try {
      emailed = await sendEmail(
        env,
        {
          to: env.KEY_HEALTH_EMAIL,
          // "StoaReads" as the sender like every other email; the raw EMAIL_FROM only if its address isn't ours.
          from: fromHeader(env, 'StoaReads') || undefined,
          subject: 'Stoa: a model key needs attention',
          text: alertText(results, checkedAt),
        },
        fetchImpl,
      );
    } catch {
      console.error('Key health: alert email failed');
    }
  }
  return { status: trouble ? 'trouble' : 'ok', checkedAt, results, emailed };
}

/** The last run's per-provider statuses for /api/health: provider and status only, no amounts. */
export async function lastKeyHealth(db) {
  const row = await db
    .first("SELECT finished_at, status, detail FROM job_runs WHERE job = 'key-health' ORDER BY started_at DESC LIMIT 1")
    .catch(() => null);
  if (!row) return null;
  let detail = null;
  try {
    detail = row.detail ? JSON.parse(row.detail) : null;
  } catch {
    // A detail that isn't JSON shows as no per-provider statuses.
  }
  const keys = {};
  for (const r of Array.isArray(detail?.results) ? detail.results : []) {
    if (r && typeof r.provider === 'string' && typeof r.status === 'string') keys[r.provider] = r.status;
  }
  return { checkedAt: detail?.checkedAt ?? null, finishedAt: row.finished_at, status: row.status, keys };
}
