// A link someone shared never breaks: every address the sitemap has ever listed is still a page, or
// a permanent redirect to one. data/published-urls.txt only grows; this test adds today's sitemap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { builtPages, publishable } from '../scripts/sitemap.mjs';
import { rules, redirect as go } from './redirect-rules.mjs';
import { GALLERY_SITE } from './mode.mjs';

// A redirect lands on a page: its path, without the query a page reads (/browse?sort=new is /browse).
const redirect = (p) => { const r = go(p, all); return r && [r[0].split('?')[0], r[1]]; };

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const published = read('data/published-urls.txt').split('\n').filter((l) => l.startsWith('/'));
const all = rules();
// Clubs left .com in WS-23: their pages go to the app, the one other site a published address may end on. That
// one is a 302, never a 301, because ONE_SITE serves club pages here again and browsers keep a 301 for good.
// The old /open-source page now goes to the public repo (Dec 20), also by 302 (it was a 301 to /about before).
const APP_TARGETS = new Set(['https://stoareads.app/', 'https://github.com/stoa-reads/stoa']);
const ok = (r) => r && ((r[1] === '301' && live().has(r[0])) || (GALLERY_SITE && APP_TARGETS.has(r[0]) && r[1] === '302'));
let pages;
const live = () => (pages ||= new Set(builtPages()));

test('every address ever published is a page or a 301 to a page (or the clubs\' 302 to the app)', () => {
  const broken = published.filter((p) => !live().has(p) && !ok(redirect(p)));
  assert.deepEqual(broken, [], 'add a 301 in site/_redirects for each');
});

test("today's sitemap and catalog addresses are all in data/published-urls.txt (npm run books adds them)", () => {
  const known = new Set(published);
  assert.deepEqual(publishable().filter((p) => !known.has(p)), []);
});

// Live after the flip (Vera, 2026-11-08), Cloudflare sent 127 old addresses through a generic /books/:subject
// rule instead of the more exact dynamic rule above it, onto a 404. So whatever order Cloudflare picks
// dynamic rules in, an address must land on the same page: either a static rule covers it, or every dynamic
// rule that matches it agrees, and each of those targets is a page.
test('no published address depends on which dynamic rule Cloudflare applies first', () => {
  const live = new Set(builtPages());
  const statics = new Set(all.filter(([f]) => !/[*:]/.test(f)).map(([f]) => f));
  const dyn = all.filter(([f]) => /[*:]/.test(f));
  const bad = [];
  for (const p of published) {
    if (live.has(p) || statics.has(p)) continue;
    const ends = new Set(dyn.map((r) => go(p, [r])).filter(Boolean).map(([to]) => to.split('?')[0]));
    if (ends.size > 1 || [...ends].some((to) => !live.has(to))) bad.push(`${p} -> ${[...ends].join(' | ')}`);
  }
  assert.deepEqual(bad, []);
});

test('every page the old site built before the flip is in data/published-urls.txt (its filters and pages too)', () => {
  for (const p of ['/books/biography/f/12m', '/books/biography/page/2', '/books/new/history', '/books/novels/things-fall-apart']) assert.ok(published.includes(p), p);
});
