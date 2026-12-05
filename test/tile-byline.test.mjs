// Tile bylines (Juno, WS-63 N2-pre-1, option B): never an ellipsis, at most 2 lines at the 140 tile, full names whenever
// they fit, breaks between authors, then between given names and surname, never inside a name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { authorNames, authorSurname, tileByline, BYLINE_SPAN, BYLINE_LINES } from '../scripts/tile-proof.mjs';

test('authors split on "and", commas, "&" and ";", and a ", Jr." stays with its name', () => {
  assert.deepEqual(authorNames('Abhijit V. Banerjee and Esther Duflo'), ['Abhijit V. Banerjee', 'Esther Duflo']);
  assert.deepEqual(authorNames('Alexander Hamilton, James Madison and John Jay'), ['Alexander Hamilton', 'James Madison', 'John Jay']);
  assert.deepEqual(authorNames('Joshua Bloom and Waldo E. Martin, Jr.'), ['Joshua Bloom', 'Waldo E. Martin, Jr.']);
  assert.deepEqual(authorNames('Martin Luther King, Jr.'), ['Martin Luther King, Jr.']);
});

test('surnames: the last word, a "Jr." skipped, "van" kept, and the sourced file wins', () => {
  assert.equal(authorSurname('Abhijit V. Banerjee'), 'Banerjee');
  assert.equal(authorSurname('Martin Luther King Jr.'), 'King');
  assert.equal(authorSurname('Vincent van Gogh'), 'van Gogh');
  assert.equal(authorSurname('Black Elk'), 'Black Elk');
  assert.equal(authorSurname('Mary Crow Dog'), 'Crow Dog');
});

test('full names show when they fit 2 lines, as plain text; "and" holds to the next name (R3-29)', () => {
  const b = tileByline('Abhijit V. Banerjee and Esther Duflo');
  assert.equal(b.text, 'Abhijit V. Banerjee and\u00a0Esther Duflo');
  assert.equal(b.html, 'Abhijit V. Banerjee and\u00a0Esther Duflo');
  assert.ok(!b.html.includes('<span'), 'no no-wrap spans: a name wraps between its words');
  assert.deepEqual(b.parts.map((p) => p.length), b.parts.map(() => 3), 'rows.json keeps its [space, text, 0] pieces');
  assert.equal(b.parts.map(([sp, t]) => `${sp}${t}`).join(''), b.html, 'the pieces draw the same line');
  assert.equal(tileByline('Mary Beard').text, 'Mary Beard');
});

test('a name wider than a line breaks only between given names and surname, or at its own hyphen', () => {
  assert.equal(tileByline('Martin Luther King, Jr.').html, 'Martin Luther King, Jr.');
  const s = tileByline('Seth Stephens-Davidowitz');
  assert.equal(s.text, 'Seth Stephens-Davidowitz');
  assert.ok(!s.html.includes('Stephens- '), 'no space is added at the hyphen');
});

test('past 2 lines the ladder steps down to a true short form, never an ellipsis', () => {
  const five = 'Seyyed Hossein Nasr, Caner K. Dagli, Maria Massi Dakake, Joseph E. B. Lumbard and Mohammed Rustom';
  assert.equal(tileByline(five).text, 'Seyyed Hossein Nasr and 4 more');
  assert.equal(tileByline('').text, '');
  assert.throws(() => tileByline('Wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww'), /doesn't fit 2 lines/);
});

test('every tile byline on the built site is the tile form of its title and has no ellipsis', () => {
  assert.ok(BYLINE_SPAN < 140 && BYLINE_LINES === 2);
  const root = new URL('../site/', import.meta.url).pathname;
  let n = 0;
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith('.html') || f.endsWith('.txt')) {
        // Discover's For you tile template (DZ-3) holds marks, not a book: the script fills it.
        for (const m of readFileSync(p, 'utf8').replace(/<template class="fy-tile">[^]*?<\/template>/g, '').matchAll(/<li class="card"[^]*?<p class="by" title="([^"]*)">([^]*?)<\/p>/g)) {
          const full = m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
          // The build's typography pass turns ' into ’ in text, so compare with apostrophes made the same.
          const same = (h) => h.replace(/&#39;|’/g, "'");
          assert.equal(same(m[2]), same(tileByline(full).html), p);
          assert.ok(!/…|and others/.test(m[2]), `${p}: ${m[2]}`);
          n += 1;
        }
      }
    }
  };
  walk(root);
  // The gallery-off build (STOA_GALLERY=0) has no tiles.
  if (process.env.STOA_GALLERY !== '0') assert.ok(n > 100, `only ${n} tiles found`);
});

test('the tile byline CSS wraps to 2 lines between words, never cuts a name and never draws an ellipsis (R3-29)', () => {
  for (const [file, sel] of [['shell.css', '.gx .card .by'], ['reading-room.css', ':where(.dh-rails) .card .by']]) {
    const css = readFileSync(new URL(`../site/css/${file}`, import.meta.url), 'utf8');
    const rule = css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.()]/g, '\\$&')}\\{([^}]*)\\}`))?.[1] || '';
    assert.match(rule, /-webkit-line-clamp:2/, `${file}: ${sel} clamps at 2 lines`);
    assert.doesNotMatch(rule, /nowrap|ellipsis/, `${file}: ${sel} must wrap, never ellipsize`);
    assert.ok(!css.includes(`${sel} .nb{white-space:nowrap}`), `${file}: no name is held whole past the tile's edge`);
  }
});
