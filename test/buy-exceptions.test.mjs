// Buy-button exceptions (SPEC-SHELL §7.9a): a successor edition with its one line, and a publisher's own online edition.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBuyExceptions, readBuyExceptions } from '../scripts/buy-exceptions.mjs';
import { galleryBuy } from '../scripts/books.mjs';
import { buyConfig } from '../scripts/buy.mjs';

const HEAD = 'work_id\tkind\ttitle\tyear\tisbn13\tformat\turl\tsource_url\tnote';
const SUCC = 'old-book\tsuccessor\tNew Title\t1954\t9780452010710\tpaperback\t\thttps://example.org/s\tReissued as';
const FREE = 'open-book\tfree\t\t\t\t\thttps://www.example.com/read\thttps://example.com/read\t';
const config = buyConfig({ tag: 'stoareads-20', disclosureEnabled: true });

test('rows need an https source; a successor needs a print ISBN with an ISBN-10, a title, a year and its verb', () => {
  const m = parseBuyExceptions([HEAD, SUCC, FREE, SUCC.replace('https://example.org/s', ''), SUCC.replace('old-book', 'b2').replace('paperback', 'Kindle'), SUCC.replace('old-book', 'b3').replace('\tReissued as', '\t'), FREE.replace('open-book', 'b4').replace('https://www.example.com/read', 'http://x.com')].join('\n'));
  assert.deepEqual([...m.keys()], ['old-book', 'open-book']);
  assert.equal(m.get('old-book').successor.isbn10, '0452010713');
  assert.equal(m.get('open-book').free.host, 'example.com');
});

test('a successor buys its edition and says so in one line; a work with its own verified buy ignores it', () => {
  const ex = parseBuyExceptions([HEAD, SUCC].join('\n'));
  const b = galleryBuy({ id: 'old-book', title: 'Old Book' }, ex, config);
  assert.match(b.buy, /href="https:\/\/www\.amazon\.com\/dp\/0452010713\?tag=stoareads-20"/);
  assert.match(b.buy, />Buy on Amazon <span/);
  assert.equal(b.buySuccessor, 'Reissued as <i>New Title</i> (1954).');
  assert.match(b.buy, /aria-label="Buy on Amazon: New Title, the reissue of Old Book \(opens Amazon in a new tab\)"/);
  assert.match(b.buyNote, /Amazon Associate/);
  const own = galleryBuy({ id: 'old-book', title: 'Old Book', buy: { isbn13: '9780140449334', isbn10: '0140449337', title: 'Old Book' } }, ex, config);
  assert.equal(own.buySuccessor, '');
  assert.match(own.buy, /dp\/0140449337/);
});

test('a US-title row replaces the work\'s own buy with the US edition and names its US title', () => {
  const US = 'uk-book\tus-title\tParis 1919\t2003\t9780375760525\tpaperback\t\thttps://example.org/us\tPublished in the US as';
  const ex = parseBuyExceptions([HEAD, US, US.replace('uk-book', 'b5').replace('Published in the US as', 'Reissued as')].join('\n'));
  assert.deepEqual([...ex.keys()], ['uk-book']);
  const b = galleryBuy({ id: 'uk-book', title: 'Peacemakers', buy: { isbn13: '9780719562372', isbn10: '0719562376', title: 'Peacemakers' } }, ex, config);
  assert.match(b.buy, /dp\/0375760520\?tag=stoareads-20/);
  assert.equal(b.buySuccessor, 'Published in the US as <i>Paris 1919</i> (2003).');
  // The accessible name says which edition opens (Juno #318); the visible label stays "Buy on Amazon".
  assert.match(b.buy, /aria-label="Buy on Amazon: Paris 1919, the US edition of Peacemakers \(opens Amazon in a new tab\)"/);
});

test('a publisher edition: "Read on host ↗", noopener without sponsored, first in the row, and no disclosure on its own', () => {
  const ex = parseBuyExceptions([HEAD, FREE].join('\n'));
  const b = galleryBuy({ id: 'open-book', title: 'Open Book' }, ex, config);
  assert.match(b.buy, /^<a class="btn ghost" href="https:\/\/www\.example\.com\/read" target="_blank" rel="noopener" aria-label="Read on example\.com: Open Book \(opens example\.com in a new tab\)" data-buy="free">Read on example\.com <span aria-hidden="true">↗<\/span><\/a>$/);
  assert.equal(b.buyNote, '');
  const both = galleryBuy({ id: 'open-book', title: 'Open Book', buy: { isbn13: '9780140449334', isbn10: '0140449337', title: 'Open Book' } }, ex, config);
  assert.ok(both.buy.indexOf('data-buy="free"') < both.buy.indexOf('data-buy="direct"'));
  assert.match(both.buyNote, /Amazon Associate/);
});

test('the shipped rows parse (Theo checks every fact)', () => {
  const m = readBuyExceptions();
  for (const [id, r] of m) assert.ok(r.successor || r.free, id);
});

test('a print edition sold only by its publisher: one quiet text link, noopener, no tag, no disclosure', () => {
  const ex = parseBuyExceptions([HEAD, FREE, 'open-book\tprint\t\t\t\t\thttps://shop.example.com/p\thttps://shop.example.com/p\tExample'].join('\n'));
  const b = galleryBuy({ id: 'open-book', title: 'Open Book' }, ex, config);
  assert.equal(b.buyPrint, '<a href="https://shop.example.com/p" target="_blank" rel="noopener">Print edition from Example <span aria-hidden="true">↗</span></a>');
  assert.equal(b.buyNote, '');
  assert.match(b.buy, /data-buy="free"/);
});
