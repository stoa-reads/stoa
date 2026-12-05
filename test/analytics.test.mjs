// DR-20: stoareads.com keeps Cloudflare Web Analytics, and the privacy page says so.
// The CSP lets in only what the beacon needs, and the copy and the CSP move together: if the beacon
// goes, the policy line goes; if the policy line goes, the beacon can't load.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = fileURLToPath(new URL('../site', import.meta.url));
const read = (p) => readFileSync(join(site, p), 'utf8');
const BEACON_SCRIPT = 'https://static.cloudflareinsights.com';
const BEACON_REPORT = 'https://cloudflareinsights.com';

const csp = () => {
  const line = read('_headers').match(/Content-Security-Policy: ([^\n]+)/)[1];
  return Object.fromEntries(line.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
};

test('the CSP allows the beacon and nothing else new: one script host, one report host', () => {
  const p = csp();
  assert.deepEqual(p['script-src'], ["'self'", BEACON_SCRIPT]);
  assert.deepEqual(p['connect-src'], ["'self'", 'https://stoareads.app', BEACON_REPORT]);
  assert.ok(!p['script-src'].some((s) => /unsafe|\*/.test(s)), 'no inline or wildcard scripts');
});

test('the privacy page names Cloudflare Web Analytics because the CSP lets it run', () => {
  const html = read('privacy/index.html');
  const allowed = csp()['script-src'].includes(BEACON_SCRIPT);
  assert.equal(/Cloudflare Web Analytics/.test(html), allowed, 'privacy wording and CSP must agree');
  if (allowed) assert.match(html, /no cookies and uses no local storage/);
});

test('no page claims the site has no analytics or no trackers while the beacon is allowed', () => {
  if (!csp()['script-src'].includes(BEACON_SCRIPT)) return;
  const claims = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.html')) {
        const text = readFileSync(p, 'utf8');
        for (const re of [/don[’']t use analytics/i, /no analytics/i, /ads (and|or) trackers/i, /<dt>Analytics<\/dt><dd>None/i])
          if (re.test(text)) claims.push(`${p.slice(site.length)}: ${re}`);
      }
    }
  })(site);
  assert.deepEqual(claims, []);
});
