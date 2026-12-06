// Scheduling is done by Venn (https://venn.day, https://github.com/sephmard/venn), a no-account
// scheduling poll app. Stoa creates one Venn poll per gathering through Venn's JSON API, keeps the
// poll's admin token on the server, and learns about answers from Venn's signed webhooks (or by
// fetching the poll when webhooks can't reach Stoa). See docs/PRODUCT_PLAN.md, section 5.

export const DEFAULT_VENN_URL = 'https://venn.day';

export class VennError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'VennError';
    this.status = status;
  }
}

export function createVennClient({ baseUrl = DEFAULT_VENN_URL, fetchImpl = fetch } = {}) {
  const base = baseUrl.replace(/\/+$/, '');

  async function call(method, path, { body, adminToken, appKey } = {}) {
    const headers = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (adminToken) headers['x-admin-token'] = adminToken;
    if (appKey) headers.authorization = `Bearer ${appKey}`;
    const res = await fetchImpl(`${base}/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {}
    if (!res.ok) throw new VennError(data?.error || `Venn answered ${res.status}`, res.status);
    return data;
  }

  return {
    baseUrl: base,

    /** The link members open to answer. */
    pollUrl: (id) => `${base}/e/${encodeURIComponent(id)}`,

    /** The organizer's link: Venn reads the admin token from the URL fragment, which is never sent to a server. */
    organizerUrl: (id, adminToken) => `${base}/e/${encodeURIComponent(id)}#admin=${encodeURIComponent(adminToken)}`,

    /**
     * Creates a poll. `options` are `{ start, end }` in UTC ms. Returns `{ id, adminToken }`.
     * Extra Venn fields (description, location, seriesOf, emoji, deadline...) can be passed in `extra`. Where Venn has
     * sign-in, a `deadline` needs an app key (`appKey`, Venn's APP_KEYS).
     */
    createPoll: ({ title, timezone, options, extra = {}, appKey }) =>
      call('POST', '/events', { body: { ...extra, title, timezone, mode: 'options', options }, appKey }),

    /**
     * Changes the poll (the same body as creating one). Venn allows it only until someone other than the organizer has
     * answered, and answers 409 after that. The organizer's own answer keeps the times still in the poll.
     */
    updatePoll: (id, adminToken, { title, timezone, options, extra = {}, appKey }) =>
      call('PUT', `/events/${encodeURIComponent(id)}`, {
        adminToken,
        appKey,
        body: { ...extra, title, timezone, mode: 'options', options },
      }),

    /** The poll and its responses, including `finalStart` once a date is picked. */
    getPoll: (id, adminToken) => call('GET', `/events/${encodeURIComponent(id)}`, { adminToken }),

    /** Points the poll's webhook at Stoa and returns the `whsec_...` secret Venn signs requests with. */
    async setWebhook(id, adminToken, webhookUrl) {
      const settings = await call('PUT', `/events/${encodeURIComponent(id)}/notifications`, {
        adminToken,
        body: { webhookUrl },
      });
      return settings?.webhookSecret ?? null;
    },

    /** Picks the date (`start` in UTC ms), or clears it with `null`. */
    finalize: (id, adminToken, start) =>
      call('POST', `/events/${encodeURIComponent(id)}/finalize`, { adminToken, body: { start } }),

    deletePoll: (id, adminToken) => call('DELETE', `/events/${encodeURIComponent(id)}`, { adminToken }),

    /**
     * The poll alone, for a frame on a club's page (Venn's docs/EMBED.md). Only polls made from a
     * brand template that lists this site can be framed. `name` fills in who's answering; Stoa
     * shows the heading and invites people itself, so Venn leaves those out.
     */
    embedUrl: (id, { name, adminToken } = {}) => {
      const hash = new URLSearchParams({
        ...(adminToken ? { admin: adminToken } : {}),
        ...(name ? { name } : {}),
        head: 'off',
        share: 'off',
      });
      return `${base}/embed/${encodeURIComponent(id)}#${hash}`;
    },

    /**
     * Brand templates: a club's look on its polls, with no Venn name or logo. Where Venn has
     * sign-in set up (as venn.day does), making one from a server needs an app key (APP_KEYS).
     * Returns `{ id, adminToken }`.
     */
    createBrand: (look, appKey) => call('POST', '/brands', { body: look, appKey }),
    getBrand: (id, adminToken) => call('GET', `/brands/${encodeURIComponent(id)}`, { adminToken }),
    updateBrand: (id, adminToken, look) => call('PUT', `/brands/${encodeURIComponent(id)}`, { adminToken, body: look }),
    /** `logo` is a PNG, JPEG or WebP `data:` URL (at most 100 KB), or null to remove it. */
    setBrandLogo: (id, adminToken, logo) =>
      call(logo ? 'PUT' : 'DELETE', `/brands/${encodeURIComponent(id)}/logo`, { adminToken, body: logo ? { logo } : undefined }),
  };
}

const enc = new TextEncoder();

function hex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signVennPayload(secret, timestamp, rawBody) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `sha256=${hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${rawBody}`)))}`;
}

/**
 * Checks a Venn webhook: `X-Venn-Signature` is `sha256=` + hex HMAC-SHA256 of `"<timestamp>.<raw body>"`,
 * keyed with the poll's signing secret, and `X-Venn-Timestamp` must be recent (default 5 minutes).
 */
export async function verifyVennWebhook({ secret, timestamp, signature, rawBody, now = Date.now(), toleranceSeconds = 300 }) {
  if (!secret || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > toleranceSeconds) return false;
  return constantTimeEqual(await signVennPayload(secret, timestamp, rawBody), signature);
}
