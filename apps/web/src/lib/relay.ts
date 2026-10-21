import { NextResponse } from "next/server";

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

/**
 * Relays an upstream null-body status (204, 205, 304) without a body. The Fetch Response
 * constructor throws for these statuses when given any body, including "", which the BFF's
 * catch blocks then reported to the browser as 503. Returns null for every other status so the
 * caller keeps its own per-route relay and headers.
 */
export function nullBody(upstream: Response): NextResponse | null
{
  if (!NULL_BODY_STATUSES.has(upstream.status)) return null;
  return new NextResponse(null, { status: upstream.status, headers: { "cache-control": "no-store" } });
}
