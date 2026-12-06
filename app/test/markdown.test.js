import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMarkdown, parseInline, renderMarkdown, safeUrl } from '../public/markdown.js';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

// A stand-in for ui.js's h() that prints elements as HTML, escaping text the way the DOM would.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fake = (tag, attrs = {}, ...kids) => {
  const a = Object.entries(attrs || {})
    .filter(([, v]) => v !== null && v !== undefined && v !== false)
    .map(([k, v]) => ` ${k}="${esc(v)}"`)
    .join('');
  const body = kids
    .flat(Infinity)
    .map((k) => (k && k.html !== undefined ? k.html : esc(k)))
    .join('');
  return { html: `<${tag}${a}>${body}</${tag}>` };
};
const html = (src) =>
  renderMarkdown(src, fake)
    .map((e) => e.html)
    .join('');

test('paragraphs, line breaks and emphasis', () => {
  assert.equal(
    html('We meet **quarterly**.\nBring *one* question.\n\nThat’s all.'),
    '<p>We meet <strong>quarterly</strong>.<br></br>Bring <em>one</em> question.</p><p>That’s all.</p>',
  );
  assert.equal(
    html('Use `code` and __strong__ and _em_'),
    '<p>Use <code>code</code> and <strong>strong</strong> and <em>em</em></p>',
  );
  assert.equal(html('snake_case_name stays'), '<p>snake_case_name stays</p>');
  assert.equal(html('2 * 3 * 4'), '<p>2 * 3 * 4</p>');
  assert.equal(html('\\*not italic\\*'), '<p>*not italic*</p>');
});

test('headings sit under the card heading', () => {
  assert.equal(html('# What we read\n## Next'), '<h3>What we read</h3><h4>Next</h4>');
  assert.equal(renderMarkdown('# Hi', fake, { headingLevel: 2 })[0].html, '<h2>Hi</h2>');
  assert.equal(html('#hashtag'), '<p>#hashtag</p>');
});

test('lists, quotes and rules', () => {
  assert.equal(
    html('- Snacks\n- A question\n  for the table'),
    '<ul><li>Snacks</li><li>A question<br></br>for the table</li></ul>',
  );
  assert.equal(html('1. Read\n2. Meet'), '<ol><li>Read</li><li>Meet</li></ol>');
  assert.equal(html('3. Third'), '<ol start="3"><li>Third</li></ol>');
  assert.equal(html('> Be kind\n\n---'), '<blockquote>Be kind</blockquote><hr></hr>');
  assert.equal(html('Intro\n- one'), '<p>Intro</p><ul><li>one</li></ul>');
});

test('links open safely and only to web or mail addresses', () => {
  assert.equal(
    html('[Our map](https://example.com/map?a=1&b=2)'),
    '<p><a href="https://example.com/map?a=1&amp;b=2" target="_blank" rel="noopener noreferrer nofollow">Our map</a></p>',
  );
  assert.equal(
    html('See https://example.com/x.'),
    '<p>See <a href="https://example.com/x" target="_blank" rel="noopener noreferrer nofollow">https://example.com/x</a>.</p>',
  );
  assert.equal(
    html('[mail](mailto:club@example.com)'),
    '<p><a href="mailto:club@example.com" target="_blank" rel="noopener noreferrer nofollow">mail</a></p>',
  );
  assert.equal(html('[click](javascript:alert(1))'), '<p>click</p>');
  assert.equal(html('[x](data:text/html,hi)'), '<p>x</p>');
  assert.equal(safeUrl(' JavaScript:alert(1)'), null);
  assert.equal(safeUrl('https://ok.example'), 'https://ok.example');
});

test('raw HTML is shown as text, never as markup', () => {
  const out = html('<img src=x onerror=alert(1)> <script>alert(1)</script> **<b>hi</b>**');
  assert.doesNotMatch(out, /<img|<script|<b>/);
  assert.match(out, /&lt;img src=x onerror=alert\(1\)&gt;/);
  // Every node the parser makes is one of a known few, all built from text.
  const kinds = new Set();
  const walk = (nodes) => nodes.forEach((n) => (kinds.add(n.type), n.children && walk(n.children)));
  for (const b of parseMarkdown('# a\n- **b** [c](https://d)\n> `e`\n\nf\ng')) walk(b.inline || b.items?.flat() || []);
  assert.deepEqual([...kinds].sort(), ['a', 'br', 'code', 'strong', 'text']);
  assert.deepEqual(parseInline('plain'), [{ type: 'text', text: 'plain' }]);
});

test('the markdown module never writes HTML strings into the page', () => {
  assert.doesNotMatch(read('markdown.js'), /innerHTML|outerHTML|insertAdjacentHTML|DOMParser/);
});

test('the welcome note renders as Markdown and its box grows with the text', () => {
  const app = read('app.js');
  assert.match(app, /renderMarkdown\(club\.welcome, h\)/);
  assert.match(app, /noteEditor\(\{ name: 'welcome', value: club\.welcome \|\| '', maxlength: 2000 \}\)/);
  assert.match(app, /autoGrow\(h\('textarea'/);
  assert.match(read('styles.css'), /\.note-editor textarea \{[^}]*field-sizing: content;/);
  assert.match(read('sw.js'), /'\/markdown\.js'/);
});
