// A small, safe Markdown for notes organizers write, like the club's welcome note.
//
// It parses into plain objects first, then builds elements with text nodes only: nothing is ever
// set as HTML, so a note can't inject markup or script. Links keep to http, https and mailto.
//
// What it understands: paragraphs and line breaks, # headings, **bold**, *italic*, `code`,
// [links](https://…) and bare https:// links, - and 1. lists, > quotes and --- rules.

const SAFE_URL = /^(https?:\/\/|mailto:)[^\s<>"']+$/i;

/** Returns a link's address if it is safe to follow, otherwise null. */
export function safeUrl(url) {
  const u = String(url || '').trim();
  return SAFE_URL.test(u) ? u : null;
}

/** Splits Markdown into blocks: { type: 'p' | 'h' | 'ul' | 'ol' | 'quote' | 'hr', ... }. */
export function parseMarkdown(src) {
  const lines = String(src || '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const blocks = [];
  let para = null; // lines of the paragraph being read
  let list = null; // the list being read
  let quote = null;
  const close = () => {
    if (para) blocks.push({ type: 'p', inline: parseInline(para.join('\n')) });
    if (list) blocks.push(list);
    if (quote) blocks.push({ type: 'quote', inline: parseInline(quote.join('\n')) });
    para = list = quote = null;
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    let m;
    if (!line.trim()) {
      close();
    } else if ((m = /^\s{0,3}(#{1,3})\s+(.*?)\s*#*$/.exec(line))) {
      close();
      blocks.push({ type: 'h', level: m[1].length, inline: parseInline(m[2]) });
    } else if (/^\s{0,3}([-*_])(\s*\1){2,}$/.test(line)) {
      close();
      blocks.push({ type: 'hr' });
    } else if ((m = /^\s{0,3}[-*+]\s+(.*)$/.exec(line))) {
      if (!list || list.type !== 'ul') close();
      list ||= { type: 'ul', items: [] };
      list.items.push(parseInline(m[1]));
    } else if ((m = /^\s{0,3}(\d{1,9})[.)]\s+(.*)$/.exec(line))) {
      if (!list || list.type !== 'ol') close();
      list ||= { type: 'ol', start: Number(m[1]), items: [] };
      list.items.push(parseInline(m[2]));
    } else if ((m = /^\s{0,3}>\s?(.*)$/.exec(line))) {
      if (!quote) close();
      quote ||= [];
      quote.push(m[1]);
    } else if (list && /^\s{2,}\S/.test(line)) {
      // An indented line carries on the list item above it.
      const last = list.items.length - 1;
      list.items[last] = [...list.items[last], { type: 'br' }, ...parseInline(line.trim())];
    } else {
      if (!para) close();
      para ||= [];
      para.push(line);
    }
  }
  close();
  return blocks;
}

/** Splits a line of Markdown into text, strong, em, code, a and br nodes. */
export function parseInline(src) {
  const out = [];
  let text = '';
  const flush = () => {
    if (text) out.push({ type: 'text', text });
    text = '';
  };
  const s = String(src);
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    let m;
    if (s[i] === '\\' && /[\\`*_[\]()#>+\-.!]/.test(s[i + 1] || '')) {
      text += s[i + 1];
      i += 2;
    } else if (s[i] === '\n') {
      flush();
      out.push({ type: 'br' });
      i += 1;
    } else if ((m = /^`([^`\n]+)`/.exec(rest))) {
      flush();
      out.push({ type: 'code', text: m[1] });
      i += m[0].length;
    } else if ((m = /^\[([^\]\n]+)\]\(\s*((?:[^()\s]|\([^()\s]*\))+)\s*\)/.exec(rest))) {
      const href = safeUrl(m[2]);
      flush();
      if (href) out.push({ type: 'a', href, children: parseInline(m[1]) });
      else out.push(...parseInline(m[1]));
      i += m[0].length;
    } else if ((m = /^(\*\*|__)(?=\S)([\s\S]*?\S)\1/.exec(rest))) {
      flush();
      out.push({ type: 'strong', children: parseInline(m[2]) });
      i += m[0].length;
    } else if ((m = /^([*_])(?=\S)([\s\S]*?\S)\1(?![*_])/.exec(rest)) && !(s[i] === '_' && /\w/.test(s[i - 1] || ''))) {
      flush();
      out.push({ type: 'em', children: parseInline(m[2]) });
      i += m[0].length;
    } else if ((m = /^(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)])/i.exec(rest)) && !/\w/.test(s[i - 1] || '')) {
      flush();
      out.push({ type: 'a', href: m[1], children: [{ type: 'text', text: m[1] }] });
      i += m[0].length;
    } else {
      text += s[i];
      i += 1;
    }
  }
  flush();
  return out;
}

/**
 * Builds the note as elements, with `h` from ui.js. Headings start at `headingLevel` (an h3 by
 * default, under the card's own h2), so a note never outranks the page around it.
 */
export function renderMarkdown(src, h, { headingLevel = 3 } = {}) {
  const inline = (nodes) =>
    nodes.map((n) => {
      if (n.type === 'text') return n.text;
      if (n.type === 'br') return h('br');
      if (n.type === 'code') return h('code', {}, n.text);
      if (n.type === 'strong') return h('strong', {}, inline(n.children));
      if (n.type === 'em') return h('em', {}, inline(n.children));
      if (n.type === 'a')
        return h('a', { href: n.href, target: '_blank', rel: 'noopener noreferrer nofollow' }, inline(n.children));
      return '';
    });
  return parseMarkdown(src).map((b) => {
    if (b.type === 'h') return h(`h${Math.min(6, headingLevel + b.level - 1)}`, {}, inline(b.inline));
    if (b.type === 'hr') return h('hr');
    if (b.type === 'quote') return h('blockquote', {}, inline(b.inline));
    if (b.type === 'ul')
      return h(
        'ul',
        {},
        b.items.map((it) => h('li', {}, inline(it))),
      );
    if (b.type === 'ol')
      return h(
        'ol',
        { start: b.start === 1 ? null : b.start },
        b.items.map((it) => h('li', {}, inline(it))),
      );
    return h('p', {}, inline(b.inline));
  });
}

/** Lets a textarea grow with its text, so a long note never hides in a small box. */
export function autoGrow(textarea) {
  const fit = () => {
    textarea.style.height = 'auto';
    const border = textarea.offsetHeight - textarea.clientHeight;
    textarea.style.height = `${textarea.scrollHeight + border}px`;
  };
  textarea.addEventListener('input', fit);
  // Once it is on the page (and whenever the page reflows the width), size it to what's there.
  requestAnimationFrame(fit);
  if (typeof ResizeObserver === 'function') {
    let width = 0;
    new ResizeObserver(([entry]) => {
      if (entry.contentRect.width !== width) {
        width = entry.contentRect.width;
        fit();
      }
    }).observe(textarea);
  }
  return textarea;
}
