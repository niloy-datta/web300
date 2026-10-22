import { NextResponse } from "next/server";
import { nullBody } from "@/lib/relay";
import { sameOrigin, sessionAuthorization } from "@/lib/session";

type Context =
{ params: Promise<
{ path: string[] }> };
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * SENTINEL relay. Only these method + path shapes reach the API; the API enforces the security.*
 * permission on each one, so this list narrows the surface and never grants anything.
 */
const ROUTES: ReadonlyArray<[string, RegExp]> = [
  ["GET", /^devices$/],
  ["GET", new RegExp(`^devices/${UUID}/history$`)],
  ["POST", new RegExp(`^devices/${UUID}/(approve|reject|suspend|resume|revoke|compromised)$`)],
  ["GET", /^device-policy$/],
  ["PUT", /^device-policy$/],
  ["PUT", new RegExp(`^staff/${UUID}/device-limit$`)],
  ["GET", new RegExp(`^staff/${UUID}/sessions$`)],
  ["POST", new RegExp(`^staff/${UUID}/sessions/revoke-all$`)],
  ["POST", new RegExp(`^staff/${UUID}/device-setup-code$`)],
  ["POST", new RegExp(`^sessions/${UUID}/revoke$`)]
];

async function relay(request: Request, context: Context)
{
  const { path } = await context.params;
  const resource = path.join("/");
  if (!ROUTES.some(([method, pattern]) => method === request.method && pattern.test(resource)))
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (request.method !== "GET" && !sameOrigin(request))
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  const authorization = await sessionAuthorization();
  if (!authorization)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try
  {
    const body = request.method === "GET" ? undefined : await request.text();
    if (body && body.length > 2048)
      return NextResponse.json({ error: "Request too large" }, { status: 413 });
    const query = new URL(request.url).searchParams.get("status");
    const suffix = request.method === "GET" && resource === "devices" && query && /^[A-Z_]{4,20}$/.test(query)
      ? `?status=${query}` : "";
    const upstream = await fetch(`${process.env.API_INTERNAL_URL}/api/security/${resource}${suffix}`, {
      method: request.method,
      headers: { authorization, "content-type": "application/json" },
      body, cache: "no-store", signal: AbortSignal.timeout(10_000)
    });
    return nullBody(upstream) ?? new NextResponse(await upstream.text(), {
      status: upstream.status, headers: { "content-type": "application/json", "cache-control": "no-store" }
    });
  } catch
  {
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  }
}
export const GET = relay;
export const POST = relay;
export const PUT = relay;
