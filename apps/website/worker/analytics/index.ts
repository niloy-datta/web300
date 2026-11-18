



import { allowedOrigin, corsHeaders, parseRange, RateLimiter, sha256Hex } from './http.ts';
import { buildQueries, shapeResult } from './queries.ts';

export interface Env
{
  POSTHOG_PROJECT_ID: string;
  POSTHOG_PERSONAL_API_KEY: string;
  /** Query host, e.g. https://eu.posthog.com (not the ingestion host). */
  POSTHOG_HOST?: string;
  /** owner/name of the repository whose write access unlocks analytics. */
  GITHUB_REPO: string;
  /** Comma separated list of website origins allowed to call this Worker. */
  ALLOWED_ORIGINS: string;
}

const AUTH_TTL_MS = 5 * 60 * 1000;
const authCache = new Map<string, number>();
const requestLimiter = new RateLimiter(120, 60_000);
const failureLimiter = new RateLimiter(15, 60_000);

async function hasWriteAccess(token: string, repo: string): Promise<boolean>
{
  const key = await sha256Hex(`${repo}:${token}`);
  const cached = authCache.get(key);
  if (cached && cached > Date.now()) return true;
  const response = await fetch(`https://api.github.com/repos/${repo}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'shl-analytics-worker' },
  });
  if (!response.ok) return false;
  const body = (await response.json()) as
  { permissions?:
  { push?: boolean } };
  if (body.permissions?.push !== true) return false;
  authCache.set(key, Date.now() + AUTH_TTL_MS);
  return true;
}

async function runQuery(env: Env, query: string): Promise<unknown[][]>
{
  const host = (env.POSTHOG_HOST ?? 'https://eu.posthog.com').replace(/\/$/, '');
  const response = await fetch(`${host}/api/projects/${encodeURIComponent(env.POSTHOG_PROJECT_ID)}/query/`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.POSTHOG_PERSONAL_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query } }),
  });
  if (!response.ok) throw new Error(`PostHog ${response.status}`);
  const body = (await response.json()) as
  { results?: unknown[][] };
  return body.results ?? [];
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response>
  {
    const origin = allowedOrigin(request.headers.get('origin'), env.ALLOWED_ORIGINS ?? '');
    const cors = corsHeaders(origin);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' });
    if (!origin) return json(403, { error: 'This website is not allowed to request analytics.' });
    if (!env.POSTHOG_PROJECT_ID || !env.POSTHOG_PERSONAL_API_KEY || !env.GITHUB_REPO) return json(503, { error: 'Analytics is not fully configured yet.' });

    const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
    const client = request.headers.get('cf-connecting-ip') ?? 'unknown';
    if (!token) return json(401, { error: 'Sign in to view analytics.' });
    if (!(await hasWriteAccess(token, env.GITHUB_REPO)))
    {
      if (!failureLimiter.allow(client)) return json(429, { error: 'Too many attempts. Try again in a minute.' });
      return json(403, { error: 'This access key is not allowed to view analytics.' });
    }
    if (!requestLimiter.allow(await sha256Hex(token))) return json(429, { error: 'Too many requests. Try again in a minute.' });

    let input: Record<string, unknown>;
    try
    { input = (await request.json()) as Record<string, unknown>; } catch
    { return json(400, { error: 'Invalid request.' }); }

    const range = parseRange(input.from, input.to);
    if (!range) return json(400, { error: 'Choose a valid date range of up to 400 days.' });
    const report = typeof input.report === 'string' ? input.report : '';

    let queries: Record<string, string>;
    try
    { queries = buildQueries({ report, range, bucket: input.bucket, dimension: input.dimension, limit: input.limit, offset: input.offset, type: input.type, session: input.session }); }
    catch
    { return json(400, { error: 'Unknown report.' }); }

    try
    {
      const entries = await Promise.all(Object.entries(queries).map(async ([name, query]) => [name, await runQuery(env, query)] as const));
      return json(200, shapeResult(report, Object.fromEntries(entries)));
    } catch
    {
      return json(502, { error: 'The analytics service did not respond. Try again shortly.' });
    }
  },
};

export default worker;
