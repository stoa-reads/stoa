// Genres v2: the taxonomy is data/catalog/genres.json and this script applies it to every work.
// `node scripts/genres.mjs` reclassifies the whole catalog and writes data/catalog/genre-map.tsv, so a new
// or widened genre is one config edit and a rerun; new works are classified the same way on their first
// build. Deterministic rules only (no model call), so a rerun with the same inputs gives the same map.
// Per-book corrections: data/catalog/genre-fixes.tsv (id, genre, sub, reason), which always win.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CATALOG = join(ROOT, "data", "catalog");

/** Reads and checks the config: known genres and subs only, every pattern compiles, every rule names a home. */
export function readGenres(path = join(CATALOG, "genres.json")) {
  return checkGenres(JSON.parse(readFileSync(path, "utf8")));
}

export function checkGenres(cfg) {
  const subs = new Map(
    cfg.genres.map((g) => [g.id, new Set(g.subs.map(([id]) => id))]),
  );
  if (subs.size !== cfg.genres.length)
    throw new Error("genres.json: repeated genre id");
  const patterns = Object.fromEntries(
    Object.entries(cfg.patterns).map(([k, p]) => [k, new RegExp(p, "i")]),
  );
  cfg.rules.forEach((r, i) => {
    const where = `genres.json rule ${i + 1} (${r.rule || "unnamed"})`;
    if (!Array.isArray(r.home) || !r.home.length)
      throw new Error(`${where}: needs a home list`);
    if (!subs.has(r.genre))
      throw new Error(`${where}: unknown genre ${r.genre}`);
    for (const s of [r.sub, ...Object.values(r.subFrom || {})])
      if (!subs.get(r.genre).has(s))
        throw new Error(`${where}: ${s} is not a sub-genre of ${r.genre}`);
    for (const k of [...(r.any || []), ...(r.none || [])])
      if (!patterns[k]) throw new Error(`${where}: unknown pattern ${k}`);
  });
  return { ...cfg, subs, compiled: patterns };
}

/** genre-fixes.tsv as id → { genre, sub, reason }. Empty when the file is missing. */
export function readGenreFixes(cfg, path = join(CATALOG, "genre-fixes.tsv")) {
  const out = new Map();
  if (!existsSync(path)) return out;
  readFileSync(path, "utf8")
    .split("\n")
    .forEach((line, n) => {
      if (!line.trim() || line.startsWith("#") || line.startsWith("id\t"))
        return;
      const [id, genre, sub, reason] = line.split("\t");
      if (!cfg.subs.get(genre)?.has(sub))
        throw new Error(
          `genre-fixes.tsv line ${n + 1}: ${id} has unknown ${genre}/${sub}`,
        );
      if (!reason?.trim())
        throw new Error(`genre-fixes.tsv line ${n + 1}: ${id} needs a reason`);
      out.set(id, { genre, sub, rule: "fix", reason: reason.trim() });
    });
  return out;
}

const textOf = (w) =>
  [w.title || "", w.subtitle || "", ...(w.subjects?.raw || [])].join(" | ");

/** The first rule whose conditions all hold: home, old sub (null = none), any pattern, no excluded pattern. */
export function classify(w, cfg, fixes = new Map()) {
  if (fixes.has(w.id)) return fixes.get(w.id);
  const home = w.subjects?.home;
  const oldSub = w.subjects?.sub ?? null;
  const text = textOf(w);
  const hit = (k) => cfg.compiled[k].test(text);
  for (const r of cfg.rules) {
    if (!r.home.includes(home)) continue;
    if (r.oldSub && !r.oldSub.includes(oldSub)) continue;
    if (r.any && !r.any.some(hit)) continue;
    if (r.none && r.none.some(hit)) continue;
    return {
      genre: r.genre,
      sub: (r.subFrom && r.subFrom[oldSub]) || r.sub,
      rule: r.rule,
    };
  }
  return null;
}

/** Every work → its genre row. Throws with the unplaced ids, so no work is ever left out of the taxonomy. */
export function classifyAll(works, cfg, fixes = new Map()) {
  const rows = [];
  const unplaced = [];
  for (const w of works) {
    const c = classify(w, cfg, fixes);
    if (!c) unplaced.push(w.id);
    else rows.push({ id: w.id, ...c, shelf: w.shelf !== false });
  }
  if (unplaced.length)
    throw new Error(
      `genres: ${unplaced.length} work(s) match no rule: ${unplaced.slice(0, 20).join(", ")}`,
    );
  return rows;
}

export function counts(rows, cfg) {
  return cfg.genres.map((g) => {
    const mine = rows.filter((r) => r.genre === g.id);
    return {
      genre: g.id,
      label: g.label,
      shelf: mine.filter((r) => r.shelf).length,
      search: mine.filter((r) => !r.shelf).length,
      subs: g.subs.map(([id, label]) => ({
        id,
        label,
        shelf: mine.filter((r) => r.sub === id && r.shelf).length,
      })),
    };
  });
}

/**
 * Everything the site shows: the catalog works, plus the curated picks that live only in the overlay
 * (data/SUBJECTS.md, built into site/books.json), with their shelf as home and their why line as text.
 */
export function allWorks(root = ROOT) {
  const works = readFileSync(
    join(root, "data", "catalog", "works.jsonl"),
    "utf8",
  )
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
  const seen = new Set(works.map((w) => w.id));
  const books = JSON.parse(
    readFileSync(join(root, "site", "books.json"), "utf8"),
  );
  for (const t of books.topics || [])
    for (const b of t.books || [])
      if (!seen.has(b.id)) {
        seen.add(b.id);
        works.push({
          id: b.id,
          title: b.title,
          subtitle: b.why,
          pick: true,
          subjects: { home: t.id, sub: null, raw: [] },
        });
      }
  return works;
}

function main() {
  const cfg = readGenres();
  const works = allWorks();
  const rows = classifyAll(works, cfg, readGenreFixes(cfg));
  const tsv = [
    "id\tgenre\tsub\trule\tnow",
    ...rows.map((r) =>
      [r.id, r.genre, r.sub, r.rule, r.shelf ? "shelf" : "search"].join("\t"),
    ),
  ];
  writeFileSync(join(CATALOG, "genre-map.tsv"), tsv.join("\n") + "\n");
  for (const c of counts(rows, cfg))
    console.log(`${c.label}: ${c.shelf} on shelves, ${c.search} search-only`);
  console.log(
    `genres v${cfg.version}: ${rows.length} works classified, written to data/catalog/genre-map.tsv`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
