// cover-fit.js: Juno's ruling on #424 (P2 12). A cloth cover's title never breaks mid-word without a hyphen, and
// never leaves a line of 1 or 2 letters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitTitle, middleBreak, SCALES } from '../public/cover-fit.js';

const SHY = '­';
// A cover that holds `room` letters a line at full size, and more as the title shrinks. The only places a line may
// break are spaces and soft hyphens (overflow-wrap: normal; a browser with no hyphenation dictionary, the worst case).
const cover = (room) => (text, scale) =>
  text
    .split(/\s+/)
    .every((word) => word.split(SHY).every((part, i, all) => [...part].length + (i < all.length - 1 ? 1 : 0) <= room / scale));

// The lines a title is set in, the way a browser fills them: words and hyphen pieces, greedily.
function lines(text, room, scale) {
  const out = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const parts = word.split(SHY);
    parts.forEach((part, i) => {
      const piece = part + (i < parts.length - 1 ? '-' : '');
      const join = line && i === 0 ? `${line} ${piece}` : `${line}${piece}`;
      if ([...join].length <= room / scale) line = join;
      else {
        out.push(line);
        line = piece;
      }
    });
  }
  return [...out, line].filter(Boolean);
}

const TITLES = [
  'Internationalization',
  'Meditations',
  'Everything Is Tuberculosis',
  'Counterrevolutionaries Everywhere',
  'Incomprehensibilities',
  'Super­forecasting',
  'Antidisestablishmentarianism',
  'The Power Broker',
];

test('every line ends at a space or a shown hyphen, and none is 1 or 2 letters', () => {
  for (const room of [8, 10, 12, 16]) {
    for (const title of TITLES) {
      const { text, scale } = fitTitle(title, cover(room));
      const set = lines(text, room, scale);
      // A word breaks only at a soft hyphen (a hyphen shows), and every piece of a broken word is 3 letters or more.
      for (const word of text.split(/\s+/))
        for (const piece of word.split(SHY))
          if (word.includes(SHY))
            assert.ok([...piece.replace(/\P{L}/gu, '')].length >= 3, `${title} @${room}: "${piece}" is a 1 or 2 letter piece`);
      for (const line of set) assert.ok([...line].length <= Math.floor(room / scale), `${title} @${room}: "${line}" runs over`);
      // Every letter is still there, in order: nothing was cut or broken without a hyphen.
      assert.equal(text.replaceAll(SHY, ''), title.replaceAll(SHY, ''));
    }
  }
});

test('a title that fits keeps its size and gets no hyphen', () => {
  assert.deepEqual(fitTitle('Meditations', cover(12)), { text: 'Meditations', scale: 1 });
});

test('a word that is a little long shrinks first, to 80% at most, before any hyphen', () => {
  assert.deepEqual(fitTitle('Meditations', cover(10)), { text: 'Meditations', scale: 0.9 });
  assert.equal(SCALES.at(-1), 0.8);
});

test('then one soft hyphen nearest the middle, 3 letters at least from each end', () => {
  assert.equal(
    middleBreak('Internationalization'),
    `Internati${SHY}onalization`.replace(`Internati${SHY}onalization`, `Internatio${SHY}nalization`),
  );
  assert.equal(middleBreak('Stoics'), `Sto${SHY}ics`);
  assert.equal(middleBreak('Stoic'), null);
  const { text } = fitTitle('Internationalization', cover(12));
  assert.equal(text, `Internatio${SHY}nalization`);
});
