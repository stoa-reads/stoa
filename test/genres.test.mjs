// Genres v2: the taxonomy lives in data/catalog/genres.json and scripts/genres.mjs applies it to every
// work, so a new or widened genre is a config edit plus a rerun.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import {
  readGenres,
  checkGenres,
  readGenreFixes,
  classify,
  classifyAll,
  counts,
  allWorks,
} from "../scripts/genres.mjs";

const CATALOG = fileURLToPath(new URL("../data/catalog", import.meta.url));
const works = () => allWorks();

test("the config has 20 genres in Discover order, the lead eight first", () => {
  const cfg = readGenres();
  assert.equal(cfg.genres.length, 20); // Sport science joined after Health
  assert.deepEqual(
    cfg.genres.slice(0, 8).map((g) => g.label),
    [
      "Startups and entrepreneurship",
      "Business and strategy",
      "Leadership and management",
      "Product and design",
      "AI and computing",
      "Economics and finance",
      "Productivity and personal growth",
      "Health and longevity",
    ],
  );
  for (const g of cfg.genres)
    assert.ok(g.subs.length >= 2, `${g.id} needs sub-genres`);
});

test("every catalog work and every overlay pick lands in a known genre and sub-genre, and genre-map.tsv is current", () => {
  const cfg = readGenres();
  const rows = classifyAll(works(), cfg, readGenreFixes(cfg));
  for (const r of rows)
    assert.ok(
      cfg.subs.get(r.genre)?.has(r.sub),
      `${r.id}: ${r.genre}/${r.sub}`,
    );
  const tsv = [
    "id\tgenre\tsub\trule\tnow",
    ...rows.map((r) =>
      [r.id, r.genre, r.sub, r.rule, r.shelf ? "shelf" : "search"].join("\t"),
    ),
  ];
  assert.equal(
    readFileSync(join(CATALOG, "genre-map.tsv"), "utf8"),
    tsv.join("\n") + "\n",
    "run node scripts/genres.mjs",
  );
});

test("widening the taxonomy is a config edit: a new genre and rule reclassify matching works on the next run", () => {
  const base = JSON.parse(readFileSync(join(CATALOG, "genres.json"), "utf8"));
  const w = {
    id: "x",
    title: "Into the Deep",
    subjects: { home: "science", sub: "earth", raw: ["Oceanography"] },
  };
  assert.equal(classify(w, checkGenres(base)).sub, "earth");
  const wider = structuredClone(base);
  wider.genres.push({
    id: "oceans",
    label: "Oceans",
    subs: [["oceanography", "Oceanography"]],
  });
  wider.patterns.ocean = "oceanograph";
  wider.rules.unshift({
    rule: "ocean",
    home: ["science"],
    any: ["ocean"],
    genre: "oceans",
    sub: "oceanography",
  });
  assert.deepEqual(classify(w, checkGenres(wider)), {
    genre: "oceans",
    sub: "oceanography",
    rule: "ocean",
  });
});

test("a config mistake fails loudly instead of misfiling books", () => {
  const base = JSON.parse(readFileSync(join(CATALOG, "genres.json"), "utf8"));
  const bad = structuredClone(base);
  bad.rules[0].sub = "no-such-sub";
  assert.throws(() => checkGenres(bad), /not a sub-genre/);
  const cfg = checkGenres(base);
  assert.throws(
    () => classifyAll([{ id: "orphan", subjects: { home: "astrology" } }], cfg),
    /match no rule: orphan/,
  );
});

test("fixes win over rules, and the classic cases land where a reader expects", () => {
  const cfg = readGenres();
  const fixes = readGenreFixes(cfg);
  const byId = new Map(works().map((w) => [w.id, w]));
  const at = (id) => classify(byId.get(id), cfg, fixes);
  assert.equal(at("high-output-management-grove").genre, "leadership");
  assert.equal(at("zero-to-one-thiel").genre, "startups");
  assert.equal(at("atomic-habits-clear").genre, "personal-growth");
  assert.equal(at("entangled-life").genre, "science");
  const c = counts(classifyAll([...byId.values()], cfg, fixes), cfg);
  assert.equal(
    c.reduce((n, g) => n + g.shelf + g.search, 0),
    byId.size,
  );
});

test("shelf promotions move a ranked search-only book onto shelves, never a hidden one", async () => {
  const { promote, parsePromotions } =
    await import("../ingest/tools/apply-shelf-promotions.mjs");
  const rows = parsePromotions(
    readFileSync(join(CATALOG, "shelf-promotions.tsv"), "utf8"),
  );
  assert.ok(rows.length >= 2 && rows.every((r) => r.proof && r.reason));
  assert.equal(
    promote({ id: "a", shelf: false }, "2026-11-10").shelf,
    undefined,
  );
  const hidden = { id: "b", shelf: false, hidden: true };
  assert.equal(promote(hidden, "2026-11-10"), hidden);
  const byId = new Map(allWorks().map((w) => [w.id, w]));
  for (const r of rows)
    assert.notEqual(
      byId.get(r.id)?.shelf,
      false,
      `${r.id} is still search-only: run node ingest/tools/apply-shelf-promotions.mjs`,
    );
});
