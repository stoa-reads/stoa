// The light sign-in page (SPEC-LIGHT-SIGN-IN, sprint 5 item 5): sign in and create an account on stoareads.com in
// one small page, without the app's shell. It stands at /sign-in until it is verified live; /login and /start move
// to it after that (WS-57: the shell keeps /login until then).
//
// Forge's budget (§5): before the form shows, at most 150 KB compressed and 8 requests, imports at most 2 deep, no
// /api call, at most 40 KB of script and 2 fonts. So: this HTML, one stylesheet and one module (each at a
// content-hash address under /si/, cached for good), and two Latin-subset fonts, preloaded. The HTML is the same
// for every reader: nothing personal, no ?to= written into it (the module reads that through safePath).
//
// No form here can ever send what was typed anywhere but the module's own fetch (Vera, Forge: a tap before the module
// ran made a native GET, /login?email=…&password=…). Every form posts to /si/held, which the Worker answers with a 303
// back to the page without reading the body, and every submit button ships disabled until client.mjs has wired its form
// (a disabled default button also stops Enter from submitting).
import { brandTitle } from './page-title.mjs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { siteHeader } from '../shared/discover/site-header.mjs';
import { siteFooter } from '../shared/discover/site-footer.mjs';
import { gradesOn } from './grade.mjs';
import { JOIN_TEMPLATE, JOIN_GONE } from '../worker/join.js';
import { INVITE_TEMPLATE, INVITE_GONE } from '../worker/invite.js';
import { INVITE_NEW_HERE } from '../shared/discover/discover-parts.mjs';

const read = (name) => readFileSync(new URL(`./sign-in/${name}`, import.meta.url), 'utf8');
const shared = (name) => readFileSync(new URL(`../shared/discover/${name}`, import.meta.url), 'utf8');
const hash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);

/** The two fonts, stoareads.com's own: Newsreader 500 and Public Sans 400 (site/fonts, OFL), the ones .com preloads. */
export const SIGN_IN_FONTS = ['/fonts/newsreader-latin-500-normal.woff2', '/fonts/public-sans-latin-400-normal.woff2'];

const GOOGLE =
  '<svg viewBox="0 0 48 48" width="18" height="18"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

// An invite's Google link joins even with no script (Vera on #503): the Worker fills {{CODE}}.
// A member's Stoa invite (`stoa`) signs up through Google with the invite: intent=signup&invite=<code> (app oauth.js).
const google = (mode, invite = '', stoa = false) =>
  `<div class="providers"><a class="button provider" data-google="${mode}" href="/api/auth/google/start?intent=${invite ? `${stoa ? 'signup' : 'join'}&amp;invite=${invite}` : mode === 'create' ? 'signup' : 'signin'}"><span class="provider-icon" aria-hidden="true">${GOOGLE}</span>Continue with Google</a></div>`;

/** The stylesheet and module the sign-in and invite pages share, with their content-hash addresses. */
function assets() {
  // The page's rules, then .com's header (site-header.css, menu.css): one stylesheet, so the header costs no request.
  const css = `${read('page.css')}\n/* shared/discover/site-header.css */\n${shared('site-header.css')}\n/* shared/discover/menu.css */\n${shared('menu.css')}\n/* shared/discover/site-footer.css */\n${shared('site-footer.css')}`;
  const js = read('client.mjs');
  return { css, js, cssPath: `/si/${hash(css)}.css`, jsPath: `/si/${hash(js)}.js` };
}

/** The page and its two files, as { path: content } for the build to write. */
export function signInFiles() {
  const { css, js, cssPath, jsPath } = assets();
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="robots" content="noindex" />
    <title>Sign in to StoaReads</title>
    <meta name="description" content="Sign in to StoaReads, or create a free account." />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    ${SIGN_IN_FONTS.map((f) => `<link rel="preload" href="${f}" as="font" type="font/woff2" crossorigin />`).join('\n    ')}
    <link rel="stylesheet" href="${cssPath}" />
    <script type="module" src="${jsPath}"></script>
  </head>
  <body>
${siteHeader({ current: '', app: '', page: 'login' })}
    <main id="main">
      <section class="auth" aria-labelledby="signin-title" data-mode="signin">
        <div class="auth-panel">
          <header class="auth-head">
            <h1 id="signin-title">Sign in to StoaReads</h1>
          </header>
          ${google('signin')}
          <p class="or"><span>or use your email</span></p>
          <form class="signin-password" method="post" action="/si/held" novalidate>
            <div class="field"><label for="si-email">Email</label><input id="si-email" name="email" type="email" autocomplete="username" inputmode="email" autocapitalize="none" spellcheck="false" required /></div>
            <div class="field"><label for="si-password">Password</label><input id="si-password" name="password" type="password" autocomplete="current-password" maxlength="200" /><button type="button" class="link-button forgot-link">Forgot password?</button></div>
            <p class="form-status" role="status" aria-live="polite"></p>
            <button type="submit" disabled>Sign in</button>
            <button type="button" class="link-button signin-link">Email me a sign-in link instead</button>
          </form>
        </div>
        <p class="auth-switch">New here? <a class="button secondary" href="/sign-in?new=1" data-swap>Create free account</a></p>
        <p class="auth-switch inline" data-invite-only hidden>${INVITE_NEW_HERE}</p>
        <p class="auth-note">Joining a club? Open the invite link your organizer sent you.</p>
        <p class="auth-explore"><a href="/explore">Explore clubs</a></p>
        <div class="auth-code">
          <details class="signin-code">
            <summary>Sign in with a code</summary>
            <form method="post" action="/si/held" novalidate>
              <p class="hint">On a device where you’re signed in, open Settings and choose <strong>Sign in on another device</strong>. No other device? Ask your organizer for a sign-in link.</p>
              <div class="field"><label for="si-other">Sign-in code</label><input id="si-other" name="code" required autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="ABCD-EFGH" maxlength="11" /></div>
              <button type="submit" class="secondary" disabled>Sign in with code</button>
              <p class="form-status" role="status" aria-live="polite"></p>
            </form>
          </details>
        </div>
      </section>
      <section class="auth" aria-labelledby="create-title" data-mode="create" hidden>
        <div class="auth-panel">
          <header class="auth-head">
            <h1 id="create-title" data-create-title>Keep a reading list</h1>
            <p class="auth-lede">A free account saves the books you want to read, here and in the Stoa app.</p>
          </header>
          <div class="kept" data-kept hidden><ul></ul><p></p></div>
          <div class="invite-only" data-invite-only hidden>
            <p>For now, a member’s invite is the way in. Every member can invite ten people: paste the link they sent you, or its code, to make your account.</p>
            <form class="invite-go" action="/start" method="get" novalidate hidden>
              <div class="field"><label for="iv-code">Invite link or code</label><input id="iv-code" name="invite" required autocomplete="off" autocapitalize="none" spellcheck="false" inputmode="url" enterkeyhint="go" maxlength="300" /></div>
              <p class="form-status" role="status" aria-live="polite"></p>
              <button type="submit">Continue</button>
            </form>
            <p class="invite-have">Already a member? <a href="/sign-in" data-swap>Sign in</a></p>
            <p class="auth-explore"><a href="/discover">Look around Stoa</a></p>
          </div>
          ${google('create')}
          <p class="or"><span>or use your email</span></p>
          <form class="signin-password" method="post" action="/si/held?new=1" novalidate>
            <div class="field"><label for="ca-name">Your name</label><input id="ca-name" name="name" required maxlength="60" autocomplete="name" autocapitalize="words" enterkeyhint="next" /></div>
            <div class="field"><label for="ca-email">Your email</label><input id="ca-email" name="email" type="email" required autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false" enterkeyhint="next" /><small>For sign-in links and reminders. Never shared, never sold.</small></div>
            <div class="field"><label for="ca-password">Password</label><input id="ca-password" name="password" type="password" minlength="8" maxlength="200" autocomplete="new-password" enterkeyhint="go" /><small>Optional. At least 8 characters. Skip it and sign in with emailed links instead.</small></div>
            <label class="trap" aria-hidden="true">Leave this empty <input name="website" tabindex="-1" autocomplete="off" /></label>
            <button type="submit" disabled>Create free account</button>
            <p class="form-status" role="status" aria-live="polite"></p>
            <p class="terms">By continuing you agree to the <a href="/terms">terms</a> and <a href="/privacy">privacy policy</a>.</p>
          </form>
        </div>
        <p class="auth-switch inline">Already have an account? <a href="/sign-in" data-swap>Sign in</a></p>
      </section>
      <section class="auth" aria-labelledby="code-title" data-step="code" hidden>
        <div class="auth-panel code-step">
          <h2 id="code-title" tabindex="-1">Check your email</h2>
          <p><strong data-email></strong></p>
          <form method="post" action="/si/held" novalidate>
            <div class="field"><label for="cs-code">Enter the code from the email</label><input id="cs-code" name="code" required autocomplete="one-time-code" inputmode="text" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" maxlength="11" /></div>
            <button type="submit" disabled>Continue</button>
            <p class="form-status" role="status" aria-live="polite"></p>
          </form>
          <p class="hint">Or open the link on this phone, in this browser.</p>
          <p class="again"><button type="button" class="link-button" data-resend>Send a new code</button><button type="button" class="link-button" data-again>Use a different email</button></p>
        </div>
      </section>
    </main>
${siteFooter({ grades: gradesOn() })}  </body>
</html>
`;
  return { 'site/sign-in/index.html': html, [`site${cssPath}`]: css, [`site${jsPath}`]: js };
}

/**
 * The light club invite page (SPEC-LIGHT-JOIN), for /join/<code> signed out in the one-site mode: two templates the
 * Worker fills (worker/join.js, worker/site.js lightJoin) and serves at the invite's own address. `{{TITLE}}`, `{{CLUB}}` (the club
 * block, escaped there) and `{{CODE}}` are the only holes. They live under /_join, which is never served on its own
 * address. The form opens on sign-up, as the invitee is usually new; every path joins and lands in the club.
 */
const NO_REFERRER = '<meta name="referrer" content="no-referrer" />';
const page = ({ title, cssPath, jsPath, body, code = '', invite = '', head = 'login' }) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="robots" content="noindex" />
    ${NO_REFERRER}
    <title>${title === '{{TITLE}}' ? title : brandTitle(title)}</title>
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    ${SIGN_IN_FONTS.map((f) => `<link rel="preload" href="${f}" as="font" type="font/woff2" crossorigin />`).join('\n    ')}
    <link rel="stylesheet" href="${cssPath}" />
    <script type="module" src="${jsPath}"></script>
  </head>
  <body${code ? ` data-join="${code}"` : ''}${invite ? ` data-invite="${invite}"` : ''}>
${siteHeader({ current: '', app: '', page: head })}
    <main id="main">
${body}
    </main>
${siteFooter({ grades: gradesOn() })}  </body>
</html>
`;

export function joinFiles() {
  const { cssPath, jsPath } = assets();
  const ok = `      <section class="auth join-card" aria-labelledby="join-title">
        <div class="auth-panel">
          {{CLUB}}
          <div data-mode="create">
            ${google('create', '{{CODE}}')}
            <p class="or"><span>or use your email</span></p>
            <form class="signin-password" method="post" action="/si/held?new=1" novalidate>
              <div class="field"><label for="ca-name">Your name</label><input id="ca-name" name="name" required maxlength="60" autocomplete="name" autocapitalize="words" enterkeyhint="next" /></div>
              <div class="field"><label for="ca-email">Your email</label><input id="ca-email" name="email" type="email" required autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false" enterkeyhint="next" /><small>For sign-in links and reminders. Never shared, never sold.</small></div>
              <div class="field"><label for="ca-password">Password</label><input id="ca-password" name="password" type="password" minlength="8" maxlength="200" autocomplete="new-password" enterkeyhint="go" /><small>Optional. At least 8 characters. Skip it and sign in with emailed links instead.</small></div>
              <label class="trap" aria-hidden="true">Leave this empty <input name="website" tabindex="-1" autocomplete="off" /></label>
              <button type="submit" disabled>Join the club</button>
              <p class="form-status" role="status" aria-live="polite"></p>
              <p class="terms">By continuing you agree to the <a href="/terms">terms</a> and <a href="/privacy">privacy policy</a>.</p>
            </form>
          </div>
          <div data-mode="signin" hidden>
            ${google('signin', '{{CODE}}')}
            <p class="or"><span>or use your email</span></p>
            <form class="signin-password" method="post" action="/si/held" novalidate>
              <div class="field"><label for="si-email">Email</label><input id="si-email" name="email" type="email" autocomplete="username" inputmode="email" autocapitalize="none" spellcheck="false" required /></div>
              <div class="field"><label for="si-password">Password</label><input id="si-password" name="password" type="password" autocomplete="current-password" maxlength="200" /><button type="button" class="link-button forgot-link">Forgot password?</button></div>
              <p class="form-status" role="status" aria-live="polite"></p>
              <button type="submit" disabled>Sign in and join</button>
              <button type="button" class="link-button signin-link">Email me a sign-in link instead</button>
            </form>
          </div>
        </div>
        <p class="auth-switch inline" data-switch="create">Already have an account? <a href="?in=1" data-swap>Sign in</a></p>
        <p class="auth-switch inline" data-switch="signin" hidden>New to Stoa? <a href="?" data-swap>Join the club</a></p>
      </section>
      <section class="auth" aria-labelledby="code-title" data-step="code" hidden>
        <div class="auth-panel code-step">
          <h2 id="code-title" tabindex="-1">Check your email</h2>
          <p><strong data-email></strong></p>
          <form method="post" action="/si/held" novalidate>
            <div class="field"><label for="cs-code">Enter the code from the email</label><input id="cs-code" name="code" required autocomplete="one-time-code" inputmode="text" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" maxlength="11" /></div>
            <button type="submit" disabled>Continue</button>
            <p class="form-status" role="status" aria-live="polite"></p>
          </form>
          <p class="hint">Or open the link on this phone, in this browser.</p>
          <p class="again"><button type="button" class="link-button" data-resend>Send a new code</button><button type="button" class="link-button" data-again>Use a different email</button></p>
        </div>
      </section>`;
  const gone = `      <section class="auth join-gone" aria-labelledby="join-title">
        <div class="auth-panel">
          <h1 id="join-title">This invite link doesn’t work</h1>
          <p>Ask the person who sent it for a new link.</p>
          <p class="auth-explore"><a href="/explore">Explore clubs</a></p>
        </div>
      </section>`;
  return {
    [`site${JOIN_TEMPLATE}/index.html`]: page({ title: '{{TITLE}}', cssPath, jsPath, body: ok, code: '{{CODE}}', head: 'join' }),
    // No form; the module only wires the header there.
    [`site${JOIN_GONE}/index.html`]: page({ title: 'Invite link', cssPath, jsPath, body: gone }),
  };
}

/**
 * A member's Stoa invite (invite-only Stoa), for /invite/<code> signed out in the one-site mode: two templates the Worker
 * fills (worker/invite.js, worker/site.js lightInvite). `{{TITLE}}`, `{{INVITE}}` (who sent it, escaped there) and
 * `{{CODE}}` are the only holes, under /_invite, never served on their own address. The form opens on sign-up; an
 * existing member signs in as usual and the invite stays unused.
 */
export function inviteFiles() {
  const { cssPath, jsPath } = assets();
  const ok = `      <section class="auth join-card" aria-labelledby="join-title">
        <div class="auth-panel">
          {{INVITE}}
          <div data-mode="create">
            ${google('create', '{{CODE}}', true)}
            <p class="or"><span>or use your email</span></p>
            <form class="signin-password" method="post" action="/si/held?new=1" novalidate>
              <div class="field"><label for="ca-name">Your name</label><input id="ca-name" name="name" required maxlength="60" autocomplete="name" autocapitalize="words" enterkeyhint="next" /></div>
              <div class="field"><label for="ca-email">Your email</label><input id="ca-email" name="email" type="email" required autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false" enterkeyhint="next" /><small>For sign-in links and reminders. Never shared, never sold.</small></div>
              <div class="field"><label for="ca-password">Password</label><input id="ca-password" name="password" type="password" minlength="8" maxlength="200" autocomplete="new-password" enterkeyhint="go" /><small>Optional. At least 8 characters. Skip it and sign in with emailed links instead.</small></div>
              <label class="trap" aria-hidden="true">Leave this empty <input name="website" tabindex="-1" autocomplete="off" /></label>
              <button type="submit" disabled>Join Stoa</button>
              <p class="form-status" role="status" aria-live="polite"></p>
              <p class="terms">By continuing you agree to the <a href="/terms">terms</a> and <a href="/privacy">privacy policy</a>.</p>
            </form>
          </div>
          <div data-mode="signin" hidden>
            ${google('signin')}
            <p class="or"><span>or use your email</span></p>
            <form class="signin-password" method="post" action="/si/held" novalidate>
              <div class="field"><label for="si-email">Email</label><input id="si-email" name="email" type="email" autocomplete="username" inputmode="email" autocapitalize="none" spellcheck="false" required /></div>
              <div class="field"><label for="si-password">Password</label><input id="si-password" name="password" type="password" autocomplete="current-password" maxlength="200" /><button type="button" class="link-button forgot-link">Forgot password?</button></div>
              <p class="form-status" role="status" aria-live="polite"></p>
              <button type="submit" disabled>Sign in</button>
              <button type="button" class="link-button signin-link">Email me a sign-in link instead</button>
            </form>
          </div>
        </div>
        <p class="auth-switch inline" data-switch="create">Already a member? <a href="?in=1" data-swap>Sign in</a></p>
        <p class="auth-switch inline" data-switch="signin" hidden>New to Stoa? <a href="?" data-swap>Use your invite</a></p>
      </section>
      <section class="auth" aria-labelledby="code-title" data-step="code" hidden>
        <div class="auth-panel code-step">
          <h2 id="code-title" tabindex="-1">Check your email</h2>
          <p><strong data-email></strong></p>
          <form method="post" action="/si/held" novalidate>
            <div class="field"><label for="cs-code">Enter the code from the email</label><input id="cs-code" name="code" required autocomplete="one-time-code" inputmode="text" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" maxlength="11" /></div>
            <button type="submit" disabled>Continue</button>
            <p class="form-status" role="status" aria-live="polite"></p>
          </form>
          <p class="hint">Or open the link on this phone, in this browser.</p>
          <p class="again"><button type="button" class="link-button" data-resend>Send a new code</button><button type="button" class="link-button" data-again>Use a different email</button></p>
        </div>
      </section>`;
  const gone = `      <section class="auth join-gone" aria-labelledby="join-title">
        <div class="auth-panel">
          <h1 id="join-title">This invite link doesn’t work</h1>
          <p>It has been used or cancelled. Ask the person who sent it for a new one. Already a member? <a href="/sign-in">Sign in</a>.</p>
          <p class="auth-explore"><a href="/discover">Look around Stoa</a></p>
        </div>
      </section>`;
  return {
    [`site${INVITE_TEMPLATE}/index.html`]: page({ title: '{{TITLE}}', cssPath, jsPath, body: ok, invite: '{{CODE}}', head: 'join' }),
    [`site${INVITE_GONE}/index.html`]: page({ title: 'Invite link', cssPath, jsPath, body: gone }),
  };
}
