// One shell on every template (WS-52a, SPEC-SHELL §1; WS-53): every built page carries the one Reading Room header
// and footer, and nothing of the Gallery's navy band or the first site's header survives. The build fails here
// before a mismatch reaches a reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), 'utf8');
const ROLLBACK = process.env.STOA_GALLERY === '0' || process.env.STOA_READING_ROOM === '0';

// Not pages a reader browses: the search hop (a redirect) and the sign-in hand-off (a bare status page).
// The light sign-in page draws the app's sign-in form with the brand row only (SPEC-LIGHT-SIGN-IN §2; test/sign-in.test.mjs).
// The light club invite page is the same build (SPEC-LIGHT-JOIN; test/light-join.test.mjs), filled by the Worker.
// A member's Stoa invite page too (invite-only Stoa; test/invite-only.test.mjs).
const EXEMPT = new Set(['site/search/index.html', 'site/session/index.html', 'site/sign-in/index.html', 'site/_join/index.html', 'site/_join/gone/index.html', 'site/_invite/index.html', 'site/_invite/gone/index.html']);

function htmlFiles(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    const p = `${dir}/${name}`;
    if (statSync(join(root, p)).isDirectory()) htmlFiles(p, out);
    else if (name.endsWith('.html')) out.push(p);
  }
  return out;
}

test('every built page has the one header and the one footer, and no other', { skip: ROLLBACK }, () => {
  const pages = htmlFiles('site').filter((p) => !EXEMPT.has(p));
  assert.ok(pages.length > 2000, `${pages.length} pages`);
  const bad = [];
  for (const p of pages) {
    const html = read(p);
    const why = [];
    if ((html.match(/<header class="hd[ "]/g) || []).length !== 1) why.push('header');
    if (!html.includes('<a class="logo" href="/" aria-label="StoaReads"><svg class="wm"') || (html.match(/id="wm-p"/g) || []).length !== 1) why.push('wordmark');
    if (!html.includes('<footer class="ft">\n      <div class="ft-in"><a class="logo" href="/" aria-label="StoaReads"><svg class="wm"')) why.push('footer');
    if (/class="site-header|class="site-footer|class="hd-menu|id="sheet-menu"/.test(html)) why.push('an old header or footer');
    if (/content="#0f1b3d"|content="#161b2c"/.test(html)) why.push('navy theme colour');
    if (/class="crumbs"|aria-label="Breadcrumb"/.test(html)) why.push('a breadcrumb');
    if (/Not yet ranked/.test(html)) why.push('"Not yet ranked"');
    // Night 1 (Juno): no "Pick" badge (an Editorial-pick vestige, WS-29), no "Picks only" filter, no "Books" back link.
    if (/class="pick-mark"|>Pick<\/span>/.test(html)) why.push('a "Pick" badge');
    if (/Picks only/.test(html)) why.push('"Picks only"');
    if (/<p class="kicker"><a href="\/books">Books<\/a><\/p>/.test(html)) why.push('a "Books" back link');
    if (/<header class="hd/.test(html) && !/\/css\/(reading-room|shell)\.css/.test(html)) why.push('no shell styles');
    if (why.length) bad.push(`${p}: ${why.join(', ')}`);
  }
  assert.deepEqual(bad.slice(0, 20), [], `${bad.length} page(s) off the shell`);
});

test('shell.css draws the header and footer with reading-room.css’s own rules', () => {
  const room = read('site/css/reading-room.css');
  const shell = read('site/css/shell.css');
  const block = (css, from, to) => css.slice(css.indexOf(from), css.indexOf(to, css.indexOf(from)));
  const header = block(room, '/* Header */\n', '\n/* shared:site-header end */');
  assert.ok(header.length > 1000);
  assert.ok(shell.includes(header), 'header rules match home');
  const footer = block(room, '/* Footer */\n', '\n.wrap{');
  assert.ok(shell.includes(footer), 'footer rules match home');
  // No navy band: Gallery's band and accents take the Reading Room palette on every Gallery page.
  assert.match(shell, /html\.gx\{[^}]*--page:#fbfbf9;--band:#fbfbf9;/);
  assert.match(shell, /html\.gx\{--button:#2f44b5;/, "the first site's filled button is the one --fill too (Juno, design pass item 7)");
  assert.match(shell, /--band-saved:#2c6e5f/);
});

test('a book shows the same proof line on home as on its own page (WS-53 hooks)', { skip: ROLLBACK }, () => {
  const home = read('site/index.html');
  const cards = [...home.matchAll(/data-book-id="([^"]+)" data-proof="([^"]*)"/g)];
  assert.ok(cards.length > 20, `${cards.length} cards`);
  let checked = 0;
  for (const [, id, proof] of cards) {
    const href = new RegExp(`data-book-id="${id}"[^>]*>\\s*<a href="(/book/[^"]+)"`).exec(home)?.[1] || `/book/${id}`;
    let page;
    try {
      page = read(`site${href}/index.html`);
    } catch {
      continue;
    }
    const art = /<article [^>]*data-book-id="([^"]+)" data-proof="([^"]*)"/.exec(page);
    assert.ok(art, `${href}: no hooks`);
    // Home v2's tech builders rail rotates its lead (Juno, #693): the same people and count, another verified lead the
    // page's Recommended by section lists. Every other card says exactly what its page says.
    const lead = /^Recommended by (.+?) and (\d+ more|[^]+)$/;
    const [a, b] = [lead.exec(proof), lead.exec(art[2])];
    const plain = (t) => t.replace(/&#39;|&#x27;|’/g, "'").replace(/&amp;/g, '&');
    const listed = new Set([...page.matchAll(/class="rb-n"[^>]*>([^<]+)</g)].map((m) => plain(m[1])));
    if (art[2] !== proof && a && b && a[2] === b[2] && /\d+ more/.test(a[2])) assert.ok(listed.has(plain(a[1])), `${id}: ${a[1]} isn't in its page's Recommended by`);
    else assert.equal(art[2], proof, `${id}: home and its page disagree`);
    checked++;
  }
  assert.ok(checked > 10, `${checked} checked`);
});

test('a cover title never splits a word: no break-word or hyphens on the block, and three fixed steps (Juno, N2-pre-2)', async () => {
  for (const f of ['site/css/gallery.css', 'site/css/reading-room.css']) {
    const css = read(f);
    for (const m of css.matchAll(/\.cv-none b\s*\{[^}]*\}/g)) assert.doesNotMatch(m[0], /break-word|hyphens:\s*auto|break-all/, `${f}: ${m[0]}`);
    assert.ok(css.includes('.cv-box .cv-none b{font-size:15cqi;-webkit-line-clamp:5}'), `${f}: L step, 5 lines`);
    assert.ok(css.includes('.cv-box .cv-none b.cv-m{font-size:11.5cqi}.cv-box .cv-none b.cv-s{font-size:9cqi}.cv-box .cv-none b.cv-hy{-webkit-hyphens:auto;hyphens:auto;overflow-wrap:anywhere}'), `${f}: M, S, hyphens`);
    assert.ok(css.includes('@supports (hyphenate-limit-chars:10 4 4){.cv-box .cv-none b.cv-hy{hyphenate-limit-chars:10 4 4}}'), `${f}: 4 letters either side`);
    assert.doesNotMatch(css, /b\.fit[1-5x]/, `${f}: the old six-step scale is gone`);
  }
  const { coverStep, mainTitle } = await import('../scripts/cover-tone.mjs');
  assert.equal(coverStep('SPQR'), 'cv-l');
  assert.equal(coverStep('Thinking in Bets'), 'cv-l');
  assert.equal(coverStep('Bloodlands'), 'cv-m');
  assert.equal(coverStep('Superforecasting'), 'cv-s');
  assert.equal(coverStep('Pneumonoultramicroscopicsilicovolcanoconiosis'), 'cv-s cv-hy');
  assert.equal(mainTitle('How to Live: A Life of Montaigne'), 'How to Live');
  const js = await import('../site/cover-box.js');
  assert.equal(js.mainTitle('King: A Life'), 'King');
  assert.ok(['cv-l', 'cv-m', 'cv-s', 'cv-s cv-hy'].includes(js.coverStep('Superforecasting')));
});

test('a cv-hy title breaks a word too long for the cover at any point with 3 letters either side; the rest stay whole (app PR 268)', async () => {
  for (const mod of ['../scripts/cover-tone.mjs', '../site/cover-box.js']) {
    const { softHyphens } = await import(mod);
    const pieces = (t) => softHyphens(t).split('\u00AD');
    assert.equal(softHyphens('Internationalization').replaceAll('\u00AD', ''), 'Internationalization', mod);
    assert.equal(pieces('Internationalization')[0], 'Int', mod);
    assert.equal(pieces('Internationalization').at(-1), 'ion', mod);
    assert.equal(pieces('Internationalization').length, 16, mod);
    assert.equal(softHyphens('The Power Broker'), 'The Power Broker', mod);
    assert.equal(softHyphens('Sapiens'), 'Sapiens', mod);
    // A run that fits once broken at its own hyphen is left alone.
    assert.equal(softHyphens('The Counter-Revolution of Science'), 'The Counter-Revolution of Science', mod);
    assert.equal(softHyphens('Anarcho-syndicalism'), 'Anarcho-syndicalism', mod);
  }
});

test('no typeset cover title draws under 12px, and every built title fits its step in 5 lines (Juno, WS-63 N2-pre-2)', { skip: ROLLBACK }, async () => {
  const { coverStep, coverFit, coverLines, mainTitle, COVER_STEPS, COVER_LINES } = await import('../scripts/cover-tone.mjs');
  const cqi = Object.fromEntries(COVER_STEPS);
  for (const f of ['site/css/gallery.css', 'site/css/reading-room.css']) {
    const css = read(f);
    // Each step is hidden below the width where it would draw under 12px.
    const hide = { 'cv-l': Number(/@container \(max-width:([\d.]+)px\)\{\.cv-box \.cv-none b\{visibility:hidden\}\}/.exec(css)[1]) };
    for (const m of css.matchAll(/@container \(max-width:([\d.]+)px\)\{\.cv-box \.cv-none b\.(cv-[ms])\{visibility:hidden\}\}/g)) hide[m[2]] = Number(m[1]);
    for (const [k, size] of Object.entries(cqi)) assert.ok((size * (hide[k] + 0.01)) / 100 >= 12, `${f} ${k}: shown under 12px (hidden only to ${hide[k]}px)`);
  }
  const titles = new Map();
  for (const p of htmlFiles('site').slice(0, 4000)) for (const m of read(p).matchAll(/<span class="cv-none"[^>]*><b class="([^"]+)">([^<]+)<\/b>/g)) titles.set(m[2].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replaceAll('\u00AD', ''), [m[1], m[2]]);
  assert.ok(titles.size > 200, `${titles.size} titles`);
  for (const [t, [cls, raw]] of titles) {
    // Soft hyphens only on a title that needs them (app PR 268 parity).
    if (raw.includes('\u00AD')) assert.ok(cls.includes('cv-hy'), `"${t}" soft hyphens only with cv-hy`);
    assert.equal(mainTitle(t), t, `"${t}" shows its main title only`);
    // The step, then the small covers' fit class when the longest word needs one (R3-93 follow-up).
    assert.equal(cls, coverStep(t) + coverFit(t), `"${t}"`);
    const step = cls.split(' ')[0];
    if (!cls.includes('cv-hy')) assert.ok(coverLines(t, cqi[step]) <= COVER_LINES, `"${t}" at ${step}`);
  }
});

test('a short rail never widens the page on a phone: rails drop their bleed only from 900 px (Vera #284)', () => {
  const shell = read('site/css/shell.css');
  const outside = shell.replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*[^{}]*\}/g, '');
  assert.doesNotMatch(outside, /\.rail\.few\{[^}]*overflow:visible/);
  // From 900 every rail, .few included, drops its bleed (Juno, PR 396).
  assert.match(shell, /@media \(min-width:900px\)\{\.gx \.rail\{margin-right:0;padding-right:0\}\}/);
});

test('search rows carry the one status control (F3, was Save and I’ve read it, C11), and the open rating block keeps its 44 px targets in overhang', () => {
  const js = read('site/search.js');
  assert.match(js, /save\.href = `\/save\/\$\{encodeURIComponent\(b\.id\)\}\?from=\$\{HOME\}`/);
  assert.doesNotMatch(js, /\/finished\//);
  assert.match(js, /const HOME = [^\n]*\/discover[^\n]*: '\/browse';/);
  assert.match(js, /el\('div', 'rs-sv sv-ri'\)/);
  for (const f of ['site/css/reading-room.css', 'site/css/gallery.css'])
    assert.ok(read(f).includes('.ri-wrap:has(.ri-stars) .ri-done,.ri-tools .ri-link{min-height:20px;padding-top:12px;padding-bottom:12px;margin-top:-12px;margin-bottom:-12px}'), f);
});

test('search rows title in the row font, the Sort control fits a phone, and a book title keeps its descenders (Juno and Vera, #286)', () => {
  assert.match(read('site/css/reading-room.css'), /\.rs-tx h2\{font:600 17px\/24px 'Public Sans','Public Sans Fallback',sans-serif;letter-spacing:0\}/);
  assert.match(read('site/search.js'), /menu\('Sort', 'sort', sorts\.map/);
  assert.ok(read('site/css/shell.css').includes('.gx .bk h1{padding-bottom:.12em;margin-bottom:-.12em}'));
});

test('a section’s See all never wraps (Juno #289)', () => {
  assert.ok(read('site/css/shell.css').includes('.gx .sec-h{align-items:baseline}.gx .sec-h .lnk{flex:none;white-space:nowrap}'));
});

test('Night 1: the Society preview uses the shared book row, prize rows put the status under the byline', { skip: ROLLBACK }, () => {
  // N1-1: the §7.3 row (cover, title, byline, proof, Save and I've read it) under a Newsreader h2, no bullets.
  const soc = read('site/society/index.html');
  assert.match(soc, /<h2 class="sh soc-ed" id="soc-ed">Edition \d+, week of /);
  assert.match(soc, /<ul class="rank soc-list" aria-labelledby="soc-ed"><li class="brow"/);
  assert.match(read('site/css/reading-room.css'), /\.rank\{list-style:none;/);
  // N1-4: cover, title, "Author, year", the status line, then the counted proof (or none), then actions.
  const prizes = readdirSync(join(root, 'site/prize')).filter((d) => !d.includes('.'));
  let rows = 0;
  for (const d of prizes) {
    for (const [row] of read(`site/prize/${d}/index.html`).matchAll(/<li class="row">[\s\S]*?<\/li>/g)) {
      const st = row.indexOf('<p class="row-meta st">');
      if (st < 0) continue;
      rows++;
      assert.ok(row.indexOf('<p class="by">') < st, `${d}: status under the byline`);
      // R3-4 (Juno): the one line is this prize's result and year; no proof line from another prize.
      assert.ok(!row.includes('<p class="tr">'), `${d}: no second proof line`);
      assert.match(row.slice(st), /^<p class="row-meta st">(Won|Finalist|Shortlisted|Longlisted), \d{4}<\/p>/, d);
    }
  }
  assert.ok(rows > 50, `prize rows: ${rows}`);
});

test('/open-source goes to the public repo (owner, Dec 20; was /about, N1-6), and Privacy does not call Stoa open source', () => {
  // The old site (rollback) still builds the page, so only the Gallery redirects it.
  if (!ROLLBACK) {
    const redirects = read('site/_redirects');
    assert.match(redirects, /^\/open-source https:\/\/github\.com\/stoa-reads\/stoa 302$/m);
    assert.match(redirects, /^\/open-source\/ https:\/\/github\.com\/stoa-reads\/stoa 302$/m);
  }
  const privacy = read('pages/privacy.html');
  assert.doesNotMatch(privacy, /StoaReads is a small, free, open source project|Stoa is open source/);
});
