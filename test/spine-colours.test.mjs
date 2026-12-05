// Spine colours (SPEC-SHELF-v3 §6, slice 1): one colour per book, never an image. No network here: the cover
// read is hand-run (scripts/spine-colours.mjs --read); these tests cover the pick, the pigments and the shipped file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PIGMENTS, LIGHT_INK, DARK_INK, MIN_CONTRAST, PICK_W, PICK_H, SPINE_COVERS, pigmentFor, contrast, inkOn, fit, pick, pickInfo, paleNeutral, charcoal, coverToRead, problems, readSpineColours, spineColour, robotsAllow, redirectOk, imageOk, _getCover } from '../scripts/spine-colours.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const pixels = (...runs) => Uint8Array.from(runs.flatMap(([n, r, g, b]) => Array.from({ length: n }, () => [r, g, b, 255]).flat()));
const N = PICK_W * PICK_H;

test('the 13 pigments are distinct colours and each carries light ink at 4.5 to 1', () => {
  assert.equal(PIGMENTS.length, 13);
  assert.equal(new Set(PIGMENTS.map(([, c]) => c)).size, 13);
  for (const [name, c] of PIGMENTS) {
    assert.match(c, /^#[0-9a-f]{6}$/, name);
    assert.ok(inkOn(c), `${name} ${c} carries no ink`);
    if (name !== 'Travertine') assert.ok(contrast(c, LIGHT_INK) >= MIN_CONTRAST, `${name} ${c} with light ink`);
  }
});

test('a book always gets the same pigment: the sum of its id character codes, modulo 13', () => {
  assert.equal(pigmentFor('a'), PIGMENTS[97 % 13][1]);
  assert.equal(pigmentFor('ab'), PIGMENTS[(97 + 98) % 13][1]);
  assert.equal(pigmentFor('meditations'), pigmentFor('meditations'));
  assert.equal(spineColour('meditations', {}), pigmentFor('meditations'));
  assert.equal(spineColour('meditations', { meditations: { c: '#040708', src: 'openlibrary', k: 'openlibrary:1' } }), '#040708');
});

test('spineColour: an entry marked p (pale neutral) draws as the pigment, and its colour stays on file', () => {
  const colours = { meditations: { c: '#dedede', src: 'openlibrary', k: 'openlibrary:1', p: 1 }, other: { c: '#a5852d', src: 'openlibrary', k: 'openlibrary:2', a: 1 } };
  assert.equal(spineColour('meditations', colours), pigmentFor('meditations'));
  assert.equal(colours.meditations.c, '#dedede');
  assert.equal(spineColour('other', colours), '#a5852d', 'an accent pick draws as read');
});

test('contrast is WCAG: black on white is 21, and ink is whichever of light and dark reads better', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(inkOn('#22304f'), LIGHT_INK);
  assert.equal(inkOn('#e1e0e0'), DARK_INK);
  for (let v = 0; v < 256; v += 5) {
    const c = `#${v.toString(16).padStart(2, '0').repeat(3)}`;
    const f = fit(c);
    assert.ok(contrast(f, inkOn(f)) >= MIN_CONTRAST, `${c} fitted to ${f}`);
    if (inkOn(c)) assert.equal(f, c, 'a colour that already carries ink is left alone');
  }
});

test('pick: the cover ground wins, darkened 10 percent; a saturated ground beats a larger pale one', () => {
  // One flat colour: its mean times 0.9.
  assert.equal(pick(pixels([N, 40, 60, 100])), '#24365a');
  // 60 percent near-white paper, 40 percent deep red: the red wins (near-white loses 0.9).
  assert.equal(pick(pixels([N * 0.6, 250, 250, 250], [N * 0.4, 150, 20, 30])), '#87121b');
  // A colour under 10 percent of the cover never wins, however vivid.
  assert.equal(pick(pixels([N * 0.95, 60, 60, 60], [N * 0.05, 255, 0, 0])), '#363636');
});

test('pick: a near-black ground is lifted to charcoal and keeps its tint; light ink still reads', () => {
  // 3,3,2 darkened is 2.7,2.7,1.8; the largest channel is raised to 36 and the others by the same amount.
  assert.equal(pick(pixels([N, 3, 3, 2])), '#242423');
  assert.equal(pick(pixels([N, 0, 0, 0])), '#242424');
  assert.equal(inkOn('#242423'), LIGHT_INK);
  // 40 darkened is 36: exactly charcoal, so it is left alone.
  assert.equal(pick(pixels([N, 40, 40, 40])), '#242424');
  assert.equal(pick(pixels([N, 50, 44, 40])), '#2d2824');
});

test('pick: when no colour holds 10 percent of the cover, one that holds over 5 percent is used', () => {
  // 24 colours of 3.5 percent each, then a brown and a near-white of 8 percent: only those two pass 5 percent.
  const runs = [];
  for (let i = 0; i < 24; i++) runs.push([N * 0.035, 16 + (i % 4) * 64, 16 + ((i >> 2) % 4) * 64, 16 + (i >> 4) * 128]);
  runs.push([N * 0.08, 150, 100, 30], [N * 0.08, 250, 250, 250]);
  assert.equal(new Set(runs.map(([, r, g, bl]) => `${r >> 5},${g >> 5},${bl >> 5}`)).size, 26);
  assert.equal(pick(pixels(...runs)), '#875a1b');
});

test('pick: no bucket over 10 percent means no colour (the book takes a pigment), and every pick carries text', () => {
  const noisy = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) noisy.set([(i * 37) % 256, (i * 91) % 256, (i * 53) % 256, 255], i * 4);
  assert.equal(pick(noisy), null);
  assert.equal(pick(new Uint8Array(0)), null);
  // A fully transparent image has no colour; transparent pixels do not count toward the cover.
  assert.equal(pick(new Uint8Array(N * 4)), null);
  const half = pixels([N / 2, 40, 60, 100]);
  assert.equal(pick(Uint8Array.from([...half, ...new Uint8Array(N * 2)])), '#24365a');
  for (const [r, g, b] of [[128, 128, 128], [200, 60, 60], [120, 140, 110], [255, 255, 255], [0, 0, 0]]) {
    const c = pick(pixels([N, r, g, b]));
    assert.ok(inkOn(c), `${c} carries no ink`);
  }
});

test('paleNeutral: light with no tint; a pale colour with a tint is not', () => {
  for (const c of ['#dedede', '#e1e1e1', '#e4e4e4', '#e0e0e0', '#d7d7d7']) assert.ok(paleNeutral(c), c);
  for (const c of ['#ded2a1', '#e5e2ca', '#c3c0bf', '#a5852d', '#0e629a']) assert.ok(!paleNeutral(c), c);
  assert.ok(paleNeutral('#deddd6'), 'channels within 8 are neutral');
  assert.ok(!paleNeutral('#deded5'), 'channels 9 apart are a tint');
  assert.ok(!paleNeutral('#dddfd4'), 'the pale green of 101 Essays is a colour (Juno, second read of the 20)');
});

test('pick: a pale neutral ground gives way to a saturated accent of 5 percent or more, marked as an accent pick', () => {
  // A white jacket with a gold band holding 8 percent of the cover (The 7 Habits).
  const gold = pickInfo(pixels([Math.round(N * 0.92), 250, 250, 250], [N - Math.round(N * 0.92), 184, 148, 50]));
  assert.equal(gold.accent, true);
  assert.ok(!paleNeutral(gold.c), gold.c);
  assert.equal(gold.pale, false);
  assert.ok(inkOn(gold.c));
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(gold.c.slice(i, i + 2), 16));
  assert.ok(r > g && g > b, `${gold.c} keeps the gold`);
  assert.equal(pick(pixels([Math.round(N * 0.92), 250, 250, 250], [N - Math.round(N * 0.92), 184, 148, 50])), gold.c, 'pick returns the same colour');
});

test('pick: black or grey type is not an accent, and an accent under 5 percent is not used; the pale colour stays', () => {
  const white = pickInfo(pixels([N, 250, 250, 250]));
  assert.deepEqual(white, { c: white.c, accent: false, pale: true });
  assert.ok(paleNeutral(white.c));
  // Black lettering, even with a slight tint (saturated by ratio, but dark).
  assert.deepEqual(pickInfo(pixels([Math.round(N * 0.92), 250, 250, 250], [N - Math.round(N * 0.92), 20, 8, 4])), white);
  // Grey lettering.
  assert.deepEqual(pickInfo(pixels([Math.round(N * 0.92), 250, 250, 250], [N - Math.round(N * 0.92), 120, 120, 120])), white);
  // A red mark holding 3 percent.
  assert.deepEqual(pickInfo(pixels([Math.round(N * 0.97), 250, 250, 250], [N - Math.round(N * 0.97), 200, 30, 30])), white);
  // A washed-out accent (saturation under 0.35).
  assert.deepEqual(pickInfo(pixels([Math.round(N * 0.92), 250, 250, 250], [N - Math.round(N * 0.92), 200, 170, 150])), white);
});

test('pick: on a white jacket the accent is looked for first, even when black type holds over 10 percent', () => {
  // White 70 percent, black type 22 percent, a red band 8 percent: red, not charcoal.
  const red = pickInfo(pixels([Math.round(N * 0.7), 250, 250, 250], [Math.round(N * 0.22), 12, 12, 12], [N - Math.round(N * 0.7) - Math.round(N * 0.22), 200, 30, 30]));
  assert.equal(red.accent, true);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(red.c.slice(i, i + 2), 16));
  assert.ok(r > 2 * g && r > 2 * b, `${red.c} is the red band`);
  // No accent: the original formula stands, so black over 10 percent gives charcoal.
  const dark = pickInfo(pixels([Math.round(N * 0.7), 250, 250, 250], [N - Math.round(N * 0.7), 12, 12, 12]));
  assert.equal(dark.accent, false);
  assert.ok(charcoal(dark.c), dark.c);
  // The original pick is a real colour: it is kept. White 50 percent, a dark navy block 30 percent, a red mark 6 percent.
  const rest = N - Math.round(N * 0.5) - Math.round(N * 0.3) - Math.round(N * 0.06);
  const navy = pickInfo(pixels([Math.round(N * 0.5), 250, 250, 250], [Math.round(N * 0.3), 20, 24, 60], [Math.round(N * 0.06), 200, 30, 30], [rest, 250, 250, 250]));
  assert.equal(navy.accent, false);
  const [nr, ng, nb] = [1, 3, 5].map((i) => parseInt(navy.c.slice(i, i + 2), 16));
  assert.ok(nb > 2 * nr && nb > 2 * ng && !charcoal(navy.c), `${navy.c} stays navy`);
  // A jacket whose largest bucket is dark is untouched, whatever accents it has.
  const night = pixels([Math.round(N * 0.6), 20, 24, 40], [Math.round(N * 0.3), 250, 250, 250], [N - Math.round(N * 0.6) - Math.round(N * 0.3), 200, 30, 30]);
  assert.equal(pickInfo(night).accent, false);
});

test('charcoal: near-black spines, which the summary counts', () => {
  for (const c of ['#242424', '#241c14', '#000000']) assert.ok(charcoal(c), c);
  for (const c of ['#2a2a2a', '#22304f', '#dedede']) assert.ok(!charcoal(c), c);
});

test('pick: a pale ground with a tint is kept as read, and there is no floor on lightness', () => {
  const cream = pickInfo(pixels([Math.round(N * 0.9), 246, 233, 179], [N - Math.round(N * 0.9), 200, 30, 30]));
  assert.equal(cream.accent, false);
  assert.ok(!paleNeutral(cream.c));
  assert.ok((parseInt(cream.c.slice(1, 3), 16) + parseInt(cream.c.slice(3, 5), 16) + parseInt(cream.c.slice(5, 7), 16)) / 765 > 0.75, `${cream.c} stays pale`);
});

test('coverToRead: the tile size each host allows, and nothing for a book with no cover', () => {
  assert.equal(coverToRead(undefined), null);
  assert.equal(coverToRead({ source: 'elsewhere', id: 1 }), null);
  const ol = coverToRead({ source: 'openlibrary', id: 12345 });
  assert.deepEqual([ol.src, ol.key], ['openlibrary', 'openlibrary:12345']);
  assert.match(ol.url, /^https:\/\/covers\.openlibrary\.org\/b\/id\/12345-M\.jpg/);
  const gb = coverToRead({ source: 'google', id: 'abcDEF123456', zoom: 1 });
  assert.deepEqual([gb.src, gb.key], ['googlebooks', 'googlebooks:abcDEF123456']);
  assert.match(gb.url, /^https:\/\/books\.google\.com\//);
});

test('problems: an entry is a colour, its source and the cover it came from, and must carry text', () => {
  const ok = { c: '#22304f', src: 'openlibrary', k: 'openlibrary:1' };
  assert.deepEqual(problems({ a: ok }), []);
  assert.equal(problems({ a: { ...ok, c: '#777777' } }).length, 1, 'mid grey carries neither ink');
  assert.equal(problems({ a: { ...ok, c: 'red' } }).length, 1);
  assert.equal(problems({ a: { ...ok, src: 'amazon', k: 'amazon:1' } }).length, 1);
  assert.equal(problems({ a: { ...ok, k: 'googlebooks:1' } }).length, 1);
  assert.equal(problems({ a: { ...ok, url: 'https://covers.openlibrary.org/b/id/1-M.jpg' } }).length, 1, 'no image address is stored');
  assert.equal(problems({ a: { c: '#22304f' } }).length, 1);
  assert.deepEqual(problems({ a: { ...ok, a: 1 } }), [], 'an accent pick is marked a: 1');
  assert.equal(problems({ a: { ...ok, a: true } }).length, 1);
  assert.equal(problems({ a: { ...ok, a: 0 } }).length, 1);
  const pale = { c: '#dedede', src: 'openlibrary', k: 'openlibrary:1' };
  assert.deepEqual(problems({ a: { ...pale, p: 1 } }), [], 'a pale neutral colour is marked p: 1');
  assert.equal(problems({ a: pale }).length, 1, 'a pale neutral colour with no mark');
  assert.equal(problems({ a: { ...ok, p: 1 } }).length, 1, 'p on a colour that is not pale neutral');
  assert.equal(problems({ a: { ...pale, p: true } }).length, 1);
  assert.equal(problems({ a: { ...pale, p: 1, a: 1 } }).length, 1, 'never both marks');
});

test('the shipped site/spine-colours.json is sound and names only catalog books', () => {
  const colours = JSON.parse(readFileSync(`${root}site/spine-colours.json`, 'utf8'));
  assert.deepEqual(problems(colours), []);
  const works = new Map(readFileSync(`${root}data/catalog/works.jsonl`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((w) => [w.id, w]));
  for (const [id, e] of Object.entries(colours)) {
    assert.ok(works.has(id), `${id} is not a catalog book`);
    assert.equal(coverToRead(works.get(id).cover)?.key, e.k, `${id}: the colour was read from a cover the book no longer has`);
  }
  // JavaScript lists all-digit keys (the book "1491") first whatever order they were written in, so only the
  // other ids can be checked for order.
  const named = Object.keys(colours).filter((id) => !/^\d+$/.test(id));
  assert.deepEqual(named, [...named].sort(), 'sorted by id');
});

test('a file holding the all-digit id 1491 still passes the order check', () => {
  const colours = JSON.parse('{"zebra-book":{"c":"#22304f"},"1491":{"c":"#22304f"}}');
  assert.deepEqual(Object.keys(colours), ['1491', 'zebra-book'], 'the engine puts all-digit keys first');
  const named = Object.keys(JSON.parse('{"1491":{},"a-book":{},"b-book":{}}')).filter((id) => !/^\d+$/.test(id));
  assert.deepEqual(named, [...named].sort());
});

test('the switch: off means every book takes a pigment, whatever the file holds', () => {
  assert.equal(SPINE_COVERS, 'on');
  assert.deepEqual(readSpineColours(`${root}site/spine-colours.json`, 'off'), {});
  assert.deepEqual(readSpineColours(`${root}site/no-such-file.json`, 'on'), {});
});

test('no cover image is kept in the repo for spine colours', () => {
  assert.deepEqual(readdirSync(`${root}site`).filter((f) => /^spine.*\.(jpe?g|png|webp|gif)$/i.test(f)), []);
  const src = readFileSync(`${root}scripts/spine-colours.mjs`, 'utf8');
  assert.equal((src.match(/writeFileSync\(/g) || []).length, 1, 'the script writes one file, the colours');
});

test('robotsAllow: the * group, longest rule wins, Allow on a tie', () => {
  const txt = 'User-agent: badbot\nDisallow: /\n\nUser-agent: *\nDisallow: /b/private/\nDisallow: /search\nAllow: /b/\n# note\nDisallow: /*.pdf$\n';
  assert.equal(robotsAllow(txt, '/b/id/1-M.jpg'), true);
  assert.equal(robotsAllow(txt, '/b/private/1.jpg'), false);
  assert.equal(robotsAllow(txt, '/search?q=x'), false);
  assert.equal(robotsAllow(txt, '/x/file.pdf'), false);
  assert.equal(robotsAllow(txt, '/x/file.pdf.txt'), true);
  assert.equal(robotsAllow('', '/anything'), true);
  assert.equal(robotsAllow('User-agent: *\nDisallow: /\n', '/b/id/1-M.jpg'), false);
  assert.equal(robotsAllow('User-agent: *\nDisallow:\n', '/b/id/1-M.jpg'), true);
  assert.equal(robotsAllow('User-agent: a\nUser-agent: *\nDisallow: /books\n', '/books/content?id=1'), false);
});

test('redirectOk: only https, and only the cover host or its own image store', () => {
  assert.equal(redirectOk('covers.openlibrary.org', 'https://ia800100.us.archive.org/view_archive.php?x=1'), true);
  assert.equal(redirectOk('covers.openlibrary.org', 'https://covers.openlibrary.org/b/id/2-M.jpg'), true);
  // Open Library also redirects to the bare host archive.org (first limit 20 run, Forge).
  assert.equal(redirectOk('covers.openlibrary.org', 'https://archive.org/download/x/1.jpg'), true);
  assert.equal(redirectOk('covers.openlibrary.org', 'https://notarchive.org/x.jpg'), false);
  assert.equal(redirectOk('books.google.com', 'https://googleusercontent.com/x'), true);
  assert.equal(redirectOk('books.google.com', 'https://archive.org/x.jpg'), false);
  assert.equal(redirectOk('covers.openlibrary.org', 'http://ia800100.us.archive.org/x.jpg'), false);
  assert.equal(redirectOk('covers.openlibrary.org', 'https://archive.org.example.com/x.jpg'), false);
  assert.equal(redirectOk('covers.openlibrary.org', 'https://evilarchive.org/x.jpg'), false);
  assert.equal(redirectOk('covers.openlibrary.org', 'https://lh3.googleusercontent.com/x'), false);
  assert.equal(redirectOk('books.google.com', 'https://lh3.googleusercontent.com/x'), true);
  assert.equal(redirectOk('books.google.com', 'https://books.google.com/books/content?id=1'), true);
  assert.equal(redirectOk('books.google.com', 'https://ia800100.us.archive.org/x.jpg'), false);
  assert.equal(redirectOk('books.google.com', 'https://user@books.google.com/x'), false);
  assert.equal(redirectOk('books.google.com', 'https://books.google.com:8443/x'), false);
  assert.equal(redirectOk('books.google.com', 'not a url'), false);
});

test('imageOk: raster images of 2 MB or less; never SVG, HTML or an empty body', () => {
  assert.equal(imageOk('image/jpeg', 30000), true);
  assert.equal(imageOk('image/webp; charset=binary', 30000), true);
  assert.equal(imageOk('image/svg+xml', 30000), false);
  assert.equal(imageOk('text/html', 30000), false);
  assert.equal(imageOk(null, 30000), false);
  assert.equal(imageOk('image/png', 0), false);
  assert.equal(imageOk('image/png', 2 * 1024 * 1024 + 1), false);
});

test('getCover: follows an allowed redirect, refuses others by host name, and never throws', async () => {
  const res = (status, headers = {}, body = '') => ({ status, ok: status >= 200 && status < 300, headers: new Headers(headers), arrayBuffer: async () => new TextEncoder().encode(body).buffer });
  const url = 'https://covers.openlibrary.org/b/id/1-M.jpg';
  const asked = [];
  const good = await _getCover(url, async (u, o) => {
    asked.push([u, o.redirect, o.headers['user-agent'], Boolean(o.signal)]);
    return u === url ? res(302, { location: 'https://ia600100.us.archive.org/1.jpg' }) : res(200, { 'content-type': 'image/jpeg' }, 'bytes');
  });
  assert.equal(good.type, 'image/jpeg');
  assert.equal(good.body.toString(), 'bytes');
  assert.deepEqual(asked, [[url, 'manual', 'stoareads-catalog-build', true], ['https://ia600100.us.archive.org/1.jpg', 'manual', 'stoareads-catalog-build', true]]);
  assert.deepEqual(await _getCover(url, async () => res(302, { location: 'https://elsewhere.example/1.jpg' })), { refused: 'redirect', host: 'elsewhere.example' });
  assert.deepEqual(await _getCover(url, async () => res(302, { location: url })), { refused: 'too many redirects' });
  assert.deepEqual(await _getCover(url, async () => res(200, { 'content-type': 'image/svg+xml' }, '<svg/>')), { refused: 'type or size' });
  assert.deepEqual(await _getCover(url, async () => res(200, { 'content-type': 'image/jpeg', 'content-length': '9000000' }, 'x')), { refused: 'size' });
  assert.deepEqual(await _getCover(url, async () => res(429)), { status: 429 });
  // The image store's robots.txt is asked before the redirect is followed; a disallow is a refusal, not a fetch.
  const seen = [];
  const blocked = await _getCover(url, async (u) => { seen.push(u); return res(302, { location: 'https://ia600100.us.archive.org/1.jpg' }); }, async (u) => !u.includes('archive.org'));
  assert.deepEqual(blocked, { refused: 'robots', host: 'ia600100.us.archive.org' });
  assert.deepEqual(seen, [url], 'the disallowed target was never fetched');
  assert.deepEqual(await _getCover(url, async () => { throw new TypeError('fetch failed'); }), { refused: 'network error' });
});
