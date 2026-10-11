import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app';

test('contact reads delegate authorization, filters and failures to the legacy API', async () =>
{
  const previousFetch = globalThis.fetch;
  const token = 'B'.repeat(43);
  let status = 200;
  let malformed = false;
  let unavailable = false;
  const calls: Array<
  { url: string; method?: string; authorization: string | null; redirect?: RequestRedirect }> = [];
  globalThis.fetch = async (input, init) =>
  {
    calls.push({ url: String(input), method: init?.method, authorization: new Headers(init?.headers).get("authorization"), redirect: init?.redirect });
    if (unavailable) throw new Error('unavailable');
    return new Response(malformed ? "bad-json" : JSON.stringify({ content: [], totalElements: 0 }), { status });
  };
  const app = await createApp(false);
  try
  {
    assert.equal((await app.inject({ method: 'GET', url: '/api/customers' })).statusCode, 401);
    assert.equal(calls.length, 0);
    const get = (url: string) => app.inject({ method: 'GET', url, headers: { authorization: 'Bearer ' + token } });
    const customers = await get('/api/customers?q=needle&page=2&size=5&ignored=x');
    assert.equal(customers.statusCode, 200);
    assert.deepEqual(customers.json(), { content: [], totalElements: 0 });
    assert.deepEqual(calls[0], { url: 'http://api:8080/api/customers?q=needle&page=2&size=5', method: 'GET', authorization: 'Bearer ' + token, redirect: 'error' });
    assert.equal((await get('/api/suppliers?size=3')).statusCode, 200);
    assert.equal(calls[1].url, 'http://api:8080/api/suppliers?size=3');
    for (const code of [400, 401, 403])
    { status = code; assert.equal((await get('/api/customers')).statusCode, code); }
    status = 500; assert.equal((await get('/api/customers')).statusCode, 503);
    status = 200; malformed = true; assert.equal((await get('/api/customers')).statusCode, 503);
    malformed = false; unavailable = true; assert.equal((await get('/api/customers')).statusCode, 503);
    assert.equal((await app.inject({ method: 'POST', url: '/api/customers', headers: { authorization: 'Bearer ' + token } })).statusCode, 404);
  } finally
  { globalThis.fetch = previousFetch; await app.close(); }
});
