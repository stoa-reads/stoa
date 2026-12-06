import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { localConfig, seedMigrations } from '../scripts/dev-auth-config.js';
import { MIGRATIONS, SCHEMA } from '../src/db.js';

// T-1 (sprint-6/UX-AUDIT.md): `npm run dev:auth` stopped at a duplicate column in its seed, and wrangler dev asked for
// a Cloudflare login because of the [ai] binding.

test('dev:auth seed: the whole seed runs as one script on a fresh database, with every migration that applies', () => {
  const kept = seedMigrations();
  const db = new DatabaseSync(':memory:');
  db.exec([...SCHEMA, ...kept].map((s) => `${s};`).join('\n'));
  // What it leaves out is only what SCHEMA already has: the same tables and columns as the Worker's own migrate.
  const left = MIGRATIONS.filter((m) => !kept.includes(m));
  for (const m of left) assert.match(m, /^\s*ALTER TABLE \w+ ADD COLUMN /i, m);
  assert.ok(left.some((m) => /x_lookup_checks ADD COLUMN author_id/.test(m)));
  const all = new DatabaseSync(':memory:');
  for (const s of SCHEMA) all.exec(s);
  for (const m of MIGRATIONS)
    try {
      all.exec(m);
    } catch (e) {
      if (!/duplicate column/i.test(e.message)) throw e;
    }
  const shape = (d) =>
    d
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map(
        ({ name }) =>
          `${name}(${d
            .prepare(`PRAGMA table_info(${name})`)
            .all()
            .map((c) => c.name)
            .join(',')})`,
      );
  assert.deepEqual(shape(db), shape(all));
});

test('dev:auth seed: any other migration error still stops it', () => {
  assert.throws(() => seedMigrations(['CREATE TABLE t (a TEXT)'], ['ALTER TABLE nope ADD COLUMN b TEXT']), /no such table/);
});

test('dev:auth config: no Workers AI, absolute paths, everything else as in wrangler.toml', () => {
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /^\[ai\]$/m, 'the real config keeps its binding');
  const out = localConfig(toml, '/r');
  assert.doesNotMatch(out, /^\s*\[ai\]/m);
  assert.doesNotMatch(out, /binding = "AI"/);
  assert.match(out, /^main = "\/r\/src\/main\.js"$/m);
  assert.match(out, /^directory = "\/r\/public"$/m);
  for (const kept of ['[[d1_databases]]', '[vars]', '[assets]', '[triggers]', 'binding = "DB"', 'binding = "ASSETS"'])
    assert.ok(out.includes(kept), kept);
  // Only the [ai] table goes, up to the next table.
  assert.equal(localConfig('[ai]\nbinding = "AI"\n\n[x]\ny = 1', '/r'), '[x]\ny = 1');
});

test('dev:auth uses that config for the seed and for the app, never the real one', () => {
  const script = readFileSync(new URL('../scripts/dev-auth.js', import.meta.url), 'utf8');
  assert.match(script, /'d1',\s*'execute',\s*'DB',\s*'--local',\s*'--config',\s*config/);
  assert.match(script, /\],\s*state,\s*config,?\s*\)/);
  assert.match(script, /seedMigrations\(\)\.map/);
  // One site on in both Workers, as live, and the printed link says it works once (Vera on #379).
  assert.match(script, /\['ONE_SITE', 'on'\],\s*\['AI_DIAGNOSTICS', 'off'\]/);
  assert.match(script, /dev\(site, SITE_PORT, 'localhost', \[\['ONE_SITE', 'on'\]\]/);
  assert.match(script, /works once; run again for a new one/);
});
