// Tile titles (Juno, WS-63 N3-1): never an ellipsis, never a smaller step. Main title, 3 lines; a sourced short title
// past that; a long title Theo checked with no short form may take 4 or 5 lines; soft hyphens only at the morpheme
// breaks on file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tileTitle, tileMainTitle, titleLines, tileTitleClass, NO_SHORT_FORM, TITLE_LINES_MAX } from '../scripts/tile-proof.mjs';

const none = new Map();

test('the main title: before a colon, without a trailing parenthetical', () => {
  assert.equal(tileMainTitle('Sapiens: A Brief History of Humankind'), 'Sapiens');
  assert.equal(tileMainTitle('The End of Everything (Astrophysically Speaking)'), 'The End of Everything');
  assert.equal(tileMainTitle('Thinking in Bets'), 'Thinking in Bets');
  assert.deepEqual(tileTitle('Sapiens: A Brief History of Humankind', { shortTitles: none }), { text: 'Sapiens', lines: 1 });
});

test('a title over 3 lines takes a sourced short title, or 4-5 lines only when checked with no short form, else the build fails', () => {
  const long = 'Ten Arguments for Deleting Your Social Media Accounts Right Now';
  assert.ok(titleLines(long) > 3);
  assert.throws(() => tileTitle(long, { shortTitles: none }), /has no short title/);
  const short = new Map([[long, { short: 'Ten Arguments', checked: false }]]);
  assert.deepEqual(tileTitle(long, { shortTitles: short }), { text: 'Ten Arguments', lines: 1 });
  const checked = new Map([[long, { short: '', checked: true }]]);
  const t = tileTitle(long, { shortTitles: checked });
  assert.ok(t.lines > 3 && t.lines <= TITLE_LINES_MAX);
  assert.equal(tileTitleClass(t), ` class="t${t.lines}"`);
  assert.equal(tileTitleClass({ text: 'x', lines: 2 }), '');
  assert.equal(NO_SHORT_FORM, 'checked, no short form');
});

test('a word wider than the tile breaks only at a soft hyphen on file', () => {
  assert.throws(() => tileTitle('SuperFreakonomics', { shortTitles: none, breaks: new Map() }));
  const t = tileTitle('SuperFreakonomics', { shortTitles: none, breaks: new Map([['SuperFreakonomics', 'Super|Freakonomics']]) });
  assert.equal(t.text, 'Super­Freakonomics');
  assert.ok(t.lines <= 3);
});

test('the tile title CSS clamps at 3, with t4 and t5 for checked long titles, and no fixed height', () => {
  for (const [file, sel] of [['shell.css', '.gx .card h3'], ['reading-room.css', ':where(.dh-rails) .card h3']]) {
    const css = readFileSync(new URL(`../site/css/${file}`, import.meta.url), 'utf8');
    const rule = css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.()]/g, '\\$&')}\\{([^}]*)\\}`))?.[1] || '';
    assert.match(rule, /-webkit-line-clamp:3/, file);
    assert.doesNotMatch(rule, /(?:^|;)height:/, `${file}: no fixed height`);
    assert.ok(css.includes(`${sel}.t4{-webkit-line-clamp:4}${sel}.t5{-webkit-line-clamp:5}`), file);
  }
});

test('every tile on the built site shows its tile title', () => {
  const root = new URL('../site/', import.meta.url).pathname;
  let n = 0;
  const same = (h) => h.replace(/&#39;|[‘’]/g, "'").replace(/&amp;/g, '&').replace(/&quot;|[“”]/g, '"');
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith('.html') || f.endsWith('.txt')) {
        // Discover's For you tile template (DZ-3) holds marks, not a book: the script fills it.
        for (const m of readFileSync(p, 'utf8').replace(/<template class="fy-tile">[^]*?<\/template>/g, '').matchAll(/<li class="card"[^]*?<h3 title="([^"]*)"((?: class="t\d")?)><a class="t-a" href="[^"]*">([^<]*)<\/a><\/h3>/g)) {
          const t = tileTitle(same(m[1]));
          assert.equal(same(m[3]), same(t.text), p);
          assert.equal(m[2], tileTitleClass(t), p);
          n += 1;
        }
      }
    }
  };
  walk(root);
  if (process.env.STOA_GALLERY !== '0') assert.ok(n > 100, `only ${n} tiles`);
});
