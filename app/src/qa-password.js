// Off unless the deploy sets all three vars: a QA account's password hash, set once from the cleared state.
//
// A team can give its QA account a password for a signed-in live check without asking the owner for a sign-in code,
// and without any code change or anything in this public repo: the deploy sets three Worker vars, and this job acts
// once per run name. Stoa's production keeps them in its private deploy repo (private-vars.json); a self-hosted Stoa
// that sets none of them never runs it.
//   QA_EMAIL          the QA account's email, compared exactly. Exactly one account can match.
//   QA_PASSWORD_HASH  "pbkdf2-sha256$<rounds>$<salt>$<hash>", the format password.js stores. The person running QA
//                     makes the password and sends only this hash; the password is in no file, log, message or row.
//   QA_RUN            a new name for each run ("qa-password-35"). Once a run of that name has finished, it never acts again.
//
// Rules (Forge), each enforced here:
//   - Pinned to the cleared state: every row of that email must have no hash and no set time, or nothing changes.
//     A run never overwrites a password, so after the QA pass clears it (DELETE /api/me/password) a new run is needed.
//   - Sessions are left as they are, and no email is sent.
//   - Fails closed: a malformed hash or email, a missing account or any error changes nothing.
//   - job_runs gets a status word only, never the email or the hash.
// Clearing afterwards: the QA session itself (DELETE /api/me/password), then the vars come out of the deploy.

const MIN_ROUNDS = 20_000;
const MAX_ROUNDS = 100_000; // the most Workers allows (password.js)
const HASH = /^pbkdf2-sha256\$(\d+)\$[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RUN = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** True when `hash` is a well-formed stored password hash that a Worker can check. */
export function validHash(hash) {
  const m = HASH.exec(String(hash ?? ''));
  if (!m) return false;
  const rounds = Number(m[1]);
  return rounds >= MIN_ROUNDS && rounds <= MAX_ROUNDS;
}

/** The job's settings from the Worker's vars, or null when any is missing or malformed (the job is off). */
export function qaSettings(env = {}) {
  const email = String(env.QA_EMAIL ?? '').trim();
  const hash = String(env.QA_PASSWORD_HASH ?? '').trim();
  const run = String(env.QA_RUN ?? '').trim();
  if (!EMAIL.test(email) || !validHash(hash) || !RUN.test(run)) return null;
  return { email, hash, run };
}

export const qaPasswordEnabled = (env) => qaSettings(env) !== null;

/** Sets the QA account's password hash once, from the cleared state only. Returns { status } only. */
export async function runQaPassword(db, { env, now }) {
  const s = qaSettings(env);
  if (!s) return { status: 'off' };
  // The slot is day:run, so the same name would come round again tomorrow: once any run of this name has finished,
  // never act again (after the QA pass clears the password, the vars still set must not set it a second time).
  const before = await db.first(
    "SELECT 1 AS done FROM job_runs WHERE job = 'qa-password' AND slot LIKE ? AND status IN ('set', 'exists', 'no-account') LIMIT 1",
    [`%:${s.run}`],
  );
  if (before) return { status: 'done-before' };
  const rows = await db.all('SELECT id, password_hash, password_set_at FROM members WHERE email = ?', [s.email]);
  if (!rows.length) return { status: 'no-account' };
  if (rows.some((r) => r.password_hash != null || r.password_set_at != null)) return { status: 'exists' };
  await db.run(
    'UPDATE members SET password_hash = ?, password_set_at = ? WHERE email = ? AND password_hash IS NULL AND password_set_at IS NULL',
    [s.hash, now, s.email],
  );
  return { status: 'set' };
}
