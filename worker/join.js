// The light club invite page (SPEC-LIGHT-JOIN, scripts/sign-in.mjs joinFiles): the Worker fills its template from the
// app's GET /api/invite/<code> and serves it at /join/<code>, signed out in the one-site mode. Pure, tested in node.

export const JOIN_TEMPLATE = '/_join';
export const JOIN_GONE = '/_join/gone';
const CODE = /^\/join\/([A-Za-z0-9]{1,40})$/;

/** The invite code of /join/<code> (the app's own shape, oauth.js), or null. */
export const joinCodeOf = (path) => CODE.exec(path)?.[1] ?? null;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** A cover or club image the page's CSP lets through (site/_headers img-src): this site's own paths, or the cover hosts. */
const IMG_HOSTS = /^https:\/\/(covers\.openlibrary\.org|archive\.org|[a-z0-9-]+\.us\.archive\.org|books\.google\.com)\//;
const safeImg = (src) => (typeof src === 'string' && ((src.startsWith('/') && !/^\/[\/\\]/.test(src)) || IMG_HOSTS.test(src)) ? src : null);

/** "Tue, Dec 9, 7:00 PM" in the club's own time zone, or '' when the date can't be read. */
export function meetDay(at, timeZone = 'UTC') {
  const d = new Date(at);
  if (!Number.isFinite(d.getTime())) return '';
  const opts = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
  try {
    return d.toLocaleString('en-US', { ...opts, timeZone });
  } catch {
    return d.toLocaleString('en-US', { ...opts, timeZone: 'UTC' });
  }
}

/**
 * The club block at the card's top (§1), from the app's GET /api/invite/<code>: { club: { name, tagline, image },
 * members, organizer, reading: { title, authors, cover }, next: { startsAt, timezone } }. C2 (Juno's audit): the club's
 * photo or logo in place of its letter, who runs it, the book it is reading and when it next meets. Never a place or
 * any member but the organizer.
 */
export function joinClubBlock({ club, members, organizer, reading, next } = {}) {
  const name = String(club?.name || '').trim();
  const n = Number.isInteger(members) && members > 0 ? members : 0;
  const tag = String(club?.tagline || '').trim();
  const image = safeImg(club?.image);
  const mark = image
    ? `<img class="join-i join-img" src="${esc(image)}" alt="" width="64" height="64" />`
    : `<span class="join-i" aria-hidden="true">${esc((name[0] || '?').toUpperCase())}</span>`;
  const by = String(organizer || '').trim();
  const count = n >= 2 ? `${n} members` : n === 1 ? 'Just getting started' : '';
  const meta = esc(count && by ? `${count}, run by ${by}` : count || (by ? `Run by ${by}` : ''));
  const title = String(reading?.title || '').trim();
  const authors = Array.isArray(reading?.authors) ? reading.authors.filter((a) => typeof a === 'string' && a.trim()) : [];
  const cover = title ? safeImg(reading?.cover) : null;
  const when = next?.startsAt ? meetDay(next.startsAt, next.timezone || 'UTC') : '';
  const facts = [
    title
      ? `<p><span class="join-fk">Reading</span> <span class="join-fv">${esc(title)}</span>${authors.length ? `<span class="join-fa"> by ${esc(authors.join(', '))}</span>` : ''}</p>`
      : '',
    when ? `<p><span class="join-fk">Next gathering</span> <span class="join-fv">${esc(when)}</span></p>` : '',
  ].filter(Boolean);
  const card = facts.length
    ? `<div class="join-facts">${cover ? `<img class="join-cover" src="${esc(cover)}" alt="" width="48" height="72" />` : ''}<div class="join-ft">${facts.join('')}</div></div>`
    : '';
  return `<header class="join-head">${mark}<p class="join-k">You’re invited to join</p><h1 id="join-title">${esc(name)}</h1>${meta ? `<p class="join-n">${meta}</p>` : ''}${tag ? `<p class="join-tag">${esc(tag)}</p>` : ''}${card}<hr class="join-rule" /></header>`;
}

/** The filled invite page: the template's three holes, every value escaped. */
export function fillJoin(template, code, invite) {
  const name = String(invite?.club?.name || '').trim();
  // Function replacers: a name with $& or $' must never splice the template into the page (Forge on #503).
  return template.replace('{{TITLE}}', () => `Join ${esc(name)}, StoaReads`).replaceAll('{{CODE}}', () => esc(code)).replace('{{CLUB}}', () => joinClubBlock(invite));
}
