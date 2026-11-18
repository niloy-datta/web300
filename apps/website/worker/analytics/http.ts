

/** Returns the request origin when it is on the allow-list, otherwise null. */
export function allowedOrigin(origin: string | null, allowList: string): string | null
{
  if (!origin) return null;
  const allowed = allowList.split(',').map((item) => item.trim().replace(/\/$/, '')).filter(Boolean);
  return allowed.includes(origin.replace(/\/$/, '')) ? origin : null;
}

export function corsHeaders(origin: string | null): Record<string, string>
{
  return {
    'access-control-allow-origin': origin ?? 'null',
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

/** Fixed-window limiter held in memory per Worker instance. */
export class RateLimiter
{
  private hits = new Map<string,
  { count: number; reset: number }>();
  private limit: number;
  private windowMs: number;

  constructor(limit: number, windowMs: number)
  {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  allow(key: string, cost = 1, now = Date.now()): boolean
  {
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (v.reset <= now) this.hits.delete(k);
    const entry = this.hits.get(key);
    if (!entry || entry.reset <= now)
    {
      this.hits.set(key, { count: cost, reset: now + this.windowMs });
      return cost <= this.limit;
    }
    entry.count += cost;
    return entry.count <= this.limit;
  }
}

/** Parses an ISO date range, capped so a single report stays cheap. */
export function parseRange(from: unknown, to: unknown, maxDays = 400):
{ from: string; to: string } | null
{
  if (typeof from !== 'string' || typeof to !== 'string') return null;
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  if ((end - start) / 86_400_000 > maxDays) return null;
  return { from: new Date(start).toISOString(), to: new Date(end).toISOString() };
}

export async function sha256Hex(text: string): Promise<string>
{
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
