import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// club-e2e batch 3 (sprint-6/club-e2e/FINDINGS.md, Juno's specs): F9 to F12, V2 and V3 (V4 is in share.test.js).
// The browser modules need a DOM, so these read their source.
const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const gatherings = read('gatherings.js');
const rounds = read('rounds.js');
const shelf = read('shelf.js');
const talk = read('talk.js');
const fn = (src, start) => src.slice(src.indexOf(start), src.indexOf('\n}\n', src.indexOf(start)) + 2);

test('F9: Change and Change your pick go once the round’s gathering has started, held addresses keep them', () => {
  const card = fn(rounds, 'export function roundCard');
  assert.match(
    card,
    /const met = !audit3Held\(\) && Boolean\(r\.gathering\?\.startsAt && r\.gathering\.startsAt <= Date\.now\(\)\)/,
  );
  assert.match(card, /const change = \(text\) => \(met \? null : h\('a'/);
  assert.match(card, /change\('Change your pick'\)/);
  assert.match(card, /change\('Change'\)/);
});

test('F10: Use these for this gathering goes once the gathering is over', () => {
  const body = fn(gatherings, 'function stoaQuestions');
  assert.match(
    body,
    /organizer && \(audit3Held\(\) \|\| !\(g\.status === 'held' \|\| \(g\.endsAt && g\.endsAt <= Date\.now\(\)\)\)\)/,
  );
});

test('F11: during an open round the Book field reads "This round: {theme}", as text, and sends no book', () => {
  assert.match(gatherings, /round && !round\.gathering && !audit3Held\(\)/);
  assert.match(gatherings, /`This round: \$\{round\.theme \|\| 'your own pick'\}`/);
  assert.match(gatherings, /h\('input', \{ type: 'hidden', name: 'bookId', value: '' \}\)/);
});

test('F12: a picked but unshown pick says why to show it, before the gathering only', () => {
  const card = fn(rounds, 'export function roundCard');
  assert.match(card, /!mine\.shown && !met && !audit3Held\(\)/);
  assert.match(card, /'Show your pick so you can tell the club about it after\.'/);
});

test('V2, ruled again on the 11-24 walk: once it has met "What stuck with you?" is the wall’s one box, not the thread’s', () => {
  assert.match(talk, /say = 'Say something to the club'/);
  assert.match(talk, /placeholder: say,/);
  assert.match(gatherings, /say: met \? undefined : 'Anything to share before you meet\?'/);
  assert.match(gatherings, /write: !quiet,/);
});

test('V3: one verb per screen: Pick in organizer-picks clubs and open rounds, held addresses unchanged', () => {
  assert.match(shelf, /const pickVerbOnly = organizer && picks && !audit3Held\(\);/);
  const fill = fn(shelf, 'function fillOpenRound');
  assert.match(fill, /\.shelf-find-open, \.porch-head a\[href\$="\/shelf\/nominate"\]/);
  assert.match(fill, /if \(suggested\?\.querySelector\('\.empty'\)\) suggested\.remove\(\);/);
});

test('V3: a vote club organizer’s override reads "Skip the vote", held addresses keep Pick the next book', () => {
  assert.match(
    shelf,
    /const overrideText = !picks && !audit3Held\(\) \? \(v3 \? 'Pick the next book yourself' : 'Skip the vote'\) : 'Pick the next book';/,
  );
  assert.equal((shelf.match(/data-link': true \}, overrideText\)/g) || []).length, 3);
});

test('the club walk fixes are on at the club door too, on the owner’s yes (card 4), on their own switch', async () => {
  const hold = await import('../public/door-hold.js');
  assert.equal(hold.DOOR_AUDIT3, true);
  hold.holdDoor({ home: true });
  assert.equal(hold.audit3Held(), false);
  hold.holdDoor({});
  assert.equal(hold.audit3Held(), false);
  // None of the walk's holds still rides on DOOR_AUDIT2.
  for (const f of ['first-gathering.js', 'shelf.js', 'signed-out.js']) assert.doesNotMatch(read(f), /audit2Held/);
});
