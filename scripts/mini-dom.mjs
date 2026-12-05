// Just enough of a DOM for the build to run the page's own row builders (site/search.js roomRow and the cover box it
// draws) and keep their HTML: /browse's first screen is written into the page with the markup search.js draws, so it
// takes those rows over as they are (browse-first.mjs). Elements keep their attributes in the order they were set, as a
// browser does. Nothing here is a general DOM: a builder that needs more fails loudly at build time.

const VOID = new Set(['img', 'br', 'hr', 'input', 'meta', 'link']);
const text = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/ /g, '&nbsp;');
const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/ /g, '&nbsp;');
// Properties a builder sets that a browser reflects as attributes, by their attribute names.
const REFLECT = { className: 'class', tabIndex: 'tabindex', ariaHidden: 'aria-hidden', src: 'src', alt: 'alt', href: 'href', width: 'width', height: 'height', loading: 'loading', decoding: 'decoding', type: 'type', name: 'name', value: 'value', id: 'id' };
const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

class Raw {
  constructor(html) {
    this.html = html;
  }
  get outerHTML() {
    return this.html;
  }
}

class Text {
  constructor(s) {
    this.s = String(s);
  }
  get outerHTML() {
    return text(this.s);
  }
}

class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.tag = tag.toLowerCase();
    this.attrs = new Map();
    this.children = [];
    this.dataset = new Proxy({}, { set: (_, k, v) => (this.attrs.set(`data-${kebab(String(k))}`, String(v)), true) });
  }
  setAttribute(k, v) {
    this.attrs.set(k, String(v));
  }
  getAttribute(k) {
    return this.attrs.has(k) ? this.attrs.get(k) : null;
  }
  /** Only a list of plain class selectors (".rs-div, .rs-more"), as search.js's relatedAt asks. */
  matches(sel) {
    const mine = (this.attrs.get('class') || '').split(' ');
    return sel.split(',').some((c) => {
      const k = c.trim();
      if (!/^\.[\w-]+$/.test(k)) throw new Error(`mini-dom: matches("${sel}") isn't a list of classes`);
      return mine.includes(k.slice(1));
    });
  }
  append(...nodes) {
    for (const n of nodes) this.children.push(typeof n === 'string' ? new Text(n) : n);
  }
  set textContent(s) {
    this.children = s == null || s === '' ? [] : [new Text(s)];
  }
  set innerHTML(html) {
    this.children = [new Raw(String(html))];
  }
  set hidden(on) {
    if (on) this.attrs.set('hidden', '');
    else this.attrs.delete('hidden');
  }
  set checked(on) {
    if (on) this.attrs.set('checked', '');
    else this.attrs.delete('checked');
  }
  get outerHTML() {
    const a = [...this.attrs].map(([k, v]) => (v === '' && (k === 'hidden' || k === 'checked') ? ` ${k}=""` : ` ${k}="${attr(v)}"`)).join('');
    if (VOID.has(this.tag)) return `<${this.tag}${a}>`;
    return `<${this.tag}${a}>${this.children.map((c) => c.outerHTML).join('')}</${this.tag}>`;
  }
}
for (const [prop, name] of Object.entries(REFLECT))
  Object.defineProperty(El.prototype, prop, {
    set(v) {
      this.attrs.set(name, String(v));
    },
    get() {
      return this.attrs.get(name) ?? '';
    },
  });

/** A document whose meta[name="stoa-app"] says `app`, the address the page's own meta carries. */
export const miniDocument = ({ app = 'https://stoareads.app' } = {}) => ({
  createElement: (tag) => new El(tag),
  querySelector: (sel) => (sel === 'meta[name="stoa-app"]' ? { content: app } : null),
  querySelectorAll: () => [],
});
