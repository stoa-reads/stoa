// Sends the welcome email (request-mail.js welcomeMail) to a new account, when email is set up. Never throws: a new
// account must not fail because an email didn't go. With waitUntil (the Worker) it goes after the answer.
import { emailEnabled, sendEmail } from './email.js';
import { useLook, welcomeMail } from './request-mail.js';
import { siteBase } from './mail.js';

/** The plain email for a Stoa without the new look (no SITE_URL): the same words, shorter. */
function plainWelcome(env, { to, name, link }) {
  const base = siteBase(env) || '';
  return {
    to,
    subject: 'Welcome to StoaReads',
    text: `Hi ${name},\n\nYour Stoa account is ready. Save the books you want to read, rate the ones you finish, and start a club or join one with an invite link.${link ? `\n\nThis link signs you in once, for a week:\n\n${link}` : base ? `\n\n${base}` : ''}\n`,
  };
}

export async function sendWelcome(env, { to, name, token, next = '', link }, { fetchImpl = fetch, waitUntil } = {}) {
  if (!to || !emailEnabled(env)) return;
  const message = useLook(env) ? welcomeMail(env, { to, name, token, next }) : plainWelcome(env, { to, name, link });
  const send = sendEmail(env, message, fetchImpl).catch((e) => console.error('Could not send the welcome email:', e.message));
  if (waitUntil) waitUntil(send);
  else await send;
}
