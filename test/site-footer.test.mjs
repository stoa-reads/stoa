// UX-14: every page in the mode ends in the same footer, from one shared partial (shared/discover/site-footer.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { siteFooter } from '../shared/discover/site-footer.mjs';
import { readingRoomFooter } from '../scripts/reading-room.mjs';
import { gradesOn } from '../scripts/grade.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const GALLERY_ONLY = process.env.STOA_GALLERY === '0';

test('the footer partial: the wordmark, the line, and About, Help, Privacy, Terms, Contact and Open source', () => {
  const f = siteFooter();
  assert.match(f, /^    <footer class="ft">/);
  for (const href of ['/', '/about', '/help', '/privacy', '/terms', 'mailto:hello@stoareads.app', 'https://github.com/stoa-reads/stoa']) assert.ok(f.includes(`href="${href}"`), href);
  // With grades on (a stoa-grades file), "How Stoa grades" follows About.
  assert.ok(readingRoomFooter().startsWith(siteFooter({ grades: gradesOn() })));
});

test('built pages, sign-in and join all end in the shared footer, never the old "Help and privacy" one', { skip: GALLERY_ONLY }, () => {
  const f = siteFooter({ grades: gradesOn() });
  for (const p of ['site/index.html', 'site/about/index.html', 'site/me/shelf/index.html', 'site/404.html', 'site/sign-in/index.html', 'site/_join/index.html']) {
    if (!existsSync(new URL(`../${p}`, import.meta.url))) continue;
    const html = read(p);
    assert.ok(html.includes(f), p);
    assert.doesNotMatch(html, /class="site-footer"|Help and privacy/, p);
  }
});

test('the footer rules are spliced from shared/discover/site-footer.css, and a short page still ends at the fold (Juno)', () => {
  const css = read('shared/discover/site-footer.css');
  assert.match(css, /body > \.hd ~ main\{min-height:calc\(100svh - 89px\)\}/);
  for (const f of ['site/css/reading-room.css', 'site/css/shell.css']) assert.ok(read(f).includes(`/* shared:site-footer start (shared/discover/site-footer.css; edit it there) */\n${css}/* shared:site-footer end */`), f);
});

test('Help is the app\'s page, reached through the one-site Worker, so the footer link works while ONE_SITE is on (turning it off breaks /help; see the rollback README)', () => {
  const w = read('worker/one-site.js');
  assert.match(w, /\|help\|/);
});
