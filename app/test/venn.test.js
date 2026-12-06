import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVennClient, signVennPayload, verifyVennWebhook, VennError } from '../src/venn.js';

function fakeFetch(responses) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, ...init, body: init.body ? JSON.parse(init.body) : undefined });
    const [status, body] = responses.shift();
    return new Response(JSON.stringify(body), { status });
  };
  return { impl, calls };
}

test('createPoll posts an options poll and returns id and admin token', async () => {
  const { impl, calls } = fakeFetch([[200, { id: 'abc123', adminToken: 'secret' }]]);
  const venn = createVennClient({ baseUrl: 'https://venn.example.com/', fetchImpl: impl });
  const options = [{ start: 1800000000000, end: 1800007200000 }];
  const poll = await venn.createPoll({ title: 'Sapiens', timezone: 'America/New_York', options, extra: { emoji: '📚' } });
  assert.deepEqual(poll, { id: 'abc123', adminToken: 'secret' });
  assert.equal(calls[0].url, 'https://venn.example.com/api/events');
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body, { emoji: '📚', title: 'Sapiens', timezone: 'America/New_York', mode: 'options', options });
  assert.equal(venn.pollUrl('abc123'), 'https://venn.example.com/e/abc123');
  assert.equal(venn.organizerUrl('abc123', 'secret'), 'https://venn.example.com/e/abc123#admin=secret');
});

test('organizer calls send the admin token, and setWebhook returns the signing secret', async () => {
  const { impl, calls } = fakeFetch([
    [200, { webhookUrl: 'https://stoa.test/api/venn/webhook', webhookSecret: 'whsec_x' }],
    [200, { id: 'abc', finalStart: 1800000000000 }],
  ]);
  const venn = createVennClient({ fetchImpl: impl });
  assert.equal(await venn.setWebhook('abc', 'tok', 'https://stoa.test/api/venn/webhook'), 'whsec_x');
  assert.equal(calls[0].url, 'https://venn.day/api/events/abc/notifications');
  assert.equal(calls[0].headers['x-admin-token'], 'tok');
  await venn.finalize('abc', 'tok', 1800000000000);
  assert.equal(calls[1].url, 'https://venn.day/api/events/abc/finalize');
  assert.deepEqual(calls[1].body, { start: 1800000000000 });
});

test('Venn errors become VennError with the status', async () => {
  const { impl } = fakeFetch([[404, { error: 'This poll does not exist or was deleted' }]]);
  const venn = createVennClient({ fetchImpl: impl });
  await assert.rejects(
    venn.getPoll('gone'),
    (e) => e instanceof VennError && e.status === 404 && /does not exist/.test(e.message),
  );
});

test('webhook signatures verify, and tampering or old timestamps fail', async () => {
  const secret = 'whsec_test';
  const now = 1_800_000_000_000;
  const timestamp = String(now / 1000);
  const rawBody = JSON.stringify({ event: 'response.created', poll: { id: 'abc' } });
  const signature = await signVennPayload(secret, timestamp, rawBody);
  assert.match(signature, /^sha256=[0-9a-f]{64}$/);
  assert.equal(await verifyVennWebhook({ secret, timestamp, signature, rawBody, now }), true);
  assert.equal(await verifyVennWebhook({ secret, timestamp, signature, rawBody: rawBody + ' ', now }), false);
  assert.equal(await verifyVennWebhook({ secret: 'whsec_other', timestamp, signature, rawBody, now }), false);
  assert.equal(await verifyVennWebhook({ secret, timestamp, signature, rawBody, now: now + 10 * 60 * 1000 }), false);
  assert.equal(await verifyVennWebhook({ secret, timestamp, signature: undefined, rawBody, now }), false);
});

test('signatures match the Node crypto recipe in the Venn docs', async () => {
  const { createHmac } = await import('node:crypto');
  const expected = 'sha256=' + createHmac('sha256', 'whsec_a').update('123.{"a":1}').digest('hex');
  assert.equal(await signVennPayload('whsec_a', '123', '{"a":1}'), expected);
});

test('brand templates send the app key or admin token, and embedUrl fills in the frame’s options', async () => {
  const { impl, calls } = fakeFetch([
    [201, { id: 'b1', adminToken: 'bt' }],
    [200, { id: 'b1' }],
    [200, { logo: '/api/brands/b1/logo?v=1' }],
    [200, { logo: null }],
  ]);
  const venn = createVennClient({ baseUrl: 'https://venn.example.com', fetchImpl: impl });
  assert.deepEqual(await venn.createBrand({ name: 'Club' }, 'key'), { id: 'b1', adminToken: 'bt' });
  assert.equal(calls[0].headers.authorization, 'Bearer key');
  await venn.updateBrand('b1', 'bt', { name: 'Club', accent: '#24429b' });
  assert.equal(calls[1].method, 'PUT');
  assert.equal(calls[1].headers['x-admin-token'], 'bt');
  await venn.setBrandLogo('b1', 'bt', 'data:image/png;base64,AAAA');
  assert.deepEqual(calls[2].body, { logo: 'data:image/png;base64,AAAA' });
  await venn.setBrandLogo('b1', 'bt', null);
  assert.equal(calls[3].method, 'DELETE');
  assert.equal(venn.embedUrl('p1', { name: 'Ana Lí' }), 'https://venn.example.com/embed/p1#name=Ana+L%C3%AD&head=off&share=off');
  assert.equal(venn.embedUrl('p1'), 'https://venn.example.com/embed/p1#head=off&share=off');
});

test('vennLook: the club’s brand as a Venn template, and the sites it may be shown on', async () => {
  const { vennLook, siteOf, withSite } = await import('../src/venn-brand.js');
  const { mergeBrand } = await import('../src/brand.js');
  const look = vennLook(mergeBrand({ type: { display: 'Tenor Sans' }, shape: { radius: 24 } }), { name: 'Books & Bourbon' }, [
    'https://cltbb.com',
  ]);
  assert.equal(look.name, 'Books & Bourbon');
  assert.equal(look.bg, '#f7f8fa');
  assert.equal(look.darkAccent, '#9db2f5');
  assert.equal(look.font, 'humanist');
  assert.equal(look.corners, 'round');
  assert.deepEqual(look.embedSites, ['https://cltbb.com']);
  assert.equal(siteOf('https://cltbb.com/gatherings/x'), 'https://cltbb.com');
  assert.equal(siteOf('http://localhost:8787/x'), 'http://localhost:8787');
  assert.equal(siteOf('http://example.com/x'), null);
  const many = Array.from({ length: 10 }, (_, i) => `https://p${i}.example.com`);
  assert.deepEqual(withSite(many, 'https://stoareads.app').slice(0, 2), ['https://stoareads.app', 'https://p0.example.com']);
  assert.equal(withSite(many, 'https://stoareads.app').length, 10);
  assert.deepEqual(withSite(['https://a.com', 'https://b.com'], 'https://b.com'), ['https://a.com', 'https://b.com']);
});

test('the gathering page may frame venn.day, and the Node server adds another VENN_URL', async () => {
  const { SECURITY_HEADERS, securityHeaders } = await import('../src/security-headers.js');
  assert.match(SECURITY_HEADERS['content-security-policy'], /frame-src https:\/\/venn\.day;/);
  assert.equal(securityHeaders({}), SECURITY_HEADERS);
  assert.match(
    securityHeaders({ VENN_URL: 'http://localhost:8790/' })['content-security-policy'],
    /frame-src https:\/\/venn\.day http:\/\/localhost:8790;/,
  );
  assert.equal(securityHeaders({ VENN_URL: 'not a url' }), SECURITY_HEADERS);
});
