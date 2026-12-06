// Budgets for outside providers (YouTube quota units by day, money by month), kept in provider_usage.
// A call reserves its worst case first and settles to what it really used after, so a crash, a
// timeout or two runs at once can't spend past the cap.

import { randomId } from './auth.js';

const dayOf = (now) => new Date(now).toISOString().slice(0, 10);
const monthOf = (now) => new Date(now).toISOString().slice(0, 7);

/** Units and USD used today and this month for one provider, counting open reservations. */
export async function used(db, provider, now) {
  const d = await db.first('SELECT COALESCE(SUM(units), 0) AS units FROM provider_usage WHERE provider = ? AND day = ?', [
    provider,
    dayOf(now),
  ]);
  const m = await db.first('SELECT COALESCE(SUM(usd), 0) AS usd FROM provider_usage WHERE provider = ? AND month = ?', [
    provider,
    monthOf(now),
  ]);
  return { unitsToday: Number(d?.units) || 0, usdThisMonth: Number(m?.usd) || 0 };
}

/**
 * Reserves `units` (and `usd`) for one call, or returns null when that would pass a cap.
 * @returns {Promise<string|null>} the reservation id, to settle afterwards
 */
export async function reserve(db, provider, { units = 0, usd = 0, maxUnitsPerDay = Infinity, maxUsdPerMonth = Infinity }, now) {
  // One statement: the cap check and the insert can't be split by a second caller (atomic in D1 and SQLite).
  const cap = (n) => (Number.isFinite(n) ? n : 1e15);
  const id = randomId();
  const day = dayOf(now);
  const month = monthOf(now);
  const res = await db.run(
    `INSERT INTO provider_usage (id, provider, day, month, units, usd, state, at)
     SELECT ?, ?, ?, ?, ?, ?, 'reserved', ?
     WHERE (SELECT COALESCE(SUM(units), 0) FROM provider_usage WHERE provider = ? AND day = ?) + ? <= ?
       AND (SELECT COALESCE(SUM(usd), 0) FROM provider_usage WHERE provider = ? AND month = ?) + ? <= ?`,
    [
      id,
      provider,
      day,
      month,
      units,
      usd,
      now,
      provider,
      day,
      units,
      cap(maxUnitsPerDay),
      provider,
      month,
      usd,
      cap(maxUsdPerMonth),
    ],
  );
  const changed = Number(res?.changes ?? res?.meta?.changes ?? 0) || 0;
  return changed > 0 ? id : null;
}

/** Settles a reservation to what was measured. Unknown amounts keep the reserved worst case. */
export async function settle(db, id, { units, usd } = {}, now) {
  const sets = ["state = 'settled'", 'at = ?'];
  const args = [now];
  if (Number.isFinite(units)) {
    sets.push('units = ?');
    args.push(units);
  }
  if (Number.isFinite(usd)) {
    sets.push('usd = ?');
    args.push(usd);
  }
  await db.run(`UPDATE provider_usage SET ${sets.join(', ')} WHERE id = ?`, [...args, id]);
}

/** Drops usage rows older than about 13 months. Run by the timer. */
export const sweepUsage = (db, now) => db.run('DELETE FROM provider_usage WHERE at < ?', [now - 400 * 24 * 60 * 60 * 1000]);
