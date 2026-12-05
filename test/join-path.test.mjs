import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../site/', import.meta.url).pathname;
const pages = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? pages(p) : f.endsWith('.html') ? [p] : [];
  });
const EXPLORE = 'href="/explore"'; // one site (R3-39): this site's own path

// F1: someone who wants to join a club (not start one) and has no invite had no next step on the site.
test('every page footer links to Explore, next to Start a club', () => {
  for (const p of pages(root)) {
    const html = readFileSync(p, 'utf8');
    // The old footer's pair; a Gallery page links Explore from /clubs instead (WS-19).
    if (!html.includes('<li><a href="/start">Start a club</a></li>') || html.includes('/css/gallery.css')) continue;
    assert.ok(html.includes(`<li><a href="/start">Start a club</a></li>\n              <li><a ${EXPLORE}>Explore clubs</a></li>`), `${p} footer`);
  }
});

