// The club journey's P2 polish (sprint-6/PROPOSAL-CLUBS-CONNECTED.md, Juno's acceptance table, Nov 14).
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appSource } from './app-source.js';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

// Enough of a browser for ui.js to load in node.
globalThis.window ??= globalThis;
globalThis.document ??= { createElement: () => ({}), addEventListener() {}, documentElement: {}, querySelector: () => null };
globalThis.location ??= new URL('https://stoareads.com/');
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
const { copied } = await import('../public/ui.js');

test('P2 7: the empty calendar reads "Nothing planned yet." for organisers and members alike', () => {
  const g = read('gatherings.js');
  // Home's card: one string (the old ones only where the club door holds them), then the organiser's way to plan one.
  assert.match(g, /!doorHeld\(\)\n\s+\? 'Nothing planned yet\.'/);
  assert.match(
    g,
    /\),\n\s+organizer \? h\('a', \{ href: '\/gatherings\/new', 'data-link': true, class: 'button' \}, 'Plan a gathering'\) : null,\n\s+\);\n\s+const set/,
  );
  // The calendar page: both open on the same words; organisers have "Plan a gathering" in its head, and members are
  // pointed at the calendar link under it.
  assert.match(g, /organizer\n\s+\? 'Nothing planned yet\.'\n/);
  assert.match(g, /'Nothing planned yet\. Subscribe below and the next date lands in your calendar by itself\.',/);
});

const fakeStatus = () => {
  const classes = new Set();
  return {
    textContent: '',
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), has: (c) => classes.has(c) },
  };
};

test('P2 8: Copy says "Link copied" for 3 s, and copying again starts the 3 s over', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const status = fakeStatus();
    copied(status, true);
    assert.equal(status.textContent, 'Link copied');
    mock.timers.tick(2000);
    copied(status, true);
    mock.timers.tick(2000);
    assert.equal(status.textContent, 'Link copied', 'the second copy restarted the timer');
    mock.timers.tick(1000);
    assert.equal(status.textContent, '');
    assert.equal(status.classList.has('invite-status-error'), false);
  } finally {
    mock.timers.reset();
  }
});

test('P2 8: a refused copy says how to copy by hand, and stays until the next try', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const status = fakeStatus();
    copied(status, true);
    copied(status, false);
    assert.equal(status.textContent, 'Couldn’t copy. Press and hold the link to copy it.');
    assert.equal(status.classList.has('invite-status-error'), true);
    mock.timers.tick(5000);
    assert.equal(status.textContent, 'Couldn’t copy. Press and hold the link to copy it.');
  } finally {
    mock.timers.reset();
  }
});

test('P2 8: the invite panel announces the copy in a role="status" line right under the link', () => {
  const app = appSource();
  assert.match(app, /const ok = await copy\(link\);\n\s+if \(!doorHeld\(\)\) return copied\(status, ok\);/);
  assert.match(
    app,
    // VA6: the line only shows when there's a code; with none, "Make a new link" stands alone.
    /h\('div', \{ class: 'invite-line' \}, h\('code', \{ id: 'invite-link'[^\n]+\n[^\n]+\n\s+\/\/[^\n]+\n\s+doorHeld\(\) \|\| !code \? null : status,/,
  );
  assert.match(read('styles.css'), /\.invite-status\.invite-status-error \{\n\s+color: var\(--color-danger\);/);
});

test('P2 13: "Can’t go" on the RSVP, "You’re invited" and the rest use curly apostrophes', () => {
  assert.match(read('gatherings.js'), /no: door\('Can’t go'\)/);
  assert.doesNotMatch(appSource(), /"You're invited"/);
  // "You’re invited" went curly on main in #423.
  assert.match(appSource(), /'You’re invited'/);
  // The lint that keeps it so (npm run check runs it on every PR).
  assert.match(
    readFileSync(new URL('../eslint.config.js', import.meta.url), 'utf8'),
    /Literal\[value=\/\\\\p\{L\}'\\\\p\{L\}\/u\]/,
  );
});

test('P2 10: /explore is "Find a club" in the tab signed in or out, with no /books link (R3-17 dropped Find a book to read)', () => {
  const app = appSource();
  assert.match(app, /'\/explore': 'Find a club',/);
  assert.match(app, /innerPath\(location\.pathname\) === '\/explore'\n\s+\? 'Find a club'/);
  const explore = read('explore.js');
  assert.doesNotMatch(explore, /\/books`/);
});

test('P2 11: where the tab bar shows, the header has no My Shelf link of its own', () => {
  const css = read('styles.css');
  const tabs = css.match(
    /@media \(max-width: 720px\) \{\n\s+\.has-tabs \.hd-in > \.hd-a\[href='\/me\/shelf'\] \{\n\s+display: none !important;/,
  );
  assert.ok(tabs, 'the rule is there');
  // It is the same width the tab bar appears at.
  assert.match(css, /@media \(max-width: 720px\) \{\n\s+\.has-tabs \.site-nav \{\n\s+display: none;/);
  // The header's link is the one the rule names (shared site-header.mjs).
  assert.match(read('discover/site-header.mjs'), /<a class="hd-a" href="\/me\/shelf" data-signed-in-only/);
});

test('the owner said yes (12:17 UTC Nov 14): a club’s own address has the P2 7, 8 and 13 copy too (door-hold.js)', async () => {
  const hold = await import('../public/door-hold.js');
  assert.equal(hold.DOOR_P2, true, 'false holds the club door again');
  hold.holdDoor({ home: { clubId: 'gkqfrNGynQ' } });
  assert.equal(hold.doorHeld(), false);
  assert.equal(hold.door('Can’t go'), 'Can’t go');
  hold.holdDoor({});
  assert.equal(hold.doorHeld(), false);
  assert.equal(hold.door('Can’t go'), 'Can’t go');
  // Every string #424 changed is wrapped, and the held branches keep the old words.
  const g = read('gatherings.js');
  assert.match(g, /no: door\('Can’t go'\)/);
  assert.match(g, /'Nothing on the calendar yet\.'/);
  assert.match(g, /organizer && doorHeld\(\)\n\s+\? 'Nothing planned yet\. Plan a gathering and Venn/);
  const app = appSource();
  assert.equal((app.match(/door\('(?:That didn’t work|That link didn’t work)'\)/g) || []).length, 6);
  assert.match(
    app,
    /if \(!doorHeld\(\)\) return copied\(status, ok\);\n\s+\/\/ Held[^\n]+\n\s+copyButton\.textContent = ok \? 'Copied' : 'Copy';/,
  );
  assert.match(app, /holdShelfName\(config\);\n\s+holdDoor\(config\);/);
  // door() straightens the literal words only, never a name in them (Forge, #424).
  assert.equal((read('wall.js').match(/\$\{door\('/g) || []).length, 3);
  const shelf = read('shelf.js');
  assert.match(shelf, /doorHeld\(\)\n\s+\? `Reminder: we're voting on "\$\{vote\.title\}" in Stoa\./);
  assert.match(shelf, /: `Reminder: we’re voting on “\$\{vote\.title\}” in Stoa\./);
  // P2 12 too: the old cloth-cover breaking, no fit, and the CSS keyed off .door-held.
  assert.match(read('cover.js'), /\(doorHeld\(\) \? \(el\) => el : fitWhenShown\)/);
  assert.match(read('styles.css'), /\.door-held \.cover-title \{\n\s+overflow-wrap: anywhere;/);
  assert.match(read('door-hold.js'), /classList\?\.toggle\('door-held', held\)/);
});
