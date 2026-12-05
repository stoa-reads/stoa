import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../site/start.js', import.meta.url), 'utf8');

// WS-23: /start is the reading-list sign-up. A new account lands on Home, never "Name your club".
test('the sign-up form never sends a new reader to start a club', () => {
  assert.doesNotMatch(js, /intent = 'start'|next=start/);
  assert.match(js, /start\?intent=signup\$\{saving \? `&\$\{saving\.kind\}=\$\{saving\.id\}` : society \? '&next=society' : ''\}/);
  assert.match(js, /const kind = read \? 'read' : finished \? 'finished' : 'save';/);
  // The one other "next": the Stoa Society preview's Join, which lands on the app's /society (SPEC-SOCIETY.md §3).
  assert.match(js, /else if \(society\) data\.society = true;/);
});

// V-002: saving a book from /books sends the book along instead, so the app saves it after sign-up.
test('the sign-up form carries a book being saved, checked against the book list', () => {
  assert.match(js, /else if \(saving\) data\.save = saving\.id;/);
  assert.match(js, /\/\^\[a-z0-9-\]\{1,80\}\$\/\.test\(id\)/);
  // The book list is the site's search index (one row per built book page).
  assert.match(js, /fetch\('\/search-index\.json'\)/);
});

// S-005: "Read with a club" sends the book along as read=, so the app starts a club with it.
test('the sign-up form carries a book to start a club with, and shows it', () => {
  assert.match(js, /if \(saving\?\.read\) data\.read = saving\.id;/);
  assert.match(js, /query\.get\('read'\)/);
  assert.match(js, /'Read ', em, ' with a club\.'/);
  assert.match(js, /card\.className = 'start-book'/);
  assert.match(js, /\$\{APP\}\/\$\{kind\}\/\$\{saving\.id\}/);
});

// WS-36: "I've read it" signed out sends /start?finished=<id>; after sign-up the app's /finished/<id> marks it read.
test('the sign-up form carries a book to mark as read, in Juno\u2019s words', () => {
  assert.match(js, /else if \(saving\?\.finished\) data\.finished = saving\.id;/);
  assert.match(js, /'Mark ', em, ' as read\.'/);
  assert.match(js, /'A free Stoa account keeps track of what you\u2019ve read, here and in the app\.'/);
  assert.match(js, /'Sign in and mark it read'/);
});

// QA1-04: on a tall desktop page an error under the fold is brought into view.
test('an error on the sign-up form is scrolled into view when it is below the fold', () => {
  assert.match(js, /if \(isError && status\.getBoundingClientRect\(\)\.bottom > innerHeight\)/);
  assert.match(js, /status\.scrollIntoView\(/);
});

// Juno's copy (WS-23): the save variant names the book and says it's saved straight away.
test('the save variant of the start page describes saving, not naming a club', () => {
  assert.match(js, /\['Save ', em, ' to your reading list\.'\]/);
  assert.match(js, /'Create a free account and it’s saved straight away\.'/);
});

// WS-23: the sign-in link sits under "Create free account" and goes to the app's sign-in, not to a club.
test('the start page is a reading-list sign-up with a plain sign-in link under the button', () => {
  const html = readFileSync(new URL('../site/start/index.html', import.meta.url), 'utf8');
  assert.match(html, /<h1 id="title">Keep a reading list<\/h1>/);
  assert.match(html, /<button class="button" type="submit" disabled>Create free account<\/button>\n\s*<p class="small signin-line">Already have an account\? <a href="\/login" data-signin>Sign in<\/a><\/p>/);
  // Clubs only as the header's one-site entry (WS-57), never on the page itself.
  assert.doesNotMatch(html.replace(/<span class="hd-dm hd-cm" data-signed-in-only><a href="\/clubs">Clubs<\/a><button class="hd-dm-b" type="button" aria-expanded="false" aria-controls="cm" aria-label="Your clubs" data-one-only>[\s\S]*?<\/button><div class="dm cm" id="cm" hidden><\/div><\/span>|<div class="pm-cl" data-signed-in-only><a class="pm-a" href="\/clubs">Clubs<\/a><button class="pm-cb" type="button" aria-expanded="false" aria-controls="pmc" aria-label="Your clubs" data-one-only><\/button><\/div><div class="pm-cm cm" id="pmc" hidden><\/div>|<a (?:class="pm-a" )?href="\/explore" data-signed-out-only>Clubs<\/a>/g, ''), /club|\/guide/i);
  // A sign-up page isn't a discovery page: out of the sitemap.
  assert.match(html, /<meta name="robots" content="noindex" \/>/);
});

test('S-I02: a server error about a field moves focus to that field', () => {
  const js = readFileSync(new URL('../site/start.js', import.meta.url), 'utf8');
  assert.match(js, /pointAt\(fieldFor\(e\.message\)\)/);
  assert.match(js, /\/email\/i\.test\(message\)\) return form\.elements\.email/);
  assert.match(js, /\/password\/i\.test\(message\)\) return form\.elements\.password/);
});

test('S-A06: a new attempt clears the last error before checking the form', () => {
  const js = readFileSync(new URL('../site/start.js', import.meta.url), 'utf8');
  const clear = js.indexOf("status.textContent = '';");
  assert.ok(clear > 0 && clear < js.indexOf('form.reportValidity()'));
});

// S-A07: "Create an account" on a public club's page comes here as ?club=<id>; the person came to join it.
test('S-A07: /start?club= says it is for joining, sends the club along and signs in to the club', () => {
  assert.match(js, /\/\^\[A-Za-z0-9\]\{6,40\}\$\/\.test\(startQuery\.get\('club'\) \|\| ''\)/);
  assert.match(js, /else if \(joining\) data\.club = joining;/);
  assert.match(js, /signIn\.href = `\$\{APP\}\/explore\/\$\{joining\}`;/);
  assert.match(js, /textContent = 'Join the club\.'/);
  // A book in the address wins: save= and read= keep working as before.
  assert.match(js, /!startQuery\.get\('save'\) && !startQuery\.get\('read'\)/);
});

test('each /start field keeps 16 px before the next label, even under the reading-room shell (Nt6-J1, Juno)', () => {
  // .gx .card (book cards, shell.css) sets row-gap:0 and also matches <form class="card">; the form's own rule must win.
  const css = readFileSync(new URL('../site/css/pages.css', import.meta.url), 'utf8');
  assert.match(css, /\.gx \.form-page form\.card \{\n  row-gap: var\(--s4\);\n\}/);
  assert.match(readFileSync(new URL('../site/css/core.css', import.meta.url), 'utf8'), /--s4: 16px;/);
});

test('/start, /kept and /changelog set in the one type system: Newsreader 500 and Public Sans 400/600, no Literata or Inter (SPEC-TYPE-SYSTEM)', () => {
  const core = readFileSync(new URL('../site/css/core.css', import.meta.url), 'utf8');
  const faces = [...core.matchAll(/url\('\/fonts\/([a-z0-9-]+)\.woff2'\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(faces, ['newsreader-latin-500-normal', 'public-sans-latin-400-normal', 'public-sans-latin-600-normal']);
  assert.doesNotMatch(core, /Literata|'Inter'/);
  for (const f of ['core', 'pages', 'books', 'home']) {
    const css = readFileSync(new URL(`../site/css/${f}.css`, import.meta.url), 'utf8');
    for (const m of css.matchAll(/font: (\d+) [^;]*var\(--(display|ui)\)/g)) assert.ok(m[2] === 'display' ? m[1] === '500' : ['400', '600'].includes(m[1]), `${f}.css: ${m[0]}`);
  }
  for (const p of ['start', 'kept', 'changelog']) {
    const html = readFileSync(new URL(`../site/${p}/index.html`, import.meta.url), 'utf8');
    assert.doesNotMatch(html, /literata|inter\.woff2/);
    assert.match(html, /<link rel="preload" href="\/fonts\/newsreader-latin-500-normal\.woff2" as="font" type="font\/woff2" crossorigin \/>/);
  }
});

test('one filled primary on .com: #2F44B5 (dark #A8BBF0) for Want to read, save, ask and Create free account (Juno, design pass item 7)', () => {
  const css = (f) => readFileSync(new URL(`../site/css/${f}.css`, import.meta.url), 'utf8');
  assert.match(css('tokens'), /--fill: #2f44b5;[\s\S]*--fill: #a8bbf0;/);
  assert.match(css('gallery'), /\.band \.btn \{\n  background: var\(--fill\);/);
  assert.match(css('reading-room'), /^:root\{--fill:#2f44b5;/m);
  assert.match(css('reading-room'), /\.sv\{[^}]*background:var\(--fill\)/);
  assert.match(css('reading-room'), /\.ask-go\{[^}]*background:var\(--fill,var\(--acc\)\)/);
  assert.match(css('shell'), /html\.gx\{--button:#2f44b5;/);
  assert.match(css('shell'), /html\.gx\{--button:#a8bbf0;/);
});

test('a book page carries its cover credit at the foot, after the last row (Juno, design pass item 4)', () => {
  const html = readFileSync(new URL('../site/book/supercommunicators-duhigg/index.html', import.meta.url), 'utf8');
  if (!/<html[^>]*class="[^"]*\bgx\b/.test(html)) return; // the gallery-off build keeps the old book page
  const credit = html.indexOf('<p class="cover-credit">');
  assert.equal(html.split('<p class="cover-credit">').length, 2);
  assert.ok(credit > html.lastIndexOf('<section class="w sec') && credit < html.indexOf('</article>'));
});

test('a ranked row on /best opens its book from anywhere on the row, and its buttons stay on top (Juno, UX audit 2 U9)', () => {
  const rails = readFileSync(new URL('../shared/discover/rails.css', import.meta.url), 'utf8');
  assert.match(rails, /:is\(\.card,\.path li,\.rank li\) \.t-a::after\{content:"";position:absolute;inset:0\}/);
  assert.match(rails, /:is\(\.card,\.path li,\.rank li\) \.sv-ri\{position:relative;z-index:1\}/);
});

test('a book title is never clamped, and the subject and citation links get real targets without moving (Vera B VB1, VB3, VB6)', () => {
  const css = readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  const h1 = css.slice(css.indexOf('\n.bk h1 {'), css.indexOf('}', css.indexOf('\n.bk h1 {')));
  assert.doesNotMatch(h1, /line-clamp|overflow: hidden/);
  // The author and subject targets are each over 24 px and never overlap (Vera B on #564): padding, no negative margin.
  assert.match(css, /\.bk \.by a,\n\.bk \.subj-l a \{\n  display: inline-block;\n  padding: 4px 0;\n\}/);
  assert.match(css, /\.bk \.subj-l \{\n  margin-top: 4px;/);
  assert.match(css, /\.cite a \{\n[^}]*padding: 4px 0;\n  margin: -4px 0;/);
  const rails = readFileSync(new URL('../shared/discover/rails.css', import.meta.url), 'utf8');
  assert.doesNotMatch(rails.match(/\.rank \.by\{[^}]*\}/)[0], /nowrap|overflow:hidden/); // Today's book author wraps (VB2)
});

test('a title of more than four lines beside the cover is "tall": full width under the cover below 400 px (Juno on VB1)', async () => {
  const { titleFit } = await import('../scripts/gallery.mjs');
  assert.equal(titleFit('The History of Mary Prince, a West Indian Slave, Related by Herself'), 'tall');
  assert.equal(titleFit('Amnesty International and Human Rights Activism in Postwar Britain, 1945-1977'), 'long tall');
  assert.equal(titleFit('Thinking, Fast and Slow'), '');
  assert.equal(titleFit('Supercommunicators'), 'long wide');
  const css = readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(max-width: 399\.98px\) \{[\s\S]*?\.bk:has\(h1\.wide\),\n  \.bk:has\(h1\.tall\) \{\n    grid-template-areas:/);
  assert.match(css, /\.bk:has\(h1\.tall\) \{\n    align-items: start;/);
});

test('the search submit arrow takes the one fill, light and dark (Juno on #564)', () => {
  const css = readFileSync(new URL('../shared/discover/menu.css', import.meta.url), 'utf8');
  assert.match(css, /--sf-go:var\(--fill,#2f44b5\);--sf-go-ink:var\(--on-fill,#fff\);/);
  assert.match(css, /--sf-go:var\(--fill,#a8bbf0\);--sf-go-ink:var\(--on-fill,#0f1a3a\)\}\}/);
});
