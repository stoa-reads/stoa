// D-N3: the site's own data, merged over the shared data/BOOKS.md and data/QUESTIONS.md at build time.
//
// BOOKS.md and QUESTIONS.md stay byte-identical with the app (club books link to picks by id), so what
// only stoareads.com needs lives in site-only files, in the formats of nonfiction-loop/TAXONOMY.md §7
// and editorial/BOOKPAGE-PILOT.md:
//   data/SUBJECTS.md        the shelves: `## id | Label`, `Gloss:`, `Start here:`, `Books:`, `Also:`
//   data/BOOKS-SITE.md      books only the site has, as BOOKS.md table rows
//   data/QUESTIONS-SITE.md  their three discussion questions, as QUESTIONS.md
//   data/editorial/<id>.md  book page v2 fields for one book (Juno's SPEC-2026-11-03-book-page-v2)
// Every file is optional; with none, the site is built from BOOKS.md alone. Every claim needs a source
// (SYNTHESIS-RULES.md), so a line without one stops the build. The app never reads these files.

export const FORMS = ['Narrative', 'Argument', 'Memoir', 'Biography', 'Essays', 'Reference', 'Primary text'];
const ID = /^[a-z0-9-]+$/;
const fail = (file, msg) => {
  throw new Error(`${file}: ${msg}`);
};
const list = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);

// BOOKS.md's rule, kept in the site's own words too (Sage on #64): no hype.
const HYPE = /\b(must-read|masterpiece|life-changing|essential|unputdownable)\b/i;
const noHype = (file, text) => {
  const m = text.match(HYPE);
  if (m) fail(file, `"${m[0]}" is a hype word: say what the book does instead`);
  return text;
};
// A quoted passage stays short (25 words at most); the file's sources line says where it's from.
const shortQuotes = (file, text) => {
  for (const q of text.matchAll(/["“]([^"”]+)["”]/g)) if (q[1].split(/\s+/).length > 25) fail(file, `the quotation "${q[1].slice(0, 30)}…" is over 25 words`);
  return text;
};

/** BOOKS-SITE.md: BOOKS.md table rows (headings and prose are for people). Each needs a source link. */
export function parseSiteBooks(md = '') {
  const books = [];
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith('|') || /^\|\s*(id|-)/.test(line)) continue;
    const [id, title, author, year, why, notes = ''] = line.slice(1, -1).split('|').map((c) => c.trim());
    if (!ID.test(id) || !title || !author || !/^-?\d{1,4}$/.test(year) || !why) fail('BOOKS-SITE.md', `row "${line}" needs id, title, author, year and why`);
    if (!/https:\/\/\S+/.test(notes)) fail('BOOKS-SITE.md', `${id} needs a source link in Notes`);
    noHype('BOOKS-SITE.md', why);
    books.push({ id, title, author, year, why, notes });
  }
  return books;
}

/** SUBJECTS.md: the site's shelves, in order. Null when the file has none. */
export function parseSubjects(md = '') {
  const subjects = [];
  let s = null;
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    const head = line.match(/^## ([a-z0-9-]+) \| (.+)$/);
    if (head) {
      s = { id: head[1], label: head[2].trim(), gloss: '', start: null, startBecause: null, books: [], also: [], aliases: [] };
      subjects.push(s);
      continue;
    }
    if (line.startsWith('#')) {
      s = null;
      continue;
    }
    if (!s || !line) continue;
    const kv = line.match(/^(Gloss|Start here because|Start here|Books|Also|Aliases):\s*(.*)$/);
    if (!kv) continue;
    const [, key, val] = kv;
    if (key === 'Gloss') s.gloss = val;
    else if (key === 'Start here') s.start = val;
    else if (key === 'Books') s.books.push(...list(val));
    else if (key === 'Also') s.also.push(...list(val));
    // Other words people search for this subject by (Mason's search, N-013). Never shown on a page.
    else if (key === 'Aliases') s.aliases.push(...list(val));
    else {
      const m = val.match(/^(.+?)\s*\(([^:()]+):\s*(https:\/\/\S+)\)\s*$/) || fail('SUBJECTS.md', `${s.id}: "Start here because" needs (Source: https://...)`);
      s.startBecause = { text: m[1], source: m[2].trim(), url: m[3] };
    }
  }
  return subjects.length ? subjects : null;
}

/**
 * One data/editorial/<id>.md file: `key: value` lines, lists as `- ` lines under their key. Keys:
 * subjects, form, explores, questions, recognition, forYou (- curious: / - worth:), related, sources.
 */
export function parseEditorial(id, md) {
  const file = `editorial/${id}.md`;
  const out = { questions: [], recognition: [], related: [], sources: [] };
  let key = null;
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line === '---') continue;
    const kv = line.startsWith('- ') ? null : line.match(/^([A-Za-z]+)(?:\s*\([^)]*\))?:\s*(.*)$/);
    if (kv && kv[1] === 'Notes') kv[1] = 'notes';
    let val;
    if (kv) {
      key = kv[1];
      val = kv[2].trim();
      if (!val) continue;
    } else if (line.startsWith('- ')) val = line.slice(2).trim();
    else continue;
    switch (key) {
      case 'subjects':
        out.subjects = list(val);
        break;
      case 'notes':
        break; // For editors only: kept beside the data, never built.
      case 'form': {
        // "Biography (the author calls it ...)": the word is the form, the rest is a note for editors.
        const form = FORMS.find((f) => val === f || val.startsWith(`${f} (`));
        if (!form) fail(file, `form "${val}" is not one of ${FORMS.join(', ')}`);
        out.form = form;
        break;
      }
      case 'explores': {
        const text = shortQuotes(file, noHype(file, val.replace(/\s*\(\d+ words\)\s*$/, '')));
        if (text.split(/\s+/).length > 60) fail(file, 'explores is over 60 words');
        out.explores = text;
        break;
      }
      case 'questions': {
        // "[q-disease]" links a question to its question page (N-012); it is never shown.
        const tag = val.match(/\s*\[(q-[a-z0-9-]+)\]\s*$/);
        const text = tag ? val.slice(0, tag.index).trim() : val;
        if (!text.endsWith('?') || text.length > 140) fail(file, `"${text}" must be one question under 140 characters`);
        out.questions.push(tag ? { text, q: tag[1] } : { text });
        break;
      }
      case 'recognition': {
        const [text, where] = val.split('|').map((x) => x.trim());
        const url = where === 'same source' ? out.recognition.at(-1)?.url : where;
        if (!text || !/^https:\/\/\S+$/.test(url || '')) fail(file, `recognition "${val}" needs "<text> | https://..." (or "same source" after one)`);
        out.recognition.push({ text, url });
        break;
      }
      case 'forYou': {
        const m = val.match(/^(curious|worth):\s*(.+)$/) || fail(file, `forYou line "${val}" should start "curious:" or "worth:"`);
        out[m[1]] = shortQuotes(file, noHype(file, m[2]));
        break;
      }
      case 'related': {
        const m = val.match(/^([a-z0-9-]+)\s*\|\s*(.+)$/) || fail(file, `related "${val}" should be "<book-id> | <why>"`);
        out.related.push({ id: m[1], why: noHype(file, m[2].replace(/\s*\(once [^)]*\)/, '')) });
        break;
      }
      case 'sources': {
        const parts = val.split('|').map((x) => x.trim());
        const [name, url] = parts;
        const supports = parts.find((p) => p.startsWith('supports:'))?.slice(9).trim();
        const checked = parts.find((p) => p.startsWith('checked'))?.slice(7).trim();
        if (!name || !/^https:\/\/\S+$/.test(url || '') || !supports || !checked) fail(file, `source "${val}" should be "<name> | https://... | supports: ... | checked <when>"`);
        out.sources.push({ name, url, supports, checked });
        break;
      }
      default:
        fail(file, `unknown key "${key}"`);
    }
  }
  if ((out.questions.length || out.recognition.length || out.explores) && !out.sources.length) fail(file, 'needs at least one source');
  return out;
}

/**
 * The site's topics: BOOKS.md's books plus BOOKS-SITE.md's, shelved by SUBJECTS.md when it exists
 * (else by BOOKS.md), with each book's editorial fields under `site`. `hidden` are BOOKS.md topics
 * the site never builds (fiction, D-N1): their books may not be shelved. Every other book must be
 * shelved exactly once, so none is dropped by accident.
 */
export function applySite(base, { subjects = null, books = [], editorial = {} } = {}, hidden = new Set()) {
  const all = new Map();
  for (const t of base) for (const b of t.books) all.set(b.id, { b, from: t });
  for (const b of books) {
    if (all.has(b.id)) fail('BOOKS-SITE.md', `id ${b.id} is already used`);
    all.set(b.id, { b, from: null });
  }
  let topics;
  if (!subjects) {
    if (books.length) fail('BOOKS-SITE.md', 'new books need data/SUBJECTS.md to give them a shelf');
    topics = base.map((t) => ({ ...t, books: [...t.books] }));
  } else {
    const shelved = new Map();
    topics = subjects.map((s) => {
      const old = base.find((t) => t.id === s.id);
      if (!s.gloss) fail('SUBJECTS.md', `${s.id} needs a Gloss line`);
      const shelf = s.books.map((id) => {
        const hit = all.get(id) || fail('SUBJECTS.md', `${s.id}: no book ${id}`);
        if (hit.from && hidden.has(hit.from.id)) fail('SUBJECTS.md', `${s.id}: ${id} is fiction, and the site is nonfiction only`);
        if (shelved.has(id)) fail('SUBJECTS.md', `${id} is on both ${shelved.get(id)} and ${s.id}`);
        shelved.set(id, s.id);
        return hit.b;
      });
      for (const id of s.also) if (!all.has(id)) fail('SUBJECTS.md', `${s.id}: also-about book ${id} doesn't exist`);
      // A subject with no picks (Society, WS-19 subjects v2) is a catalogue-only subject: it has no pick
      // shelf, and its works list under it as before.
      if (!shelf.length) return null;
      if (s.start && !s.books.includes(s.start)) fail('SUBJECTS.md', `${s.id}: Start here ${s.start} is not one of its books`);
      // A Start here fact carries over from BOOKS.md only when it is about the same book, under any shelf
      // id (subjects v2 renamed biography to lives and thinking to mind, with the same Start here books).
      const because = s.startBecause || (s.start && base.find((t) => t.start === s.start && t.startBecause)?.startBecause) || null;
      const same = old && old.label === s.label;
      return {
        id: s.id,
        title: s.label,
        label: s.label,
        about: same ? old.about : s.label.toLowerCase(),
        gloss: s.gloss,
        start: s.start,
        ...(because ? { startBecause: because } : {}),
        books: s.start ? [shelf.find((b) => b.id === s.start), ...shelf.filter((b) => b.id !== s.start)] : shelf,
        ...(s.also.length ? { also: s.also } : {}),
        ...(s.aliases.length ? { aliases: s.aliases } : {}),
      };
    }).filter(Boolean);
    const missing = [...all.values()].filter(({ b, from }) => !shelved.has(b.id) && !(from && hidden.has(from.id))).map(({ b }) => b.id);
    if (missing.length) fail('SUBJECTS.md', `these books have no shelf: ${missing.join(', ')}`);
  }
  const built = new Set(topics.flatMap((t) => t.books.map((b) => b.id)));
  const topicIds = new Set(topics.map((t) => t.id));
  for (const [id, f] of Object.entries(editorial)) {
    if (!built.has(id)) fail(`editorial/${id}.md`, `${id} is not a book on the site`);
    for (const s of f.subjects || []) if (!topicIds.has(s)) fail(`editorial/${id}.md`, `subject ${s} is not a shelf`);
    // Read next leaves out books the site doesn't build (yet): no reason, no row (Juno).
    f.related = f.related.filter((r) => built.has(r.id) && r.id !== id);
  }
  for (const t of topics) t.books = t.books.map((b) => (editorial[b.id] ? { ...b, site: editorial[b.id] } : b));
  return topics;
}
