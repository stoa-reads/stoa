// Scheduled jobs on the existing */15 cron (wrangler.toml). Each job has a slot (a day, or a week) and an
// hour of the day (UTC) from which it may start, and runs at most once per slot: the first timer run
// at or after that hour claims the slot with an INSERT, so two runs at once can't both start it.
// A job that throws is recorded as failed with its error class only; a run left "running" for over an
// hour (the Worker was stopped) is reclaimed by the next timer run. Nothing here is called from a request.

const HOUR = 60 * 60 * 1000;
export const STALE_MS = HOUR;

/** The slot a job is in at `now`: 'YYYY-MM-DD' daily, or the Monday 'YYYY-MM-DD' of the ISO week. */
export function slotFor(every, now) {
  const d = new Date(now);
  if (every === 'week') {
    const back = (d.getUTCDay() + 6) % 7; // days since Monday
    d.setUTCDate(d.getUTCDate() - back);
  }
  return d.toISOString().slice(0, 10);
}

/**
 * Runs each job that is due and not yet claimed for its slot. Never throws.
 * @param {{ name: string, every: 'day'|'week', fromHour: number, weekday?: number, enabled: (env, now) => boolean, slotKey?: (env, now) => string, run: Function }[]} jobs
 */
export async function runJobs(db, jobs, { env = {}, now = Date.now(), fetchImpl = fetch } = {}) {
  const ran = [];
  // The invocation's start, on the real clock: jobs share one scheduled invocation and its time limit, so a job with a
  // time budget (x-sweep.js) counts from here, after any jobs that ran before it (Forge, #232).
  const startedAt = Date.now();
  const d = new Date(now);
  for (const job of jobs) {
    try {
      if (!job.enabled(env, now)) continue;
      if (d.getUTCHours() < job.fromHour) continue;
      // Weekly jobs start on their weekday (Monday by default) or any later day that week.
      if (job.every === 'week' && (d.getUTCDay() + 6) % 7 < (job.weekday ?? 0)) continue;
      // A job may name its slot further (slotKey), so a new run of the same job can start the same day.
      const key = job.slotKey ? String(job.slotKey(env, now) || '') : '';
      const slot = key ? `${slotFor(job.every, now)}:${key}` : slotFor(job.every, now);
      const claimed = await claim(db, job.name, slot, now);
      if (!claimed) continue;
      let status = 'ok';
      let detail = null;
      try {
        detail = (await job.run(db, { env, now, fetchImpl, startedAt })) ?? null;
        if (detail && typeof detail.status === 'string') status = detail.status;
      } catch (e) {
        status = 'failed';
        detail = { error: e?.name || 'Error' };
        console.error(`Job ${job.name} failed:`, e?.name || 'Error');
      }
      await db.run('UPDATE job_runs SET finished_at = ?, status = ?, detail = ? WHERE job = ? AND slot = ?', [
        Math.max(now, Date.now()),
        status,
        detail ? JSON.stringify(detail).slice(0, 2000) : null,
        job.name,
        slot,
      ]);
      ran.push({ job: job.name, slot, status });
    } catch (e) {
      console.error(`Job ${job.name} could not start:`, e?.name || 'Error');
    }
  }
  return ran;
}

/** Claims a job's slot, or reclaims one stuck "running" for over an hour. True when this run owns it. */
async function claim(db, job, slot, now) {
  const row = await db.first('SELECT status, started_at FROM job_runs WHERE job = ? AND slot = ?', [job, slot]);
  if (!row) {
    try {
      await db.run("INSERT INTO job_runs (job, slot, started_at, status) VALUES (?, ?, ?, 'running')", [job, slot, now]);
      return true;
    } catch {
      return false; // another run claimed it first
    }
  }
  if (row.status === 'running' && row.started_at < now - STALE_MS) {
    const r = await db.run(
      "UPDATE job_runs SET started_at = ?, status = 'running', finished_at = NULL WHERE job = ? AND slot = ? AND started_at = ?",
      [now, job, slot, row.started_at],
    );
    return (r?.changes ?? r?.meta?.changes ?? 1) > 0;
  }
  return false;
}

/** The latest run of a job, for /api/health: when it started and how it ended. Nothing private. */
export async function lastRun(db, job) {
  const row = await db
    .first('SELECT slot, started_at, finished_at, status FROM job_runs WHERE job = ? ORDER BY started_at DESC LIMIT 1', [job])
    .catch(() => null);
  return row ? { slot: row.slot, startedAt: row.started_at, finishedAt: row.finished_at, status: row.status } : null;
}
