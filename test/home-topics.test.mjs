// Home's topic chips (HOME-DISCOVER-V2 §v2.2, Juno): "What are you working on?", Startups by default, re-tuning the tech
// rail (topic first) and Best in {topic} in place from /home-topic/<id>.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discoverMain, homeTopicFiles, topicChips, HOME_TOPICS, TOPIC_DEFAULT, TOPIC_PROMPT, RANKED_MAX, topicBestTitle } from '../scripts/reading-room.mjs';
import { railItems, swapRail, wireHomeTopics, TOPIC_KEY } from '../site/home-topics.js';

const row = (id, text = 'Recommended by 3 people') => ({ id, title: `Book ${id}`, by: 'A. Writer', path: `/book/${id}`, coverSrc: '', saveHref: null, year: 2020, trust: { text, ev: true } });
const ranked = ['a', 'b', 'c', 'd'].map((id) => row(id));
const founders = [row('b'), row('e')];
const topics = [
  { ...HOME_TOPICS.find((t) => t.id === 'startups'), founders: [row('e'), row('b')], ranked: [row('s1'), row('s2'), row('b')] },
  { ...HOME_TOPICS.find((t) => t.id === 'all'), founders, ranked },
];

test('the prompt, the order and Startups as the default (v2.2)', () => {
  assert.equal(TOPIC_PROMPT, 'What are you working on?');
  assert.equal(TOPIC_DEFAULT, 'startups');
  assert.deepEqual(HOME_TOPICS.map((t) => t.label), ['Startups', 'Product', 'Engineering and AI', 'Leadership', 'Investing', 'Strategy', 'Mind', 'History', 'All']);
  assert.equal(topicBestTitle(HOME_TOPICS[0]), 'Best in Startups');
  assert.equal(topicBestTitle(HOME_TOPICS.at(-1)), 'Stoa’s best');
});

test('Home draws the chips before the tech rail, Startups pressed, and its rails', () => {
  const h = discoverMain({ ranked, founders, v2: true, homeTopics: topics, links: { founders: '/best/tech-picks/' } });
  const at = (s) => h.indexOf(s);
  assert.ok(at('data-home-topics="startups"') > 0 && at('data-home-topics') < at('aria-labelledby="fi"'));
  assert.match(h, /<button type="button" class="dh-tpc" data-topic="startups" aria-pressed="true">Startups<\/button>/);
  assert.match(h, /data-topic="all" aria-pressed="false">All</);
  assert.match(h, /id="sb">Best in Startups</);
  assert.match(h, /href="\/subject\/startups">See all/);
  const best = h.slice(at('aria-labelledby="sb"'), at('aria-labelledby="sj"'));
  assert.match(best, /\/book\/s1"/);
  assert.doesNotMatch(best, /\/book\/b"/, 'a book in the tech rail is not repeated');
});

test('one topic, or none: no chips and the page as before', () => {
  for (const homeTopics of [undefined, [topics[1]]]) {
    const h = discoverMain({ ranked, founders, v2: true, homeTopics, links: {} });
    assert.doesNotMatch(h, /data-home-topics/);
    assert.match(h, /id="sb">Stoa’s best</);
  }
});

test('the topic files: one a topic, a spare tile for the day’s lead, no book in both rails', () => {
  const files = homeTopicFiles({ homeTopics: topics, links: { founders: '/best/tech-picks/', ranked: '/best/top/' } });
  assert.deepEqual(Object.keys(files).sort(), ['site/home-topic/all.json', 'site/home-topic/startups.json']);
  const s = JSON.parse(files['site/home-topic/startups.json']);
  assert.equal(s.max, RANKED_MAX);
  assert.deepEqual(s.fi.items.map((x) => x.id), ['e', 'b']);
  assert.deepEqual(s.sb.items.map((x) => x.id), ['s1', 's2']);
  assert.equal(s.sb.title, 'Best in Startups');
  assert.match(s.fi.items[0].html, /^<li class="card" data-book-id="e"/);
  assert.equal(JSON.parse(files['site/home-topic/all.json']).sb.href, '/best/top/');
  assert.match(topicChips(topics, topics[0], 'x'), /data-lead="x"/);
});

test('railItems drops the day’s lead and keeps the first max', () => {
  const rail = { items: ['a', 'b', 'c', 'd'].map((id) => ({ id, html: id })) };
  assert.deepEqual(railItems(rail, { lead: 'b', max: 2 }).map((x) => x.id), ['a', 'c']);
});

// A small stand-in for the DOM: enough for swapRail and wireHomeTopics.
function fakeEl(attrs = {}) {
  const el = { attrs: { ...attrs }, dataset: {}, style: {}, children: [], textContent: '', innerHTML: '', scrollLeft: 5, listeners: {} };
  el.getAttribute = (k) => el.attrs[k] ?? null;
  el.setAttribute = (k, v) => (el.attrs[k] = String(v));
  el.removeAttribute = (k) => delete el.attrs[k];
  el.getBoundingClientRect = () => ({ height: 300 });
  el.addEventListener = (t, f) => (el.listeners[t] = f);
  return el;
}
function fakeSection() {
  const list = fakeEl(), h2 = fakeEl(), all = fakeEl({ href: '/old' });
  const sec = fakeEl();
  sec.querySelector = (s) => (s === 'ul.rail' ? list : s === 'h2' ? h2 : s === '.sec-h a' ? all : null);
  sec.querySelectorAll = () => [];
  return { sec, list, h2, all };
}

test('swapRail swaps title, See all and tiles, holding the rail’s height', () => {
  const { sec, list, h2, all } = fakeSection();
  assert.equal(swapRail(sec, { title: 'Best in Mind', href: '/subject/psychology', items: [{ id: 'a', html: '<li>a</li>' }] }, { max: 12 }), true);
  assert.equal(h2.textContent, 'Best in Mind');
  assert.equal(all.attrs.href, '/subject/psychology');
  assert.equal(list.innerHTML, '<li>a</li>');
  assert.equal(list.style.minHeight, '300px');
  assert.equal(list.scrollLeft, 0);
  assert.equal(swapRail(sec, { items: [] }, {}), false, 'an empty rail never replaces tiles');
});

test('wireHomeTopics: a tap swaps both rails, presses the chip and is remembered; a failed fetch changes nothing', async () => {
  const mk = () => {
    const chips = ['startups', 'mind', 'bad'].map((t) => { const c = fakeEl({ 'aria-pressed': String(t === 'startups') }); c.dataset.topic = t; return c; });
    const box = fakeEl();
    box.dataset.homeTopics = 'startups';
    box.dataset.lead = 'x';
    box.querySelectorAll = () => chips;
    const fi = fakeSection(), sb = fakeSection();
    const events = [];
    const doc = {
      querySelector: (s) => (s === '[data-home-topics]' ? box : null),
      getElementById: (id) => ({ closest: () => (id === 'fi' ? fi.sec : sb.sec) }),
      dispatchEvent: (e) => events.push(e.type),
    };
    return { chips, box, fi, sb, doc, events };
  };
  const data = { max: 12, fi: { title: 'What tech builders recommend', href: '/best/tech-picks/', items: [{ id: 'x', html: 'X' }, { id: 'm', html: 'M' }] }, sb: { title: 'Best in Mind', href: '/subject/psychology', items: [{ id: 'p', html: 'P' }] } };
  const store = new Map();
  const st = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const fetcher = async (url) => (url.endsWith('/mind.json') ? { ok: true, json: async () => data } : { ok: false, status: 404 });
  const w = mk();
  const ctl = wireHomeTopics(w.doc, { store: st, fetcher });
  assert.equal(await ctl.choose('mind'), true);
  assert.equal(w.fi.list.innerHTML, 'M', 'the lead x is left out');
  assert.equal(w.sb.h2.textContent, 'Best in Mind');
  assert.equal(w.chips[1].attrs['aria-pressed'], 'true');
  assert.equal(w.chips[0].attrs['aria-pressed'], 'false');
  assert.equal(store.get(TOPIC_KEY), 'mind');
  assert.deepEqual(w.events, ['stoa:rows']);
  assert.equal(await ctl.choose('bad'), false);
  assert.equal(w.chips[1].attrs['aria-pressed'], 'true', 'the shown topic stays pressed');
  assert.equal(w.sb.h2.textContent, 'Best in Mind');
  // A fresh visit applies the remembered topic.
  store.set(TOPIC_KEY, 'mind');
  const v = mk();
  wireHomeTopics(v.doc, { store: st, fetcher });
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(v.sb.h2.textContent, 'Best in Mind');
});

test('a topic whose file fails is not remembered (Vera on #702)', async () => {
  const chips = ['startups', 'bad'].map((t) => ({ dataset: { topic: t }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; } }));
  const box = { dataset: { homeTopics: 'startups' }, querySelectorAll: () => chips, addEventListener() {}, setAttribute() {}, removeAttribute() {} };
  const doc = { querySelector: () => box, getElementById: () => null, dispatchEvent() {} };
  const store = new Map();
  const ctl = wireHomeTopics(doc, { store: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, fetcher: async () => ({ ok: false, status: 500 }) });
  assert.equal(await ctl.choose('bad'), false);
  assert.equal(store.has(TOPIC_KEY), false);
});
