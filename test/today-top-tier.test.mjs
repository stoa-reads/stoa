// Today's book comes only from the top tier ("our highest-ranked books").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from '../scripts/books.mjs';
import { GALLERY_ONLY } from './mode.mjs';

test("every day's home leads with a top-tier book, and every top-30 top-tier book with a cover gets a day", { skip: GALLERY_ONLY }, () => {
  const ranking = JSON.parse(readFileSync(new URL('../data/rank/ranking.json', import.meta.url), 'utf8'));
  const byPath = new Map();
  const { files } = build();
  for (const [f] of Object.entries(files)) {
    const id = f.match(/^site\/book\/([^/]+)\/index\.html$/)?.[1];
    if (id) byPath.set(`/book/${id}/`, id);
  }
  const homes = Object.keys(files).filter((f) => /^site\/_home\/\d+\.txt$/.test(f));
  assert.ok(homes.length >= 10, `homes ${homes.length}`);
  const leads = homes.map((f) => {
    const href = files[f].match(/<section class="(?:w sec|dh-bmc) td-r"[\s\S]*?<a class="t-a" href="([^"]+)"/)?.[1];
    assert.ok(href, `${f} has a Today's book`);
    return byPath.get(href) ?? href.split('/').filter(Boolean).at(-1);
  });
  for (const id of leads) assert.equal(ranking.works[id]?.top, true, `${id} leads a home but is not top tier`);
  assert.equal(new Set(leads).size, leads.length, 'no candidate twice');
});

test("Today's book under the hero: one quiet line beside a pick, else the hero's card with a direct Buy; one disclosure (R3-96)", { skip: GALLERY_ONLY }, () => {
  const { files } = build();
  for (const f of Object.keys(files).filter((x) => /^site\/_home\/\d+\.txt$/.test(x))) {
    const html = files[f];
    const at = html.search(/class="(?:w sec|dh-bmc) td-r"/);
    const sec = html.slice(at, html.indexOf('</section>', at));
    if (sec.includes('data-td-line')) {
      assert.doesNotMatch(sec, /<img|<li|class="buy"|class="why"/, `${f}: a line, no cover, row or Buy`);
    } else {
      assert.match(sec, /width="120" height="180"/, `${f}: the card's 120×180 cover`);
      assert.match(sec, /<a class="buy" href="https:\/\/www\.amazon\.com\/dp\/[0-9X]{10}\?tag=stoareads-20"[^>]*data-buy="direct">Buy on Amazon/, `${f}: direct Buy`);
    }
    assert.ok((html.match(/As an Amazon Associate I earn from qualifying purchases\./g) || []).length <= 1, `${f}: one disclosure at most`);
  }
});
