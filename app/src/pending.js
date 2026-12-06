// Accounts waiting out their 7 days before erasure (account-delete.js), as the rest of the app sees them: hidden as if
// they had left, and a club closing with one takes no new members. A leaf module, so any file can import it.
import { HttpError } from './validate.js';

export const NOT_TAKING = 'This club isn’t taking new members right now.';

/** SQL that is true when the member id in `column` belongs to an account waiting to be erased. */
// An IN, not a correlated EXISTS, so an unqualified outer column such as `id` can't resolve to the subquery's own.
export const pendingMemberSql = (column) =>
  `(${column} IS NOT NULL AND ${column} IN (SELECT pm.id FROM members pm JOIN account_deletions pd ON pd.reader_id = pm.reader_id))`;

/** The ids of a club's members whose accounts are waiting to be erased. Empty, with one cheap query, almost always. */
export async function pendingMemberIds(db, clubId) {
  const rows = await db.all(
    'SELECT m.id FROM members m JOIN account_deletions d ON d.reader_id = m.reader_id WHERE m.club_id = ?',
    [clubId],
  );
  return new Set(rows.map((r) => r.id));
}

export async function readerPending(db, readerId) {
  if (!readerId) return false;
  return Boolean(await db.first('SELECT 1 FROM account_deletions WHERE reader_id = ?', [readerId]));
}

/** Whether a pending deletion will close this club, so it takes no new members meanwhile (Juno, Forge 04:31). */
export async function clubClosing(db, clubId) {
  if (!clubId) return false;
  return Boolean(
    await db.first('SELECT 1 FROM account_deletions d, json_each(d.delete_clubs) j WHERE j.value = ? LIMIT 1', [clubId]),
  );
}

export async function assertTakingMembers(db, clubId) {
  if (await clubClosing(db, clubId)) throw new HttpError(409, NOT_TAKING);
}
