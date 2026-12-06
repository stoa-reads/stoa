import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Switching clubs on a phone (Atlas, 03:29 UTC Nov 13): in two or more clubs, the Clubs tab carries a chevron that
// marks the switcher; the tab is one target (Vera's 44 px gate, Juno's ruling): into the club off a club page, Your clubs on one. One club, or a
// club's own address (not hosted): unchanged.
const mobile = readFileSync(new URL('../public/mobile.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('the Clubs tab becomes a switcher only for a hosted reader in two or more clubs', () => {
  const fn = mobile.slice(mobile.indexOf('function clubTab('), mobile.indexOf('export const current'));
  assert.match(fn, /if \(!hosted\) return a;/);
  assert.match(
    fn,
    /\(clubs\) => clubs\.length >= 2 && wire\(\),\s*\(\) => \{\s*wire\(\);\s*document\.addEventListener\(CLUBS_READ, \(e\) => e\.detail\.length < 2 && unwire\(\), \{ once: true \}\);/,
  );
  assert.match(fn, /function unwire\(\) \{\s*a\.querySelector\('\.tab-caret'\)\?\.remove\(\);/);
  assert.match(fn, /function wire\(\) \{\s*if \(!a\.isConnected\) return;/);
  assert.match(fn, /h\('span', \{ class: 'tab-caret', 'aria-hidden': 'true' \}, icon\('caret'\)\)/);
  // One target: off a club page the tab is a plain link into the club; on one the whole tab opens the sheet.
  assert.match(fn, /if \(!isClubPage\(here, hosted\)\) return;\s*a\.setAttribute\('aria-haspopup', 'dialog'\);/);
  assert.match(fn, /a\.setAttribute\('aria-label', 'Clubs, your clubs'\);/);
  assert.doesNotMatch(fn, /caret\.contains|onClub/);
  assert.match(fn, /e\.stopPropagation\(\);\s*openClubSheet\(me, \{ hosted: true, away: null \}\);/);
  assert.match(fn, /a\.addEventListener\('click', open\);/);
  assert.match(mobile, /clubTab\(\s*me,\s*here,\s*hosted,/);
});

test('the masthead shows the chevron in two or more clubs, and the "Clubs" relabel keeps the tab chevron', () => {
  assert.match(
    app,
    /if \(clubs\.length < 2 \|\| !button\.isConnected \|\| button\.querySelector\('\.club-mast-caret'\)\) return;/,
  );
  // C14 (Juno's audit, Nov 23): the caret is its own 44px box beside the name, so a wrapped name never leaves it alone
  // on a line ("Bourbon ⌄" at 320). It replaced #363's last-word nowrap tail.
  assert.match(app, /button\.append\(h\('span', \{ class: 'club-mast-caret', 'aria-hidden': 'true' \}, icon\('caret'\)\)\)/);
  assert.match(css, /\.club-mast-caret \{[^}]*width: var\(--tap\);\s*height: var\(--tap\);/);
  assert.match(app, /mastCaret\(\s*h\(\s*'button',/);
  assert.match(app, /el\.replaceChildren\('Clubs', \.\.\.el\.querySelectorAll\(':scope > \.tab-caret'\)\)/);
  assert.doesNotMatch(app, /\[data-club-tab\]'\)\) el\.textContent = 'Clubs'/);
  assert.match(css, /\.tab \.tab-caret svg \{/);
  assert.match(css, /\.club-mast-caret \{/);
});
