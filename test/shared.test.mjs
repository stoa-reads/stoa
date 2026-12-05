// shared/ is the canonical copy of what stoareads.com and the app share (Discover now, first-run next): the files
// the site serves must be byte-identical to it, and every module it holds must load on its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { SERVED, SPLICED, drifted } from '../scripts/shared.mjs';

test('the served copies of shared/ match it byte for byte', () => {
  assert.deepEqual(drifted(), []);
});

test('every shared/discover file is either served or imported by the build', async () => {
  // The header fixture is test data, read by this repo's test and the app's synced-copy test (SPEC-ONE-HEADER §1).
  const files = readdirSync(new URL('../shared/discover/', import.meta.url)).filter((f) => f !== 'README.md' && f !== 'site-header.fixture.html');
  const served = new Set([...SERVED, ...SPLICED].map(([from]) => from.split('/').pop()));
  for (const f of files.filter((f) => !served.has(f))) assert.match(f, /\.mjs$/, `${f} is neither served nor a build module`);
  const { SUBJECT_LINKS } = await import('../shared/discover/discover-parts.mjs');
  const { SUBJECTS_V2 } = await import('../shared/discover/subjects.mjs');
  assert.equal(SUBJECTS_V2.length, 13);
  assert.equal(SUBJECT_LINKS.length, 13);
});

test('the build reads the subjects from shared/ (one list for both surfaces)', async () => {
  const a = await import('../scripts/gallery-subject.mjs');
  const b = await import('../shared/discover/subjects.mjs');
  assert.equal(a.SUBJECTS_V2, b.SUBJECTS_V2);
});

test('the header draws the search sheet and the Discover panel from shared/discover', async () => {
  const { searchSheet, discoverMenu } = await import('../shared/discover/discover-parts.mjs');
  const icons = { search: '<svg data-i="s"></svg>', close: '<svg data-i="x"></svg>' };
  const sheet = searchSheet({ icons });
  assert.match(sheet, /^ {6}<dialog class="ss" id="ss" aria-label="Search">/);
  for (const part of ['class="ss-f"', 'id="ssq"', 'class="ss-home"', 'id="ss-r"', 'id="ss-t"', 'id="ss-w"', 'id="ss-s"', 'class="ss-lists" hidden', 'class="ss-res"', 'class="vh ss-live"', '<svg data-i="s"></svg>', '<button class="ss-x" type="button">Cancel</button>'])
    assert.ok(sheet.includes(part), part);
  assert.match(discoverMenu('dm'), /^<div class="dm-cols"><div><h2 class="dm-h" id="dm-w">Ways in<\/h2>/);
  const rr = (await import('node:fs')).readFileSync(new URL('../scripts/reading-room.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(rr, /<dialog class="ss"/);
  assert.doesNotMatch(rr, /function discoverMenu/);
});

test('shared/onboarding: every file is served, and the module imports only its own files', async () => {
  const { readFileSync } = await import('node:fs');
  const dir = new URL('../shared/onboarding/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f !== 'README.md');
  const served = new Set(SERVED.map(([from]) => from));
  for (const f of files) assert.ok(served.has(`shared/onboarding/${f}`), `${f} is served`);
  for (const f of files.filter((n) => n.endsWith('.js'))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const [, from] of src.matchAll(/from\s+'([^']+)'/g)) assert.match(from, /^\.\/[a-z-]+\.js$/, `${f} imports ${from}`);
  }
  assert.doesNotMatch(readFileSync(new URL('onboarding.css', dir), 'utf8'), /#[0-9a-f]{3,6}\b/i, 'colours come from --ob-* properties');
  // .com maps every --ob-* property the stylesheet reads.
  const css = readFileSync(new URL('onboarding.css', dir), 'utf8');
  const host = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  for (const [, name] of css.matchAll(/var\((--ob-[a-z-]+)\)/g)) assert.ok(host.includes(`${name}:`), `.com maps ${name}`);
});

test('shared/discover/home.css: colours and fonts come from --dh-* properties, which .com maps, and nothing is cut', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../shared/discover/home.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /#[0-9a-f]{3,6}\b|rgb\(/i, 'no raw colours');
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /text-overflow|line-clamp/, 'no ellipsis, no clamp (SPEC-HOME)');
  const host = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  for (const [, name] of css.matchAll(/var\((--dh-[a-z]+)\)/g)) assert.ok(host.includes(`${name}:`), `.com maps ${name}`);
});

test('Discover\'s smaller genre links are at least 44 by 44 px (Vera, Juno: "Arts" was 33 px wide)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../shared/discover/home.css', import.meta.url), 'utf8');
  assert.match(css, /\.dh-mg a \{ display: flex; align-items: center; min-height: 44px; min-width: 44px; \}/);
});

test('shared/discover/rails.css: colours and fonts come from --dh-* properties, which .com maps', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../shared/discover/rails.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /#[0-9a-f]{3,6}\b|rgb\(/i, 'no raw colours');
  assert.doesNotMatch(css, /var\(--(?!dh-)/, 'only --dh-* properties');
  assert.doesNotMatch(css, /Newsreader|Public Sans/, 'fonts through --dh-display and --dh-sans');
  const host = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  for (const [, name] of css.matchAll(/var\((--dh-[a-z]+)\)/g)) assert.ok(host.includes(`${name}:`), `.com maps ${name}`);
});

test('fit.js reads a byline back into its names only when it rejoins to the same string', async () => {
  const { namesOf } = await import('../shared/discover/fit.js');
  assert.deepEqual(namesOf('Mary Beard'), ['Mary Beard']);
  assert.deepEqual(namesOf('Richard Thaler and Cass Sunstein'), ['Richard Thaler', 'Cass Sunstein']);
  assert.deepEqual(namesOf('A One, B Two and C Three'), ['A One', 'B Two', 'C Three']);
  assert.deepEqual(namesOf('Smith, Jones, and Brown'), ['Smith, Jones, and Brown']);
  assert.deepEqual(namesOf(''), []);
});

test('rows never cut their text, and Save and I’ve read it sit above the row’s link overlay (Juno and App builder on #367)', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const f of ['shared/collections/collections.css', 'site/css/gallery.css', 'site/css/reading-room.css', 'site/css/shell.css']) assert.doesNotMatch(read(f), /text-overflow:\s*ellipsis/, f);
  assert.match(read('shared/collections/collections.css'), /\.coll \.sv-ri \{ position: relative; z-index: 1; \}/);
  assert.match(read('site/css/shell.css'), /\.gx \.sv-ri\{[^}]*position:relative;z-index:1\}/);
});

test('site/discover/covers.json carries Discover’s card and tile covers for the app, checked (App builder on #369)', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const at = new URL('../site/discover/covers.json', import.meta.url);
  if (!existsSync(at)) return;
  const { check } = await import('../shared/collections/collections.mjs');
  const { waysItems, SUBJECT_LINKS } = await import('../shared/discover/discover-parts.mjs');
  const j = check(JSON.parse(readFileSync(at, 'utf8')));
  assert.equal(j.kind, 'covers');
  // Every Ways in card has its fan, and every subject its tile cover, the same books the page draws.
  for (const w of waysItems()) assert.ok(j.fans[w.href]?.length, `fan for ${w.href}`);
  assert.deepEqual(Object.keys(j.tops).sort(), SUBJECT_LINKS.map((s) => s.id).sort());
  const html = readFileSync(new URL('../site/discover/index.html', import.meta.url), 'utf8');
  // The page draws the genres' tile books (SPEC-GENRES-SWITCH §2); tops stays for the app until it draws genres too.
  const { GENRES, LEAD } = await import('../shared/discover/genres.mjs');
  assert.deepEqual(Object.keys(j.genres).sort(), GENRES.map((g) => g.id).sort());
  for (const r of LEAD.map((g) => j.genres[g.id])) assert.ok(html.includes(r.cover ? `/b/id/${r.cover}-` : r.title) || !/^\d/.test(r.cover || ''), r.title);
  assert.throws(() => check({ ...j, fans: { 'https://evil.example/': [] } }), /bad href/);
  assert.throws(() => check({ ...j, tops: { nope: Object.values(j.tops)[0] } }), /bad subject/);
});

test('no inline style attributes: the CSP has style-src \'self\' only, so a style="" is dropped live (Vera, live audit Nov 10)', () => {
  const rd = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  // The fans' places come from CSS, not style="--i"; the module's h() sets styles through the CSSOM.
  assert.doesNotMatch(rd('shared/discover/home.mjs'), /style="/);
  assert.match(rd('shared/discover/home.css'), /:is\(\.dh-fc, \.dh-hc\):nth-child\(5\) \{ --i: 4; \}/);
  assert.match(rd('shared/onboarding/dom.js'), /else if \(k === 'style'\) el\.style\.cssText = v;/);
  for (const p of ['site/index.html', 'site/discover/index.html']) {
    if (!existsSync(new URL(`../${p}`, import.meta.url))) continue;
    assert.doesNotMatch(rd(p), /<[a-z][^>]* style="/, p);
  }
});

test('the search field (SPEC-SEARCH-BAR §2): one markup, the longest placeholder that fits, no button at rest', async () => {
  const { searchField, SEARCH_PLACEHOLDERS } = await import('../shared/discover/discover-parts.mjs');
  const { fitting } = await import('../shared/discover/search-field.js');
  assert.deepEqual(SEARCH_PLACEHOLDERS, ['Search books, authors or topics', 'Books, authors or topics', 'Search books']);
  const f = searchField({ id: 'q', icon: '<svg></svg>' });
  assert.match(f, /^<svg><\/svg><label class="vh" for="q">Search books<\/label><input id="q" name="q" type="search" maxlength="100" placeholder="Search books, authors or topics" data-placeholders="Search books, authors or topics\|Books, authors or topics\|Search books" autocomplete="off" enterkeyhint="search" \/>/);
  // The clear is a reset and the arrow a submit, so both work with no script; CSS shows them only once there is text.
  assert.match(f, /<button class="sf-x" type="reset" aria-label="Clear search">.*<button class="sf-go" type="submit" aria-label="Search">/);
  assert.match(searchField({ id: 's', icon: '', from: 1 }), /placeholder="Books, authors or topics" data-placeholders="Books, authors or topics\|Search books"/);
  const css = readFileSync(new URL('../shared/discover/menu.css', import.meta.url), 'utf8');
  assert.match(css, /\.sf-x,\.sf-go,\.sf-k\{display:none;/);
  assert.match(css, /\.sf input:not\(:placeholder-shown\) ~ \.sf-x,\.sf input:not\(:placeholder-shown\) ~ \.sf-go\{display:inline-flex\}/);
  assert.match(css, /\.sf\{[^}]*height:52px;[^}]*border:1px solid var\(--sf-line\);border-radius:var\(--r-control,8px\)/);
  assert.match(css, /\.sf:focus-within\{border-color:var\(--ink\);box-shadow:inset 0 0 0 1px var\(--ink\)\}/, 'the focus ring is drawn inward: nothing moves');
  assert.match(css, /\.sf-hd\{height:44px;/);
  assert.match(css, /\.sf input\{[^}]*font:400 17px/, '16 px is the floor, so a phone never zooms on focus');
  // The longest that fits whole; the shortest when none does. Never a cut one.
  const w = (t) => t.length * 10;
  assert.equal(fitting(SEARCH_PLACEHOLDERS, 400, w), 'Search books, authors or topics');
  assert.equal(fitting(SEARCH_PLACEHOLDERS, 300, w), 'Books, authors or topics');
  assert.equal(fitting(SEARCH_PLACEHOLDERS, 239, w), 'Search books');
  assert.equal(fitting(SEARCH_PLACEHOLDERS, 10, w), 'Search books');
  // The header bar gives way to the links (Vera, #432): it can shrink, has no "/" hint below 1100 px and tighter
  // sides below 1024, so the links never wrap and "Search books" fits whole at 900.
  assert.match(css, /@media \(min-width:1100px\) and \(hover:hover\)\{\.sf-hd input:placeholder-shown:not\(:focus\) ~ \.sf-k\{display:inline-flex\}\}/);
  assert.match(css, /@media \(max-width:1023px\)\{\.sf-hd\{padding-left:10px\}\.sf-hd > svg\{margin-right:6px\}\}/);
  for (const f of ['reading-room.css', 'shell.css']) assert.match(readFileSync(new URL(`../site/css/${f}`, import.meta.url), 'utf8'), /\.hd-q\{flex:1;min-width:0;max-width:440px/, f);
  // The shell brings its own gutter, so a page on core.css keeps the logo, content and footer on one line (Juno, Nt4-J2).
  const shell = readFileSync(new URL('../site/css/shell.css', import.meta.url), 'utf8');
  assert.match(shell, /\.hd,\.ft\{--maxw:1280px;--gut:20px\}\n@media \(min-width:900px\)\{\.hd,\.ft\{--gut:40px\}\}/);
  assert.match(shell, /main \.wrap\{width:min\(1200px,100% - 40px\)\}/);
  // The behaviour sends nothing anywhere.
  const js = readFileSync(new URL('../shared/discover/search-field.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  for (const banned of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'localStorage', 'sessionStorage', 'location.href', 'location.assign']) assert.ok(!js.includes(banned), banned);
});

test('one search behaviour for every bar (SPEC-SEARCH-BAR §2, §3): full screen on a phone, a panel under the bar when wide', async () => {
  const js = readFileSync(new URL('../shared/discover/search-field.js', import.meta.url), 'utf8');
  const site = readFileSync(new URL('../site/site.js', import.meta.url), 'utf8');
  assert.match(site, /const panel = wirePanel\(document, \$\('#ss'\), \{\n  after: shelfDrawn,\n  load: \(\) => import\('\/search-sheet\.js'\),/);
  assert.match(site, /wireFields\(document, \{ open: \(\) => panel\?\.openFull\(\) \}\);/);
  // A phone: the bar's text goes into the one full-screen search, which is modal and closes on Back.
  assert.match(js, /if \(!wide\(\)\) \{\n        const q = input\.value;\n        input\.blur\(\);\n        openFull\(q, input\);/);
  // Closing full-screen search puts focus back on the bar that opened it (Vera, #434), and nothing sets aria-expanded
  // on a plain search input (axe aria-allowed-attr); the panel's sections are groups, not landmarks (landmark-unique).
  assert.match(js, /if \(!bar && from\?\.isConnected\) \{\n      quiet = true;\n      from\.focus\(\{ preventScroll: true \}\);/);
  assert.doesNotMatch(js, /aria-expanded/);
  // A second tap on a phone bar that still has focus opens search again, and typing there does too (Vera, #434)
  assert.match(js, /input\.addEventListener\('click', \(\) => !wide\(\) && !d\.open && go\(\)\);/);
  assert.match(js, /if \(!wide\(\)\) go\(\);\n      else if \(!paged\(\)\) openUnder\(input\);/);
  assert.doesNotMatch(readFileSync(new URL('../shared/discover/discover-parts.mjs', import.meta.url), 'utf8'), /<section class="ss-/);
  assert.doesNotMatch(readFileSync(new URL('../shared/discover/search-sheet.js', import.meta.url), 'utf8'), /el\('section'/);
  assert.match(js, /d\.showModal\(\);\n    root\.classList\.add\('ss-open'\);\n    if \(history\) \{[\s\S]*?\} else win\.history\.pushState\(\{ ss: 1 \}, ''\);/); // the app passes its own history
  // Wide: under the bar, never modal (nothing greyed), the bar keeps the caret, and Back is left alone.
  assert.match(js, /d\.setAttribute\('open', ''\);/);
  assert.match(js, /Math\.min\(Math\.max\(Math\.round\(r\.width\), 520\), win\.innerWidth - 2 \* edge\)/, 'as wide as the bar, at least 520, inside the margins');
  assert.match(js, /d\.style\.setProperty\('--ss-top', `\$\{Math\.round\(r\.bottom \+ 8\)\}px`\);/, 'under the bar: the header is never covered');
  // A results page's bar filters its own page on a wide screen: no panel over the results.
  assert.match(js, /const paged = \(\) => Boolean\(page\) && \(!page\.hasAttribute\('data-discover'\) \|\| new URLSearchParams\(win\.location\.search\)\.has\('q'\)\);/);
  assert.match(js, /\} else if \(!paged\(\)\) openUnder\(input\);/);
  // Discover's bar opens the panel and Enter shows results; it filters live only once it shows results (§11).
  assert.match(readFileSync(new URL('../site/search.js', import.meta.url), 'utf8'), /const panelFirst = \(\) => !inline && HOME === '\/discover' && !state\.q;\n  const later = \(\) => \{\n    clearTimeout\(timer\);\n    if \(panelFirst\(\)\) return;/);
  const css = readFileSync(new URL('../shared/discover/menu.css', import.meta.url), 'utf8');
  assert.match(css, /\.ss\.ss-under\{position:fixed;[^}]*width:var\(--ss-w,520px\);[^}]*border-radius:var\(--r-card,12px\)/);
  assert.match(css, /\.ss-under \.ss-f\{display:none\}/);
  assert.doesNotMatch(css, /\.ss::backdrop\{background:rgba/, 'the page is never greyed');
  // The sheet's runtime follows whichever field drives it.
  const sheet = readFileSync(new URL('../shared/discover/search-sheet.js', import.meta.url), 'utf8');
  assert.match(sheet, /const use = \(i\) => \{[\s\S]*?\n    input = i;\n/);
  assert.match(sheet, /return \{\n    use,\n    remember: \(q\) => addRecent\(q\),/);
});

test("Juno's #434 nits: Esc keeps the query on a results page, and a results page's phone icon opens search with it selected", () => {
  const js = readFileSync(new URL('../shared/discover/search-field.js', import.meta.url), 'utf8');
  assert.match(js, /e\.key === 'Escape' && !d\.open && paged\(\)\) e\.preventDefault\(\)/);
  assert.match(js, /openFull\(\(new URLSearchParams\(win\.location\.search\)\.get\('q'\) \|\| ''\)\.trim\(\), null, true\)/);
  assert.match(js, /if \(pick\) own\.select\(\);/);
  const page = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /input\.value = '';\n\s*run\(''\);/);
});
