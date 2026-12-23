// The jobs the */15 cron runs besides reminders (jobs.js), and when. Hours are UTC.
//   - usage-sweep, daily from 04:00: drops provider usage rows older than about 13 months.
//   - youtube-key, daily from 00:00: one 1-unit call showing whether YouTube accepts the key.
//   - key-health, daily from 00:00 unless KEY_HEALTH is "off": one free key-status call each to OpenRouter (Jev), Anthropic
//     and xAI; emails KEY_HEALTH_EMAIL when a key is refused, blocked, unreachable or low (key-health.js). A new
//     KEY_HEALTH_RUN name runs it again the same day.
//   - x-autopilot, from 08:00 while X_AUTOPILOT is "on" and argmax's queue (eval/x-queue.json) covers this week: the
//     reads the planner chose by expected value per dollar, then rechecks of the week's picks (x-autopilot.js).
//   - youtube, daily from 05:00: approved channels' new uploads and the 30-day re-check (youtube.js).
//   - jev-eval, from 00:00 while its settings are set: the offline Jev eval bundle, once per run name a quarter
//     hour, at most MAX_CALLS_PER_TICK calls and 8 minutes each, so a new JEV_EVAL_RUN starts on the next timer run
//     and a run of 4,500 calls finishes in about 12 hours, not two days (jev-eval.js; Forge, app #213).
//   - claude-eval, from 00:00 while its settings are set: the offline Claude eval bundle, the same way (claude-eval.js).
//   - x-discover, daily from 01:00 while its run settings are set: Grok's X search for the listed accounts, once
//     per run name a day (x-discover.js).
//   - x-posts, daily from 06:00: OFF (see below). It was X's oEmbed check of stored post ids.
//   - x-typing, hourly while X_TYPING is "on" and the AI binding is present: Workers AI labels up to 50 untyped posts by listed
//     accounts (book, author, type, model); post text in memory only (x-typing.js).
//   - x-label, daily from 02:00 while its run settings are set: Grok labels the posts the discovery job kept
//     ({book, author, type}), read on xAI's side; once per run name a day (x-label.js).
//   - x-evidence, daily from 03:00 while its run settings are set: Grok looks for listed accounts' posts naming
//     catalog books, keeps {post id, book id, type} (the oEmbed check is paused); once per run name a day
//     (x-evidence.js). Measurement only.
//   - x-sweep, daily from 06:00 while a design's run settings are set, and weekly from Monday 06:00 while X_WEEKLY is
//     "on" (x-weekly.js: x4 over every list query, named by ISO week, then its x-lookup gate): Grok's open X sweep (WS-59) asks what books the
//     listed accounts (x1) and posts by subject (x2) recommend, keeps {post id, title, author, type, origin, tie} (the
//     oEmbed check is paused); once per set of run names a day (x-sweep.js). Leads only.
//   - x-api, daily from 08:00 while its run settings and the X_BEARER_TOKEN secret are set: X's own recent search
//     (pay-per-use pilot, $25/month hard cap), catalog labels only; each quarter-hour tick resumes the run, at most 8
//     minutes a tick, and a finished run sends nothing (x-api.js).
//   - x-posts and x-api-posts: OFF since 22:45 UTC Nov 9 (Atlas): both used oEmbed, which X's robots.txt disallows.
//   - x-lookup, once per X_LOOKUP_RUN name while its settings and X_BEARER_TOKEN are set: checks a set of post ids
//     through X's own API (GET /2/tweets?ids=), inside the X API's $25 month; true/false checks only (x-lookup.js).
//   - account-erase, daily from 03:00 unless ACCOUNT_ERASE is "off": erases accounts whose 7-day grace is over
//     (account-delete.js runAccountErasure), re-checking blockers first; a blocked one stays pending and is retried the
//     next day. job_runs gets counts only: { erased, blocked, blocked_over_30d, failed, deferred, pending }; at most 25 erases and 200 rows a run. No email, no names.
//   - club-counts, daily from 03:00: the "In clubs" labels (club-counts-job.js). Replaces club_count_labels as a whole;
//     job_runs gets { status, labels } only. No model, no network, no var.
//   - qa-password, once per QA_RUN name while QA_EMAIL, QA_PASSWORD_HASH and QA_RUN are set: the QA account's password
//     hash, from the cleared state only (qa-password.js). Off in every deploy that doesn't set all three.
//   - meaning-vectors, every timer run while meaning search is on: embeds the book texts that have no vector yet
//     (a new or changed book). Nothing to do costs nothing; a full rebuild is about 160k tokens, under $0.01.
import { sweepUsage } from './usage.js';
import { checkYouTubeKey, runYouTube, ytKeyPresent } from './youtube.js';
import { jevEvalEnabled, runJevEval, runName } from './jev-eval.js';
import { claudeEvalEnabled, runClaudeEval, runName as claudeRunName } from './claude-eval.js';
import { checkPosts, runSettings, runXDiscover, xDiscoverEnabled } from './x-discover.js';
import { fillMeaningVectors, meaningEnabled } from './meaning.js';
import { qaPasswordEnabled, qaSettings, runQaPassword } from './qa-password.js';
import { typePosts, typingEnabled } from './x-typing.js';
import { labelSettings, runXLabel, xLabelEnabled } from './x-label.js';
import { evidenceSettings, runXEvidence, xEvidenceEnabled } from './x-evidence.js';
import { runXSweep, sweepSlot, xSweepEnabled } from './x-sweep.js';
import { recheckXApiPosts, runXApi, xApiEnabled, xApiSlot } from './x-api.js';
import { runXLookup, xLookupEnabled, xLookupSlot } from './x-lookup.js';
import { postBooksEnabled, postBooksSettings, runPostBooks } from './x-post-books.js';
import { weeklyEnv } from './x-weekly.js';
import { autopilotSettings, queueWeek, phaseAt, runAutopilot } from './x-autopilot.js';
import { runAccountErasure } from './account-delete.js';
import { runClubCounts } from './club-counts-job.js';
import { keyHealthEnabled, runKeyHealth } from './key-health.js';

export const JOBS = [
  {
    // Account deletion's day 7 (SPEC-DELETE-ACCOUNT, ACCOUNT-DELETE-SERVER §7; SRE + Forge review, then a proven unattended
    // production run before it counts as working). At most 25 erases and 200 rows looked at a run, oldest due first; the rest are `deferred`.
    // To stop it: a one-line code PR (enabled: () => false). ACCOUNT_ERASE = "off" is a Worker var, a Cloudflare change:
    // an emergency stop only, reported to the owner through Atlas straight after. Stopping is always safe: accounts stay
    // hidden and nothing is erased.
    name: 'account-erase',
    every: 'day',
    fromHour: 3,
    enabled: (env) => env.ACCOUNT_ERASE !== 'off',
    run: (db, { now }) => runAccountErasure(db, { now }),
  },
  {
    name: 'usage-sweep',
    every: 'day',
    fromHour: 4,
    enabled: () => true,
    run: async (db, { now }) => (await sweepUsage(db, now), { status: 'ok' }),
  },
  {
    // Once per run name (the slot), so a new QA_RUN can run the same day.
    name: 'qa-password',
    every: 'day',
    fromHour: 0,
    enabled: qaPasswordEnabled,
    slotKey: (env) => qaSettings(env)?.run || '',
    run: runQaPassword,
  },
  { name: 'youtube-key', every: 'day', fromHour: 0, enabled: ytKeyPresent, run: checkYouTubeKey },
  {
    // KEY_HEALTH_RUN (a deploy var) names an extra slot, so after a key is replaced a new name runs the check on the
    // next timer run the same day instead of waiting for tomorrow.
    name: 'key-health',
    every: 'day',
    fromHour: 0,
    enabled: keyHealthEnabled,
    slotKey: (env) => (typeof env.KEY_HEALTH_RUN === 'string' ? env.KEY_HEALTH_RUN.trim().slice(0, 40) : ''),
    run: runKeyHealth,
  },
  { name: 'youtube', every: 'day', fromHour: 5, enabled: ytKeyPresent, run: runYouTube },
  {
    name: 'jev-eval',
    every: 'day',
    fromHour: 0,
    enabled: jevEvalEnabled,
    slotKey: (env, now = Date.now()) => {
      // Only asked once the job is enabled (jobs.js), so the run name alone keys the slot.
      const run = runName(env);
      // 'HH:MM' with the minutes at 00, 15, 30 or 45: one slot per timer run.
      const d = new Date(now);
      const hhmm = `${d.toISOString().slice(11, 13)}:${String(Math.floor(d.getUTCMinutes() / 15) * 15).padStart(2, '0')}`;
      return run ? `${run}:${hhmm}` : '';
    },
    run: runJevEval,
  },
  {
    // The offline Claude eval (claude-eval.js): the same quarter-hour slots as jev-eval, keyed on its own run name.
    name: 'claude-eval',
    every: 'day',
    fromHour: 0,
    enabled: claudeEvalEnabled,
    slotKey: (env, now = Date.now()) => {
      const run = claudeRunName(env);
      const d = new Date(now);
      const hhmm = `${d.toISOString().slice(11, 13)}:${String(Math.floor(d.getUTCMinutes() / 15) * 15).padStart(2, '0')}`;
      return run ? `${run}:${hhmm}` : '';
    },
    run: runClaudeEval,
  },
  {
    name: 'x-discover',
    every: 'day',
    fromHour: 1,
    enabled: xDiscoverEnabled,
    slotKey: (env) => runSettings(env)?.run ?? '',
    run: runXDiscover,
  },
  {
    // Off (Atlas ruling 22:45 UTC Nov 9): its check used oEmbed, which X's robots.txt disallows. See x-lookup.
    name: 'x-posts',
    every: 'day',
    fromHour: 6,
    enabled: () => false,
    run: async (db, { now }) => ({ status: 'ok', ...(await checkPosts(db, { now })) }),
  },
  {
    // The posts' labels (x-typing.js): Workers AI, post text in memory only, labels and the model kept. A new slot
    // each hour, so new posts are typed the same day; with nothing untyped it makes no model call.
    name: 'x-typing',
    every: 'day',
    fromHour: 0,
    enabled: typingEnabled,
    slotKey: () => new Date().toISOString().slice(11, 13),
    run: typePosts,
  },
  {
    name: 'x-label',
    every: 'day',
    fromHour: 2,
    enabled: xLabelEnabled,
    slotKey: (env) => labelSettings(env)?.run ?? '',
    run: runXLabel,
  },
  {
    name: 'x-evidence',
    every: 'day',
    fromHour: 3,
    enabled: xEvidenceEnabled,
    slotKey: (env) => evidenceSettings(env)?.run ?? '',
    run: runXEvidence,
  },
  {
    // Hand-set runs from wrangler.toml, and the weekly run when X_WEEKLY is "on" (x-weekly.js): it starts on Monday
    // at 06:00 UTC, named by its ISO week.
    name: 'x-sweep',
    every: 'day',
    fromHour: 6,
    enabled: (env, now) => xSweepEnabled(weeklyEnv(env, now)),
    slotKey: (env, now) => sweepSlot(weeklyEnv(env, now), now),
    run: (db, o) => runXSweep(db, { ...o, env: weeklyEnv(o.env, o.now) }),
  },
  {
    // One-off (x-post-books.js): Grok reads named posters' book posts. One request per asked post, per run name.
    name: 'x-post-books',
    every: 'day',
    fromHour: 0,
    enabled: postBooksEnabled,
    slotKey: (env) => postBooksSettings(env)?.run ?? '',
    run: runPostBooks,
  },
  {
    name: 'x-api',
    every: 'day',
    fromHour: 8,
    enabled: xApiEnabled,
    slotKey: xApiSlot,
    run: runXApi,
  },
  {
    // The X autopilot (x-autopilot.js): argmax's weekly queue, reads Monday to Wednesday and rechecks Thursday to
    // Sunday, from 08:00 UTC, inside the X API's shared monthly cap. A new slot each quarter hour while there is work,
    // so a week that stops on the 8-minute tick budget resumes on the next timer run.
    name: 'x-autopilot',
    every: 'day',
    fromHour: 8,
    enabled: (env, now) => autopilotSettings(env) !== null && queueWeek(undefined, now) !== null,
    slotKey: (env, now = Date.now()) => {
      const d = new Date(now);
      const w = queueWeek(undefined, now);
      return w ? `${w.run}:${phaseAt(now)}:${d.toISOString().slice(11, 13)}${Math.floor(d.getUTCMinutes() / 15)}` : '';
    },
    run: runAutopilot,
  },
  {
    // Off (Atlas ruling 22:45 UTC Nov 9): its re-check used oEmbed, which X's robots.txt disallows. See x-lookup.
    name: 'x-api-posts',
    every: 'day',
    fromHour: 6,
    enabled: () => false,
    run: (db, { now, fetchImpl }) => recheckXApiPosts(db, { now, fetchImpl }),
  },
  {
    // Post checks through X's own API (x-lookup.js): one run per X_LOOKUP_RUN name, inside the X API's $25 month.
    name: 'x-lookup',
    every: 'day',
    fromHour: 0,
    // Also the weekly sweep's gate, while the X part is on (x-weekly.js).
    enabled: (env, now) => xLookupEnabled(weeklyEnv(env, now)),
    slotKey: (env, now) => xLookupSlot(weeklyEnv(env, now), now),
    run: (db, o) => runXLookup(db, { ...o, env: weeklyEnv(o.env, o.now) }),
  },
  {
    name: 'meaning-vectors',
    every: 'day',
    fromHour: 0,
    enabled: meaningEnabled,
    // A new slot every ten minutes, so each 15-minute timer run may embed a new catalog build, not once a day.
    slotKey: () => new Date().toISOString().slice(11, 15),
    run: fillMeaningVectors,
  },
  {
    // "In clubs" labels (SPEC-IN-CLUBS-BATCH; SRE + Forge review, then one proven unattended production run). No var:
    // with every switch off by default it labels nothing until people opt in. The stop is a one-line code PR. Last in
    // JOBS: account-erase (its own PR) stays first, so a slow run here never delays an erase (Forge).
    name: 'club-counts',
    every: 'day',
    fromHour: 3,
    enabled: () => true,
    run: (db, { now }) => runClubCounts(db, { now }),
  },
];
