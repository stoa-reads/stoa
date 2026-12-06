// Local test of one sign-in across stoareads.app and stoareads.com (WS-25), with nothing real in it.
//
//   npm run dev:auth -- [--site ../stoareads-website]
//
// It runs both Workers in `wrangler dev`, joined by the same service binding production uses (stoareads.com's
// APP -> stoa's SiteGateway, found through wrangler's local dev registry), against a fresh local D1 with
// Stoa's schema and one fake account. Nothing here reaches Cloudflare, production data or any secret:
//
//   - The database is a new local file under .wrangler/dev-auth/ (deleted and made again each run).
//   - No .dev.vars or .env is loaded. If either repo has one, this stops, because wrangler would load it.
//   - The fake account is "Local Test Reader" <reader@example.invalid> (.invalid never delivers mail).
//   - The site is built into a copy under .wrangler/dev-auth/site with the sign-in switched on
//     (STOA_SIGNIN=1), so your stoareads-website checkout is not changed.
//
// The two sites need different host names, because cookies ignore the port: the app is 127.0.0.1:8787 and
// the site is localhost:8788. Ctrl-C stops both.

import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA, SCHEMA_VERSION } from '../src/db.js';
import { localConfig, seedMigrations } from './dev-auth-config.js';
import { NO_CLUB, randomId, sha256 } from '../src/auth.js';

const APP_PORT = 8787;
const SITE_PORT = 8788;
const APP_URL = `http://127.0.0.1:${APP_PORT}`;
const SITE_URL = `http://localhost:${SITE_PORT}`;

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const siteRepo = resolve(arg('--site', join(app, '..', 'stoareads-website')));
const work = join(app, '.wrangler', 'dev-auth');
const state = join(work, 'state');
const site = join(work, 'site');

const stop = (message) => {
  console.error(`dev-auth: ${message}`);
  process.exit(1);
};
const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) stop(`${cmd} ${args.join(' ')} failed`);
};

if (!existsSync(join(siteRepo, 'wrangler.toml')) || !existsSync(join(siteRepo, 'worker', 'site.js')))
  stop(`no stoareads-website checkout with worker/site.js at ${siteRepo}. Pass --site <path>.`);
for (const dir of [app, siteRepo])
  for (const f of ['.dev.vars', '.env'])
    if (existsSync(join(dir, f)))
      stop(`${join(dir, f)} exists and wrangler would load it. Move it aside: this test runs on dummy values only.`);

rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

// 1. The site, built with the sign-in on, in a copy.
console.log('dev-auth: building stoareads.com with the sign-in on (a copy; your checkout is not changed)');
cpSync(siteRepo, site, {
  recursive: true,
  filter: (src) => !/[/\\](node_modules|\.git|\.wrangler)$/.test(src),
});
if (!existsSync(join(siteRepo, 'node_modules'))) run('npm', ['ci'], { cwd: siteRepo });
symlinkSync(join(siteRepo, 'node_modules'), join(site, 'node_modules'), 'dir');
run('npm', ['run', 'books'], { cwd: site, env: { ...process.env, STOA_SIGNIN: '1' } });

// 2. A fresh local database: Stoa's schema, then the fake account.
const now = Date.now();
const member = `local${randomId(6)}`;
const loginToken = randomId(32);
const sessionToken = randomId(32);
const q = (v) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const insert = (table, row) =>
  `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`;
const sql = [
  ...SCHEMA.map((s) => `${s};`),
  ...seedMigrations().map((s) => `${s};`),
  'CREATE TABLE IF NOT EXISTS stoa_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);',
  insert('stoa_meta', { key: 'schema', value: SCHEMA_VERSION }),
  insert('members', {
    id: member,
    club_id: NO_CLUB,
    name: 'Local Test Reader',
    email: 'reader@example.invalid',
    role: 'member',
    joined_at: now,
    reader_id: member,
  }),
  insert('login_links', { token_hash: await sha256(loginToken), member_id: member, expires_at: now + 7 * 864e5 }),
  insert('sessions', { token_hash: await sha256(sessionToken), member_id: member, created_at: now, last_seen_at: now }),
].join('\n');
writeFileSync(join(work, 'seed.sql'), sql);
// The app's config without Workers AI, which would need a Cloudflare login (dev-auth-config.js).
const config = join(work, 'wrangler.toml');
writeFileSync(config, localConfig(readFileSync(join(app, 'wrangler.toml'), 'utf8'), app));
console.log('dev-auth: making a local database with one fake account');
run(
  join(app, 'node_modules', '.bin', 'wrangler'),
  ['d1', 'execute', 'DB', '--local', '--config', config, '--persist-to', state, '--file', join(work, 'seed.sql')],
  {
    cwd: app,
  },
);

// 3. Both Workers. Every value is a dummy or a local address; no secret is set.
const empty = join(work, 'empty.env');
writeFileSync(empty, '');
// The app's own pinned wrangler for both, each with its own devtools port.
const wrangler = join(app, 'node_modules', '.bin', 'wrangler');
const dev = (cwd, port, ip, vars, persist = state, conf = null) =>
  spawn(
    wrangler,
    [
      'dev',
      ...(conf ? ['--config', conf] : []),
      '--port',
      String(port),
      '--ip',
      ip,
      '--inspector-port',
      String(port + 1000),
      '--persist-to',
      persist,
      '--env-file',
      empty,
      ...vars.flatMap(([k, v]) => ['--var', `${k}:${v}`]),
    ],
    { cwd, stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } },
  );
const procs = [
  dev(
    app,
    APP_PORT,
    '127.0.0.1',
    [
      ['APP_URL', APP_URL],
      ['SITE_URL', SITE_URL],
      // One site on in both, as it will be live: no /_one?in=1 step, and /clubs never leaves for stoareads.app (Vera).
      ['ONE_SITE', 'on'],
      ['AI_DIAGNOSTICS', 'off'],
      ['JEV_INTERPRET_USD_MONTH', '0'],
      ['JEV_RERANK_USD_MONTH', '0'],
    ],
    state,
    config,
  ),
  dev(site, SITE_PORT, 'localhost', [['ONE_SITE', 'on']], join(work, 'site-state')),
];
const end = () => {
  for (const p of procs) p.kill('SIGINT');
  process.exit(0);
};
process.on('SIGINT', end);
process.on('SIGTERM', end);
for (const p of procs) p.on('exit', (code) => code && stop('a wrangler dev process stopped'));

console.log(`
dev-auth: starting. When both say Ready:

  stoareads.app   ${APP_URL}
  stoareads.com   ${SITE_URL}

  Fake account    Local Test Reader <reader@example.invalid> (id ${member})
  Sign in         ${SITE_URL}/login#${loginToken}   (works once; run again for a new one)
  Or set cookie   stoa_session=${sessionToken}  on 127.0.0.1 (path /)

These are local, throwaway values. Ctrl-C stops both Workers.
`);
