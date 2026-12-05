// Buy-button exceptions (SPEC-SHELL §7.9a, WS-61; Juno and Theo, Nov 9). data/catalog/buy-exceptions.tsv, tab-separated,
// header first: work_id, kind, title, year, isbn13, format, url, source_url, note. Theo checks every fact; each row needs
// an https source.
// - successor: the work is in print today only under a later title. Buy links that edition (exact ISBN-13 with an
//   ISBN-10, print), and the page says so in one line: "<note> <i>title</i> (year)." The note is the verb Theo checked
//   ("Reissued as"; "Expanded as" only for a true expansion). Never used when the work has its own verified buy.
// - us-title: the US edition of the work, sold in the US under another title (Atlas, Nov 9: prefer US editions). Same
//   fields as successor; it replaces the work's own buy and the page says "Published in the US as <i>title</i> (year)."
// - print: a print edition sold only by its publisher; note = the publisher's name. Shown as a text link.
// - free: the publisher's own online edition, openly readable. "Read on <host> ↗", rel=noopener, no affiliate tag.
import { existsSync, readFileSync } from 'node:fs';
import { isbn13 as validIsbn13, isbn10 as toIsbn10 } from './buy.mjs';

const NOT_PRINT = /audio|cassette|\bcd\b|mp3|e-?book|kindle|digital|electronic|online|epub|pdf/i;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function parseBuyExceptions(text = '') {
  const lines = text.split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  const head = (lines.shift() || '').split('\t').map((h) => h.trim());
  const at = (k) => head.indexOf(k);
  const out = new Map();
  if (['work_id', 'kind', 'source_url'].some((k) => at(k) < 0)) return out;
  for (const l of lines) {
    const c = l.split('\t').map((x) => x.trim());
    const get = (k) => (at(k) >= 0 ? c[at(k)] || '' : '');
    const id = get('work_id');
    if (!/^[a-z0-9-]+$/.test(id) || !/^https:\/\//.test(get('source_url'))) continue;
    const row = out.get(id) || {};
    if (get('kind') === 'successor' || get('kind') === 'us-title') {
      const isbn13 = validIsbn13(get('isbn13'));
      const isbn10 = toIsbn10(isbn13);
      const year = /^\d{4}$/.test(get('year')) ? get('year') : '';
      if (!isbn10 || !get('title') || !year || !get('note') || NOT_PRINT.test(get('format'))) continue;
      const us = get('kind') === 'us-title';
      if (us && get('note') !== 'Published in the US as') continue;
      row.successor = { title: get('title'), year, verb: get('note'), isbn13, isbn10, format: get('format'), source: get('source_url'), ...(us ? { us: true } : {}) };
    } else if (get('kind') === 'free') {
      let u;
      try {
        u = new URL(get('url'));
      } catch {
        continue;
      }
      if (u.protocol !== 'https:') continue;
      row.free = { url: u.toString(), host: u.hostname.replace(/^www\./, '') };
    } else if (get('kind') === 'print' && /^https:\/\//.test(get('url')) && get('note')) {
      // A print edition sold only by its publisher (Shape Up; Atlas, one-off, WS-61): a quiet text link, no price, no tag.
      row.print = { url: get('url'), by: get('note') };
    } else continue;
    out.set(id, row);
  }
  return out;
}

let cache = null;
export const readBuyExceptions = (file = new URL('../data/catalog/buy-exceptions.tsv', import.meta.url)) =>
  (cache ??= parseBuyExceptions(existsSync(file) ? readFileSync(file, 'utf8') : ''));

/** The successor's buy record, shaped like a catalog buy (its title is the work's: the row is that work's edition). */
export const successorBuy = (work, s) => ({ isbn13: s.isbn13, isbn10: s.isbn10, format: s.format, edition: null, title: work.title, source: s.source });

/** The successor line under the actions: "Reissued as <i>Strategy</i> (1954)." */
export const successorLine = (s) => `${esc(s.verb)} <i>${esc(s.title)}</i> (${esc(s.year)}).`;

/** "Print edition from Basecamp ↗": one quiet line under the buttons. */
export const printLine = (p) => `<a href="${esc(p.url)}" target="_blank" rel="noopener">Print edition from ${esc(p.by)} <span aria-hidden="true">↗</span></a>`;

/** "Read on basecamp.com ↗": the same button as Buy, no tag, no disclosure. */
export function freeAnchor(work, f, { className = 'btn ghost' } = {}) {
  const name = String(work?.title ?? '').split(':')[0].trim();
  const label = `Read on ${f.host}${name ? `: ${name}` : ''} (opens ${f.host} in a new tab)`;
  return `<a class="${esc(className)}" href="${esc(f.url)}" target="_blank" rel="noopener" aria-label="${esc(label)}" data-buy="free">Read on ${esc(f.host)} <span aria-hidden="true">↗</span></a>`;
}
