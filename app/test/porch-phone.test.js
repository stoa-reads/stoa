import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('V-014: on a phone the porch talk comes right after the next gathering and any open vote', () => {
  const phone = css.slice(css.indexOf('@media (max-width: 860px)'));
  const rule = (sel) => phone.match(new RegExp(`${sel.replace(/[.>]/g, (c) => `\\${c}`)}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  assert.match(rule('.porch-aside > .vote-callout'), /order: 1/);
  assert.match(rule('.porch-main > .thread'), /order: 2/);
  assert.match(rule('.porch-aside > .up-next'), /order: 3/);
  assert.match(rule('.porch-aside > .members'), /display: none/);
  assert.match(rule('.panel-facts > .panel-members'), /min-height: 44px/);
});

test('V-014, SPEC-CLUBS A2: on stoareads.app the member count links to Members as plain text; a club’s own site keeps its banner', () => {
  const porch = app.slice(app.indexOf('async function porch('));
  const head = porch.slice(porch.indexOf('hosted()\n      ? h('), porch.indexOf("{ class: 'porch-layout' }"));
  const [plain, own] = head.split("{ class: 'porch-head beam' }");
  // stoareads.app: no banner and no faces in the header; initials show only in the members list.
  assert.match(plain, /class: 'porch-head club-facts'/);
  // The count is the masthead's facts line, under the club's name, on every club page (Juno, #299).
  assert.doesNotMatch(plain, /members\.length/);
  assert.match(app, /const facts = hosted\(\) && !config\.home \? h\('p', \{ class: 'club-mast-facts' \}\) : null;/);
  assert.match(app, /const membersLink = \(n\) => h\('a', \{ href: '\/members', 'data-link': true \}, `\$\{n\} /);
  assert.doesNotMatch(plain, /panel-members|avatar-stack|beam/);
  // The club's own site: the banner as it was (V-014: faces for phones, linked to Members).
  assert.match(own, /\{ href: '\/members', 'data-link': true, class: 'panel-members' \}/);
  assert.match(own, /members\.slice\(0, 5\)\.map\(\(m\) => avatar\(m, 28\)\)/);
  // The plain surfaces are for stoareads.app only.
  assert.match(app, /classList\.toggle\('club-plain', hosted\(\) && isClubPage\(here, true\)\)/);
});
