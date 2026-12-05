// Reading paths: ordered "start here, then this" sequences per topic for tech readers, such
// as product management in five books. Theo curates data/lists/paths.json (argmax stoa/data/lists, checked there by
// test/stoa-paths.test.mjs): every step is a shelved work, its why line is Stoa's own note on the step's place in the
// order, and every proof entry is a counted pick (a person and the source URL where they recommended it). This file
// only lays them out: /paths lists every path, /paths/<slug> shows one, numbered. Nothing here is invented: a step
// that is no longer on a shelf, or a proof whose person has no name in the register, is left out, and a path left
// with fewer than three steps isn't built.
import { existsSync, readFileSync } from 'node:fs';
import { coverBox, toneOf } from './cover-tone.mjs';

export const PATHS_PATH = '/paths';
export const PATHS_MIN = 3;
export const pathPath = (slug) => `${PATHS_PATH}/${slug}`;
export const PATHS_EXTRA = '\n    <link rel="stylesheet" href="/css/paths.css" />';

const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/** data/lists/paths.json, or null without it. */
export function readPaths(path) {
  if (!existsSync(path)) return null;
  const j = JSON.parse(readFileSync(path, 'utf8'));
  if (j?.v !== 1 || !Array.isArray(j.paths)) throw new Error(`${path}: want {"v":1,"paths":[...]}`);
  return j;
}

/** "Lenny Rachitsky", "A and B", "A, B and C". */
const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** A source's host for its link text: "lennysnewsletter.com". */
export const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/**
 * The paths that can be shown: each step joined to its book row (`rowOf(id)`, null for a book not on Stoa) and its
 * proof to a person (`person(slug)` -> { name, href } or null). Steps without a row or without one named proof drop out;
 * a path with fewer than PATHS_MIN steps left drops out. `noteOf(id, row)`, when given, is each step's note in place of
 * the file's own why line. `deks: false` leaves out each path's own description line.
 */
export function pathsFrom(file, { rowOf, person, noteOf = null, deks = true }) {
  const out = [];
  for (const p of file?.paths || []) {
    if (!/^[a-z0-9-]+$/.test(p.slug || '') || !p.title) continue;
    const steps = [];
    for (const s of p.steps || []) {
      const row = rowOf(s.id);
      if (!row) continue;
      const proof = [];
      for (const q of s.proof || []) {
        const who = person(q.person);
        if (who && /^https?:\/\//.test(q.source || '') && !proof.some((x) => x.name === who.name)) proof.push({ ...who, source: q.source });
      }
      if (!proof.length) continue;
      steps.push({ row, why: String((noteOf ? noteOf(s.id, row) : s.why) || '').trim(), proof });
    }
    if (steps.length >= PATHS_MIN) out.push({ slug: p.slug, topic: /^[a-z0-9-]+$/.test(p.topic || '') ? p.topic : '', title: p.title, dek: deks ? String(p.dek || '').trim() : '', by: p.by || 'Stoa editors', updated: p.updated || '', steps });
  }
  return out;
}

const dateLine = (d) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return '';
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};
const cover = (r, width) => coverBox({ src: r.coverSrc || null, title: r.title, by: r.by, tone: toneOf(r), width });

/** The index: every path, its dek and its books' covers in order. */
export function pathsIndexMain(paths) {
  const card = (p) => `
          <li class="pt-card">
            <a class="pt-card-a" href="${pathPath(p.slug)}">
              <h2 class="pt-card-t">${esc(p.title)}</h2>
              ${p.dek ? `<p class="pt-card-d">${esc(p.dek)}</p>` : ''}
              <span class="pt-card-cv" aria-hidden="true">${p.steps.map((s) => `<span class="pt-mini">${cover(s.row, 64)}</span>`).join('')}</span>
              <span class="pt-card-n">${p.steps.length} books, in order</span>
            </a>
          </li>`;
  return `
    <main id="main" class="pt">
      <section class="w pt-top">
        <h1 class="pt-h">Reading paths</h1>
        <p class="pt-dek">Where to start on a subject, and what to read next. Each path is a short sequence chosen by Stoa’s editors, and every book on it is recommended by people Stoa can cite.</p>
      </section>
      <div class="w">
        <ul class="pt-cards" role="list">${paths.map(card).join('')}
        </ul>
      </div>
    </main>
`;
}

/** One path: its steps, numbered, each with its cover, why line and who recommends it (linked to the source). */
export function pathMain(p, { others = [] } = {}) {
  // Every person in the line has a source link. On a wide screen they are numbered links with 44 px hit areas; on a
  // phone they fold into one "Sources" disclosure of full-width rows (Juno on #737). Only one of the two shows.
  const proofLine = (proof) => {
    const names = proof.map((q) => (q.href ? `<a href="${esc(q.href)}">${esc(q.name)}</a>` : esc(q.name)));
    const srcs = proof.map((q, i) => `<a class="pt-src" href="${esc(q.source)}" rel="noopener" aria-label="Source for ${esc(q.name)}: ${esc(hostOf(q.source))}">${proof.length > 1 ? `${i + 1}` : esc(hostOf(q.source))}<span aria-hidden="true">&nbsp;↗</span></a>`);
    const rows = proof.map((q) => `<li><a class="pt-srow" href="${esc(q.source)}" rel="noopener"><span>${esc(q.name)}</span> <span class="pt-host">${esc(hostOf(q.source))}&nbsp;<span aria-hidden="true">↗</span></span></a></li>`);
    return `<p class="pt-proof">Recommended by ${andList(names)} <span class="pt-srcs">${srcs.join(' ')}</span></p>
              <details class="pt-srcd"><summary>${proof.length > 1 ? 'Sources' : 'Source'}</summary><ul role="list">${rows.join('')}</ul></details>`;
  };
  const step = (s, i) => `
          <li class="pt-step" data-book-id="${esc(s.row.id)}">
            <span class="pt-num" aria-hidden="true">${i + 1}</span>
            <a class="pt-cv" href="${esc(s.row.path)}" tabindex="-1" aria-hidden="true">${cover(s.row, 96)}</a>
            <div class="pt-tx">
              <h2 class="pt-t"><a href="${esc(s.row.path)}">${esc(s.row.title)}</a></h2>
              ${s.row.by ? `<p class="pt-by">${esc([s.row.by, s.row.year].filter(Boolean).join(', '))}</p>` : ''}
              ${s.why ? `<p class="pt-why">${esc(s.why)}</p>` : ''}
              ${proofLine(s.proof)}
              ${s.row.saveHref ? `<p class="pt-acts"><a class="pt-save" href="${esc(s.row.saveHref)}" aria-label="Want to read ${esc(s.row.title)}"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg> Want to read</a></p>` : ''}
            </div>
          </li>`;
  const updated = dateLine(p.updated);
  return `
    <main id="main" class="pt">
      <section class="w pt-top">
        <p class="pt-crumb"><a href="${PATHS_PATH}">Reading paths</a></p>
        <h1 class="pt-h">${esc(p.title)}</h1>
        ${p.dek ? `<p class="pt-dek">${esc(p.dek)}</p>` : ''}
      </section>
      <div class="w">
        <ol class="pt-steps" role="list">${p.steps.map(step).join('')}
        </ol>
        <p class="pt-note">Chosen and ordered by ${esc(p.by)}${updated ? `, ${esc(updated)}` : ''}. The notes on each step are Stoa’s; every recommendation links to where the person made it.</p>
        ${
          others.length
            ? `<nav class="pt-more" aria-labelledby="pt-more-h"><h2 class="pt-more-h" id="pt-more-h">More reading paths</h2><ul role="list">${others
                .map((o) => `<li><a href="${pathPath(o.slug)}">${esc(o.title)}</a></li>`)
                .join('')}</ul></nav>`
            : ''
        }
      </div>
    </main>
`;
}

/**
 * A genre page's link to its reading path, under the page's lede (Juno, Nov 29): "Reading path: Product management in
 * five books". `html` is the built genre page; returns it unchanged when its header isn't found.
 */
export function withPathLink(html, p) {
  const link = `<p class="g-path"><a href="${pathPath(p.slug)}">Reading path: ${esc(p.title)}</a></p>`;
  const m = /(<h1 id="title"[^>]*>[\s\S]*?<\/h1>(?:<p class="lede">[\s\S]*?<\/p>)?)/.exec(html);
  return m && !html.includes('class="g-path"') ? html.replace(m[1], `${m[1]}${link}`) : html;
}
