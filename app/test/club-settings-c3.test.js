// Audit C3 + C16 (Juno, Nov 23): Club settings has one Save, the choices save as each is tapped, the club is named once
// on stoareads.com, and the count switch reads "Let Stoa count our reads (no names)".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const ui = readFileSync(new URL('../public/ui.js', import.meta.url), 'utf8');
const part = (name) => app.slice(app.indexOf(`function ${name}(`), app.indexOf('\n}\n', app.indexOf(`function ${name}(`)));

test('who can join and choosing the next book save as each choice is tapped, with no Save button', () => {
  for (const name of ['whoCanJoinSection', 'nextBookSection']) {
    const code = part(name);
    assert.ok(!/'Save'\)/.test(code), `${name}: no Save button`);
    assert.match(code, /},\n\s+true,\n\s+\),/, `${name}: the form saves on change`);
  }
  assert.match(ui, /if \(saveOnChange\) el\.addEventListener\('change', \(\) => el\.requestSubmit\(\)\)/);
});

test('the club’s own part keeps the page’s one Save', () => {
  assert.match(part('clubSection'), /'Save'\)/);
});

test('stoareads.com names the club once: no eyebrow over Club settings there', () => {
  assert.match(part('clubSettingsPage'), /hosted\(\) \? null : h\('p', \{ class: 'eyebrow' \}, me\.club\.name\)/);
});

test('C16: the count switch says "Let Stoa count our reads (no names)"', () => {
  assert.match(part('countSection'), /' Let Stoa count our reads \(no names\)'/);
});

test('C4: the tagline sits under the club’s name in the masthead, and About links to Members on its own page', () => {
  assert.match(
    app,
    /const mastFacts = \(n, tagline\) => \[tagline \? h\('span', \{ class: 'club-mast-tag' \}, tagline\) : null, n \? membersLink\(n\) : null\]/,
  );
  const page = part('membersPage');
  assert.match(page, /!roster\s*\? h\(\s*'section',\s*\{ class: 'about-members' \}/);
  assert.match(page, /!hosted\(\) && club\.tagline \? h\('p', \{ class: 'lede' \}, club\.tagline\) : null/);
  assert.match(app, /roster && blocks\.length \? \(await keptOutMod\(\)\)\.keptOut\(blocks\) : null/);
});

test('C9: /clubs is Your clubs on stoareads.com, with each club’s image, book and next date; C10: Explore agrees with Public', async () => {
  const lobby = readFileSync(new URL('../public/lobby.js', import.meta.url), 'utf8');
  assert.match(app, /if \(BASE && path === '\/clubs' && me\?\.club && !location\.search\.includes\('joined'\)\) \{/);
  assert.match(app, /return \(await lobbyMod\(\)\)\.yourClubsPage\(me, \{ render, navigate \}\);/);
  const page = lobby.slice(lobby.indexOf('export async function yourClubsPage('));
  assert.match(page, /clubTile\(c\.club, c\.image, \{ cls: 'your-club-tile', size: 56 \}\)/);
  assert.match(page, /'Reading ', h\('cite', \{\}, book\.title\)/);
  assert.match(page, /api\('GET', '\/api\/me\/clubs-reading'\)/);
  assert.ok(!/Switch between your clubs from Home/.test(lobby), 'the old sentence is gone');
  const { NO_OPEN } = await import('../public/explore.js').catch(() => ({}));
  if (NO_OPEN) assert.ok(!/invite-only/.test(NO_OPEN.line));
});

test('a failed auto-save puts the choice back, and a dropped session says to choose again (Vera on #703)', () => {
  assert.match(ui, /let saved = saveOnChange \? picks\(\)\.map\(\(i\) => i\.checked\) : null;/);
  assert.match(ui, /if \(saved\) saved = picks\(\)\.map\(\(i\) => i\.checked\);\n {4}\} catch \(err\) \{\n {6}putBack\(\);/);
  assert.match(ui, /\? 'Not saved\. Sign in again and choose again\.'/);
});
