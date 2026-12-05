// Builds components.html: every Gallery component and state on one page (DESIGN-C.md §2). Run with node.
// The books are real catalogue books; reasons and prizes are the ones site/books.json already states.
import { readFileSync, writeFileSync } from 'node:fs';

const topics = JSON.parse(readFileSync(new URL('../../site/books.json', import.meta.url), 'utf8')).topics;
const find = (id) => {
  for (const t of topics) for (const b of t.books) if (b.id === id) return { ...b, topic: t };
  throw new Error(`no ${id}`);
};
const pb = find('the-power-broker');
const tfs = find('thinking-fast-and-slow');
const hawk = find('h-is-for-hawk');
const lacks = find('immortal-life-of-henrietta-lacks');
const end = find('endurance');
// Covers Juno used for the renders (prototype/covers), served at /design/covers/ for the shots only.
const cover = {
  'the-power-broker': 'power-broker',
  'thinking-fast-and-slow': 'thinking',
  'h-is-for-hawk': 'hawk',
  'immortal-life-of-henrietta-lacks': 'henrietta-lacks',
  endurance: 'endurance',
};
const extra = [
  { id: 'educated', title: 'Educated', author: 'Tara Westover', year: '2018', c: 'educated' },
  { id: 'say-nothing', title: 'Say Nothing', author: 'Patrick Radden Keefe', year: '2018', c: 'say-nothing' },
  { id: 'the-wager', title: 'The Wager', author: 'David Grann', year: '2023', c: 'wager' },
  { id: 'into-thin-air', title: 'Into Thin Air', author: 'Jon Krakauer', year: '1997', c: 'into-thin-air' },
  { id: 'warmth', title: 'The Warmth of Other Suns', author: 'Isabel Wilkerson', year: '2010', c: 'warmth' },
];
for (const b of [pb, tfs, hawk, lacks, end]) b.c = cover[b.id];
const books = [pb, tfs, hawk, lacks, end].concat(extra);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const img = (b, w = 184) => `<img class="cov" src="/design/covers/${b.c}.jpg" alt="" width="${w}" height="${Math.round(w * 1.5)}" loading="lazy" />`;
const notRanked = `<p class="rank"><span class="rank-k">Ranking:</span>Not yet ranked. We haven't gathered enough evidence on this book yet.</p>`;
const proof = (b) => (b.prizes?.length ? `<p class="proof"><a href="#">${esc(b.prizes[0].replace(/\.$/, ''))}</a></p>` : '');
const tile = (b, why = false) => `<li class="tile"><a class="tile-a" href="#">${img(b)}<h3>${esc(b.title)}</h3><p class="by">${esc(b.author)}</p>${why && b.why ? `<p class="why">${esc(b.why)}</p>` : ''}</a></li>`;
const chev = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`;
const icon = (d) => `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8">${d}</svg>`;
const SEARCH = icon('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>');
const MENU = icon('<path d="M4 7h16M4 12h16M4 17h16"/>');
const SAVE = `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 3h12v18l-6-4-6 4z"/></svg>`;
// Theo's 12 (WS-19, data/SUBJECTS.md in subjects-v2.patch); the Stoics is a collection now.
const SUBJECTS = [
  ['History', 'How we got here, told by people who check their sources.'],
  ['Lives', 'Lives worth knowing, warts and all.'],
  ['Society', 'How people live together: cities, crime, schools and sport.'],
  ['Politics and power', 'How people govern, and what power does to them.'],
  ['Economics', 'How wealth is made, shared and lost.'],
  ['Science', 'How the world works, and how we found out.'],
  ['Technology', 'The machines, codes and systems that changed how we live.'],
  ['Health and medicine', "Bodies, disease, and what medicine can and can't do."],
  ['Mind and behavior', 'How minds work, why we disagree, and how to judge better.'],
  ['Philosophy and religion', 'Big questions about how to live, what we can know, and what people have believed.'],
  ['Nature and place', 'Paying attention to the living world.'],
  ['Arts and craft', 'Art, music, writing and making, and the people who did them well.'],
];
const subjects = SUBJECTS.map(([l]) => l);
const GROUPS = {
  Collections: ['Picks', 'Long reads', 'Start here', 'The Stoics', 'Prizes'],
  Clubs: ["Questions for your club's book", 'Start a club', 'Join with an invite link', 'What a club is'],
  About: ['About Stoa', 'How we rank'],
};
const CHEV_S = '<svg class="chev" width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const row = (b, { pick = false, saved = false, long = false } = {}) => `<li class="row">${img(b, 56)}<div><a class="row-t" href="#"${long ? ` title="${esc(b.title)}"` : ''}>${esc(b.title)}${pick ? ' <span class="pick-mark">Pick</span>' : ''}</a><p class="by">${esc(b.author)}, ${b.year}</p></div>${notRanked}<button class="save" type="button" aria-pressed="${saved}" aria-label="${saved ? 'Saved' : 'Save'} ${esc(b.title)}">${SAVE}</button></li>`;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Gallery components</title>
<link rel="stylesheet" href="/css/tokens.css" />
<link rel="stylesheet" href="/css/gallery.css" />
<script type="module" src="/gallery.js"></script>
<style>.state{margin:var(--s5) 0 var(--s2);font:600 var(--fs-meta)/1.3 var(--sans);color:var(--faint)}</style>
</head>
<body>
<a class="skip" href="#main">Skip to the books</a>
<header class="hd">
  <div class="hd-in">
    <a class="brand" href="#">StoaReads</a>
    <ul class="hd-nav">
      <li><button class="hd-menu" type="button" aria-expanded="false" aria-controls="m-subjects" aria-current="true">Subjects ${chev}</button>
        <ul class="hd-panel two" id="m-subjects" hidden>${SUBJECTS.map(([l, g]) => `<li><a href="#">${esc(l)}<small>${esc(g)}</small></a></li>`).join('')}</ul></li>
      <li><button class="hd-menu" type="button" aria-expanded="false" aria-controls="m-coll">Collections ${chev}</button>
        <ul class="hd-panel" id="m-coll" hidden>${GROUPS.Collections.map((x) => `<li><a href="#">${x}</a></li>`).join('')}</ul></li>
      <li><button class="hd-menu" type="button" aria-expanded="false" aria-controls="m-clubs">Clubs ${chev}</button>
        <ul class="hd-panel" id="m-clubs" hidden>${GROUPS.Clubs.map((x) => `<li><a href="#">${esc(x)}</a></li>`).join('')}</ul></li>
      <li><button class="hd-menu" type="button" aria-expanded="false" aria-controls="m-about">About ${chev}</button>
        <ul class="hd-panel" id="m-about" hidden>${GROUPS.About.map((x) => `<li><a href="#">${x}</a></li>`).join('')}</ul></li>
    </ul>
    <form class="hd-search" role="search" action="/browse">
      <label class="hd-field">${SEARCH}<span class="vh">Search books</span><input name="q" type="search" placeholder="Search 1,577 books" autocomplete="off" /></label>
      <button class="hd-icon" type="button" data-search-open aria-label="Search">${SEARCH}</button>
    </form>
    <a class="hd-app" href="#">Open the app</a>
    <button class="hd-icon" type="button" data-sheet="sheet-menu" aria-label="Menu">${MENU}</button>
  </div>
</header>
<dialog class="hd-sheet" id="sheet-menu" aria-label="Menu">
  <div class="sheet-h"><span class="brand">StoaReads</span><button class="hd-icon" type="button" data-close aria-label="Close">${icon('<path d="M6 6l12 12M18 6L6 18"/>')}</button></div>
  <div class="sheet-b">
    <details open><summary>Subjects ${CHEV_S}</summary><ul>${subjects.map((l) => `<li><a href="#">${esc(l)}</a></li>`).join('')}</ul></details>
    ${Object.entries(GROUPS).map(([g, items]) => `<details><summary>${g} ${CHEV_S}</summary><ul>${items.map((x) => `<li><a href="#">${esc(x)}</a></li>`).join('')}</ul></details>`).join('\n    ')}
  </div>
</dialog>

<main id="main">
<section class="band"><div class="w" style="padding-top:var(--s5);padding-bottom:var(--s5)">
  <p class="state" style="color:var(--band-soft)">Hero search field</p>
  <h1 style="font-size:var(--fs-hero);line-height:1">Every book on StoaReads</h1>
  <form class="big-s" role="search" action="/browse">${SEARCH}<label class="vh" for="hq">Search books</label><input id="hq" name="q" type="search" placeholder="Search 1,577 books" /></form>
</div></section>

<div class="w">
  <section class="sec" data-rail>
    <div class="sec-h"><h2>Picks</h2><div class="sec-tools"><div class="rail-arrows"><button type="button" aria-label="Back">‹</button><button type="button" aria-label="More">›</button></div><a class="lnk" href="#">See all</a></div></div>
    <p class="state">Rail, many items, with reasons</p>
    <ul class="rail" role="list">${books.map((b) => tile(b, true)).join('')}</ul>
  </section>

  <section class="sec">
    <p class="state">Rail, 1 to 5 items: no scrolling, no arrows</p>
    <ul class="rail few" role="list">${books.slice(0, 3).map((b) => tile(b)).join('')}</ul>
  </section>

  <section class="sec">
    <p class="state">Grid, plus a cover still loading and a search-only book with no verified cover</p>
    <ul class="grid" role="list">${books.slice(0, 4).map((b) => tile(b)).join('')}
      <li class="tile"><a class="tile-a" href="#"><div class="cov" role="img" aria-label="Cover loading"></div><h3>${esc(extra[0].title)}</h3><p class="by">${esc(extra[0].author)}</p></a></li>
      <li class="tile"><a class="tile-a" href="#"><div class="cov cov-none" aria-hidden="true">${esc(extra[4].title)}</div><h3>${esc(extra[4].title)}</h3><p class="by">${esc(extra[4].author)}</p></a></li>
    </ul>
  </section>

  <section class="sec">
    <p class="state">Book rows: pick, saved, and a long title cut at 3 lines</p>
    <ul class="rows">${row(pb, { pick: true })}${row(tfs, { saved: true })}${row(lacks, { long: true })}</ul>
  </section>

  <section class="sec">
    <div class="sec-h"><h2>Collections</h2></div>
    <p class="state">Collection cards: 3 covers, 2 covers, 1 cover</p>
    <ul class="colls">
      <li><a class="coll" href="#"><span class="coll-s">${img(pb, 70)}${img(end, 70)}${img(hawk, 70)}</span><span class="coll-t">Long reads</span><span class="coll-r">Big books that repay the time.</span></a></li>
      <li><a class="coll" href="#"><span class="coll-s">${img(tfs, 70)}${img(lacks, 70)}</span><span class="coll-t">Prizes</span><span class="coll-r">Books that won or were shortlisted for a major prize.</span></a></li>
      <li><a class="coll" href="#"><span class="coll-s">${img(end, 70)}</span><span class="coll-t">Start here</span><span class="coll-r">One way into each subject.</span></a></li>
    </ul>
  </section>

  <section class="sec">
    <div class="sec-h"><h2>Subjects</h2></div>
    <ul class="subj">${subjects.map((s) => `<li><a href="#">${esc(s)}</a></li>`).join('')}</ul>
  </section>
</div>

<section class="band sec"><div class="w opener">
  <div><p class="crumbs"><a href="#">Subjects</a><span>History</span></p><h1>History</h1><p class="lede">${esc(SUBJECTS[0][1])}</p><p class="count-l">283 books</p></div>
  <div class="strip">${[end, pb, hawk, lacks].map((b) => img(b, 160)).join('')}</div>
</div></section>
<div class="w">
  <p class="state">Spotlight, with a pick</p>
  <div class="spot">${img(end, 240)}<div><p class="kick">A pick in History</p><h2>${esc(end.title)}</h2><p class="by">${esc(end.author)}, ${end.year}</p><p class="why">${esc(end.why)}</p><a class="lnk" href="#">Why we picked it</a></div></div>

  <p class="state">Listing tools: facets, count, sort, view toggle, active filters, pager</p>
  <div class="lst">
    <aside class="facets" aria-label="Refine"><h2>Refine</h2>
      <fieldset><legend>Show</legend><label><input type="radio" name="show" checked /> All</label><label><input type="radio" name="show" /> Picks only</label><label><input type="radio" name="show" /> Ranked only</label></fieldset>
      <fieldset><legend>Published</legend><label><input type="radio" name="pub" checked /> Any time</label><label><input type="radio" name="pub" /> Since 2000</label><label><input type="radio" name="pub" /> 1900 to 1999</label><label><input type="radio" name="pub" /> Before 1900</label></fieldset>
      <fieldset><legend>Length</legend><label><input type="checkbox" /> Long reads only</label></fieldset>
    </aside>
    <div>
      <div class="lst-bar"><p class="count">283 books</p><button class="btn ghost rf-open" type="button" data-sheet="sheet-refine">Refine</button><label class="sel"><span>Sort</span> <select><option>Best first</option><option>Newest</option></select></label><div class="view" role="group" aria-label="View"><button type="button" aria-pressed="true">Grid</button><button type="button" aria-pressed="false">List</button></div></div>
      <ul class="chips"><li><button class="chip" type="button">Since 2000 <span aria-hidden="true">×</span><span class="vh">Remove</span></button></li><li><a class="lnk" href="#">Clear all</a></li></ul>
      <ul class="grid">${books.slice(0, 5).map((b) => tile(b)).join('')}</ul>
      <nav class="pager" aria-label="Pages"><a href="#">1</a><a href="#" aria-current="page">2</a><a href="#">3</a><a href="#">4</a><span>of 15</span><a class="nx" href="#">Next</a></nav>
    </div>
  </div>
  <dialog class="rf-sheet" id="sheet-refine" aria-label="Refine"><h2>Refine</h2><label class="sel rf-sort"><span>Sort</span> <select><option>Best first</option><option>Newest</option></select></label><fieldset><legend>Show</legend><label><input type="radio" name="s2" checked /> All</label><label><input type="radio" name="s2" /> Picks only</label></fieldset><button class="btn" type="button" data-close>Show 283 books</button></dialog>

  <p class="state">No results</p>
  <div class="empty"><h2>No books match these filters.</h2><div class="acts"><button class="btn ghost" type="button">Clear filters</button><a class="lnk" href="#">History</a><a class="lnk" href="#">Lives</a><a class="lnk" href="#">Science</a></div></div>
</div>

<section class="band sec"><div class="w bk">
  <p class="crumbs"><a href="#">Subjects</a><a href="#">${esc(pb.topic.label)}</a></p>
  <div class="bk-c">${img(pb, 260)}</div>
  <div class="bk-h"><h1>${esc(pb.title)}</h1><p class="by">${esc(pb.author)}, ${pb.year}, ${pb.pages.toLocaleString('en-US')} pages</p>${proof(pb)}</div>
  <div class="bk-r"><p class="why">${esc(pb.why)}</p>${notRanked}<div class="acts"><button class="btn" type="button">${SAVE} Save in Stoa</button><a class="btn ghost" href="#">Search Amazon</a></div></div>
</div></section>
<div class="w sec bk-body">
  <dl class="facts"><dt>Length</dt><dd>${(pb.lengthLabel || `${pb.pages} pages`).replace(/\d{4,}/g, (n) => Number(n).toLocaleString('en-US'))}</dd><dt>Subjects</dt><dd><a href="#">${esc(pb.topic.label)}</a></dd><dt>Prize</dt><dd>${esc(pb.prizes[0].replace(/\.$/, ''))}</dd><dt>Ranking</dt><dd><a href="#">How we rank</a></dd></dl>
  <section class="qs"><h2>For your club</h2><ol>${pb.questions.map((q) => `<li>${esc(q)}</li>`).join('')}</ol><p class="note">Questions we wrote from what the book covers.</p><a class="lnk" href="#">Read it with a club</a></section>
</div>
<div class="w">
  <p class="state">Buttons: primary, ghost, saved</p>
  <div class="acts"><button class="btn" type="button">${SAVE} Save in Stoa</button><button class="btn ghost" type="button">Search Amazon</button><button class="btn ghost is-saved" type="button" aria-pressed="true">${SAVE} Saved</button></div>
  <p class="state">Ranking slot: not yet ranked</p>${notRanked}
</div>
</main>

<footer class="ft"><div class="ft-in">
  <div class="ft-b"><a class="brand" href="#">StoaReads</a><p>Nonfiction worth your time, and a place to read it with others.</p></div>
  <nav class="ft-sub" aria-label="Subjects"><h2>Subjects</h2><button class="ft-more" type="button">All subjects ${chev}</button><ul>${subjects.map((s) => `<li><a href="#">${esc(s)}</a></li>`).join('')}</ul></nav>
  <nav aria-label="More"><h2>More</h2><ul>${['Collections', 'Prizes', 'How we rank', 'Clubs', 'About', 'Privacy'].map((x) => `<li><a href="#">${x}</a></li>`).join('')}</ul></nav>
</div></footer>
</body>
</html>
`;
writeFileSync(new URL('./components.html', import.meta.url), html);
console.log('wrote components.html');
