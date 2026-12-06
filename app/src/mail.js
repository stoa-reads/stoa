// How Stoa's emails look and read: one HTML layout with a
// plain-text twin in the same words and order, the club in the From name, first names only, short dates in the club's
// time zone, links to stoareads.com, and a calendar file for a gathering. Email clients are not browsers: tables,
// inline styles, no web fonts, no CSS variables, no flex or grid, no images, and a light layout that reads on its own
// when a client ignores the dark rules.
//
// A club's own address (cltbb.com and others) gets the new look too (CLUB_SITE_EMAILS), since the owner's yes (15:57 UTC Nov 14).

/** The new look on a club's own address too: on since 15:57 UTC Nov 14 (Juno §4, Atlas). False turns it off. */
export const CLUB_SITE_EMAILS = true;

const NBSP = ' ';

// ---- Words -----------------------------------------------------------------------------------------------------------

/** "Ben Test" → "Ben". A one-word name is used whole; no name, or one that looks like an email address, gives null. */
export function firstName(name) {
  const n = String(name ?? '').trim();
  if (!n || n.includes('@')) return null;
  return n.split(/\s+/)[0];
}

/** The greeting line: "Hi Ben," or "Hi," */
export const greeting = (name) => {
  const first = firstName(name);
  return first ? `Hi ${first},` : 'Hi,';
};

const parts = (ms, timeZone, options) => {
  const f = (tz) => new Intl.DateTimeFormat('en-US', { ...options, timeZone: tz });
  try {
    return f(timeZone).formatToParts(ms);
  } catch {
    return f('UTC').formatToParts(ms);
  }
};
const pick = (ps, type) => ps.find((p) => p.type === type)?.value ?? '';
const clock = (ps) => {
  const h = pick(ps, 'hour');
  const m = pick(ps, 'minute');
  return `${h}${m && m !== '00' ? `:${m}` : ''}`;
};
const period = (ps) => pick(ps, 'dayPeriod').toUpperCase();

/** A subject's date: "Tue, Nov 17". */
export function dayShort(ms, timeZone) {
  const ps = parts(ms, timeZone, { weekday: 'short', month: 'short', day: 'numeric' });
  return `${pick(ps, 'weekday')}, ${pick(ps, 'month')} ${pick(ps, 'day')}`;
}

/** A short date and time: "Tue, Nov 17, 7 PM" (no ":00", a non-breaking space before AM or PM). */
export function whenShort(ms, timeZone) {
  const ps = parts(ms, timeZone, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return `${pick(ps, 'weekday')}, ${pick(ps, 'month')} ${pick(ps, 'day')}, ${clock(ps)}${NBSP}${period(ps)}`;
}

/** The detail block's time: "Tuesday, November 17, 7–9 PM", with an end time only if there is one. */
export function whenLong(startMs, endMs, timeZone) {
  const o = { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' };
  const a = parts(startMs, timeZone, o);
  const day = `${pick(a, 'weekday')}, ${pick(a, 'month')} ${pick(a, 'day')}`;
  if (!endMs || endMs <= startMs) return `${day}, ${clock(a)}${NBSP}${period(a)}`;
  const b = parts(endMs, timeZone, o);
  const sameDay = pick(b, 'day') === pick(a, 'day') && pick(b, 'month') === pick(a, 'month');
  if (!sameDay) return `${day}, ${clock(a)}${NBSP}${period(a)}`;
  const start = period(a) === period(b) ? clock(a) : `${clock(a)}${NBSP}${period(a)}`;
  return `${day}, ${start}–${clock(b)}${NBSP}${period(b)}`;
}

/**
 * A subject within 60 characters that never cuts a title: `[lead, title, date]` joins as "Lead: title, date"; past 60
 * the date goes first (it is in the body anyway), and a title that is long on its own stays whole.
 */
export function subjectLine(lead, title, date) {
  const full = `${lead}: ${title}${date ? `, ${date}` : ''}`;
  if (full.length <= 60 || !date) return full;
  return `${lead}: ${title}`;
}

/** The start of an announcement for its subject: up to `max` characters, cut at a word, ending in a full stop if cut. */
export function firstWords(body, max = 50) {
  const one = String(body ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (one.length <= max) return one;
  // A sentence that ends within the limit is where it stops, so no word of the next one is left hanging (Juno, #459).
  const ends = [...one.slice(0, max + 1).matchAll(/[.!?](?=\s|$)/gu)].map((m) => m.index);
  if (ends.length) return one.slice(0, ends[ends.length - 1] + 1);
  const cut = one.slice(0, max + 1);
  const at = cut.lastIndexOf(' ');
  const words = (at > 0 ? cut.slice(0, at) : one.slice(0, max)).replace(/[\s,;:.!?–—-]+$/u, '');
  return `${words}.`;
}

// ---- From --------------------------------------------------------------------------------------------------------------

const FROM_DOMAINS = /@(stoareads\.app|stoareads\.com)$/i;

/** The address part of EMAIL_FROM ("Name <a@b>" or "a@b"), never its display name. */
export function fromAddress(env = {}) {
  const raw = String(env.EMAIL_FROM ?? '').trim();
  const m = /<([^<>\s]+@[^<>\s]+)>\s*$/.exec(raw) || /^([^<>\s]+@[^<>\s]+)$/.exec(raw);
  return m ? m[1] : null;
}

/** A display name safe for a From header: no quotes, angle brackets, backslashes or line breaks, at most 64 characters. */
export function cleanDisplay(name) {
  return String(name ?? '')
    .replace(/[\r\n"<>\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64)
    .trim();
}

/**
 * The From header this code builds (Forge): `"{Club} via StoaReads" <address>` or `"StoaReads" <address>`, with the address taken
 * from EMAIL_FROM and nothing else of it. Null when that address isn't on stoareads.app or stoareads.com, so nothing is
 * sent; the caller logs only "from-domain", never the value.
 */
export function fromHeader(env, display) {
  const address = fromAddress(env);
  if (!address || !FROM_DOMAINS.test(address)) return null;
  const name = cleanDisplay(display) || 'StoaReads';
  // A name outside ASCII goes as an RFC 2047 encoded word, so no mail system has to guess its charset (Forge).
  if (/[^\x20-\x7E]/.test(name))
    return `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(name)))}?= <${address}>`;
  return `"${name}" <${address}>`;
}

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

/** A club's own-address button: its accent when white text on it passes AA (4.5:1), otherwise navy (Juno §4). */
export function clubButton(accent) {
  if (!/^#[0-9a-f]{6}$/i.test(String(accent ?? ''))) return C.button;
  return 1.05 / (luminance(accent) + 0.05) >= 4.5 ? accent : C.button;
}

export const clubFrom = (club) => `${cleanDisplay(club?.name) || 'Your club'} via StoaReads`;

// ---- Links -------------------------------------------------------------------------------------------------------------

/** stoareads.com, where every link in a new-look email goes (Forge: SITE_URL, APP_URL left alone). */
export const siteBase = (env = {}) => String(env.SITE_URL || env.APP_URL || '').replace(/\/+$/, '');

/** A club page's stoareads.com address: /clubs/<id>, /clubs/<id>/gatherings/<gid>, /clubs/<id>/votes/<vid>. */
export const clubLink = (env, clubId, inner = '') => `${siteBase(env)}/clubs/${clubId}${inner}`;

// ---- Layout ------------------------------------------------------------------------------------------------------------

const C = {
  paper: '#FAFAF8',
  ink: '#111215',
  muted: '#5B6170',
  rule: '#E3E3DE',
  button: '#13234F',
  buttonInk: '#FFFFFF',
};
const SERIF = "Newsreader, Georgia, 'Times New Roman', serif";
const SANS = "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const lines = (s) => esc(s).replace(/\r?\n/g, '<br>');

/** "Tue, Dec 9, 7:00 PM" in the club's own time zone. */
export function meetDay(at, timeZone = 'UTC') {
  try {
    return new Date(at).toLocaleString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone,
    });
  } catch {
    return new Date(at).toUTCString();
  }
}

/**
 * One email in the house layout. `blocks` are, in order: { strong }, { p }, { details: [line, …] } (a line may be
 * { text, href }), { quote, by }, { list: [line, …] }, { feature: { mark?, title, p, link? } }, { heading }. Returns { html, text } with the same words in the same order.
 */
export function renderEmail({
  brand,
  onStoa = false,
  headline,
  hi,
  blocks = [],
  button,
  link,
  footer = [],
  preheader,
  buttonBg,
  logo,
}) {
  // A club's own button colour (own address) holds in dark mode too, white on it (Juno, 16:04 Nov 14).
  const bg = buttonBg || C.button;
  const text = [];
  const html = [];
  const P = (inner, style = '') => `<p style="margin:0 0 16px;font:16px/24px ${SANS};color:${C.ink};${style}">${inner}</p>`;

  text.push(headline, '', hi);
  html.push(
    `<h1 class="em-h" style="margin:0 0 20px;font:400 26px/32px ${SERIF};color:${C.ink};">${esc(headline)}</h1>`,
    P(esc(hi)),
  );
  for (const b of blocks) {
    if (b.strong) {
      text.push('', b.strong);
      html.push(P(`<strong>${esc(b.strong)}</strong>`, 'margin-bottom:8px;'));
    } else if (b.p) {
      text.push('', b.p);
      html.push(P(lines(b.p)));
    } else if (b.details) {
      text.push('', ...b.details.map((d) => (typeof d === 'string' ? d : `${d.text}: ${d.href}`)));
      html.push(
        P(
          b.details
            .map((d) => (typeof d === 'string' ? esc(d) : `<a href="${esc(d.href)}" style="color:${C.ink};">${esc(d.text)}</a>`))
            .join('<br>'),
        ),
      );
    } else if (b.quote) {
      text.push('', `${b.by}:`, ...b.quote.split(/\r?\n/).map((l) => `  ${l}`));
      html.push(
        P(esc(`${b.by}:`), 'margin-bottom:6px;color:' + C.muted + ';'),
        `<blockquote style="margin:0 0 16px;padding:0 0 0 14px;border-left:3px solid ${C.rule};font:16px/24px ${SANS};color:${C.ink};">${lines(b.quote)}</blockquote>`,
      );
    } else if (b.code) {
      // A one-time code on its own line, plain ink and tabular figures, so a phone's autofill can find it (Juno).
      text.push('', b.code);
      html.push(
        P(esc(b.code), `font:600 24px/32px ${SANS};font-variant-numeric:tabular-nums;letter-spacing:0.1em;color:${C.ink};`),
      );
    } else if (b.card) {
      // C2 (Juno's audit): the club an invite is for, with its image, the book it is reading and when it next meets.
      const c = b.card;
      const when = c.next ? meetDay(c.next.startsAt, c.next.timezone) : '';
      const by = c.reading?.authors?.length ? ` by ${c.reading.authors.join(', ')}` : '';
      text.push('', ...(c.reading ? [`Reading: ${c.reading.title}${by}`] : []), ...(when ? [`Next gathering: ${when}`] : []));
      const img = (src, w, h, radius, alt = '') =>
        src
          ? `<img src="${esc(src)}" width="${w}" height="${h}" alt="${esc(alt)}" style="display:block;width:${w}px;height:${h}px;border-radius:${radius}px;border:0;object-fit:cover;">`
          : '';
      const facts = [
        c.reading
          ? `<span style="color:${C.muted};">Reading</span><br><span style="font:400 18px/24px ${SERIF};color:${C.ink};">${esc(c.reading.title)}</span>${by ? `<br><span style="color:${C.muted};">${esc(by.slice(4))}</span>` : ''}`
          : '',
        when ? `<span style="color:${C.muted};">Next gathering</span><br>${esc(when)}` : '',
      ].filter(Boolean);
      // The club's image beside its name, never alone on a row (Juno on #703).
      const head = c.image
        ? `<tr><td colspan="2" style="padding:0 0 14px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr><td valign="middle" style="padding:0 12px 0 0;">${img(c.image, 40, 40, 6, '')}</td><td valign="middle" style="font:600 17px/24px ${SANS};color:${C.ink};">${esc(c.name || '')}</td></tr></table></td></tr>`
        : '';
      if (facts.length || head)
        html.push(
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 20px;border-collapse:separate;border:1px solid ${C.rule};border-radius:8px;"><tr><td style="padding:16px;">` +
            `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${head}<tr>` +
            (c.reading?.cover
              ? `<td valign="top" style="padding:0 14px 0 0;">${img(c.reading.cover, 56, 84, 3, c.reading.title)}</td>`
              : '') +
            `<td valign="top" style="font:15px/22px ${SANS};color:${C.ink};">${facts.join('<br><br>')}</td>` +
            `</tr></table></td></tr></table>`,
        );
    } else if (b.feature) {
      // The welcome email's overview: a small serif numeral, a title, a line and an optional link.
      const f = b.feature;
      text.push('', `${f.mark ? `${f.mark}. ` : ''}${f.title}`, f.p, ...(f.link ? [`${f.link.text}: ${f.link.href}`] : []));
      html.push(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 22px;border-collapse:collapse;"><tr>` +
          (f.mark
            ? `<td width="40" valign="top" style="width:40px;padding:1px 0 0;"><p class="em-mut" style="margin:0;font:400 17px/26px ${SERIF};color:${C.muted};">${esc(f.mark)}</p></td>`
            : '') +
          `<td valign="top">` +
          `<p style="margin:0 0 4px;font:400 20px/26px ${SERIF};color:${C.ink};">${esc(f.title)}</p>` +
          `<p style="margin:0;font:15px/23px ${SANS};color:${C.ink};">${lines(f.p)}</p>` +
          (f.link
            ? `<p style="margin:6px 0 0;font:15px/22px ${SANS};"><a href="${esc(f.link.href)}" style="color:${C.ink};text-decoration:underline;">${esc(f.link.text)}</a></p>`
            : '') +
          `</td></tr></table>`,
      );
    } else if (b.heading) {
      text.push('', b.heading);
      html.push(
        `<p class="em-rule" style="margin:8px 0 8px;padding:20px 0 0;border-top:1px solid ${C.rule};font:400 22px/28px ${SERIF};color:${C.ink};">${esc(b.heading)}</p>`,
      );
    } else if (b.list) {
      text.push('', ...b.list);
      html.push(P(b.list.map(esc).join('<br>')));
    }
  }
  if (button) {
    text.push('', /[?!.:]$/.test(button.label) ? button.label : `${button.label}:`, button.href);
    html.push(
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="em-btn-t" style="margin:8px 0 12px;border-collapse:separate;"><tr>` +
        `<td class="${buttonBg ? 'em-btn-own' : 'em-btn'}" align="center" bgcolor="${bg}" style="border-radius:6px;background:${bg};">` +
        `<a class="em-btn-a" href="${esc(button.href)}" style="display:inline-block;padding:12px 22px;min-width:160px;font:600 16px/20px ${SANS};color:${C.buttonInk};text-decoration:none;border-radius:6px;">${esc(button.label)}</a>` +
        `</td></tr></table>`,
    );
  }
  if (link) {
    text.push('', `${link.label}: ${link.href}`);
    html.push(P(`<a href="${esc(link.href)}" style="color:${C.ink};">${esc(link.label)}</a>`, 'font-size:15px;'));
  }
  if (footer.length) {
    text.push('', '—', ...footer.map((f) => (typeof f === 'string' ? f : `${f.text}: ${f.href}`)));
  }
  const foot = footer
    .map((f) => (typeof f === 'string' ? esc(f) : `<a href="${esc(f.href)}" style="color:${C.muted};">${esc(f.text)}</a>`))
    .join('<br>');

  const word = `${esc(brand)}${onStoa ? ` <span class="em-mut" style="color:${C.muted};">on StoaReads</span>` : ''}`;
  const doc =
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">` +
    `<title>${esc(headline)}</title>` +
    `<style>` +
    `@media (max-width:599px){.em-pad{padding-left:24px!important;padding-right:24px!important}.em-btn-t{width:100%!important}.em-btn-a{display:block!important}}` +
    `@media (prefers-color-scheme:dark){.em-body,.em-wrap{background:#111215!important}.em-card{background:#111215!important}` +
    `.em-card p,.em-card h1,.em-card blockquote,.em-card a,.em-word{color:#EDEDEA!important}.em-mut,.em-card p.em-foot,.em-card .em-foot a,.em-card .em-mut{color:#A2A7B3!important}` +
    `.em-rule{border-color:#2A2C31!important}.em-btn{background:#DFE4F5!important}.em-card .em-btn-a{color:#111215!important}.em-card .em-btn-own a{color:#FFFFFF!important}}` +
    `</style></head>` +
    `<body class="em-body" style="margin:0;padding:0;background:${C.paper};">` +
    (preheader
      ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(preheader)}</div>`
      : '') +
    `<table role="presentation" class="em-wrap" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.paper};"><tr><td align="center">` +
    `<table role="presentation" class="em-card" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:${C.paper};"><tr>` +
    `<td class="em-pad" style="padding:28px 32px 8px;">` +
    (logo
      ? logoMasthead(logo, word)
      : `<p class="em-word em-rule" style="margin:0;padding:0 0 14px;font:400 17px/24px ${SERIF};color:${C.ink};border-bottom:1px solid ${C.rule};">${word}</p>`) +
    `</td></tr><tr><td class="em-pad" style="padding:24px 32px 8px;">` +
    html.join('') +
    `</td></tr>` +
    (foot
      ? `<tr><td class="em-pad" style="padding:8px 32px 32px;"><p class="em-foot em-rule" style="margin:0;padding:16px 0 0;border-top:1px solid ${C.rule};font:13px/20px ${SANS};color:${C.muted};">${foot}</p></td></tr>`
      : `<tr><td style="padding:0 0 24px;"></td></tr>`) +
    `</table></td></tr></table></body></html>`;
  return { html: doc, text: `${text.join('\n')}\n` };
}

/**
 * A club's own address with an uploaded logo (Juno, 16:00 Nov 14, on the owner's 15:57 yes): the logo on the left at 40×40
 * in a white 48×48 tile (so a transparent or dark logo holds on a dark ground), the wordmark 12 px to its right, and
 * the same rule under it. A table row, not flex. alt="" because the name sits beside it; with images off the wordmark
 * alone remains. `logo` is an absolute https address of a raster (never data: or SVG, which Gmail and Outlook drop).
 */
function logoMasthead(logo, word) {
  return (
    `<table role="presentation" class="em-rule" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border-bottom:1px solid ${C.rule};"><tr>` +
    `<td width="48" valign="middle" style="width:48px;padding:0 0 14px;">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>` +
    `<td width="40" height="40" bgcolor="#FFFFFF" style="width:40px;height:40px;padding:3px;background:#FFFFFF;border:1px solid ${C.rule};border-radius:8px;">` +
    `<img src="${esc(logo)}" width="40" height="40" alt="" style="display:block;width:40px;height:40px;border:0;outline:none;text-decoration:none;border-radius:4px;">` +
    `</td></tr></table></td>` +
    `<td valign="middle" style="padding:0 0 14px 12px;">` +
    `<p class="em-word" style="margin:0;font:400 17px/24px ${SERIF};color:${C.ink};">${word}</p>` +
    `</td></tr></table>`
  );
}

// ---- Calendar ------------------------------------------------------------------------------------------------------------

const icsDate = (ms) =>
  new Date(ms)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
const icsText = (s) =>
  String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');

/** Folds a line at 75 octets (RFC 5545 §3.1), never inside a UTF-8 character. */
export function foldLine(line) {
  const enc = new TextEncoder();
  const out = [];
  let cur = '';
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length ? 74 : 75; // continuation lines start with a space
    if (size + n > limit) {
      out.push(cur);
      cur = '';
      size = 0;
    }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const DEFAULT_MINUTES = 120;

/**
 * One gathering as a calendar file for an email (Forge): METHOD:PUBLISH, or CANCEL with the same UID. ORGANIZER is the
 * From address, and the only ATTENDEE is the person it is sent to: no other member's address is ever listed.
 */
export function gatheringIcs({ g, club, method = 'PUBLISH', sequence = 0, to, from, url, now }) {
  const start = g.starts_at;
  const end = g.ends_at && g.ends_at > start ? g.ends_at : start + DEFAULT_MINUTES * 60_000;
  const where = [g.place, g.video_url].filter(Boolean).join(', ');
  const description = [g.book_title ? `Reading: ${g.book_title}` : null, url].filter(Boolean).join('\n\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//StoaReads//Club emails//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${method}`,
    'BEGIN:VEVENT',
    `UID:${g.id}@stoareads.app`,
    `SEQUENCE:${sequence}`,
    `DTSTAMP:${icsDate(now)}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(`${g.title} (${club.name})`)}`,
    ...(where ? [`LOCATION:${icsText(where)}`] : []),
    ...(description ? [`DESCRIPTION:${icsText(description)}`] : []),
    ...(url ? [`URL:${url}`] : []),
    ...(from ? [`ORGANIZER;CN=${icsText(cleanDisplay(club.name))}:mailto:${from}`] : []),
    ...(to ? [`ATTENDEE;ROLE=REQ-PARTICIPANT;RSVP=FALSE:mailto:${to}`] : []),
    `STATUS:${method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/** A Resend attachment for an .ics (base64 content, text/calendar with its method). */
export function icsAttachment(ics, method = 'PUBLISH') {
  const bytes = new TextEncoder().encode(ics);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return { filename: 'event.ics', content: btoa(bin), content_type: `text/calendar; charset=utf-8; method=${method}` };
}

// ---- Emails sent at once from a request (sign-in, welcome, confirm, club added or deleted, passwords) ------------------

/**
 * Whether a request-time email uses the new look: on a hosted Stoa (SITE_URL set, as production is), and for a
 * club with its own address while CLUB_SITE_EMAILS is on. `clubSiteUrl` is passed in so this file needs no Worker imports.
 */
export const requestLook = (env = {}, { clubId, clubSiteUrl } = {}) =>
  Boolean(env.SITE_URL) && !(clubId && clubSiteUrl?.(env, clubId) && !CLUB_SITE_EMAILS);

/** The account emails' only footer: the brand and its address, no links to stop (they are transactional). */
const ACCOUNT_FOOTER = ['StoaReads, stoareads.com'];

/**
 * One request-time email in the house layout. `club` (a name) makes it a club email: "{club} via StoaReads" in From and the
 * club as the wordmark; without it, it's an account email from "Stoa" under the StoaReads wordmark.
 */
export function lookMessage(
  env,
  { to, subject, club, own = false, buttonBg, logo, headline, hi, blocks = [], button, footer, preheader },
) {
  const { html, text } = renderEmail({
    brand: club ? cleanDisplay(club) : 'StoaReads',
    onStoa: Boolean(club) && !own,
    headline,
    hi,
    blocks,
    button,
    footer: footer ?? ACCOUNT_FOOTER,
    preheader,
    buttonBg,
    logo: own ? logo : undefined,
  });
  return { to, subject, text, html, from: fromHeader(env, club ? clubFrom({ name: club }) : 'StoaReads') };
}
