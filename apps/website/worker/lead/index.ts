

// When CRM_INTAKE_URL and CRM_INTAKE_SECRET are configured, each valid enquiry is also forwarded,

import { allowedOrigin, corsHeaders, RateLimiter, sha256Hex } from '../analytics/http.ts';
import { buildEmail, MAX_BODY_BYTES, validateLead } from './validate.ts';
import { type CrmEnv, forwardOrQueue, handleCrmRetryBatch, type QueueMessage } from './crm.ts';

export interface Env extends CrmEnv
{
  /** Selects Hostinger Mail API or the earlier Resend path. */
  LEAD_PROVIDER?: 'hostinger' | 'resend';
  HOSTINGER_API_TOKEN?: string;
  HOSTINGER_MAILBOX_ID?: string;
  RESEND_API_KEY?: string;
  /** Where enquiries are delivered, e.g. the company sales address. */
  LEAD_TO_EMAIL: string;
  /** Sender address on a domain verified in Resend, e.g. "SHL Website <website@yourdomain.com>". */
  LEAD_FROM_EMAIL?: string;
  ALLOWED_ORIGINS: string;
}

const limiter = new RateLimiter(10, 10 * 60 * 1000);

/** Subset of the Workers ExecutionContext used here; optional so plain unit tests can omit it. */
export interface WorkerContext
{ waitUntil(promise: Promise<unknown>): void }

const worker = {
  async fetch(request: Request, env: Env, ctx?: WorkerContext): Promise<Response>
  {
    const origin = allowedOrigin(request.headers.get('origin'), env.ALLOWED_ORIGINS ?? '');
    const cors = corsHeaders(origin);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' } });
    const accepted = () => new Response(null, { status: 204, headers: cors });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' });
    if (!origin) return json(403, { error: 'This website is not allowed to send enquiries.' });
    const provider = env.LEAD_PROVIDER ?? 'hostinger';
    if (!env.LEAD_TO_EMAIL || (provider === 'hostinger' && (!env.HOSTINGER_API_TOKEN || !env.HOSTINGER_MAILBOX_ID)) || (provider === 'resend' && (!env.RESEND_API_KEY || !env.LEAD_FROM_EMAIL)))
    {
      return json(503, { error: 'Enquiries are not set up yet. Please email us directly.' });
    }

    const declared = Number(request.headers.get('content-length') ?? 0);
    if (declared > MAX_BODY_BYTES) return json(413, { error: 'That enquiry is too large.' });

    const client = await sha256Hex(request.headers.get('cf-connecting-ip') ?? 'unknown');
    if (!limiter.allow(client)) return json(429, { error: 'Too many enquiries from this network. Please try again later.' });

    let text: string;
    try
    { text = await request.text(); } catch
    { return json(400, { error: 'Invalid request.' }); }
    if (text.length > MAX_BODY_BYTES) return json(413, { error: 'That enquiry is too large.' });

    let body: unknown;
    try
    { body = JSON.parse(text); } catch
    { return json(400, { error: 'Invalid request.' }); }

    const result = validateLead(body);
    if (!result.ok) return json(400, { error: result.error });

    if (!result.lead.visitorEmail) return accepted();



    const crmTask = forwardOrQueue(result.lead, env);
    ctx?.waitUntil(crmTask);

    const email = buildEmail(result.lead, env.LEAD_TO_EMAIL, env.LEAD_FROM_EMAIL ?? '');
    const response = provider === 'hostinger'
      ? await fetch(`https://api.mail.hostinger.com/api/v1/mailboxes/${encodeURIComponent(env.HOSTINGER_MAILBOX_ID!)}/send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.HOSTINGER_API_TOKEN}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ to: [env.LEAD_TO_EMAIL], subject: email.subject, text: email.text, html: email.html, displayName: 'SHL Website' }),
      })
      : await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(email),
      });
    if (!response.ok) return json(502, { error: 'We could not deliver your enquiry right now. Please email us directly.' });
    return accepted();
  },

  /** Durable CRM retries (only active when the CRM_RETRY_QUEUE consumer is configured). */
  async queue(batch:
  { messages: readonly QueueMessage[] }, env: Env): Promise<void>
  {
    await handleCrmRetryBatch(batch, env);
  },
};

export default worker;
