import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app';
import { parsePort } from '@shl/config';
test('liveness is process-only and request IDs are server-generated', async () =>
{
  const app = await createApp(false);
  try
  {
    const res = await app.inject({ method: 'GET', url: '/health/live', headers: { 'x-request-id': 'untrusted' } });
    assert.equal(res.statusCode, 200, JSON.stringify(res.json()));
    assert.deepEqual(res.json(), { status: 'ok', scope: 'process' });
    assert.notEqual(res.headers['x-request-id'], 'untrusted');
    assert.equal(res.headers['cache-control'], 'no-store');
  } finally
  { await app.close(); }
});
test('readiness requires the protected Java API to answer its unauthenticated challenge', async () =>
{
  const originalFetch = globalThis.fetch;
  let probe:
  { url: string; method?: string; redirect?: string; authorization: string | null } | undefined;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) =>
  {
    probe = {
      url: String(input), method: init?.method, redirect: init?.redirect,
      authorization: new Headers(init?.headers).get('authorization'),
    };
    return new Response(null, { status: 401 });
  }) as typeof fetch;
  const app = await createApp(false);
  try
  {
    const res = await app.inject({ method: 'GET', url: '/health/ready' });
    assert.equal(res.statusCode, 200, JSON.stringify(res.json()));
    assert.deepEqual(res.json(), { status: 'ok', scope: 'dependencies' });
    assert.deepEqual(probe, {
      url: 'http://api:8080/api/me', method: 'GET', redirect: 'error', authorization: null,
    });
  } finally
  {
    await app.close();
    globalThis.fetch = originalFetch;
  }
});
test('readiness fails closed when the Java API is unhealthy or unreachable', async () =>
{
  const originalFetch = globalThis.fetch;
  try
  {
    for (const upstream of [
      async () => new Response(null, { status: 503 }),
      async () =>
      { throw new Error('connection refused'); },
    ])
    {
      globalThis.fetch = upstream as typeof fetch;
      const app = await createApp(false);
      try
      {
        const res = await app.inject({ method: 'GET', url: '/health/ready' });
        assert.equal(res.statusCode, 503, JSON.stringify(res.json()));
        assert.equal(res.json().error, 'Internal Server Error');
      } finally
      { await app.close(); }
    }
  } finally
  {
    globalThis.fetch = originalFetch;
  }
});
test('unimplemented business routes are unavailable and errors are structured', async () =>
{
  const app = await createApp(false);
  try
  {
    const res = await app.inject({ method: 'GET', url: '/api/rfqs' });
    assert.equal(res.statusCode, 404);
    assert.equal(res.json().error, 'Not Found');
    assert.equal(res.json().requestId, res.headers['x-request-id']);
  } finally
  { await app.close(); }
});
test('port configuration rejects invalid values', () =>
{
  assert.equal(parsePort(undefined), 8081);
  for (const value of ['', '0', '65536', '-1', '1.5', 'abc']) assert.throws(() => parsePort(value));
});

test('OpenAPI describes health and the bearer-protected identity bridge', async () =>
{
  const app = await createApp(false);
  try
  {
    const res = await app.inject({ method: 'GET', url: '/openapi-json' });
    assert.equal(res.statusCode, 200);
    assert.ok(res.json().paths['/health/live']);
    assert.ok(res.json().paths['/api/me']);
    assert.ok(res.json().paths['/api/me'].get.security);
  } finally
  { await app.close(); }
});
