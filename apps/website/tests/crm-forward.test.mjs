import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { validateLead } from '../worker/lead/validate.ts';
import { buildCrmSubmission, crmTarget, forwardToCrm, signBody, submissionIdFor, CRM_LIMITS } from '../worker/lead/crm.ts';
import worker from '../worker/lead/index.ts';


const QUOTE_SUBJECT = 'New freight quote request — SHL International';
const CONTACT_SUBJECT = 'New website inquiry — SHL International';
const SECRET = 'test-only-secret-0123456789abcdef0123456789abcdef';
const INTAKE = 'https://app.example.test/api/integrations/website/leads';
const crmEnv = { CRM_INTAKE_URL: INTAKE, CRM_INTAKE_SECRET: SECRET };

const quoteBody = (extra = {}) => ({
  type: QUOTE_SUBJECT, name: 'Example Person', email: 'person@example.test', company: 'Example Imports',
  transportMode: 'Ocean Freight', originCountry: 'China', destinationCountry: 'Bangladesh',
  cargoDescription: 'Synthetic machinery parts', packages: '12', weightKg: '850', privacyConsent: 'on', website: '', ...extra,
});
const contactBody = (extra = {}) => ({
  type: CONTACT_SUBJECT, name: 'Example Contact', email: 'contact@example.test', inquiryType: 'General enquiry',
  message: 'Synthetic test message.', privacyConsent: 'on', website: '', ...extra,
});
const lead = (body) =>
{ const r = validateLead(body); assert.equal(r.ok, true); return r.lead; };
const noSleep = async () =>
{};

test('maps a freight quote to the CRM freight_quote contract', async () =>
{
  const s = await buildCrmSubmission(lead(quoteBody()));
  assert.equal(s.source, 'freight_quote');
  assert.equal(s.companyName, 'Example Imports');
  assert.equal(s.contactName, 'Example Person');
  assert.equal(s.contactEmail, 'person@example.test');
  assert.equal(s.subject, 'Freight quote: Ocean Freight China to Bangladesh');
  assert.match(s.description, /Cargo: Synthetic machinery parts/);
  assert.match(s.externalSubmissionId, /^web_[0-9a-f]{48}$/);
});

test('maps a contact enquiry and omits an absent company', async () =>
{
  const s = await buildCrmSubmission(lead(contactBody()));
  assert.equal(s.source, 'contact');
  assert.equal('companyName' in s, false);
  assert.equal(s.subject, 'Website enquiry: General enquiry');
  assert.match(s.description, /Message: Synthetic test message\./);
});

test('identical enquiries share an idempotency key; changed content does not', async () =>
{
  const a = await submissionIdFor(lead(quoteBody()));
  const b = await submissionIdFor(lead(quoteBody({ unknownField: 'ignored by validation' })));
  const c = await submissionIdFor(lead(quoteBody({ packages: '13' })));
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('respects backend field and byte limits for long multi-byte text', async () =>
{
  const s = await buildCrmSubmission(lead(contactBody({ name: 'N'.repeat(200), message: '貨'.repeat(2000), companyName: 'C'.repeat(200) })));
  assert.ok(s.contactName.length <= CRM_LIMITS.contactName);
  assert.ok(s.companyName.length <= CRM_LIMITS.companyName);
  assert.ok(s.description.length <= CRM_LIMITS.description);
  assert.ok(new TextEncoder().encode(JSON.stringify(s)).length <= CRM_LIMITS.bodyBytes);
});

test('HMAC signature matches the backend algorithm (timestamp, newline, raw body)', async () =>
{
  const body = '{"source":"contact"}';
  const expected = 'sha256=' + createHmac('sha256', SECRET).update('1700000000\n' + body).digest('hex');
  assert.equal(await signBody(SECRET, '1700000000', body), expected);
});

test('forwarding stays disabled unless URL and a strong secret are configured', () =>
{
  assert.equal(crmTarget({}), null);
  assert.equal(crmTarget({ CRM_INTAKE_URL: INTAKE, CRM_INTAKE_SECRET: 'short' }), null);
  assert.equal(crmTarget({ CRM_INTAKE_URL: 'http://app.example.test/x', CRM_INTAKE_SECRET: SECRET }), null, 'plain HTTP refused');
  assert.equal(crmTarget({ CRM_INTAKE_URL: 'http://localhost:3001/x', CRM_INTAKE_SECRET: SECRET }), 'http://localhost:3001/x');
  assert.equal(crmTarget(crmEnv), INTAKE);
});

test('sends a verifiable signed request and reports creation', async () =>
{
  const calls = [];
  const fetchImpl = async (url, init) =>
  { calls.push({ url, init }); return new Response('{}', { status: 201 }); };
  const outcome = await forwardToCrm(lead(quoteBody()), crmEnv, { fetchImpl, now: () => 1_700_000_000_000, sleep: noSleep });
  assert.equal(outcome.status, 'created');
  assert.equal(calls.length, 1);
  const { headers, body } = calls[0].init;
  assert.equal(calls[0].url, INTAKE);
  assert.equal(headers['x-shl-timestamp'], '1700000000');
  const expected = 'sha256=' + createHmac('sha256', SECRET).update('1700000000\n' + body).digest('hex');
  assert.equal(headers['x-shl-signature'], expected);
  assert.equal(headers.cookie, undefined);
  assert.equal(headers.authorization, undefined);
});

test('a 200 duplicate response is success, not a retry', async () =>
{
  let n = 0;
  const outcome = await forwardToCrm(lead(quoteBody()), crmEnv, { fetchImpl: async () =>
  { n++; return new Response('{}', { status: 200 }); }, sleep: noSleep });
  assert.equal(outcome.status, 'duplicate');
  assert.equal(n, 1);
});

test('retries transient failures with the same body bytes, then succeeds', async () =>
{
  const bodies = [];
  const statuses = [503, 'network', 201];
  const fetchImpl = async (_url, init) =>
  {
    bodies.push(init.body);
    const next = statuses.shift();
    if (next === 'network') throw new TypeError('fetch failed');
    return new Response('{}', { status: next });
  };
  const outcome = await forwardToCrm(lead(contactBody()), crmEnv, { fetchImpl, sleep: noSleep });
  assert.equal(outcome.status, 'created');
  assert.equal(outcome.attempts, 3);
  assert.equal(new Set(bodies).size, 1, 'idempotent retries must resend identical bytes');
});

test('does not retry client errors (bad signature, validation, conflicting reuse)', async () =>
{
  for (const status of [400, 401, 409, 413])
  {
    let n = 0;
    const outcome = await forwardToCrm(lead(contactBody()), crmEnv, { fetchImpl: async () =>
    { n++; return new Response('{}', { status }); }, sleep: noSleep });
    assert.equal(outcome.status, 'rejected');
    assert.equal(outcome.httpStatus, status);
    assert.equal(n, 1);
  }
});

test('gives up after bounded attempts and never throws', async () =>
{
  let n = 0;
  const outcome = await forwardToCrm(lead(contactBody()), crmEnv, { fetchImpl: async () =>
  { n++; throw new Error('down'); }, sleep: noSleep });
  assert.equal(outcome.status, 'failed');
  assert.equal(n, 3);
});

test('logs never contain visitor personal data', async () =>
{
  const lines = [];
  const original = { log: console.log, warn: console.warn };
  console.log = (line) => lines.push(String(line));
  console.warn = (line) => lines.push(String(line));
  try
  {
    await forwardToCrm(lead(quoteBody()), crmEnv, { fetchImpl: async () => new Response('{}', { status: 409 }), sleep: noSleep });
  } finally
  { Object.assign(console, original); }
  const text = lines.join('\n');
  assert.ok(text.includes('crm_forward'));
  for (const secret of ['Example Person', 'person@example.test', 'Example Imports', 'Synthetic machinery', SECRET]) assert.equal(text.includes(secret), false, secret);
});


const workerEnv = {
  ...crmEnv, RESEND_API_KEY: 're_test_key', LEAD_TO_EMAIL: 'sales@shl.example', LEAD_FROM_EMAIL: 'SHL Website <website@shl.example>',
  LEAD_PROVIDER: 'resend', ALLOWED_ORIGINS: 'https://shlshl.com',
};

async function submit(body, { crmStatus = 201, emailStatus = 200, ip = '203.0.113.' + Math.floor(Math.random() * 250) } = {})
{
  const realFetch = globalThis.fetch;
  const crmCalls = [];
  let emails = 0;
  const pending = [];
  globalThis.fetch = async (url, init) =>
  {
    if (String(url) === 'https://api.resend.com/emails')
    { emails++; return new Response('{}', { status: emailStatus }); }
    if (String(url) === INTAKE)
    { crmCalls.push(init); if (crmStatus === 'down') throw new TypeError('fetch failed'); return new Response('{}', { status: crmStatus }); }
    throw new Error(`unexpected ${url}`);
  };
  try
  {
    const response = await worker.fetch(new Request('https://lead.example/', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://shlshl.com', 'cf-connecting-ip': ip }, body: JSON.stringify(body),
    }), workerEnv, { waitUntil: (p) => pending.push(p) });
    const outcomes = await Promise.all(pending);
    return { response, emails, crmCalls, outcomes };
  } finally
  { globalThis.fetch = realFetch; }
}

test('worker emails and forwards a valid quote to the CRM', async () =>
{
  const { response, emails, crmCalls, outcomes } = await submit(quoteBody());
  assert.equal(response.status, 204);
  assert.equal(emails, 1);
  assert.equal(crmCalls.length, 1);
  assert.equal(JSON.parse(crmCalls[0].body).source, 'freight_quote');
  assert.equal(outcomes[0].status, 'created');
});

test('worker still reports success to the visitor when the CRM is down', async () =>
{
  const realWarn = console.warn; console.warn = () =>
  {};
  try
  {
    const { response, emails, outcomes } = await submit(contactBody(), { crmStatus: 'down' });
    assert.equal(response.status, 204);
    assert.equal(emails, 1);
    assert.equal(outcomes[0].status, 'failed');
  } finally
  { console.warn = realWarn; }
});

test('worker keeps the existing email failure response even though the CRM accepted the lead', async () =>
{
  const { response, outcomes } = await submit(contactBody(), { emailStatus: 500 });
  assert.equal(response.status, 502);
  assert.equal(outcomes[0].status, 'created');
});

test('honeypot submissions are never forwarded to the CRM', async () =>
{
  const { response, crmCalls, emails } = await submit(contactBody({ website: 'http://spam.example' }));
  assert.equal(response.status, 204);
  assert.equal(crmCalls.length, 0);
  assert.equal(emails, 0);
});

test('invalid submissions are never forwarded to the CRM', async () =>
{
  const { response, crmCalls } = await submit(contactBody({ email: 'not-an-email' }));
  assert.equal(response.status, 400);
  assert.equal(crmCalls.length, 0);
});


import { forwardOrQueue, handleCrmRetryBatch, isRetryMessage } from '../worker/lead/crm.ts';

const quietly = async (fn) =>
{
  const original = { log: console.log, warn: console.warn };
  console.log = () =>
  {}; console.warn = () =>
  {};
  try
  { return await fn(); } finally
  { Object.assign(console, original); }
};
const fakeQueue = (fail = false) =>
{
  const sent = [];
  return { sent, send: async (body, options) =>
  { if (fail) throw new Error('queue down'); sent.push({ body, options }); } };
};
const message = (body, attempts = 1) =>
{
  const m = { body, attempts, acked: false, retried: null, ack()
  { m.acked = true; }, retry(o)
  { m.retried = o; } };
  return m;
};

test('a CRM outage hands the validated lead to the retry queue', async () =>
{
  const queue = fakeQueue();
  const outcome = await quietly(() => forwardOrQueue(lead(quoteBody()), { ...crmEnv, CRM_RETRY_QUEUE: queue },
    { fetchImpl: async () =>
    { throw new TypeError('down'); }, sleep: noSleep }));
  assert.equal(outcome.status, 'queued');
  assert.equal(queue.sent.length, 1);
  assert.equal(queue.sent[0].body.v, 1);
  assert.equal(queue.sent[0].body.lead.fields.email, 'person@example.test');
  assert.equal(queue.sent[0].options.delaySeconds, 60);
});

test('rejections and successes are never queued; no queue keeps the old behaviour', async () =>
{
  for (const status of [201, 200, 400, 401, 409])
  {
    const queue = fakeQueue();
    await quietly(() => forwardOrQueue(lead(contactBody()), { ...crmEnv, CRM_RETRY_QUEUE: queue }, { fetchImpl: async () => new Response('{}', { status }), sleep: noSleep }));
    assert.equal(queue.sent.length, 0, String(status));
  }
  const outcome = await quietly(() => forwardOrQueue(lead(contactBody()), crmEnv, { fetchImpl: async () => new Response('{}', { status: 503 }), sleep: noSleep }));
  assert.equal(outcome.status, 'failed');
});

test('a failing queue is reported, not thrown', async () =>
{
  const outcome = await quietly(() => forwardOrQueue(lead(contactBody()), { ...crmEnv, CRM_RETRY_QUEUE: fakeQueue(true) },
    { fetchImpl: async () => new Response('{}', { status: 503 }), sleep: noSleep }));
  assert.equal(outcome.status, 'queue_failed');
});

test('consumer acknowledges created, duplicate and rejected deliveries with identical signed bytes', async () =>
{
  const original = await buildCrmSubmission(lead(quoteBody()));
  for (const status of [201, 200, 409])
  {
    let body;
    const m = message({ v: 1, lead: lead(quoteBody()) });
    await quietly(() => handleCrmRetryBatch({ messages: [m] }, crmEnv, { fetchImpl: async (_u, init) =>
    { body = init.body; return new Response('{}', { status }); } }));
    assert.equal(m.acked, true, String(status));
    assert.equal(m.retried, null);
    assert.equal(JSON.parse(body).externalSubmissionId, original.externalSubmissionId, 'queued retry keeps the idempotency key');
  }
});

test('consumer re-queues transient failures with capped exponential backoff and one attempt per delivery', async () =>
{
  let calls = 0;
  const m1 = message({ v: 1, lead: lead(contactBody()) }, 1), m9 = message({ v: 1, lead: lead(contactBody()) }, 9);
  await quietly(() => handleCrmRetryBatch({ messages: [m1, m9] }, crmEnv, { fetchImpl: async () =>
  { calls++; return new Response('{}', { status: 503 }); } }));
  assert.equal(calls, 2);
  assert.deepEqual(m1.retried, { delaySeconds: 120 });
  assert.deepEqual(m9.retried, { delaySeconds: 3600 });
  assert.equal(m1.acked, false);
});

test('consumer keeps messages while forwarding is unconfigured, and drops malformed ones', async () =>
{
  const waiting = message({ v: 1, lead: lead(contactBody()) });
  const junk = message({ v: 2, lead: { kind: 'contact', fields: { name: 1 } } });
  await quietly(() => handleCrmRetryBatch({ messages: [waiting, junk] }, {}));
  assert.ok(waiting.retried);
  assert.equal(junk.acked, true);
  assert.equal(isRetryMessage({ v: 1, lead: { kind: 'quote', fields: { name: 'a', email: 'b' } } }), true);
  assert.equal(isRetryMessage({ v: 1, lead: { kind: 'quote', fields: ['x'] } }), false);
});

test('worker exposes the queue consumer and still emails when the CRM is down', async () =>
{
  assert.equal(typeof worker.queue, 'function');
  const queue = fakeQueue();
  const realFetch = globalThis.fetch;
  const pending = [];
  let emails = 0;
  globalThis.fetch = async (url) =>
  {
    if (String(url) === 'https://api.resend.com/emails')
    { emails++; return new Response('{}', { status: 200 }); }
    if (String(url) === INTAKE) throw new TypeError('down');
    throw new Error(`unexpected ${url}`);
  };
  try
  {
    const response = await quietly(async () =>
    {
      const r = await worker.fetch(new Request('https://lead.example/', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://shlshl.com', 'cf-connecting-ip': '203.0.113.250' }, body: JSON.stringify(contactBody({ message: 'Queued path test.' })) }),
        { ...workerEnv, CRM_RETRY_QUEUE: queue }, { waitUntil: (p) => pending.push(p) });
      await Promise.all(pending);
      return r;
    });
    assert.equal(response.status, 204);
    assert.equal(emails, 1);
    assert.equal(queue.sent.length, 1);
  } finally
  { globalThis.fetch = realFetch; }
});
