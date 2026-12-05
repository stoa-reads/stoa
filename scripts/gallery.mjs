// The Gallery chrome and Book template. Pages built here load tokens.css,
// gallery.css and gallery.js, never core.css. The whole site is built in one look or the other, never a mix.

import { readFileSync } from 'node:fs';
import { brandTitle } from './page-title.mjs';
import { inviteOnlyOn } from '../shared/discover/discover-parts.mjs';
import { coverBox, toneOf } from './cover-tone.mjs';
import { SIMILAR_TITLE } from './similar.mjs';
import { compareHref } from './compare.mjs';
import { tileProofInfo, tileProofClass, tileByline, tileTitle, tileTitleClass } from './tile-proof.mjs';
import { gradeOf } from './grade.mjs';
import { stoaGrade } from '../shared/discover/stoa-grade.mjs';

/** The Stoa grade's line (SPEC-STOA-GRADE) for a card or row with an id, or nothing while there is none. */
export const gradeHtml = (m) => {
  const g = stoaGrade(m.grade ?? gradeOf(m.id));
  return g ? `<p class="stg-l">${g}</p>` : '';
};

/** The book h1's column beside the cover at 320 (Vera B, Nov 14), and the face's advance widths at 22 px, measured once
    from the font (scripts/title-widths.json), so the fit is decided by width, not letter count (Juno). */
export const H1_COLUMN = 144;
const WIDTHS = JSON.parse(readFileSync(new URL('./title-widths.json', import.meta.url), 'utf8')).widths;
const AT_22 = (w) => [...w].reduce((n, c) => n + (WIDTHS[c] ?? 14), 0) * 1.03; // a little over, for kerning and rounding

/** How a title fits at 320: '' as is (28 px), 'long' a size down (22 px, the floor), or 'long wide' full width under the
    cover when even 22 px leaves a word wider than the column. */
export function titleFit(t) {
  const widest = Math.max(0, ...String(t).split(/\s+/).map(AT_22));
  const fit = widest * (28 / 22) <= H1_COLUMN ? '' : widest <= H1_COLUMN ? 'long' : 'long wide';
  // More than four lines beside the cover at 320 ("Amnesty International and Human Rights Activism in Postwar Britain,
  // 1945-1977" took eight): 'tall', set full width under the cover below 400 px, so it reads in about half the lines (Juno).
  return !fit.includes('wide') && linesAt(t, fit ? 22 : 28, H1_COLUMN) > 4 ? `${fit} tall`.trim() : fit;
}

/** How many lines a title takes at `px` in a `column` px wide, wrapping greedily at spaces (the measured widths). */
export function linesAt(t, px, column) {
  const k = px / 22;
  const space = AT_22(' ') * k;
  let lines = 1;
  let used = 0;
  for (const w of String(t).split(/\s+/).filter(Boolean)) {
    const ww = AT_22(w) * k;
    if (used && used + space + ww > column) (lines++, (used = ww));
    else used += (used ? space : 0) + ww;
  }
  return lines;
}

/** The widest word of a title at 22 px, rounded up. A full-width title on a screen under 300 px sizes down against the
    catalog's widest (gallery.css, 240), which test/long-titles.test.mjs keeps true. */
export const widestAt22 = (t) => Math.ceil(Math.max(0, ...String(t).split(/\s+/).map(AT_22)));

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * THE switch for the Gallery site (WS-19 flip). true: the build writes the Gallery pages, the /subject/
 * and /book/ addresses and their 301s. false: the build writes the old site again, old pages and old
 * redirects included, from the same data. Flipping back is this one line and a rebuild (npm run books).
 * STOA_GALLERY=1 or =0 overrides it for one build (local checks, tests).
 */
export const GALLERY = true;

export const galleryOn = (env = process.env) => (env.STOA_GALLERY === '1' ? true : env.STOA_GALLERY === '0' ? false : GALLERY);

/**
 * One sign-in with stoareads.app (WS-25): Sign in, My Shelf, Account and Sign out in the header, and Save in
 * place. It shipped dark in #242 and is switched on here after the local round trip (Forge, app #200) and the
 * live sign-in check. To roll back, set this to false (or build with STOA_SIGNIN=0): every page goes back to
 * "Open the app", and the Worker's /api/session/* stays live but unlinked. STOA_SIGNIN=1 or =0 overrides it
 * for one build.
 */
export const SIGNIN = true;
export const signinOn = (env = process.env) => (env.STOA_SIGNIN === '1' ? true : env.STOA_SIGNIN === '0' ? false : SIGNIN);

const SITE = 'https://stoareads.com';
// One site (ONE_SITE on since Nov 13; R3-39, Vera B VB-21): the app's pages live on this site, so its links are this
// site's own paths, with no hop through stoareads.app's forward. The page modules read the empty meta the same way.
const APP = '';
// The rollback's "Open the app" (sign-in switched off) is the app itself, at its own address.
const APP_ORIGIN = 'https://stoareads.app';
const CHEV = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const icon = (d) => `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">${d}</svg>`;
export const SEARCH_ICON = icon('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>');
const MENU_ICON = icon('<path d="M4 7h16M4 12h16M4 17h16"/>');
const CLOSE_ICON = icon('<path d="M6 6l12 12M18 6L6 18"/>');
const C_SAVE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 4h10v16l-5-3.5L7 20z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';

/**
 * One book tile (SPEC-SHELL §7, WS-54), the same five slots as home's: cover, title (2 lines), first author (1 line),
 * proof (counted evidence, 2 lines) and Save over "I've read it" pinned to the bottom. `m`: { href, title, by,
 * coverSrc, saveHref, proof, priority }.
 */
/**
 * "More like this" (Juno, Nov 29): a plain link at the end of a card's action row to the book page's #more-like
 * block, drawn only for a book whose block renders (3 or more rows), which books.mjs checks at build time.
 */
export const MORE_LIKE_TITLE = 'More like this'; // the card link and the block it lands on say the same (Juno on #736)
let HAS_MORE_LIKE = null;
export const setMoreLike = (has) => { HAS_MORE_LIKE = has; };
export function moreLikeLink(m) {
  const href = String(m.href || m.path || '').split('#')[0];
  if (!m.id || !href || !HAS_MORE_LIKE?.(m.id)) return '';
  return `<a class="ml-a" href="${esc(href)}#more-like">More like this</a>`;
}

/** The one status control (F3, UX audit Nov 28): Want to read, which status.js turns into the book's state. */
export function bookActs(m) {
  const name = String(m.title).split(':')[0].trim();
  const acts = m.saveHref
    ? `<a class="sv-s" href="${esc(m.saveHref)}" aria-label="Want to read ${esc(name)}">${C_SAVE}<span>Want to read</span></a>`
    : '';
  return `<div class="sv-ri">${acts}${moreLikeLink(m)}</div>`;
}

const proofHtml = (text) => { const p = tileProofInfo(text); return `<p class="tr"><span${tileProofClass(p)}>${esc(p.text)}</span></p>`; };

/**
 * A card's measured text, the pieces bookCard draws: title (t, its line class tc), byline HTML (by), and the proof
 * line (p, its class pc) or the reason (rs). A genre page ships these per row instead of a hidden tile grid, and
 * gallery.js draws the same card from the row when the reader picks Grid (Juno, page-size fix).
 */
export function cardParts(m) {
  const t = tileTitle(m.title);
  const p = m.proof ? tileProofInfo(m.proof) : null;
  return { t: t.text, tc: tileTitleClass(t).replace(/^ class="|"$/g, ''), by: tileByline(m.by).html, p: p ? p.text : '', pc: p ? tileProofClass(p).replace(/^ class="|"$/g, '') : '', rs: !p && m.reason ? tileProofInfo(m.reason).text : '' };
}

/** The book page's grade, under the byline with its one link to how Stoa grades (SPEC-STOA-GRADE). */
const bookGrade = (b) => {
  const g = stoaGrade(b.grade ?? gradeOf(b.id));
  return g ? `<p class="stg-l bk-g">${g}<a class="stg-how" href="/how-stoa-grades">How Stoa grades</a></p>` : '';
};

/** A why line that only names someone the proof line already names says nothing new, so it goes (Juno on #738). */
export const whyRepeatsProof = (why, proof) => {
  const n = /^Also recommended by (.+)$/.exec(why || '')?.[1];
  return Boolean(n && proof && String(proof).includes(n));
};

export function bookCard(m, { width = 168 } = {}) {
  const name = String(m.title).split(':')[0].trim();
  const why = whyRepeatsProof(m.why, m.proof) ? '' : m.why;
  // A card's actions say what they do: icon and words, stacked (R3-78). No tooltips.
  const acts = m.saveHref
    ? `<a class="sv-s" href="${esc(m.saveHref)}" aria-label="Want to read ${esc(name)}">${C_SAVE}<span>Want to read</span></a>`
    : '';
  return `<li class="card"${m.id ? ` data-book-id="${esc(m.id)}" data-proof="${esc(m.proof || '')}"` : ''}><a class="cv-a" href="${esc(m.href)}" tabindex="-1" aria-hidden="true">${coverHtml({ src: m.coverSrc, title: m.title, by: m.by, subject: m.subject, width, priority: Boolean(m.priority) })}</a><h3 title="${esc(m.title)}"${tileTitleClass(tileTitle(m.title))}><a class="t-a" href="${esc(m.href)}">${esc(tileTitle(m.title).text)}</a></h3><p class="by" title="${esc(m.by || '')}">${tileByline(m.by).html}</p><div class="pf">${gradeHtml(m)}${m.proof ? proofHtml(m.proof) : ''}${why ? `<p class="rs">${esc(why)}</p>` : !m.proof && m.reason ? `<p class="rs">${esc(tileProofInfo(m.reason).text)}</p>` : ''}</div><div class="sv-ri">${acts}${moreLikeLink(m)}</div></li>`;
}

export const SAVE_ICON =
  '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg>';

/** The header's four groups (DESIGN-C §2 Header), linking only to pages that exist now. */
export function menuGroups(topics) {
  return [
    { id: 'subjects', label: 'Subjects', two: true, items: topics.map((t) => ({ href: t.href || `/books/${t.id}`, label: t.label, gloss: t.gloss })) },
    {
      id: 'collections',
      label: 'Collections',
      items: [
        { href: '/collection/picks', label: 'Picks' },
        { href: '/collection/long-reads', label: 'Long reads' },
        { href: '/collection/start-here', label: 'Start here' },
        { href: '/collection/the-stoics', label: 'The Stoics' },
        { href: '/collection/modern-stoic-path', label: 'A modern Stoic path' },
        { href: '/collection/prizes', label: 'Prizes' },
        { href: '/browse?sort=new', label: 'New nonfiction' },
      ],
    },
    {
      id: 'about',
      label: 'About',
      items: [
        { href: '/about', label: 'About Stoa' },
        { href: '/about/ranking', label: 'How we rank' },
        { href: '/open-source', label: 'Run your own Stoa' },
      ],
    },
  ];
}

/** <head> for a Gallery page. Same social and canonical tags as the old pages (scripts/books.mjs head()). */
export function galleryHead({ title: name, description, path, image, data = null, extra = '', semibold = true }) {
  const url = SITE + path;
  const title = brandTitle(name);
  return `<!doctype html>
<html lang="en" class="no-js">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="theme-color" content="#0f1b3d" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#161b2c" media="(prefers-color-scheme: dark)" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="StoaReads" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:image" content="${SITE}${image.src}" />
    <meta property="og:image:alt" content="${esc(image.alt)}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="${url}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${SITE}${image.src}" />
    <meta name="stoa-app" content="${APP}" />
    <link rel="canonical" href="${url}" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/img/apple-touch-icon.png" />
    <link rel="preconnect" href="https://covers.openlibrary.org" />
    <link rel="preconnect" href="https://archive.org" />
    <link rel="dns-prefetch" href="https://books.google.com" />
    <link rel="preload" href="/fonts/newsreader-latin-500-normal.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="/fonts/public-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin />
${semibold ? '    <link rel="preload" href="/fonts/public-sans-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin />\n' : ''}${signinOn() ? '    <script src="/session-state.js"></script>\n' : ''}    <link rel="stylesheet" href="/css/tokens.css" />
    <link rel="stylesheet" href="/css/gallery.css" />
    <script type="module" src="/gallery.js"></script>
    <script type="module" src="/site.js"></script>${extra}${
      data ? `\n    <script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>` : ''
    }
  </head>
`;
}

/** The navy header: wordmark, four menus, search and Sign in (My Shelf and Account once signed in here, WS-25); on a phone, search and a menu sheet. */
export function galleryHeader(topics, current = 'subjects', { signin = signinOn() } = {}) {
  const groups = menuGroups(topics);
  const panel = (g) =>
    `<ul class="hd-panel${g.two ? ' two' : ''}" id="m-${g.id}" hidden>${g.items
      .map((i) => `<li><a href="${esc(i.href)}">${esc(i.label)}${i.gloss ? `<small>${esc(i.gloss)}</small>` : ''}</a></li>`)
      .join('')}</ul>`;
  return `  <body>
    <a class="skip" href="#main">Skip to the page</a>
    <header class="hd">
      <div class="hd-in">
        <a class="brand" href="/">StoaReads</a>
        <ul class="hd-nav">
          ${groups
            .map(
              (g) =>
                `<li><button class="hd-menu" type="button" aria-expanded="false" aria-controls="m-${g.id}"${g.id === current ? ' aria-current="true"' : ''}>${g.label} ${CHEV}</button>${panel(g)}</li>`,
            )
            .join('\n          ')}
        </ul>
        <form class="hd-search" role="search" action="/browse" method="get">
          <label class="hd-field">${SEARCH_ICON}<span class="vh">Search books</span><input name="q" type="search" placeholder="Search books, authors, subjects" autocomplete="off" enterkeyhint="search" /></label>
          <button class="hd-icon" type="button" data-search-open aria-label="Search">${SEARCH_ICON}</button>
        </form>
${
          signin
            ? `        <a class="hd-app hd-keep" href="/api/session/start?to=%2F" data-session-signin data-signed-out-only>Sign in</a>
        <a class="hd-app hd-keep" href="${APP}/me/shelf" data-signed-in-only>My Shelf</a>
        <a class="hd-app" href="${APP}/settings" data-signed-in-only>Account</a>
        <button class="hd-app" type="button" data-signout data-signed-in-only>Sign out</button>`
            : `        <a class="hd-app" href="${APP_ORIGIN}" data-app-link>Open the app</a>`
        }
        <button class="hd-icon" type="button" data-sheet="sheet-menu" aria-label="Menu">${MENU_ICON}</button>
      </div>
    </header>
    <dialog class="hd-sheet" id="sheet-menu" aria-label="Menu">
      <div class="sheet-h"><a class="brand" href="/">StoaReads</a><button class="hd-icon" type="button" data-close aria-label="Close menu">${CLOSE_ICON}</button></div>
      <div class="sheet-b">
        ${groups
          .map((g, i) => `<details${i === 0 ? ' open' : ''}><summary>${g.label}</summary><ul>${g.items.map((it) => `<li><a href="${esc(it.href)}">${esc(it.label)}</a></li>`).join('')}</ul></details>`)
          .join('\n        ')}
${
          signin
            ? `        <p data-signed-out-only><a class="btn" href="/api/session/start?to=%2F" data-session-signin>Sign in</a></p>
${inviteOnlyOn() ? '' : `        <ul class="sheet-acct" data-signed-out-only><li><a href="/start">Create free account</a></li></ul>
`}        <p data-signed-in-only><a class="btn" href="${APP}/me/shelf">My Shelf</a></p>
        <ul class="sheet-acct" data-signed-in-only><li><a href="${APP}/settings">Account</a></li><li><button class="link-button" type="button" data-signout>Sign out</button></li></ul>`
            : `        <p><a class="btn" href="${APP_ORIGIN}" data-app-link>Open the app</a></p>`
        }
      </div>
    </dialog>
`;
}

/** The footer: wordmark and one line, the subjects (folded on a phone), then More. */
export function galleryFooter(topics) {
  return `    <footer class="ft">
      <div class="ft-in">
        <div class="ft-b"><a class="brand" href="/">StoaReads</a><p>Where great minds meet.</p><p><a href="mailto:hello@stoareads.app">hello@stoareads.app</a></p></div>
        <nav class="ft-sub" aria-label="Subjects"><h2>Subjects</h2><button class="ft-more" type="button">All subjects ${CHEV}</button><ul>${topics.map((t) => `<li><a href="${esc(t.href || `/books/${t.id}`)}">${esc(t.label)}</a></li>`).join('')}</ul></nav>
        <nav aria-label="More"><h2>More</h2><ul><li><a href="/#collections">Collections</a></li><li><a href="/about/ranking">How we rank</a></li><li><a href="/about">About</a></li><li><a href="/privacy">Privacy</a></li><li><a href="/terms">Terms</a></li></ul></nav>
      </div>
    </footer>
  </body>
</html>
`;
}

/**
 * A cover: the image over its typographic block (title, hairline, surname) in the subject's dark tone, in a
 * 2:3 box that holds the space, so a missing, slow or failed image never looks blank (DIRECTION §4).
 */
// `eager`: load now, because it shows on the first screen. `priority`: also ask for it first, for the one
// cover that is the page's largest first paint (Vera's flip baseline: a lazy first cover made the LCP wait).
export function coverHtml({ src, title, by = '', subject = null, width = 184, eager = false, priority = false }) {
  // A Google jacket checked only at zoom 1 is 128px wide: fine up to a tile, soft any wider, so a larger
  // slot (the Book hero) shows it at 150px (Juno, #184).
  const small = Boolean(src) && width > 184 && /^https:\/\/books\.google\.com\/books\/content\?.*&zoom=1$/.test(src);
  if (small) width = 150;
  // Never blank (sprint 3, §4): the subject-toned title block under the image, or standing in for it.
  return coverBox({ src, title, by, tone: toneOf({ title, subject }), width, eager, priority, cls: `cov cv-box${small ? ' cov-sm' : ''}` });
}

/** Preload a page's fetchpriority="high" covers (at most two) from <head>, ahead of the fonts, so the LCP
 *  image starts before the parser reaches it. Pages without one are returned unchanged. */
export function preloadPriority(html) {
  // The Subject spot cover is the LCP only on a wide screen; on a phone it sits under the text (Juno, #206).
  const imgs = [...html.matchAll(/(<div class="spot">)?(?:<span class="cov[^"]*">(?:<span class="cv-none"[^>]*>.*?<\/span>)?)?<img [^>]*src="([^"]+)"[^>]*fetchpriority="high"/g)].slice(0, 2);
  if (!imgs.length || html.includes('rel="preload" as="image"')) return html;
  // A subject page that opens in List on a phone (data-view="auto") shows its tiles only on a wide screen too.
  const wide = html.includes('data-view="auto"');
  // The LCP image's host gets a preconnect, not just a DNS lookup (Juno, WS-63 N1b-5).
  for (const m of imgs) {
    const origin = new URL(m[2].replace(/&amp;/g, '&'), 'https://stoareads.com').origin;
    if (origin === 'https://stoareads.com' || html.includes(`rel="preconnect" href="${origin}"`)) continue;
    const pre = `    <link rel="preconnect" href="${origin}" />\n`;
    const dns = `    <link rel="dns-prefetch" href="${origin}" />\n`;
    html = html.includes(dns) ? html.replace(dns, pre) : html.replace('    <link rel="preload" href="/fonts/', `${pre}    <link rel="preload" href="/fonts/`);
  }
  const tags = imgs.map((m) => `    <link rel="preload" as="image" href="${m[2]}" fetchpriority="high"${m[1] || wide ? ' media="(min-width: 900px)"' : ''} />\n`);
  return html.replace('    <link rel="preload" href="/fonts/', `${tags.join('')}    <link rel="preload" href="/fonts/`);
}

/** The ranking slot (DESIGN-C §2): "Ranking: Not yet ranked. …" or "Ranked on: …", an order only, never a score. */
export function rankSlot(text, ranked) {
  if (!text) return '';
  return ranked
    ? `<p class="rank"><span class="rank-k">Ranked on:</span>${esc(text.replace(/^./, (c) => c.toLowerCase()).replace(/\.?$/, '.'))} <a class="lnk" href="/about/ranking#ranked-on">How we rank</a></p>`
    : `<p class="rank"><span class="rank-k">Ranking:</span>${esc(text)} <a class="lnk" href="/about/ranking#not-yet-ranked">What this means</a></p>`;
}

/**
 * The Book template. `b` is a view of a pick or a catalog work:
 * { path, title, subtitle, by, line (author, year, pages), coverSrc, crumbs [{href,label}], proof (html),
 *   reason, reasonVerbatim, rank (html), save (html), buy (html), buyNote (html), facts [[label, html]],
 *   questions [], club (href), body (html: description, recognition, evidence, sources), more [{href,title,by,coverSrc}],
 *   moreTitle, moreHref, moreLabel }
 */
/** A proof line's words alone, for Vera's same-book-everywhere check (WS-53): no source note, no arrow. */
export const proofText = (html) =>
  String(html || '')
    .replace(/<span class="vh">[^<]*<\/span>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|↗/g, ' ')
    // Every entity the escaper writes comes back out, so the hook isn't escaped twice ("Women&amp;#39;s"; #713).
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

export function bookMain(b) {
  const reason = b.reason ? `<p class="why"${b.reasonVerbatim ? ' data-verbatim' : ''}>${esc(b.reason)}</p>` : '';
  // The subtitle belongs to the title (Juno #343): under the H1, before the byline, never as a heading of its own.
  const sub = b.subtitle ? `\n              <p class="bk-sub">${esc(b.subtitle)}</p>` : '';
  const facts = (b.facts || []).filter(([, v]) => v);
  // "If this one appeals" (A8): its tiles, shown only with 3 or more; the next rail drops any book it already shows.
  const similar = b.similar || [];
  const shown = new Set(similar.map((m) => m.id));
  const more = (b.more || []).filter((m) => m.coverSrc && !shown.has(m.id));
  // No breadcrumb (SPEC-SHELL §1): the subject is a link in the byline. One proof line, under the why (§3).
  const subj = (b.crumbs || []).at(-1);
  // The cover credit sits at the foot, after the last row, as on Home (Juno's design pass, Nov 14), not mid-page.
  const credits = [];
  const body = (b.body || '').replace(/<p class="cover-credit">[\s\S]*?<\/p>/g, (m) => (credits.push(m), ''));
  // The line on show can differ from data-proof (the WS-53 check reads the latter): the ranking's `why` (F.1).
  const shownProof = b.proofLine === undefined ? b.proof : b.proofLine;
  return `    <main id="main">
      <article data-path="${esc(b.path)}"${b.id ? ` data-book-id="${esc(b.id)}"` : ''} data-proof="${esc(proofText(b.proof))}">
        <section class="band">
          <div class="w bk">
            <div class="bk-c">${coverHtml({ src: b.coverSrc, title: b.title, by: b.by, width: 240, priority: true })}</div>
            <div class="bk-h">
              <h1 id="title"${titleFit(b.title) ? ` class="${titleFit(b.title)}"` : ''}>${esc(b.title)}</h1>${sub}
              <p class="by">${b.line}</p>${b.translator ? `<p class="by tl">Translated by ${esc(b.translator)}</p>` : ''}${bookGrade(b)}${subj ? `<p class="subj-l"><a href="${esc(subj.href)}">${esc(subj.label)}</a></p>` : ''}${b.botm ? `<p class="subj-l bm-b"><a href="/book-of-the-month">${esc(b.botm)}</a></p>` : ''}
            </div>
            <div class="bk-r${reason ? '' : ' bare'}">
              ${reason}${shownProof ? `\n              <p class="proof">${shownProof}</p>` : ''}
              <div class="acts bk-acts"><div class="pair">${b.save}</div>${b.buy}</div>${b.buySuccessor ? `\n              <p class="bk-succ">${b.buySuccessor}</p>` : ''}${b.buyPrint ? `\n              <p class="bk-succ bk-print">${b.buyPrint}</p>` : ''}${b.buyNote ? `\n              <p class="note">${b.buyNote}</p>` : ''}
            </div>
          </div>
        </section>
        <div class="w sec bk-body">
          <div>${b.desc || ''}${
            facts.length
              ? `
            <dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`
              : ''
          }${body}
          </div>
        </div>${
          similar.length
            ? `
        <section class="w sec sim"${similar[0].moreLike ? ' id="more-like" data-more-like' : ''} aria-labelledby="sim-title"${similar.length > 5 ? ' data-rail' : ''}>
          <div class="sec-h"><h2 id="sim-title">${similar[0].moreLike ? MORE_LIKE_TITLE : SIMILAR_TITLE}</h2></div>
          <ul class="rail${similar.length <= 5 ? ' few' : ''}" role="list">${similar.map((m) => bookCard(m)).join('')}</ul>${
            // Compare's entry: a quiet link under More like this, never in a card's actions (Juno, Nov 29).
            similar[0].moreLike && b.id ? `\n          <p class="sim-cmp"><a href="${esc(compareHref(b.id))}">Compare with another book</a></p>` : ''
          }
        </section>`
            : ''
        }${
          more.length
            ? `
        <section class="w sec" aria-labelledby="more-title"${more.length > 5 ? ' data-rail' : ''}>
          <div class="sec-h"><h2 id="more-title">${esc(b.moreTitle)}</h2>${b.moreHref ? `<a class="lnk" href="${esc(b.moreHref)}">${esc(b.moreLabel || 'See all')}</a>` : ''}</div>
          <ul class="rail${more.length <= 5 ? ' few' : ''}" role="list">${more
            .map((m) => bookCard(m))
            .join('')}</ul>
        </section>`
            : ''
        }${credits.length ? `\n        <div class="w">${credits[0]}</div>` : ''}
      </article>
    </main>
`;
}
