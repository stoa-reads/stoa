// Covers never blank (sprint 3, DIRECTION §4): every cover box carries a typographic title block in its subject's
// tone under the real jacket, the same at build time and in the browser, and a jacket still loading fades in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const { TONES, toneOf, surnameOf, coverBox, subjectKey } = await import('../scripts/cover-tone.mjs');

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

test('thirteen subject tones, each AA (4.5:1) for the block text', () => {
  assert.equal(Object.keys(TONES).length, 13);
  for (const [k, hex] of Object.entries(TONES)) assert.ok(ratio('#f4f4f0', hex) >= 4.5, `${k} ${ratio('#f4f4f0', hex).toFixed(2)}`);
});

test('the tone follows the subject, through the old ids, and falls back to none', () => {
  assert.equal(subjectKey('biography'), 'lives');
  assert.equal(subjectKey('stoics'), 'philosophy');
  assert.equal(subjectKey('fiction'), null);
  assert.equal(toneOf({ subject: 'history' }), 'cvt-history');
  assert.equal(toneOf({ title: 'A title no catalog has, ever 9f2c' }), 'cvt-none');
});

test('the surname is the first author’s last name, never a suffix', () => {
  assert.equal(surnameOf('Mary Beard'), 'Beard');
  assert.equal(surnameOf('Martin Luther King Jr.'), 'King');
  assert.equal(surnameOf('Daniel Kahneman and Amos Tversky'), 'Kahneman');
  assert.equal(surnameOf(''), '');
});

test('a box with no jacket is the title block itself, named for screen readers; with one, the block sits under it', () => {
  const none = coverBox({ title: 'SPQR', by: 'Mary Beard', tone: 'cvt-history' });
  assert.match(none, /^<span class="cv-box cvt-history" role="img" aria-label="SPQR"><span class="cv-none" aria-hidden="true"><b class="cv-l">SPQR<\/b><i>Beard<\/i><em class="cv-ini">S<\/em><\/span><\/span>$/);
  const one = coverBox({ src: 'https://covers.openlibrary.org/b/id/1-M.jpg?default=false', title: 'SPQR', by: 'Mary Beard', tone: 'cvt-history' });
  assert.match(one, /^<span class="cv-box cvt-history"><span class="cv-none" aria-hidden="true">.*<\/span><img class="cv" [^>]*alt="Cover of SPQR"/);
  assert.doesNotMatch(one, /role="img"/);
});

test('the browser draws the same box for search rows, and fades a loading jacket in (motion only when allowed)', () => {
  const js = read('site/cover-box.js');
  for (const k of Object.keys(TONES)) assert.ok(js.includes(`'${k}'`), k);
  assert.match(read('site/search.js'), /import \{ coverBox, coverSrc \} from '\.\/cover-box\.js';/);
  const site = read('site/site.js');
  assert.match(site, /img\.classList\.add\('cv-wait'\)/);
  assert.match(site, /img\.fetchPriority === 'high'/, 'the page’s priority cover is never held back');
  const css = read('site/css/gallery.css');
  const motion = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference) {'));
  assert.match(motion.slice(0, 400), /\.cv-box > \.cv \{\n {4}transition: opacity 150ms ease;/);
  for (const k of [...Object.keys(TONES), 'none']) assert.match(css, new RegExp(`\\.cvt-${k} \\{`), k);
});

test('a built page has no cover box without its title block', { skip: process.env.STOA_GALLERY === '0' }, () => {
  const page = read('site/subject/history/index.html');
  const boxes = page.match(/<span class="cov cv-box[^"]*">/g) || [];
  const blocks = page.match(/<span class="cov cv-box[^"]*"(?: role="img" aria-label="[^"]*")?><span class="cv-none" aria-hidden="true">/g) || [];
  assert.ok(boxes.length > 5);
  assert.equal(blocks.length, page.match(/<span class="cov cv-box/g).length);
});
