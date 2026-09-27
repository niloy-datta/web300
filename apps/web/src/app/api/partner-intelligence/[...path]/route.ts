import { NextResponse } from "next/server";
import { sameOrigin, sessionAuthorization } from "@/lib/session";

type Context = { params: Promise<{ path: string[] }> };
const uuid = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

const routes = {
  GET: [
    /^overview$/,
    /^partners$/,
    new RegExp("^partners/" + uuid + "$"),
    /^reviews$/,
    /^import\/batches$/,
    new RegExp("^import\/batches\/" + uuid + "$")
  ],
  POST: [
    /^import\/preview$/,
    /^import\/upload$/,
    new RegExp("^reviews\/" + uuid + "\/decide$"),
    new RegExp("^partners\/" + uuid + "\/verify$"),
    new RegExp("^partners\/" + uuid + "\/link-entity$")
  ]
} as const;

async function relay(request: Request, context: Context)
{
  const path = (await context.params).path;
  const target = path.join("/");
  const method = request.method as keyof typeof routes;

  if (!(method in routes) || !routes[method].some(pattern => pattern.test(target)))
  {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (method !== "GET" && !sameOrigin(request))
  {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }

  const authorization = await sessionAuthorization();
  if (!authorization)
  {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const input = new URL(request.url);
  const query = new URLSearchParams();
  for (const key of ["q", "country", "region", "status", "page", "size"])
  {
    const value = input.searchParams.get(key);
    if (value !== null) query.set(key, value.slice(0, 500));
  }

  try
  {
    const contentType = request.headers.get("content-type") || "application/json";
    const isMultipart = contentType.includes("multipart/form-data");
    const body = method === "GET"
      ? undefined
      : isMultipart
      ? await request.arrayBuffer()
      : await request.text();

    const upstreamUrl = `${process.env.API_INTERNAL_URL}/api/partner-intelligence/${target}${query.size ? "?" + query : ""}`;
    const headers: Record<string, string> = {
      authorization,
      ...(isMultipart ? { "content-type": contentType } : { "content-type": "application/json" })
    };

    const upstream = await fetch(upstreamUrl, {
      method,
      headers,
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000)
    });

    if (upstream.status === 204)
    {
      return new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } });
    }

    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    });
  } catch
  {
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  }
}

export const GET = relay;
export const POST = relay;

