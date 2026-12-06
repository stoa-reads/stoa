import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendEmail } from '../src/email.js';

const env = { EMAIL_FROM: 'Stoa <club@stoareads.app>', RESEND_API_KEY: 're_test' };
const message = { to: 'ana@example.com', subject: 'Hi', text: 'Hello' };

function resend(...statuses) {
  const calls = [];
  const fetchImpl = async () => {
    const status = statuses[Math.min(calls.length, statuses.length - 1)];
    calls.push(status);
    return new Response(status === 200 ? '{"id":"x"}' : '{"message":"slow down"}', {
      status,
      headers: status === 429 ? { 'retry-after': '0' } : {},
    });
  };
  return { calls, fetchImpl };
}

test('a busy moment at Resend (429) or a passing error (5xx) gets one retry', async () => {
  for (const first of [429, 500, 503]) {
    const r = resend(first, 200);
    assert.equal(await sendEmail(env, message, r.fetchImpl), true);
    assert.deepEqual(r.calls, [first, 200]);
  }
});

test('only one retry, and none for a request Resend refuses outright', async () => {
  const twice = resend(429, 429, 200);
  await assert.rejects(sendEmail(env, message, twice.fetchImpl), /Email failed: 429/);
  assert.deepEqual(twice.calls, [429, 429]);
  const bad = resend(422, 200);
  await assert.rejects(sendEmail(env, message, bad.fetchImpl), /Email failed: 422/);
  assert.deepEqual(bad.calls, [422]);
});

test('with no Retry-After header the retry waits the default second, not zero', async () => {
  const calls = [];
  const fetchImpl = async () => {
    calls.push(Date.now());
    return new Response(calls.length === 1 ? 'busy' : '{"id":"x"}', { status: calls.length === 1 ? 500 : 200 });
  };
  assert.equal(await sendEmail(env, message, fetchImpl), true);
  assert.ok(calls[1] - calls[0] >= 900, `waited ${calls[1] - calls[0]} ms`);
});

test('both tries carry the same Idempotency-Key, so a retry never sends twice', async () => {
  const keys = [];
  const fetchImpl = async (_url, init) => {
    keys.push(init.headers['idempotency-key']);
    return new Response('{}', { status: keys.length === 1 ? 429 : 200, headers: { 'retry-after': '0' } });
  };
  await sendEmail(env, message, fetchImpl);
  assert.equal(keys.length, 2);
  assert.ok(keys[0]);
  assert.equal(keys[0], keys[1]);
  const other = [];
  await sendEmail(env, message, async (_url, init) => (other.push(init.headers['idempotency-key']), new Response('{}')));
  assert.notEqual(other[0], keys[0]);
});
