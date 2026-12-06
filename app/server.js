// Zero-dependency Node server for local use and self-hosting (Node 22.13+).
//   node server.js                      -> http://localhost:8787, data in ./data/stoa.db
//   PORT=3000 DB_PATH=/var/lib/stoa/stoa.db node server.js

import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from './src/api.js';
import { createDb, sqliteAdapter } from './src/db.js';
import { securityHeaders } from './src/security-headers.js';
import { runNotifications } from './src/notify.js';
import { runGatheringPolls } from './src/gatherings.js';
import { readCookie, SESSION_COOKIE } from './src/auth.js';
import { clubHoldAt, ownHoldPath, shareFor, withShare } from './src/share.js';
import { clubSiteFor, envForSite } from './src/club-sites.js';

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = join(root, 'public');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

export function createApp({ dbPath = ':memory:', env = process.env, fetchImpl = fetch, now = Date.now } = {}) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const db = createDb(sqliteAdapter(new DatabaseSync(dbPath)));
  const pending = new Set();
  const waitUntil = (promise) => {
    const p = Promise.resolve(promise)
      .catch((e) => console.error(e))
      .finally(() => pending.delete(p));
    pending.add(p);
  };

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      if (url.pathname.startsWith('/api/')) {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = chunks.length ? Buffer.concat(chunks) : undefined;
        const request = new Request(url, { method: req.method, headers: req.headers, body: body?.length ? body : undefined });
        const response = await handleApi(request, db, { env, fetchImpl, now, waitUntil });
        const headers = Object.fromEntries(response.headers);
        // A response can set more than one cookie (signing in with Google does).
        const cookies = response.headers.getSetCookie();
        if (cookies.length) headers['set-cookie'] = cookies;
        res.writeHead(response.status, headers);
        res.end(Buffer.from(await response.arrayBuffer()));
        return;
      }
      // The app shell carries this page's link preview (src/share.js).
      const share = async (html) => {
        const siteEnv = envForSite(env, clubSiteFor(env, url));
        const request = new Request(url, { headers: req.headers });
        const signedIn = Boolean(readCookie(request, SESSION_COOKIE));
        // As src/worker.js does: with the club's name, the club's row is drawn in the first paint (clubNavHold), so a
        // name that wraps holds its own height on this server too (R3-19: a 30 px jump at 320 here, not live).
        const path = new URL(url).pathname;
        const [card, hold] = await Promise.all([
          shareFor(db, url, siteEnv),
          clubHoldAt(db, request, ownHoldPath(siteEnv, path), Date.now(), siteEnv.HOME_CLUB || null),
        ]);
        return withShare(html, card, siteEnv, {
          signedIn,
          clubMember: hold !== null,
          clubName: hold?.name || '',
          clubLogo: Boolean(hold?.logo),
          clubLabels: hold?.labels,
          clubBody: hold?.body || null,
          path,
        });
      };
      await serveStatic(url.pathname, res, securityHeaders(env), share);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('Internal error');
    }
  });

  // Reminders and other email updates, every 15 minutes (only when email is set up).
  // Date polls first (S2), then the emails.
  const notify = () =>
    runGatheringPolls(db, { env, now: now(), fetchImpl })
      .then(() => runNotifications(db, { env, now: now(), fetchImpl }))
      .catch((e) => console.error(e));
  let timer;
  server.on('listening', () => {
    timer = setInterval(notify, 15 * 60 * 1000);
    timer.unref();
    notify();
  });
  server.on('close', () => clearInterval(timer));

  return { server, db, settle: () => Promise.all([...pending]) };
}

async function serveStatic(pathname, res, headers, share = async (html) => html) {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = normalize(join(publicDir, rel));
  if (!file.startsWith(publicDir + sep)) {
    res.writeHead(403).end();
    return;
  }
  let data;
  let type = TYPES[extname(file)] || 'application/octet-stream';
  try {
    data = await readFile(file);
  } catch {
    // App routes without a file of their own get the app shell, as on Cloudflare.
    data = await readFile(join(publicDir, 'index.html'));
    type = TYPES['.html'];
  }
  if (type === TYPES['.html']) {
    try {
      data = await share(data.toString('utf8'));
    } catch (e) {
      console.error(e);
    }
  }
  res.writeHead(200, { 'content-type': type, ...headers });
  res.end(data);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8787;
  const { server } = createApp({ dbPath: process.env.DB_PATH || join(root, 'data', 'stoa.db') });
  server.listen(port, () => console.log(`Stoa is open on http://localhost:${port}`));
}
