import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/analytics/index.ts';

const env = {
  POSTHOG_PROJECT_ID: '123',
  POSTHOG_PERSONAL_API_KEY: 'phx_private_test_key',
  POSTHOG_HOST: 'https://eu.posthog.com',
  GITHUB_REPO: 'niloy-datta/shl-global',
  ALLOWED_ORIGINS: 'https://niloy-datta.github.io',
};

const realFetch = globalThis.fetch;
let calls = [];

/** Pretends to be GitHub and PostHog. */
function stub({ push = true, githubOk = true, posthogOk = true } = {})
{
  calls = [];
  globalThis.fetch = async (url, init = {}) =>
  {
    calls.push({ url: String(url), init });
    if (String(url).startsWith('https://api.github.com/'))
    {
      return new Response(JSON.stringify({ permissions: { push } }), { status: githubOk ? 200 : 401 });
    }
    if (String(url).includes('/api/projects/123/query/'))
    {
      if (!posthogOk) return new Response('{}', { status: 500 });
      const query = JSON.parse(init.body).query.query;
      const rows = query.includes('count() as page_views') ? [[10, 4, 6]] : query.includes('min(timestamp) as first_seen') ? [[1]] : [[null]];
      return new Response(JSON.stringify({ results: rows }), { status: 200 });
    }
    throw new Error(`unexpected request ${url}`);
  };
}

const ask = (body, { token = 'good-token', origin = 'https://niloy-datta.github.io', method = 'POST' } = {}) =>
  worker.fetch(new Request('https://analytics.example/', {
    method,
    headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), 'cf-connecting-ip': '203.0.113.9' },
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  }), env);

const range = { from: '2026-01-01T00:00:00Z', to: '2026-01-08T00:00:00Z' };

test.afterEach(() =>
{ globalThis.fetch = realFetch; });

test('an administrator with write access receives real report data', async () =>
{
  stub();
  const response = await ask({ report: 'overview', ...range });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://niloy-datta.github.io');
  const body = await response.json();
  assert.equal(body.current.page_views, 10);
  assert.equal(body.current.visitors, 4);
  assert.equal(body.current.new_visitors, 1);
  assert.equal(body.current.returning_visitors, 3);
});

test('the private PostHog key is only ever sent to PostHog and never returned', async () =>
{
  stub();
  const response = await ask({ report: 'overview', ...range }, { token: 'a-different-valid-token' });
  const text = await response.text();
  assert.equal(text.includes('phx_private_test_key'), false);
  const github = calls.filter((call) => call.url.startsWith('https://api.github.com/'));
  assert.ok(github.length > 0);
  for (const call of github) assert.equal(JSON.stringify(call.init).includes('phx_private_test_key'), false);
  for (const call of calls.filter((c) => c.url.includes('posthog.com'))) assert.equal(call.init.headers.Authorization, 'Bearer phx_private_test_key');
});

test('visitors without write access are refused and PostHog is never queried', async () =>
{
  stub({ push: false });
  const response = await ask({ report: 'overview', ...range }, { token: 'read-only-token' });
  assert.equal(response.status, 403);
  assert.equal(calls.some((call) => call.url.includes('posthog.com')), false);
});

test('an invalid GitHub key is refused', async () =>
{
  stub({ githubOk: false });
  const response = await ask({ report: 'overview', ...range }, { token: 'bogus' });
  assert.equal(response.status, 403);
  assert.equal(calls.some((call) => call.url.includes('posthog.com')), false);
});

test('requests with no key are refused', async () =>
{
  stub();
  const response = await ask({ report: 'overview', ...range }, { token: null });
  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
});

test('other websites cannot call the Worker', async () =>
{
  stub();
  const response = await ask({ report: 'overview', ...range }, { origin: 'https://evil.example' });
  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test('bad input is rejected before any query runs', async () =>
{
  stub();
  assert.equal((await ask({ report: 'overview', from: 'x', to: 'y' })).status, 400);
  assert.equal((await ask({ report: 'top', dimension: "path'; --", ...range })).status, 400);
  assert.equal((await ask({ report: 'drop', ...range })).status, 400);
  assert.equal((await ask({ report: 'overview', ...range }, { method: 'GET' })).status, 405);
  assert.equal(calls.some((call) => call.url.includes('posthog.com')), false);
});

test('when PostHog fails the dashboard gets an honest error, not made-up data', async () =>
{
  stub({ posthogOk: false });
  const response = await ask({ report: 'overview', ...range });
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.current, undefined);
  assert.match(body.error, /did not respond/);
});

test('preflight requests are answered for allowed websites', async () =>
{
  stub();
  const response = await ask(null, { method: 'OPTIONS' });
  assert.equal(response.status, 204);
});
