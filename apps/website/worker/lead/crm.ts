



//   X-SHL-Signature: sha256=<hex HMAC-SHA256(secret, timestamp + "\n" + exact body bytes)>



// This module never runs in the browser. The secret lives only in the Worker secret store.
import type { Lead } from './validate.ts';

export interface CrmEnv
{
  /** Full HTTPS URL of the Operations intake route. Empty disables forwarding. */
  CRM_INTAKE_URL?: string;
  /** Shared HMAC secret (>= 32 chars). Set with `wrangler secret put CRM_INTAKE_SECRET`. */
  CRM_INTAKE_SECRET?: string;
  /** Optional Cloudflare Queue producer for durable retries after in-request retries are exhausted. */
  CRM_RETRY_QUEUE?:
  { send(body: unknown, options?:
  { delaySeconds?: number }): Promise<void> };
}

export type CrmSubmission =
{
  source: 'contact' | 'freight_quote';
  externalSubmissionId: string;
  companyName?: string;
  contactName: string;
  contactEmail: string;
  subject: string;
  description: string;
};

export type CrmOutcome =
  |
  { status: 'disabled' }
  |
  { status: 'queued' | 'queue_failed'; attempts: number; submissionId: string }
  |
  { status: 'created' | 'duplicate'; attempts: number; submissionId: string }
  |
  { status: 'rejected' | 'failed'; attempts: number; submissionId: string; httpStatus?: number };

/** Backend limits (WebsiteLeadIntakeController.Submission and its 8192-byte body cap). */
export const CRM_LIMITS = { companyName: 180, contactName: 120, contactEmail: 240, subject: 180, description: 2000, bodyBytes: 8192 } as const;

const DESCRIPTION_LABELS: Record<string, string> = {
  company: 'Company', companyName: 'Company', phone: 'Phone', country: 'Country', inquiryType: 'Enquiry type', message: 'Message',
  transportMode: 'Transport mode', originCountry: 'Origin country', originCity: 'Origin city', destinationCountry: 'Destination country',
  destinationCity: 'Destination city', cargoDescription: 'Cargo', packages: 'Packages', weightKg: 'Weight (kg)', lengthCm: 'Length (cm)',
  widthCm: 'Width (cm)', heightCm: 'Height (cm)', shippingDate: 'Preferred ship date', customsClearance: 'Customs clearance',
  insurance: 'Insurance', warehousing: 'Warehousing', notes: 'Notes',
};

const DESCRIPTION_ORDER: Record<Lead['kind'], string[]> = {
  contact: ['inquiryType', 'companyName', 'phone', 'country', 'message'],
  quote: ['company', 'phone', 'transportMode', 'originCountry', 'originCity', 'destinationCountry', 'destinationCity', 'cargoDescription',
    'packages', 'weightKg', 'lengthCm', 'widthCm', 'heightCm', 'shippingDate', 'customsClearance', 'insurance', 'warehousing', 'notes'],
};

const encoder = new TextEncoder();
const toHex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, '0')).join('');
const clip = (value: string, max: number) => value.slice(0, max).trim();

async function sha256(text: string): Promise<string>
{
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

/**
 * Deterministic idempotency key: identical enquiries map to the same key, so a visitor
 * pressing Send twice, or a Worker retry, can never create a duplicate CRM lead.
 */
export async function submissionIdFor(lead: Lead): Promise<string>
{
  const canonical = JSON.stringify([lead.kind, Object.keys(lead.fields).sort().map((key) => [key, lead.fields[key]])]);
  return `web_${(await sha256(canonical)).slice(0, 48)}`;
}

export async function buildCrmSubmission(lead: Lead): Promise<CrmSubmission>
{
  const f = lead.fields;
  const subject = lead.kind === 'quote'
    ? `Freight quote: ${f.transportMode} ${f.originCountry} to ${f.destinationCountry}`
    : `Website enquiry: ${f.inquiryType}`;
  const description = DESCRIPTION_ORDER[lead.kind]
    .filter((key) => f[key])
    .map((key) => `${DESCRIPTION_LABELS[key] ?? key}: ${f[key]}`)
    .join('\n');
  const company = f.company ?? f.companyName ?? '';
  const submission: CrmSubmission = {
    source: lead.kind === 'quote' ? 'freight_quote' : 'contact',
    externalSubmissionId: await submissionIdFor(lead),
    ...(company ? { companyName: clip(company, CRM_LIMITS.companyName) } : {}),
    contactName: clip(f.name, CRM_LIMITS.contactName),
    contactEmail: clip(f.email, CRM_LIMITS.contactEmail),
    subject: clip(subject, CRM_LIMITS.subject),
    description: clip(description, CRM_LIMITS.description),
  };

  while (encoder.encode(JSON.stringify(submission)).length > CRM_LIMITS.bodyBytes && submission.description.length > 0)
  {
    submission.description = clip(submission.description.slice(0, Math.floor(submission.description.length * 0.8)), CRM_LIMITS.description);
  }
  return submission;
}

export async function signBody(secret: string, timestamp: string, body: string): Promise<string>
{
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `sha256=${toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}\n${body}`)))}`;
}

/** Returns the intake URL when forwarding is fully and safely configured, otherwise null. */
export function crmTarget(env: CrmEnv): string | null
{
  if (!env.CRM_INTAKE_URL || !env.CRM_INTAKE_SECRET || env.CRM_INTAKE_SECRET.length < 32) return null;
  let url: URL;
  try
  { url = new URL(env.CRM_INTAKE_URL); } catch
  { return null; }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
  return url.toString();
}

type ForwardOptions =
{
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Delay before each retry. Length + 1 = maximum attempts. */
  backoffMs?: number[];
};

const RETRYABLE = (status: number) => status === 408 || status === 425 || status === 429 || status >= 500;

/**
 * Forwards one enquiry with bounded retries. Never throws: the caller's email path must be
 * unaffected by CRM availability. Logs contain only the hashed submission ID and status.
 */
export async function forwardToCrm(lead: Lead, env: CrmEnv, options: ForwardOptions = {}): Promise<CrmOutcome>
{
  const target = crmTarget(env);
  if (!target) return { status: 'disabled' };
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const backoff = options.backoffMs ?? [1000, 4000];

  const submission = await buildCrmSubmission(lead);
  const body = JSON.stringify(submission);
  const submissionId = submission.externalSubmissionId;
  let attempts = 0;
  let lastStatus: number | undefined;

  for (let attempt = 0; attempt <= backoff.length; attempt++)
  {
    if (attempt > 0) await sleep(backoff[attempt - 1]);
    attempts++;
    // Re-sign each attempt: same body bytes keep the idempotency hash, fresh timestamp stays in the skew window.
    const timestamp = String(Math.floor(now() / 1000));
    try
    {
      const response = await fetchImpl(target, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-shl-timestamp': timestamp, 'x-shl-signature': await signBody(env.CRM_INTAKE_SECRET!, timestamp, body) },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      lastStatus = response.status;
      if (response.status === 201) return log({ status: 'created', attempts, submissionId });
      if (response.status === 200) return log({ status: 'duplicate', attempts, submissionId });
      if (!RETRYABLE(response.status)) return log({ status: 'rejected', attempts, submissionId, httpStatus: response.status });
    } catch
    {
      lastStatus = undefined;
    }
  }
  return log({ status: 'failed', attempts, submissionId, ...(lastStatus ? { httpStatus: lastStatus } : {}) });
}

function log(outcome: CrmOutcome): CrmOutcome
{

  const line = JSON.stringify({ event: 'crm_forward', ...outcome });
  if (outcome.status === 'created' || outcome.status === 'duplicate') console.log(line);
  else console.warn(line);
  return outcome;
}






export type CrmRetryMessage =
{ v: 1; lead: Lead };

const QUEUE_FIRST_DELAY_S = 60;
const QUEUE_MAX_DELAY_S = 3600;

/** Forwards in-request; if that still fails transiently and a queue is bound, hands the lead to the queue. */
export async function forwardOrQueue(lead: Lead, env: CrmEnv, options: ForwardOptions = {}): Promise<CrmOutcome>
{
  const outcome = await forwardToCrm(lead, env, options);
  if (outcome.status !== 'failed' || !env.CRM_RETRY_QUEUE) return outcome;
  try
  {
    await env.CRM_RETRY_QUEUE.send({ v: 1, lead } satisfies CrmRetryMessage, { delaySeconds: QUEUE_FIRST_DELAY_S });
    return log({ status: 'queued', attempts: outcome.attempts, submissionId: outcome.submissionId });
  } catch
  {
    return log({ status: 'queue_failed', attempts: outcome.attempts, submissionId: outcome.submissionId });
  }
}

/** Minimal structural check: messages come from this Worker, but never trust a queue blindly. */
export function isRetryMessage(body: unknown): body is CrmRetryMessage
{
  if (typeof body !== 'object' || body === null) return false;
  const message = body as
  { v?: unknown; lead?: Partial<Lead> };
  const lead = message.lead;
  return message.v === 1 && !!lead && (lead.kind === 'quote' || lead.kind === 'contact')
    && typeof lead.fields === 'object' && lead.fields !== null && !Array.isArray(lead.fields)
    && Object.values(lead.fields).every((value) => typeof value === 'string')
    && typeof lead.fields.name === 'string' && typeof lead.fields.email === 'string';
}

export type QueueMessage =
{ body: unknown; attempts: number; ack(): void; retry(options?:
{ delaySeconds?: number }): void };

/**
 * Queue consumer. One signed attempt per delivery; transient failures are re-queued with
 * exponential backoff until the queue's max_retries moves them to the dead-letter queue.
 * Rejections (bad signature, validation, conflicting reuse) are acknowledged and logged:
 * retrying cannot fix them and they need an operator.
 */
export async function handleCrmRetryBatch(batch:
{ messages: readonly QueueMessage[] }, env: CrmEnv, options: ForwardOptions = {}): Promise<void>
{
  for (const message of batch.messages)
  {
    if (!isRetryMessage(message.body))
    {
      console.warn(JSON.stringify({ event: 'crm_forward', status: 'discarded_malformed' }));
      message.ack();
      continue;
    }
    const outcome = await forwardToCrm(message.body.lead, env, { ...options, backoffMs: [] });
    if (outcome.status === 'created' || outcome.status === 'duplicate' || outcome.status === 'rejected')
    {
      message.ack();
    } else
    {

      const delaySeconds = Math.min(QUEUE_FIRST_DELAY_S * 2 ** Math.max(0, message.attempts), QUEUE_MAX_DELAY_S);
      message.retry({ delaySeconds });
    }
  }
}
