import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLead, buildEmail, escapeHtml, cleanValue } from '../worker/lead/validate.ts';
import worker from '../worker/lead/index.ts';

const QUOTE_SUBJECT = 'New freight quote request — SHL International';
const CONTACT_SUBJECT = 'New website inquiry — SHL International';

const quote = (extra = {}) => ({
  type: QUOTE_SUBJECT,
  name: 'Rahim Uddin',
  email: 'rahim@example.com',
  transportMode: 'Ocean Freight',
  originCountry: 'China',
  destinationCountry: 'Bangladesh',
  cargoDescription: 'Garment machinery spare parts',
  packages: '12',
  weightKg: '850',
  privacyConsent: 'on',
  website: '',
  ...extra,
});

const contact = (extra = {}) => ({
  type: CONTACT_SUBJECT,
  name: 'Sara Ali',
  email: 'sara@example.com',
  inquiryType: 'General enquiry',
  message: 'Please call me about a warehousing contract next week.',
  privacyConsent: 'on',
  website: '',
  ...extra,
});

const env = {
  RESEND_API_KEY: 're_test_key',
  LEAD_TO_EMAIL: 'sales@shl.example',
  LEAD_FROM_EMAIL: 'SHL Website <website@shl.example>',
  LEAD_PROVIDER: 'resend',
  ALLOWED_ORIGINS: 'https://niloy-datta.github.io',
};

const realFetch = globalThis.fetch;
let sent = [];
function stubResend(ok = true)
{
  sent = [];
  globalThis.fetch = async (url, init = {}) =>
  {
    if (String(url) === 'https://api.resend.com/emails')
    {
      sent.push({ headers: init.headers, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ id: 'x' }), { status: ok ? 200 : 500 });
    }
    throw new Error(`unexpected ${url}`);
  };
}
const post = (body, { origin = 'https://niloy-datta.github.io', ip = '198.51.100.7' } = {}) =>
  worker.fetch(new Request('https://lead.example/', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'cf-connecting-ip': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }), env);

test.afterEach(() =>
{ globalThis.fetch = realFetch; });

test('a complete quote request is accepted and only known fields are kept', () =>
{
  const result = validateLead(quote({ secret: 'x', extraHtml: '<b>' }));
  assert.equal(result.ok, true);
  assert.equal(result.lead.kind, 'quote');
  assert.equal(result.lead.visitorEmail, 'rahim@example.com');
  assert.equal('secret' in result.lead.fields, false);
  assert.equal('extraHtml' in result.lead.fields, false);
});

test('missing required quote details are rejected with a clear message', () =>
{
  const result = validateLead(quote({ cargoDescription: '' }));
  assert.equal(result.ok, false);
  assert.match(result.error, /cargoDescription/);
});

test('an invalid email is rejected', () =>
{
  assert.equal(validateLead(quote({ email: 'not-an-email' })).ok, false);
  assert.equal(validateLead(contact({ email: 'a@b' })).ok, false);
});

test('the privacy notice must be accepted', () =>
{
  const result = validateLead(quote({ privacyConsent: undefined }));
  assert.equal(result.ok, false);
  assert.match(result.error, /privacy/i);
});

test('an unknown enquiry type is rejected, so the subject cannot be forged', () =>
{
  assert.equal(validateLead(quote({ type: 'Send me spam' })).ok, false);
});

test('a filled honeypot is silently treated as a bot', () =>
{
  const result = validateLead(quote({ website: 'http://spam.example' }));
  assert.equal(result.ok, true);
  assert.equal(result.lead.visitorEmail, '');
});

test('control characters are removed and lengths are capped', () =>
{
  assert.equal(cleanValue('ab\u0000c\u0007d', 10), 'abcd');
  assert.equal(cleanValue('x'.repeat(5000), 2000).length, 2000);
  assert.equal(cleanValue(42, 10), '');
});

test('email content escapes HTML so visitors cannot inject markup into your inbox', () =>
{
  const lead = validateLead(quote({ name: '<img src=x onerror=alert(1)>', cargoDescription: '<script>steal()</script>' })).lead;
  const email = buildEmail(lead, 'sales@shl.example', 'SHL Website <website@shl.example>');
  assert.equal(email.html.includes('<script>'), false);
  assert.equal(email.html.includes('<img'), false);
  assert.match(email.html, /&lt;script&gt;/);
  assert.equal(email.reply_to, 'rahim@example.com');
  assert.equal(email.to, 'sales@shl.example');
  assert.match(email.subject, /quote request from/);
});

test('escapeHtml covers the characters that matter', () =>
{
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('the Worker emails the fixed recipient and sets reply-to to the visitor', async () =>
{
  stubResend(true);
  const response = await post(quote());
  assert.equal(response.status, 204);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.to, 'sales@shl.example');
  assert.equal(sent[0].body.reply_to, 'rahim@example.com');
  assert.equal(sent[0].headers.Authorization, 'Bearer re_test_key');
});

test('the recipient cannot be chosen by the browser', async () =>
{
  stubResend(true);
  await post({ ...quote(), to: 'attacker@evil.example', LEAD_TO_EMAIL: 'attacker@evil.example' });
  assert.equal(sent[0].body.to, 'sales@shl.example');
});

test('other websites are refused and no email is sent', async () =>
{
  stubResend(true);
  const response = await post(quote(), { origin: 'https://evil.example' });
  assert.equal(response.status, 403);
  assert.equal(sent.length, 0);
});

test('invalid enquiries never reach the email service', async () =>
{
  stubResend(true);
  assert.equal((await post(quote({ email: 'bad' }))).status, 400);
  assert.equal((await post('not json')).status, 400);
  assert.equal((await post(quote({ website: 'bot' }))).status, 204, 'honeypot looks like success');
  assert.equal(sent.length, 0);
});

test('oversized requests are refused', async () =>
{
  stubResend(true);
  const response = await post(quote({ notes: 'x'.repeat(20_000) }));
  assert.equal(response.status, 413);
  assert.equal(sent.length, 0);
});

test('if the email service fails the visitor is told to contact SHL directly', async () =>
{
  stubResend(false);
  const response = await post(quote());
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.match(body.error, /email us directly/);
});

test('the Worker refuses to run without its secrets', async () =>
{
  stubResend(true);
  const response = await worker.fetch(new Request('https://lead.example/', {
    method: 'POST', headers: { origin: 'https://niloy-datta.github.io' }, body: JSON.stringify(quote()),
  }), { ...env, RESEND_API_KEY: '' });
  assert.equal(response.status, 503);
  assert.equal(sent.length, 0);
});

test('repeated submissions from one network are rate limited', async () =>
{
  stubResend(true);
  let last;
  for (let i = 0; i < 12; i += 1) last = await post(quote(), { ip: '203.0.113.200' });
  assert.equal(last.status, 429);
});



const hostingerEnv = {
  LEAD_TO_EMAIL: 'shl@shlshl.example',
  HOSTINGER_API_TOKEN: 'hostinger_test_token',
  HOSTINGER_MAILBOX_ID: 'MAILBOX123',
  ALLOWED_ORIGINS: 'https://niloy-datta.github.io',
};

function stubHostinger(ok = true)
{
  sent = [];
  globalThis.fetch = async (url, init = {}) =>
  {
    sent.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    return new Response('{}', { status: ok ? 200 : 500 });
  };
}

const postHostinger = (body, e = hostingerEnv) => worker.fetch(new Request('https://lead.example/', {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'https://niloy-datta.github.io', 'cf-connecting-ip': '192.0.2.44' },
  body: JSON.stringify(body),
}), e);

test('Hostinger is the default provider and mail goes to the fixed mailbox', async () =>
{
  stubHostinger(true);
  const response = await postHostinger(quote());
  assert.equal(response.status, 204);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://api.mail.hostinger.com/api/v1/mailboxes/MAILBOX123/send');
  assert.equal(sent[0].headers.Authorization, 'Bearer hostinger_test_token');
  assert.deepEqual(sent[0].body.to, ['shl@shlshl.example']);
  assert.match(sent[0].body.text, /rahim@example.com/, 'the visitor email is included so SHL can reply');
  assert.match(sent[0].body.subject, /quote request/i);
});

test('Hostinger provider refuses to run without its token or mailbox', async () =>
{
  stubHostinger(true);
  assert.equal((await postHostinger(quote(), { ...hostingerEnv, HOSTINGER_API_TOKEN: '' })).status, 503);
  assert.equal((await postHostinger(quote(), { ...hostingerEnv, HOSTINGER_MAILBOX_ID: '' })).status, 503);
  assert.equal(sent.length, 0);
});

test('a Hostinger failure tells the visitor to email directly', async () =>
{
  stubHostinger(false);
  const response = await postHostinger(quote());
  assert.equal(response.status, 502);
});
