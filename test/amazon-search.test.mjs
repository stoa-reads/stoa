// "Not here? Search Amazon" under search results (WS-28): one builder, only k, i and the tag.
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { amazonQueryHref, shownQuery } from '../site/amazon-search.js';
import { buyConfig, readBuyConfig, searchFallbackHtml, searchFallbackHref, DISCLOSURE } from '../scripts/buy.mjs';

test('the fallback link carries only k, i and the tag, from the reader’s trimmed words', () => {
  const config = readBuyConfig();
  assert.equal(
    searchFallbackHref('  Rome   and the sea ', config),
    'https://www.amazon.com/s?k=Rome+and+the+sea&i=stripbooks&tag=stoareads-20',
  );
  assert.equal(searchFallbackHref('   ', config), null);
  assert.equal(amazonQueryHref(''), null);
  const odd = new URL(searchFallbackHref('a&tag=theirs-20?x=1#y', config));
  assert.deepEqual([...odd.searchParams.keys()], ['k', 'i', 'tag']);
  assert.equal(odd.searchParams.get('k'), 'a&tag=theirs-20?x=1#y');
  assert.equal(odd.searchParams.get('tag'), 'stoareads-20');
  assert.equal(odd.hash, '');
  assert.equal(new URL(searchFallbackHref('x'.repeat(300), config)).searchParams.get('k').length, 200);
});

test('the line shows at most 60 characters of the query', () => {
  assert.equal(shownQuery(' stoic '), 'stoic');
  const long = shownQuery('word '.repeat(30));
  assert.ok(long.length <= 60 && long.endsWith('…'));
});

test('the block ships only with a tag, with Amazon’s disclosure on its own line, and no link until there are words', () => {
  assert.equal(searchFallbackHtml(buyConfig({})), '');
  const html = searchFallbackHtml(readBuyConfig());
  assert.match(html, /class="find-amazon" data-tag="stoareads-20" data-market="www.amazon.com" hidden/);
  assert.match(html, /rel="nofollow sponsored noopener"/);
  assert.ok(html.includes(`<p class="find-amazon-note">${DISCLOSURE}</p>`));
  assert.doesNotMatch(html, /href=/);
});

test('a query read as its closest spelling asks Amazon for that spelling (Juno, Nt4-J4)', () => {
  const js = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.equal([...js.matchAll(/amazonFor\([^)]*\? '' : found\.meant \|\| q\)/g)].length, 2);
});
