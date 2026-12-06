// Lever 2b: a member's club page draws from styles-club.css, styles.css without the rules no club page draws on its
// first paint (scripts/club-css.js), and app.js adds the full styles.css right after it once the page is drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';
import { readRules, selectorKey, stripComments } from '../scripts/css-rules.js';
import { clubCss, clubCssNow, clubModules, clubWords, KEEP } from '../scripts/club-css.js';
import { CLUB_CSS, withShare } from '../src/share.js';

const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const styles = pub('styles.css');
const club = pub('styles-club.css');
const unused = JSON.parse(readFileSync(new URL('../scripts/club-css-unused.json', import.meta.url), 'utf8'));
const flat = (rules, inMedia = null) =>
  rules.flatMap((r) => (r.rules ? flat(r.rules, r.prelude) : [{ ...r, media: inMedia, key: selectorKey(r.prelude) }]));

test("styles-club.css is made from today's styles.css (npm run asset-version makes it)", () => {
  assert.equal(club, clubCssNow(), 'public/styles-club.css is out of date: run npm run asset-version');
  assert.match(readFileSync(new URL('../scripts/asset-version.js', import.meta.url), 'utf8'), /clubCssNow\(\)/);
});

test('the reader sees every rule of styles.css, and nothing else is in it', () => {
  // Every character outside a comment belongs to a rule or is space between them.
  const rules = readRules(styles);
  let rest = styles;
  for (const r of [...rules].reverse()) rest = rest.slice(0, r.start) + rest.slice(r.end);
  assert.equal(stripComments(rest).trim(), '');
  assert.ok(rules.length > 1000);
  // Braces in strings and comments don't count.
  assert.deepEqual(
    readRules('/* { */ a { content: "}" } @media (x) { b { c: d } }').map((r) => r.prelude),
    ['a', '@media (x)'],
  );
});

test("the club sheet keeps styles.css's rules in their order, and leaves out only listed ones", () => {
  const all = flat(readRules(styles));
  const kept = flat(readRules(club));
  // An ordered subset: each kept rule is found after the one before it.
  let at = 0;
  for (const k of kept) {
    const i = all.findIndex((r, n) => n >= at && r.key === k.key && r.media === k.media);
    assert.ok(i >= 0, `${k.key} in order`);
    at = i + 1;
  }
  const drop = new Set(unused);
  for (const r of all) {
    const left = !kept.some((k) => k.key === r.key && k.media === r.media);
    if (!left) continue;
    assert.equal(r.kind, 'style', `${r.prelude} is a rule`);
    assert.ok(drop.has(r.key), `${r.key} is on the unused list`);
    assert.ok(!KEEP.test(r.prelude), `${r.key} is not focus, hover, a sheet, dialog, menu or toast (Atlas)`);
    assert.ok(!/prefers-reduced-motion|forced-colors|pointer|hover|print/.test(r.media || ''), `${r.key} media`);
  }
  // Font faces and keyframes always stay.
  assert.equal((club.match(/@font-face/g) || []).length, (styles.match(/^@font-face/gm) || []).length);
  assert.equal((club.match(/@keyframes/g) || []).length, (styles.match(/^@keyframes/gm) || []).length);
  // And it is much smaller, as sent.
  const sent = (t) => brotliCompressSync(Buffer.from(t)).length;
  assert.ok(sent(club) < sent(styles) / 2, `${sent(club)} of ${sent(styles)} bytes`);
});

test("a class a club page's own code names keeps its rules, even if the sweep never drew it (Vera, #472)", () => {
  const files = clubModules().map((f) => f.replace(/.*\/public\//, ''));
  for (const f of ['app.js', 'club-pages.js', 'setup.js', 'gatherings.js', 'club-shelf3.js']) assert.ok(files.includes(f), f);
  for (const f of ['discover.js', 'reading.js', 'me.js', 'taste.js']) assert.ok(!files.includes(f), `${f} is not a club page`);
  // A new club's "Get your club going" card: never drawn on the sweep's clubs.
  for (const sel of ['.setup-head', '.setup-body', '.setup-count', '.setup-mark']) {
    assert.ok(unused.includes(sel), `${sel} was on the sweep's list`);
    assert.ok(new RegExp(`^\\${sel}\\b`, 'm').test(club), `${sel} kept`);
  }
  const named = clubWords(['h("p", { class: "x-one" })', 'cls = `stage-${n}`']);
  assert.ok(named('x-one') && named('stage-2') && !named('x-two'));
  assert.match(clubCss('.x-one { a: 1 }\n.x-two { a: 2 }', ['.x-one', '.x-two'], named), /^\.x-one \{/m);
  assert.doesNotMatch(clubCss('.x-one { a: 1 }\n.x-two { a: 2 }', ['.x-one', '.x-two'], named), /x-two/);
});

test("a rule the list doesn't know stays in", () => {
  const css = '.a { x: 1 }\n.b:hover { x: 2 }\n.new { x: 3 }\n@media (max-width: 1px) { .a { y: 1 } .new { y: 2 } }';
  const out = clubCss(css, ['.a', '.b:hover']);
  assert.doesNotMatch(out, /\.a \{/);
  assert.match(out, /\.b:hover/, 'hover stays (Atlas)');
  assert.match(out, /^\.new \{ x: 3 \}$/m);
  assert.match(out, /@media \(max-width: 1px\) \{\n {2}\.new \{ y: 2 \}\n\}/);
});

test("only a member's club page draws from it; app.js then adds styles.css right after it", () => {
  const shell = pub('index.html');
  const card = { title: 't', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 's' };
  const HOSTED = { SITE_URL: 'https://stoareads.com' };
  const link = (f) => `<link rel="stylesheet" href="/${f}" />`;
  const member = withShare(shell, card, HOSTED, { signedIn: true, clubMember: true, clubName: 'Elm', path: '/club' });
  assert.equal(CLUB_CSS, 'styles-club.css');
  assert.ok(member.includes(link(CLUB_CSS)) && !member.includes(link('styles.css')));
  for (const html of [
    withShare(shell, card, HOSTED, { signedIn: false, path: '/club' }),
    withShare(shell, card, HOSTED, { signedIn: true, clubMember: false, path: '/settings' }),
    withShare(shell, card, { ...HOSTED, HOME_CLUB: 'x' }, { signedIn: true, clubMember: true, path: '/' }),
    withShare(shell, card, {}, { signedIn: true, clubMember: true, path: '/club' }),
  ])
    assert.ok(html.includes(link('styles.css')) && !html.includes(CLUB_CSS));
  const app = pub('app.js');
  assert.match(
    app,
    /sheet\('styles-club\.css'\) && !sheet\('styles\.css'\)\s*\?\s*\[addSheet\('styles\.css', \{ after: sheet\('styles-club\.css'\) \}\)\]/,
  );
  assert.match(app, /if \(after\) after\.after\(link\);/);
  assert.match(pub('sw.js'), /'\/styles-club\.css',/);
});
