// The book page's ranking analysis (SPEC-PRE-SPRINT §F, Rhea's analysis.json): `why`, `missing_line` and
// `not_counted_line` are rendered verbatim, the rank line is built from tier, rank and subject.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { analysisBlock, rankLine, whyLine, defaultUnranked, readAnalysis, shortStanding } from '../scripts/analysis.mjs';
import { GALLERY_ONLY } from './mode.mjs';

const history = { href: '/subject/history', label: 'History' };
const top = {
  tier: 'top', rank: 16, subject: { id: 'history', rank: 8 },
  prizes: [{ name: 'NBCC Award, Nonfiction', year: 2016, status: 'won', url: 'https://example.org/p' }],
  picks: [
    { name: 'Colin Calloway', standing: 'Professor of History, Dartmouth', source: 'Five Books', url: 'https://example.org/f', soft: false },
    { name: 'A Host', standing: 'podcaster', source: 'Show', url: 'https://example.org/s', soft: true },
  ],
  syllabi: [{ course: 'HIST 101', institution: 'Yale', year: 2020, url: 'https://example.org/y' }],
  breadth: { people: 1 }, why: 'Recommended by historian Colin Calloway (Five Books).', not_counted_line: 'We didn’t count 1 mention from a paid placement.',
};

test('rank line: "#16 overall, #8 in History" on the top tier, "#8 in History" when ranked, nothing unranked', () => {
  assert.equal(rankLine(top, history), '#16 overall, #8 in <a href="/subject/history">History</a>');
  assert.equal(rankLine({ ...top, tier: 'ranked' }, history), '#8 in <a href="/subject/history">History</a>');
  assert.equal(rankLine({ ...top, tier: 'unranked' }, history), '');
  assert.equal(rankLine({ ...top, tier: 'ranked', subject: { ...top.subject, tied: true } }, history), 'Joint #8 in <a href="/subject/history">History</a>');
  assert.equal(whyLine(top), top.why);
  assert.equal(whyLine({ ...top, tier: 'unranked' }), null);
});

test('Why it’s ranked: groups only when non-empty, standing and soft picks in grey, Mentioned by only from 2 people', () => {
  const html = analysisBlock(top, { subject: history });
  assert.match(html, /<h2 class="sh" id="an-title">Why it’s ranked<\/h2><p class="an-rank">#16 overall/);
  assert.match(html, /<dt>Prizes<\/dt><dd>Won the <a href="https:\/\/example\.org\/p" rel="noopener">NBCC Award, Nonfiction, 2016<span aria-hidden="true">&nbsp;↗<\/span><\/a><\/dd>/);
  // Juno #343, Rhea: standing_short, else the full standing when it fits; the source on its own line.
  assert.match(html, /<dd><span class="ev-who">Colin Calloway<\/span>, <span class="an-m">Professor of History, Dartmouth<\/span><span class="an-src"><a href="https:\/\/example\.org\/f" rel="noopener">Five Books/);
  const long = { ...top.picks[0], standing: 'Ruth Moore Professor of Biological Anthropology, Professor of Human Evolutionary Biology, Harvard University (named chair)' };
  const longHtml = analysisBlock({ ...top, picks: [long] }, { subject: history });
  assert.match(longHtml, /Colin Calloway<\/span>, <span class="an-m">Ruth Moore Professor [^<]*Harvard University<\/span><span class="an-src">/, 'a long standing wraps');
  assert.doesNotMatch(longHtml, /named chair/);
  const short = analysisBlock({ ...top, picks: [{ ...long, standing_short: 'Professor of Human Evolutionary Biology, Harvard (named chair)' }] }, { subject: history });
  assert.match(short, /Colin Calloway<\/span>, <span class="an-m">Professor of Human Evolutionary Biology, Harvard<\/span><span class="an-src">/);
  assert.doesNotMatch(short, /named chair/);
  assert.match(analysisBlock({ ...top, prizes: [{ ...top.prizes[0], status: 'finalist' }] }, { subject: history }), /Finalist for the <a/);
  assert.match(html, /A Host<\/span>[^]*?<span class="an-m">\(counted at reduced weight\)<\/span><span class="an-src">/);
  assert.match(html, /<dt>Assigned in<\/dt><dd><a href="https:\/\/example\.org\/y" rel="noopener">HIST 101, Yale, 2020/);
  assert.doesNotMatch(html, /Mentioned by/);
  assert.match(analysisBlock({ ...top, breadth: { people: 3 } }, { subject: history }), /<dt>Mentioned by<\/dt><dd>3 independent people<\/dd>/);
  assert.match(html, /<p class="an-nc">We didn’t count 1 mention from a paid placement\.<\/p><p class="an-how"><a class="lnk" href="\/about\/ranking">How we rank<\/a><\/p>/);
  assert.doesNotMatch(analysisBlock({ ...top, prizes: [], syllabi: [] }, { subject: history }), /Prizes|Assigned in/);
});

test('Why it’s ranked names only the verified recommenders the page lists, and never a register placeholder (Vera A, #687)', () => {
  const html = analysisBlock(top, { subject: history, people: ['Colin Calloway'] });
  assert.match(html, /Colin Calloway/);
  assert.doesNotMatch(html, /A Host/);
  assert.doesNotMatch(analysisBlock(top, { subject: history, people: [] }), /<dt>Recommended by/);
  assert.match(analysisBlock(top, { subject: history }), /A Host/, 'People off: every pick, as before');
  const guest = analysisBlock({ ...top, picks: [{ ...top.picks[0], standing: 'Podcast guest: show:20vc' }] }, { subject: history });
  assert.match(guest, /<span class="ev-who">Colin Calloway<\/span><span class="an-src">/);
  assert.doesNotMatch(guest, /show:/);
  // Cuts from episode titles never show either (Vera, #692).
  for (const standing of ["Sequoia's", 'Dropbox’s', '#129']) assert.doesNotMatch(analysisBlock({ ...top, picks: [{ ...top.picks[0], standing }] }, { subject: history }), /an-m">[^<(]/, standing);
  assert.equal(shortStanding({ standing: 'Partner, Sequoia Capital' }), 'Partner, Sequoia Capital');
  // Title cuts before the guest's name, trailing colons and s-possessives hide too (Vera, #699); a quoted title stays.
  for (const standing of ['Life Inside Accel Partners with', 'Shaking Up The Food Industry With', 'BETAWORKS WEEK:', 'Kleiner Perkins’', "Felicis'"])
    assert.equal(shortStanding({ standing }), '', standing);
  for (const fb of ['Interviewed by Five Books as an expert recommender on The Best ‘Anti-Memoirs’', "Interviewed by Five Books as an expert recommender on The Best 'Anti-Memoirs'"])
    assert.equal(shortStanding({ standing: fb }), fb);
  // 20VC: only a role reads as a standing.
  const vc = (standing) => shortStanding({ standing, source: 'The Twenty Minute VC (20VC)' });
  assert.equal(vc('12 Acquisitions, $1bn In Exits'), '');
  for (const role of ['Accel GP', 'Databricks CEO', 'CEO', 'Lightspeed Partner', "AppLovin's Co-Founder & CEO"]) assert.equal(vc(role), role);
});

test('Not ranked yet: the missing line verbatim, or the shared default for books with no entry', () => {
  const e = { tier: 'unranked', missing_line: 'We haven’t found a major prize we can cite.', not_counted_line: null };
  assert.match(analysisBlock(e), /<h2 class="sh" id="an-title">Not ranked yet<\/h2><p class="an-miss">We haven’t found a major prize we can cite\.<\/p><p class="an-how">/);
  assert.match(analysisBlock(null, { fallback: 'We haven’t found it.' }), /Not ranked yet<\/h2><p class="an-miss">We haven’t found it\.<\/p>/);
  assert.equal(analysisBlock(null), '');
  const a = { works: { x: { tier: 'unranked', missing_line: 'Same.' }, y: { tier: 'unranked', missing_line: 'Same.' }, z: { tier: 'unranked', missing_line: 'Other.', picks: [{ name: 'P' }] } } };
  assert.equal(defaultUnranked(a), 'Same.');
  assert.equal(defaultUnranked({ ...a, default_unranked: 'Given.' }), 'Given.');
});

test('analysis.json must come from the same inputs as ranking.json', () => {
  const ranking = JSON.parse(readFileSync(new URL('../data/rank/ranking.json', import.meta.url), 'utf8'));
  assert.ok(readAnalysis(ranking));
  assert.throws(() => readAnalysis({ ...ranking, inputs: { other: true } }), /inputs differ/);
});

test('every built book page: ranked books show their why line verbatim and Why it’s ranked; the rest show Not ranked yet (search-only) or On Stoa’s shelf (shelf, F4) and no proof line (F.1)', { skip: GALLERY_ONLY }, () => {
  const a = readAnalysis(null);
  const onShelf = new Set(
    readFileSync(new URL('../data/catalog/works.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((w) => w.shelf !== false).map((w) => w.id),
  );
  let seen = 0;
  for (const [id, e] of Object.entries(a.works)) {
    const f = new URL(`../site/book/${id}/index.html`, import.meta.url);
    if (!existsSync(f)) continue;
    const html = readFileSync(f, 'utf8');
    const proof = html.match(/<p class="proof">([^<]*)<\/p>/)?.[1];
    if (e.tier === 'unranked') {
      assert.equal(proof, undefined, id);
      // A shelf book with no rank says "On Stoa’s shelf" (F4, Juno Nov 14); a search-only one "Not ranked yet".
      assert.match(html, onShelf.has(id) ? /id="an-title">On Stoa’s shelf</ : /id="an-title">Not ranked yet</, id);
    } else {
      // The site's typesetting curls apostrophes; the words are the export's.
      const plain = (s) => String(s).replaceAll('&amp;', '&').replaceAll('&quot;', '"').replace(/[’‘]/g, "'");
      // R3-5 (Juno): a recommendation reads as the cards read it, "Recommended by" and every full name, with no role or
      // source (those stay in the Recommended by section); any other why line is the export's, verbatim.
      // With no verified recommender there is no Recommended by section, so no name in the header either (Vera A, #687).
      if (/^Recommended by /.test(e.why)) {
        if (proof === undefined) assert.doesNotMatch(html, /class="rb"/, id);
        else assert.match(plain(proof), /^Recommended by [^()]+$/, id);
      }
      else assert.equal(plain(proof), plain(e.why), id);
      assert.match(html, /id="an-title">Why it’s ranked</, id);
      // Every name in Why it's ranked is one the Recommended by section lists (Vera A, #687).
      const rb = html.match(/<section class="rb"[^]*?<\/section>/)?.[0] || '';
      const rbNames = new Set([...rb.matchAll(/class="rb-n"[^>]*>([^<]+)</g)].map((m) => m[1]));
      const an = html.match(/<section class="an"[^]*?<\/section>/)?.[0] || '';
      if (existsSync(new URL('../site/people/index.html', import.meta.url)))
        for (const m of an.matchAll(/class="ev-who"[^>]*>([^<]+)</g)) assert.ok(rbNames.has(m[1]), `${id}: ${m[1]}`);
      assert.doesNotMatch(an, /show:/, id);
    }
    assert.doesNotMatch(html, /class="why-here"/, id);
    seen++;
  }
  assert.ok(seen > 2000, `${seen} pages`);
});
