import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const gatherings = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');

const rule = (sel) => css.match(new RegExp(`\\n${sel.replace(/[.>():,]/g, (c) => `\\${c}`)}\\s*\\{([^}]*)\\}`))?.[1] ?? '';

test('SPEC-CLUBS A2: on stoareads.app About starts with its content; a club’s own site keeps its heading', () => {
  assert.match(
    app,
    /!hosted\(\) \? h\('h1', \{\}, club\.name\) : roster \? h\('h1', \{\}, 'Members'\) : h\('h1', \{ class: 'sr-only' \}, `About \$\{club\.name\}`\)/,
  );
});

test('SPEC-CLUBS A3: on stoareads.app a link shows whole, wrapped, with a secondary Copy button', () => {
  // The calendar link: text that wraps on plain pages, the input as it was on a club's own site.
  // C12 (Juno's audit): on plain pages the calendar is one Subscribe button (webcal:) with Copy link as a small extra.
  assert.match(
    gatherings,
    /h\('a', \{ class: 'button', href: calendarUrl\.replace\(\/\^https\?:\/, 'webcal:'\) \}, 'Subscribe in my calendar'\)/,
  );
  assert.match(gatherings, /class: 'link-button tap calendar-copy'/);
  assert.match(gatherings, /h\('input', \{ value: calendarUrl, readonly: true/);
  assert.match(app, /'aria-describedby': 'invite-link',/);
  assert.match(app, /h\('code', \{ id: 'invite-link', title: link \}, shown\)/);
  assert.match(rule('.club-plain .invite-line button,\n.club-plain .row:has(> .link-field) button'), /min-height: var\(--tap\)/);
  // The invite link's Copy is never the filled button on stoareads.app.
  assert.match(app, /class: primary && !hosted\(\) \? 'small' : 'secondary small',/);
  const field = rule('.club-plain .invite-line code,\n.club-plain .link-field');
  assert.match(field, /overflow-wrap: anywhere/);
  assert.match(field, /white-space: normal/);
  assert.match(field, /text-overflow: clip/);
  // Every link-field rule is scoped to the plain pages, so a club's own site is untouched.
  for (const line of css.split('\n').filter((l) => l.includes('.link-field') && /[{,]\s*$/.test(l))) {
    assert.match(line, /\.club-plain /, line);
  }
});

test('SPEC-CLUBS A2: the room held for the club header matches its type sizes', () => {
  const head = css.slice(css.indexOf('--club-head: 9.8125rem'));
  assert.match(head, /--club-head: 9\.8125rem;[\s\S]*--club-head: 10\.0625rem;[\s\S]*--club-head: 10\.3125rem;/);
});
