import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../src/api.js';
import { createDb, sqliteAdapter } from '../src/db.js';

// A tiny client that keeps one person's cookie, like a browser.
// `mark(request)` runs on each request before the API sees it, as worker.js siteGateway marks one (one-site tests).
export function setup({ env = {}, now = () => 1_800_000_000_000, fetchImpl, mark = () => {} } = {}) {
  const db = createDb(sqliteAdapter(new DatabaseSync(':memory:')));
  // `headers` are sent with every request, such as a user-agent or the visitor's address. `base` is
  // the address the person visits (a club's own address, in club-sites tests).
  const person = (extra = {}, base = 'https://stoa.test') => {
    let cookie = '';
    const call = async (method, path, body) => {
      const headers = { ...extra };
      if (cookie) headers.cookie = cookie;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const request = new Request(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      mark(request);
      const res = await handleApi(request, db, { env, now, fetchImpl });
      const set = res.headers.get('set-cookie');
      for (const c of res.headers.getSetCookie()) {
        const pair = c.split(';')[0];
        const name = pair.slice(0, pair.indexOf('='));
        const others = cookie.split('; ').filter((p) => p && !p.startsWith(`${name}=`));
        cookie = [...others, ...(pair.endsWith('=') ? [] : [pair])].join('; ');
      }
      const raw = await res.text();
      const location = res.headers.get('location');
      const isJson = (res.headers.get('content-type') || '').includes('json');
      return { status: res.status, body: isJson ? JSON.parse(raw) : null, text: raw, setCookie: set, location };
    };
    // A request with exact headers and body, without the cookie (for webhooks).
    call.raw = (method, path, body, headers = {}) => {
      const request = new Request(`${base}${path}`, { method, headers, body });
      mark(request);
      return handleApi(request, db, { env, now, fetchImpl });
    };
    call.cookie = () => cookie;
    return call;
  };
  return { db, person };
}

export async function newClub(person) {
  const org = person();
  const res = await org('POST', '/api/setup', {
    clubName: 'Porch Readers',
    timezone: 'America/New_York',
    name: 'Rowan',
    email: 'Rowan@Example.com',
  });
  assert.equal(res.status, 201);
  return { org, club: res.body.club, me: res.body.member };
}
