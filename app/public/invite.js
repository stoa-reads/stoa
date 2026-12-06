// Reading an invite code out of whatever a new member pastes on the sign-in page.

/**
 * The code from an invite link (`…/join/<code>` or the older `…/join#<code>`), or a bare code as
 * the app makes them (12 characters). Anything else is null, so a mistyped paste gets "that
 * doesn't look like an invite link" instead of being sent to a join page that says it expired.
 */
export function inviteCode(input) {
  const text = String(input ?? '').trim();
  const linked = text.match(/(?:\/join\/|\/join#|^#)([A-Za-z0-9]+)\/?(?:[?#].*)?$/);
  if (linked) return linked[1];
  return /^[A-Za-z0-9]{12}$/.test(text) ? text : null;
}
