// UX-AUDIT-2 PL17: a hover effect (underline, fan, lift, tint) only where a pointer can hover. On a phone, :hover sticks
// after a tap ("New and worth reading" stayed underlined on a phone), so every :hover rule sits under
// @media (hover: hover). :focus-visible is left as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*.css'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && !f.startsWith('test/') && !f.startsWith('app/') && existsSync(new URL(f, root))); // app/ has its own CSS rules

/** Every rule whose selector names :hover with no @media (hover: hover) above it, as "file: selector". */
export function stuckHover(css, file = '') {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const out = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '{') {
      const prelude = src.slice(start, i).split(/[;}]/).pop().trim();
      const hover = stack.some((p) => /@media[^{]*\(\s*hover\s*:\s*hover\s*\)/.test(p));
      if (!prelude.startsWith('@') && prelude.includes(':hover') && !hover) out.push(`${file}: ${prelude}`);
      stack.push(prelude);
      start = i + 1;
    } else if (c === '}') {
      stack.pop();
      start = i + 1;
    } else if (c === ';') start = i + 1;
  }
  return out;
}

test('PL17: every :hover rule in the site and shared CSS is under @media (hover: hover)', () => {
  assert.ok(tracked.length > 10, 'found the CSS files');
  const stuck = tracked.flatMap((f) => stuckHover(readFileSync(new URL(f, root), 'utf8'), f));
  assert.deepEqual(stuck, []);
});

test('PL17: the check catches a bare :hover and keeps :focus-visible outside', () => {
  assert.deepEqual(stuckHover('.a:hover{color:red}'), [': .a:hover']);
  assert.deepEqual(stuckHover('@media (max-width:900px){.a:hover{color:red}}'), [': .a:hover']);
  assert.deepEqual(stuckHover('@media (hover: hover) { .a:hover { color: red } }'), []);
  assert.deepEqual(stuckHover('@media (hover:hover) and (pointer:fine){@media (prefers-reduced-motion:reduce){.a:hover{x:y}}}'), []);
  const home = readFileSync(new URL('shared/discover/home.css', root), 'utf8');
  assert.match(home, /^\.dh-try a:focus-visible \{ text-decoration: underline;/m);
});
