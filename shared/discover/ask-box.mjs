// "Tell us what you're after" with its first prompts (SPEC-FIRST-PROMPTS, Juno; one component for stoareads.com and
// the app). Built into the page with the new-reader set already in it, so the form is drawn once at its final
// height: ask-box.js swaps the words in place when the picker returns, and if the bank or the picker fails these
// lines simply stay (Juno, Nov 12). Taps on a line serve its stored answer; they never reach a model.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const ASK_LABEL = 'Tell us what you’re after';
export const ASK_TRY = 'Or try one of these';
// Juno, Nov 12: one muted line under the field, about typing only (a tap sends nothing). Shown only where a typed
// ask really is sent (the app today; .com once its typed-ask route ships), so `fine` is the host's to set.
export const ASK_FINE = 'What you type goes to Claude, by Anthropic, to pick from our list. Your books and account don’t go with it. Leave out personal details.';
// Today's fixed placeholder, for a page built without a bank.
export const ASK_FALLBACK = 'How the mind fools us';

/**
 * The box: field and Ask, three example lines as buttons (data-id: the bank id; its stored answer is served on a
 * tap), the fine print where typing is sent, and the results region. The field has no name, so even a submit
 * without scripts puts nothing typed in an address (Forge, Nov 12). `lines` is the default set: placeholder first, then three.
 */
// R3-71 (Vera B's VB-34, Juno): where typed asks need an account, a signed-out reader sees "Sign in to ask" on the
// button from first paint, so nobody types and only then meets a wall. The page's head marks a signed-in browser before
// it draws (data-signed-in), and the site's [data-signed-in-only] / [data-signed-out-only] rules pick the words.
export const ASK_SIGN_IN = 'Sign in to ask';
const goLabel = (signIn) => (signIn ? `<span data-signed-in-only>Ask</span><span data-signed-out-only>${ASK_SIGN_IN}</span>` : 'Ask');

export function askBox(lines = [], { id = 'ask', action = '/discover', fine = false, heading = false, label = ASK_LABEL, signIn = false } = {}) {
  const [hint, ...rest] = lines;
  const three = rest.slice(0, 3);
  // heading: the section's own serif h2 says it (Juno on #511), so the field's label is for screen readers only.
  return `${heading ? `<h2 class="sh" id="${id}-h">${esc(label)}</h2>` : ''}<form class="ask" id="${id}" data-ask-box action="${esc(action)}#${id}" method="get" novalidate${heading ? ` aria-labelledby="${id}-h"` : ''}>
          <label class="ask-l${heading ? ' vh' : ''}" for="${id}-q">${esc(label)}</label>
          <div class="ask-row">
            <input id="${id}-q" type="text" maxlength="300" autocomplete="off" enterkeyhint="go" placeholder="${esc(hint?.text || ASK_FALLBACK)}"${hint ? ` data-id="${esc(hint.id)}"` : ''} />
            <button class="button ask-go" type="submit">${goLabel(signIn)}</button>
          </div>${fine ? `
          <p class="ask-fine">${ASK_FINE}</p>` : ''}${
            three.length
              ? `
          <p class="ask-try-h" id="${id}-try">${ASK_TRY}</p>
          <ul class="ask-try" aria-labelledby="${id}-try">${three.map((l) => `<li><button type="button" class="ask-line" data-id="${esc(l.id)}">${esc(l.text)}</button></li>`).join('')}</ul>`
              : ''
          }
          <div class="ask-results" aria-live="polite"></div>
        </form>`;
}
