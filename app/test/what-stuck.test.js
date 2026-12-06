// FINISH-PLAN P1 #4: once a gathering has met, its wall asks "What stuck with you?" in one box, and the notes pinned
// before it are kept read-only under "Notes before we met". Rendered against a small stand-in DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.children = [];
    this.className = '';
    this.style = {};
    this.dataset = {};
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  hasAttribute(k) {
    return k in this.attrs;
  }
  removeAttribute(k) {
    delete this.attrs[k];
  }
  addEventListener() {}
  // Enough for ui.js: these forms have no sticky submit bar, and nothing is submitted here.
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return [];
  }
  matches() {
    return false;
  }
  append(...c) {
    this.children.push(...c);
  }
  appendChild(c) {
    this.children.push(c);
    return c;
  }
  replaceChildren(...c) {
    this.children = c;
  }
  get textContent() {
    return this.children.map((c) => (typeof c === 'string' ? c : (c?.textContent ?? ''))).join('');
  }
  set textContent(v) {
    this.children = [String(v)];
  }
  all(pred, out = []) {
    for (const c of this.children)
      if (c instanceof FakeEl) {
        if (pred(c)) out.push(c);
        c.all(pred, out);
      }
    return out;
  }
}
globalThis.Node = FakeNode;
globalThis.document = {
  createElement: (t) => new FakeEl(t),
  createTextNode: (t) => t,
  addEventListener() {},
  documentElement: new FakeEl('html'),
};
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

const { wallNotesSection } = await import('../public/wall.js');

const ENDED = 1_800_000_000_000;
const me = { member: { id: 'm1', role: 'member' }, club: { timezone: 'UTC' } };
const note = (id, createdAt, body, by = 'm2', away = false) => ({
  away,
  id,
  kind: 'note',
  body,
  createdAt,
  member: { id: by, name: by === 'm1' ? 'Me' : 'Ana' },
  replies: [],
  reactions: [],
  raised: null,
  prompt: null,
});
const withNotes = async (notes, fn) => {
  const was = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ notes, prompts: ['A question?'], canRaise: true }), { status: 200 });
  try {
    return await fn();
  } finally {
    globalThis.fetch = was;
  }
};
const by = (el, tag) => el.all((e) => e.tagName === tag);

test('after it has met: one box, placeholder "What stuck with you?", button "Share", no question chips', async () => {
  const wall = await withNotes([], () => wallNotesSection(me, 'gathering:g1', { endedAt: ENDED }));
  assert.equal(wall.getAttribute('id'), 'wall');
  assert.match(by(wall, 'H2')[0].textContent, /^What stuck with you/);
  const boxes = by(wall, 'TEXTAREA');
  assert.equal(boxes.length, 1);
  assert.equal(boxes[0].getAttribute('placeholder'), 'What stuck with you?');
  assert.equal(boxes[0].getAttribute('aria-labelledby'), 'wall-h');
  assert.deepEqual(
    by(wall, 'BUTTON').map((b) => b.textContent),
    ['Share'],
  );
  assert.doesNotMatch(wall.textContent, /Notes before we met|Pin your note|Answer a question/);
});

test('notes from before are read-only under "Notes before we met"; what people shared since keeps its tools', async () => {
  const notes = [note('n1', ENDED - 3600_000, 'Bring the map.', 'm1'), note('n2', ENDED + 60_000, 'The ending, again.')];
  const wall = await withNotes(notes, () => wallNotesSection(me, 'gathering:g1', { endedAt: ENDED }));
  const before = wall.all((e) => e.className === 'notes-before')[0];
  assert.ok(before);
  assert.match(by(before, 'H3')[0].textContent, /^Notes before we met/);
  assert.match(before.textContent, /Bring the map\./);
  assert.doesNotMatch(before.textContent, /The ending, again\./);
  // Read-only: no Reply, raise or reactions. The member's own note keeps Remove: they can always delete it (Forge).
  assert.deepEqual(
    by(before, 'BUTTON').map((b) => b.textContent),
    ['Remove'],
  );
  // Since: shown first, under the box, with its tools; no raising once it has met.
  const since = wall.children.find((c) => c instanceof FakeEl && c.tagName === 'UL');
  assert.match(since.textContent, /The ending, again\./);
  assert.equal(since.all((e) => e.className === 'note-tools').length, 1);
  assert.doesNotMatch(since.textContent, /Mark as raised/);
  const order = wall.children.filter((c) => c instanceof FakeEl).map((c) => c.tagName + (c.className ? `.${c.className}` : ''));
  assert.deepEqual(order, ['H2', 'FORM.note-composer stuck-composer', 'UL.notes', 'SECTION.notes-before']);
});

test('before it has met the wall is as it was', async () => {
  const wall = await withNotes([note('n1', ENDED - 1, 'Bring the map.')], () =>
    wallNotesSection(me, 'gathering:g1', { upcoming: true }),
  );
  assert.match(by(wall, 'H2')[0].textContent, /^Notes for the gathering/);
  assert.match(wall.textContent, /Pin your note/);
  assert.doesNotMatch(wall.textContent, /What stuck with you|Notes before we met/);
});

test('the page wires it up: held passes the end time, and "Say what stuck with you" lands in the box', async () => {
  const src = await readFile(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  assert.match(src, /endedAt: stuck \? \(g\.startsAt \?\? g\.endsAt \?\? 0\) : null/);
  assert.match(
    src,
    /: stuck\n\s+\? jump\('wall', 'Say what stuck with you', 'textarea'\)\n\s+: jump\('talk', 'Say what stuck with you'\)/,
  );
  // Done once the member has said what stuck, after it ended (lifecycle #8).
  assert.match(src, /n\.member\?\.id === me\.member\.id && n\.createdAt >= endedAt/);
  // Held on a club's own address (cltbb.com) until the owner’s yes: there the wall and What's next stay as they were.
  assert.match(src, /const stuck = met && \(STUCK_ON_CLUB_SITES \|\| !config\.home\)/);
  assert.match(src, /afterSteps\(me, g, organizer, \{ stuck, round \}\)/);
  // The box keeps its place in the tab order: only a heading gets tabindex -1.
  assert.match(src, /to\.tagName !== 'TEXTAREA' && !to\.hasAttribute\('tabindex'\)/);
});

test('on at club own-domains too, since the owner’s yes (12:17 UTC Nov 14)', async () => {
  const { STUCK_ON_CLUB_SITES } = await import('../public/gatherings.js');
  assert.equal(STUCK_ON_CLUB_SITES, true);
});

test('“Couldn’t make it” stays on notes from before, never on what was shared after (Juno)', async () => {
  const notes = [note('n1', ENDED - 1, 'For the table.', 'm2', true), note('n2', ENDED + 1, 'What stuck.', 'm2', true)];
  const wall = await withNotes(notes, () => wallNotesSection(me, 'gathering:g1', { endedAt: ENDED }));
  const before = wall.all((e) => e.className === 'notes-before')[0];
  const since = wall.children.find((c) => c instanceof FakeEl && c.tagName === 'UL');
  assert.match(before.textContent, /Couldn’t make it/);
  assert.doesNotMatch(since.textContent, /Couldn’t make it/);
  assert.equal(since.all((e) => /is-away/.test(e.className)).length, 0);
});

test('the talk intro follows the wall: before it meets it never asks what stuck (club walk 11-24)', async () => {
  const src = await readFile(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  assert.match(
    src,
    /intro: quiet\s*\? 'What the club said before you met\.'\s*: 'Plans, who’s bringing what, and anything else for the club\.'/,
  );
});

test("notes from before: a member removes only their own; someone else's has no buttons at all", async () => {
  const notes = [
    {
      ...note('n1', ENDED - 3600_000, 'Mine.', 'm1'),
      replies: [{ id: 'r1', body: 'My reply.', member: { id: 'm1', name: 'Me' } }],
    },
    {
      ...note('n2', ENDED - 1800_000, 'Ana’s.', 'm2'),
      replies: [{ id: 'r2', body: 'Ana again.', member: { id: 'm2', name: 'Ana' } }],
    },
  ];
  const wall = await withNotes(notes, () => wallNotesSection(me, 'gathering:g1', { endedAt: ENDED }));
  const before = wall.all((e) => e.className === 'notes-before')[0];
  const tiles = before.all((e) => e.tagName === 'LI' && /\bnote\b/.test(e.className));
  assert.equal(tiles.length, 2);
  const [mine, theirs] = tiles;
  assert.match(mine.textContent, /Mine\./);
  // Own note: Remove for the note and for my own reply, nothing else.
  assert.deepEqual(
    by(mine, 'BUTTON').map((b) => b.textContent),
    ['Remove', 'Remove'],
  );
  assert.equal(by(theirs, 'BUTTON').length, 0);
});

test('notes from before: an organiser can still remove any of them', async () => {
  const org = { ...me, member: { id: 'm1', role: 'organizer' } };
  const wall = await withNotes([note('n2', ENDED - 1800_000, 'Ana’s.', 'm2')], () =>
    wallNotesSection(org, 'gathering:g1', { endedAt: ENDED }),
  );
  const before = wall.all((e) => e.className === 'notes-before')[0];
  assert.deepEqual(
    by(before, 'BUTTON').map((b) => b.textContent),
    ['Remove'],
  );
});

test('in an own-pick round the wall has no second box once it has met (Juno, lifecycle #14)', async () => {
  const empty = await withNotes([], () => wallNotesSection(me, 'gathering:g1', { endedAt: ENDED, write: false }));
  assert.equal(empty.children.length, 0, 'nothing written: no heading, no box');
  const notes = [note('n1', ENDED - 1, 'For the table.', 'm2', true), note('n2', ENDED + 1, 'What stuck.', 'm2', true)];
  const wall = await withNotes(notes, () => wallNotesSection(me, 'gathering:g1', { endedAt: ENDED, write: false }));
  assert.equal(by(wall, 'TEXTAREA').length, 0);
  assert.match(wall.textContent, /What stuck\./);
  assert.match(wall.textContent, /Notes before we met/);
});
