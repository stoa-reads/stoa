// A catalogue book's cover, subjects, first label and grade, for My Shelf and For you (speed-app, sprint 6).
// search/look.json holds the books on a shelf; a search-only book's entry is in search/look/<k>.json, filed by the
// id's first two characters as search/id/<k>.json is (scripts/index.mjs; Forge, Nov 21: the catalog grows past what
// one file every shelf visit loads should hold). Public catalogue data only, nothing about the member.

/** The shard key of an id: the same as search-core.js idKey (a test holds them equal). */
export const lookKey = (id) => String(id).slice(0, 2);

/**
 * `look` (look.json's map) with the entries of `ids` it lacks filled in from their shards. `read(url)` resolves to
 * the parsed file or rejects. A shard that is missing, fails, or comes from another build (its `h` differs from
 * `h`, when both are known) adds nothing, so those books keep their typeset covers. Never changes `look`.
 */
export async function lookFor(look, ids, read, h = null) {
  const out = { ...(look || {}) };
  const miss = [...new Set(ids)].filter((id) => id && !Object.hasOwn(out, id));
  const keys = [...new Set(miss.map(lookKey))];
  await Promise.all(
    keys.map((k) =>
      Promise.resolve()
        .then(() => read(`/search/look/${k}.json`))
        .then(
          (f) => {
            if (!f?.look || (h && f.h && f.h !== h)) return;
            for (const id of miss) if (lookKey(id) === k && Array.isArray(f.look[id])) out[id] = f.look[id];
          },
          () => {},
        ),
    ),
  );
  return out;
}
