import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createDb, sqliteAdapter, SCHEMA, MIGRATIONS, SCHEMA_VERSION } from '../src/db.js';

// Counts the statements a database wrapper sends, and can be told to fail the next few.
function counting(adapter) {
  const log = [];
  let failures = 0;
  const wrap = (fn) => async (sql, params) => {
    log.push(sql);
    if (failures > 0) {
      failures--;
      throw new Error('D1_ERROR: Network connection lost.');
    }
    return fn(sql, params);
  };
  return {
    log,
    failNext: (n) => (failures = n),
    run: wrap(adapter.run),
    all: wrap(adapter.all),
    first: wrap(adapter.first),
    batch: adapter.batch,
  };
}

test('a new database gets the whole schema and remembers its version', async () => {
  const raw = sqliteAdapter(new DatabaseSync(':memory:'));
  const db = createDb(raw);
  await db.migrate();
  assert.equal((await raw.first('SELECT value FROM stoa_meta WHERE key = ?', ['schema'])).value, SCHEMA_VERSION);
  assert.ok(await raw.first("SELECT name FROM sqlite_master WHERE name = 'clubs'"));
});

test('an up-to-date database is checked with one query when a new isolate starts', async () => {
  const sqlite = new DatabaseSync(':memory:');
  await createDb(sqliteAdapter(sqlite)).migrate();
  const spy = counting(sqliteAdapter(sqlite));
  const db = createDb(spy);
  await db.first('SELECT COUNT(*) AS n FROM clubs');
  await db.first('SELECT COUNT(*) AS n FROM clubs');
  assert.equal(spy.log.length, 3, spy.log.join('\n'));
  assert.match(spy.log[0], /FROM stoa_meta/);
});

test('a database set up by an older Stoa runs the migrations again', async () => {
  const sqlite = new DatabaseSync(':memory:');
  const raw = sqliteAdapter(sqlite);
  await createDb(raw).migrate();
  await raw.run("UPDATE stoa_meta SET value = 'old' WHERE key = 'schema'", []);
  const spy = counting(raw);
  await createDb(spy).migrate();
  assert.ok(spy.log.length >= SCHEMA.length + MIGRATIONS.length);
  assert.equal((await raw.first('SELECT value FROM stoa_meta WHERE key = ?', ['schema'])).value, SCHEMA_VERSION);
});

test('a failed setup is tried again on the next request instead of failing for good', async () => {
  const spy = counting(sqliteAdapter(new DatabaseSync(':memory:')));
  const db = createDb(spy);
  spy.failNext(2); // the version check, then the first CREATE TABLE
  await assert.rejects(db.first('SELECT 1 AS one'), /Network connection lost/);
  assert.equal((await db.first('SELECT 1 AS one')).one, 1);
});
