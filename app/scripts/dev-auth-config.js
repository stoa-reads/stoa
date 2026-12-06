// Pure parts of scripts/dev-auth.js, kept apart so tests can import them without starting anything.

import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, SCHEMA } from '../src/db.js';

/**
 * The migrations a fresh database needs on top of SCHEMA. Some only add a column SCHEMA already has (an ALTER for older
 * databases); the Worker skips those as it migrates (src/db.js createDb), but `wrangler d1 execute` runs the seed as one
 * script and stops at the first "duplicate column". So they are tried here, in the same order, and only the ones that
 * apply go in the seed (T-1, Juno, Nov 13).
 */
export function seedMigrations(schema = SCHEMA, migrations = MIGRATIONS) {
  const db = new DatabaseSync(':memory:');
  for (const sql of schema) db.exec(sql);
  return migrations.filter((sql) => {
    try {
      db.exec(sql);
      return true;
    } catch (e) {
      if (/duplicate column/i.test(String(e?.message))) return false;
      throw e;
    }
  });
}

/**
 * The app's wrangler.toml for this test: without its [ai] table, which makes `wrangler dev` ask for a remote session
 * (a Cloudflare login) because Workers AI has no local mode. Meaning search and X typing are off without the binding
 * (src/meaning.js, src/x-typing.js). Paths become absolute, since the copy lives under .wrangler/dev-auth/.
 */
export function localConfig(toml, root) {
  const out = [];
  let skipping = false;
  for (const line of toml.split('\n')) {
    const table = line.match(/^\s*\[{1,2}([^\]]+)\]{1,2}\s*$/);
    if (table) skipping = table[1].trim() === 'ai';
    if (skipping) continue;
    out.push(
      line
        .replace(/^(\s*main\s*=\s*)"\.?\/?([^"]+)"/, (_, k, p) => `${k}${JSON.stringify(join(root, p))}`)
        .replace(/^(\s*directory\s*=\s*)"\.?\/?([^"]+)"/, (_, k, p) => `${k}${JSON.stringify(join(root, p))}`),
    );
  }
  return out.join('\n');
}
