// SP-05: Before we meet, and What's next after a gathering. Rendered against a small stand-in DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.children = [];
    this.className = '';
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  addEventListener() {}
  matches(sel) {
    return sel.split(',').some((t) => t.trim().toUpperCase() === this.tagName);
  }
  append(...c) {
    this.children.push(...c);
  }
  get textContent() {
    return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('');
  }
  all(pred, out = []) {
    for (const c of this.children)
      if (c instanceof FakeEl) {
        if (pred(c)) out.push(c);
        c.all(pred, out);
      }
    return out;
  }
}
globalThis.Node = FakeNode;
globalThis.document = {
  createElement: (t) => new FakeEl(t),
  createElementNS: (_ns, t) => new FakeEl(t),
  addEventListener() {},
  documentElement: new FakeEl('html'),
};
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

const { beforeSteps, afterSteps, nextGatheringCard, rhythmNext, repeatField } = await import('../public/gatherings.js');

const steps = (ol) => ol.children.filter((c) => c instanceof FakeEl && c.tagName === 'LI');
const done = (li) => li.className === 'done';
const base = {
  id: 'g1',
  status: 'set',
  book: { id: 'b1', title: 'The Overstory' },
  notes: 'Read to chapter 9.',
  questions: ['One?', 'Two?', 'Three?'],
};

test('Before we meet: the reply step is done only once the member has answered', () => {
  for (const [answer, title, isDone] of [
    [null, 'Say if you’re coming', false],
    ['going', 'You’re going.', true],
    ['maybe', 'You might come.', true],
    ['no', 'You can’t make it.', true],
  ]) {
    const [reply] = steps(beforeSteps({ ...base, myRsvp: answer }, () => {}));
    assert.equal(done(reply), isDone, String(answer));
    assert.match(reply.textContent, new RegExp(title.replace('.', '\\.')));
    // A done step says so in words, not only with the tick.
    assert.equal(/\(done\)/.test(reply.textContent), isDone);
  }
});

test('Before we meet: read the book with the notes, then the questions, in order', () => {
  const [, read, think] = steps(beforeSteps({ ...base, myRsvp: 'going' }, () => {}));
  assert.match(read.textContent, /Read The Overstory/);
  assert.match(read.textContent, /Read to chapter 9\./);
  assert.match(think.textContent, /Think over the 3 questions/);
  assert.equal(think.all((e) => e.tagName === 'A')[0].getAttribute('href'), '#questions');
});

test('Before we meet: a note for the table only for members who might not be there', () => {
  assert.equal(steps(beforeSteps({ ...base, myRsvp: 'going' }, () => {})).length, 3);
  assert.equal(steps(beforeSteps({ ...base, myRsvp: null }, () => {})).length, 3);
  for (const a of ['no', 'maybe']) {
    const last = steps(beforeSteps({ ...base, myRsvp: a }, () => {})).at(-1);
    assert.match(last.textContent, /Leave a note for the gathering/);
  }
});

test('Before we meet: with none of its own, Stoa’s questions for a picked book', () => {
  const g = { ...base, questions: [], book: { ...base.book, stoaQuestions: ['a?', 'b?', 'c?'] }, myRsvp: 'going' };
  const think = steps(beforeSteps(g, () => {}))[2];
  assert.match(think.textContent, /Think over Stoa’s 3 questions/);
  assert.equal(think.all((e) => e.tagName === 'A')[0].getAttribute('href'), '#stoa-questions');
});

test('Before we meet: no book and no questions leaves just the reply', () => {
  const ol = beforeSteps({ ...base, book: null, questions: [], myRsvp: null }, () => {});
  assert.equal(steps(ol).length, 1);
});

const me = { club: { timezone: 'UTC' } };
const withApi = async (routes, fn) => {
  const was = globalThis.fetch;
  globalThis.fetch = async (path) => new Response(JSON.stringify(routes[path] ?? {}), { status: routes[path] ? 200 : 404 });
  try {
    return await fn();
  } finally {
    globalThis.fetch = was;
  }
};

test('What’s next: rate the book, say what stuck, and the next gathering', async () => {
  const card = await withApi(
    {
      '/api/books/b1/reviews': { mine: null },
      '/api/gatherings': {
        upcoming: [
          { id: 'x', status: 'cancelled', title: 'Off' },
          { id: 'g2', status: 'set', title: 'Part two', startsAt: 1_800_000_000_000, endsAt: 1_800_007_200_000 },
        ],
      },
    },
    () => afterSteps(me, { ...base, status: 'held' }, false),
  );
  const [rate, stuck, next] = steps(card.all((e) => e.tagName === 'OL')[0]);
  assert.equal(done(rate), false);
  assert.match(rate.textContent, /Rate The Overstory/);
  assert.match(stuck.textContent, /Say what stuck with you/);
  assert.match(next.textContent, /Next: Part two/);
});

test('What’s next: a rated book is done; nothing planned offers organizers the next one', async () => {
  const routes = { '/api/books/b1/reviews': { mine: { rating: 4 } }, '/api/gatherings': { upcoming: [] } };
  const member = await withApi(routes, () => afterSteps(me, { ...base, status: 'held' }, false));
  const [rate, , next] = steps(member.all((e) => e.tagName === 'OL')[0]);
  assert.equal(done(rate), true);
  assert.match(rate.textContent, /You rated The Overstory/);
  assert.match(next.textContent, /Nothing planned yet/);
  // No promise of an email: email can be off for the install or for the member.
  assert.match(next.textContent, /shows on Home once an organizer sets it/);
  assert.doesNotMatch(next.textContent, /You’ll hear/);
  const organizer = await withApi(routes, () => afterSteps(me, { ...base, status: 'held' }, true));
  assert.match(organizer.textContent, /Plan the next one/);
});

test('The page and porch wire it up: steps for set, What’s next for held, one porch line', async () => {
  const src = await readFile(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  assert.match(src, /g\.status === 'set' \? beforeSteps\(g, reload, round\) : null/);
  assert.match(src, /g\.status === 'held' \? await afterSteps\(me, g, organizer(, \{ stuck(, round)? \})?\) : null/);
  assert.match(src, /href: `\/gatherings\/\$\{g\.id\}#before`/);
  // Every step and porch link lands on a section that exists on the gathering page.
  for (const id of ['before', 'after', 'questions', 'stoa-questions', 'talk'])
    assert.ok(new RegExp(`id: (g\\.status === 'set' \\? )?'${id}'|\\.id = '${id}'`).test(src), id);
  assert.match(await readFile(new URL('../public/wall.js', import.meta.url), 'utf8'), /id: 'wall'/);
  // The porch points back to a gathering for a week after it, then lets it go.
  assert.match(src, /> Date\.now\(\) - 7 \* 864e5/);
  // Saved questions say who saved them; Stoa's "come even if you haven't finished" line is not used here.
  assert.match(src, /'Saved by your organizer\.'/);
  assert.doesNotMatch(src, /Saved by your organizer[^)]*even if you haven/);
});

test('a member of another club gets a 404 for the gathering and its book’s reviews, as before', async () => {
  const { setup } = await import('./helpers.js');
  const SITE = 'https://stoareads.com';
  const t = setup({ env: { SITE_URL: SITE, APP_URL: 'https://stoareads.app' }, now: () => 1_800_000_000_000 });
  const signUp = async (name, email) => {
    const res = await t.person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', {
      name,
      email,
      password: 'a long password',
    });
    const browser = t.person();
    await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
    return browser;
  };
  const ana = await signUp('Ana', 'ana@x.org');
  await ana('POST', '/api/me/clubs', { clubName: 'Night Owls', timezone: 'UTC' });
  const ben = await signUp('Ben', 'ben@x.org');
  await ben('POST', '/api/me/clubs', { clubName: 'Atlas Readers', timezone: 'UTC' });
  const book = (await ana('POST', '/api/books', { title: 'The Overstory' })).body.book;
  const g = (await ana('POST', '/api/gatherings', { bookId: book.id, startsAt: 1_800_000_000_000 + 864e5, durationMinutes: 120 }))
    .body.gathering;
  assert.equal((await ana('GET', `/api/gatherings/${g.id}`)).status, 200);
  assert.equal((await ben('GET', `/api/gatherings/${g.id}`)).status, 404);
  assert.equal((await ben('GET', `/api/books/${book.id}/reviews`)).status, 404);
});

test('Before we meet: the reading step links a free copy only when the pick has one (W2-2)', () => {
  const links = (ol) => ol.all((e) => e.tagName === 'A' && e.textContent.startsWith('Read it free'));
  const free = beforeSteps({ ...base, book: { ...base.book, freeUrl: 'https://www.gutenberg.org/ebooks/2680' } }, () => {});
  const [a] = links(free);
  assert.equal(a?.getAttribute('href'), 'https://www.gutenberg.org/ebooks/2680');
  assert.equal(a.getAttribute('rel'), 'noopener');
  assert.match(a.textContent, /\(opens in a new tab\)$/, 'says it opens a new tab');
  assert.equal(links(beforeSteps(base, () => {})).length, 0);
});

// W3-2: once a club has met and nothing is planned, the Porch card says when it last met and its one
// button is "Plan the next one" from that gathering, so the rhythm carries on. Members get no promise.
const DAY = 864e5;
const held = (id, startsAt, title = 'Night one') => ({ id, title, status: 'held', startsAt, endsAt: startsAt + 2 * 36e5 });
const buttons = (el) => el.all((e) => /\bbutton\b/.test(e.attrs.class ?? e.className ?? ''));

test('After the first meeting, the organizer’s one button is Plan the next one, from it', () => {
  const last = held('g9', Date.now() - 20 * DAY);
  const card = nextGatheringCard({ ...me, member: { role: 'organizer' } }, [], [last]);
  assert.match(card.textContent, /Last time: Night one/);
  const [button, ...more] = buttons(card);
  assert.equal(more.length, 0, 'one primary action');
  assert.equal(button.textContent, 'Plan the next one');
  assert.equal(button.getAttribute('href'), '/gatherings/new?from=g9');
  assert.match(card.textContent, /Keep your rhythm: around /);
  assert.doesNotMatch(card.textContent, /Plan a gathering/);
});

test('After the first meeting, a member sees when the club last met, with no button and no promise', () => {
  const card = nextGatheringCard({ ...me, member: { role: 'member' } }, [], [held('g9', Date.now() - 2 * DAY)]);
  assert.match(card.textContent, /Last time: Night one/);
  assert.equal(buttons(card).length, 0);
  assert.doesNotMatch(card.textContent, /You’ll hear|we’ll email|email you/i);
  // Within a week it still points to the gathering's What's next, in the same line, not a second one.
  const links = card.all((e) => e.tagName === 'A').map((a) => a.getAttribute('href'));
  assert.deepEqual(links, ['/gatherings/g9', '/gatherings/g9#after']);
  assert.equal(card.all((e) => e.className === 'after-note').length, 0);
});

test('A club that has never met keeps the plain empty card; one with something planned is unchanged', () => {
  const organizer = { ...me, member: { role: 'organizer' } };
  const fresh = nextGatheringCard(organizer, [], []);
  assert.match(fresh.textContent, /Plan a gathering/);
  assert.doesNotMatch(fresh.textContent, /Last time/);
  const planned = { id: 'g10', title: 'Night two', status: 'proposing', going: 0, replied: 0 };
  assert.doesNotMatch(nextGatheringCard(organizer, [planned], [held('g9', Date.now() - 2 * DAY)]).textContent, /Last time/);
});

test('rhythmNext keeps the gap and weekday, four weeks after a first meeting, always in the future', () => {
  const now = Date.UTC(2026, 9, 30, 12);
  const first = held('a', Date.UTC(2026, 9, 6, 19));
  assert.equal(rhythmNext(first, [first], now), Date.UTC(2026, 10, 3, 19), 'four weeks on');
  const second = held('b', Date.UTC(2026, 9, 27, 19));
  assert.equal(rhythmNext(second, [first, second], now), Date.UTC(2026, 10, 17, 19), 'the same three-week gap');
  assert.equal(rhythmNext({ startsAt: null }, [], now), null);
});

test('Plan the next one keeps the series: the form’s Repeats starts at the copied gathering’s', async () => {
  const chosen = (field) =>
    field.all((e) => e.tagName === 'OPTION' && e.getAttribute('selected') !== null).map((o) => o.textContent);
  assert.deepEqual(chosen(repeatField('biweekly')), ['Every two weeks']);
  assert.deepEqual(chosen(repeatField('monthly_last')), ['Monthly, same weekday']);
  assert.deepEqual(chosen(repeatField()), ['Doesn’t repeat']);
  const src = await readFile(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  assert.match(src, /repeatField\(from\?\.repeat\)/, 'the new-gathering form passes the copied repeat');
});

test('P3: a parts poll day shows its short weekday, and nothing while the field is empty', async () => {
  const { shortWeekday } = await import('../public/gatherings.js');
  assert.equal(shortWeekday('2026-11-17'), 'Tue');
  assert.equal(shortWeekday('2026-11-22'), 'Sun');
  assert.equal(shortWeekday(''), '');
  assert.equal(shortWeekday('nope'), '');
});

test('P3: the remove button names the whole date, since the weekday is aria-hidden', async () => {
  const { longDay } = await import('../public/gatherings.js');
  assert.equal(longDay('2026-11-19'), 'Thursday 19 November');
});
