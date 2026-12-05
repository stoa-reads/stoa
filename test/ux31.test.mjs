// UX-31 (Juno): signed out, the phone menu's Create free account is the primary filled button (Juno on #548), not a muted line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { siteHeader } from '../shared/discover/site-header.mjs';

test('UX-31: Create free account in the phone menu is a button', () => {
  assert.match(siteHeader({ app: '' }), /<div class="pm-ft"><a class="pm-join" href="\/start" data-signed-out-only>Create free account<\/a>/);
  const css = fs.readFileSync(new URL('../shared/discover/menu.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.hd .pm-ft a.pm-join{align-self:flex-start;justify-content:center;margin:4px 0 8px;padding:0 18px;border:0;border-radius:var(--r-control,8px);background:var(--acc,var(--accent));font-weight:600;color:var(--acc-ink,var(--on-accent))}'));
});
