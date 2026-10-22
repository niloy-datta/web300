import { NextResponse } from "next/server";
import { nullBody } from "@/lib/relay";



// signature headers, and nothing else (no cookies, no staff session, no other paths).

const MAX_BYTES = 8192;
const TIMESTAMP = /^[0-9]{10,12}$/;
const SIGNATURE = /^sha256=[0-9a-fA-F]{64}$/;
const WINDOW_MS = 60_000;
const PER_CLIENT = 20;
const GLOBAL = 120;

type Bucket =
{ count: number; reset: number };
const buckets = new Map<string, Bucket>();

function allow(key: string, limit: number, now: number)
{
  if (buckets.size > 5000) for (const [k, v] of buckets) if (v.reset <= now) buckets.delete(k);
  const entry = buckets.get(key);
  if (!entry || entry.reset <= now)
  { buckets.set(key, { count: 1, reset: now + WINDOW_MS }); return true; }
  entry.count += 1;
  return entry.count <= limit;
}

const reply = (status: number, error: string) =>
  NextResponse.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function POST(request: Request)
{
  const now = Date.now();
  const client = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (!allow("*", GLOBAL, now) || !allow("ip:" + client, PER_CLIENT, now))
    return reply(429, "Too many requests");

  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json"))
    return reply(415, "Unsupported media type");
  const timestamp = request.headers.get("x-shl-timestamp") ?? "";
  const signature = request.headers.get("x-shl-signature") ?? "";
  if (!TIMESTAMP.test(timestamp) || !SIGNATURE.test(signature))
    return reply(401, "Invalid signed request");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES)
    return reply(413, "Invalid payload size");

  const body = new Uint8Array(await request.arrayBuffer());
  if (body.byteLength === 0 || body.byteLength > MAX_BYTES)
    return reply(413, "Invalid payload size");

  try
  {
    const upstream = await fetch(process.env.API_INTERNAL_URL + "/api/integrations/website/leads", {
      method: "POST",
      headers: { "content-type": "application/json", "x-shl-timestamp": timestamp, "x-shl-signature": signature },
      body,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
    return nullBody(upstream) ?? new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  } catch
  {
    return reply(503, "Service unavailable");
  }
}
