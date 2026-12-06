// Optional email, sent with Resend (https://resend.com) when EMAIL_FROM and RESEND_API_KEY are set.
// Everything in Stoa works without it; email only makes signing in on a new device and reminders nicer.

export const emailEnabled = (env = {}) => Boolean(env.EMAIL_FROM && env.RESEND_API_KEY);

const RETRY_MAX_WAIT = 2000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Sends one email. Resend answers 429 past about 10 requests a second per team, and the reminder
 * timer sends a club's emails back to back, so a busy minute or a passing Resend error gets one
 * retry after the wait it asks for (at most two seconds) before the email counts as failed.
 */
export async function sendEmail(env, { to, subject, text, html, headers, from, attachments }, fetchImpl = fetch) {
  if (!emailEnabled(env)) return false;
  // A new-look email (mail.js) brings its own From, built from the address part of EMAIL_FROM only. `from: null` means
  // that address isn't on stoareads.app or .com: nothing is sent, and the log names the reason, never the value (Forge).
  if (from === null) {
    console.error('Email not sent: from-domain');
    return false;
  }
  // One key for both tries: if Resend took the first one and still answered 5xx, the retry
  // returns that result instead of sending the email twice (keys last 24 hours at Resend).
  const idempotencyKey = crypto.randomUUID();
  const request = () =>
    fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify({
        from: from || env.EMAIL_FROM,
        to: [to],
        subject,
        text,
        ...(html ? { html } : {}),
        ...(attachments?.length ? { attachments } : {}),
        ...(env.EMAIL_REPLY_TO ? { reply_to: env.EMAIL_REPLY_TO } : {}),
        ...(headers ? { headers } : {}),
      }),
    });
  let res = await request();
  if (res.status === 429 || res.status >= 500) {
    // No header (every 5xx, some 429s) means the default one second, not Number(null) = 0.
    const raw = res.headers.get('retry-after');
    const asked = raw == null || raw.trim() === '' ? NaN : Number(raw);
    await wait(Math.min(Number.isFinite(asked) && asked >= 0 ? asked * 1000 : 1000, RETRY_MAX_WAIT));
    res = await request();
  }
  if (!res.ok) throw new Error(`Email failed: ${res.status} ${await res.text()}`);
  return true;
}
