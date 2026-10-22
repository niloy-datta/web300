import { NextResponse } from "next/server";
import { nullBody } from "@/lib/relay";
import { sessionAuthorization } from "@/lib/session";

export async function GET()
{
  const authorization = await sessionAuthorization();
  if (!authorization) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try
  {
    const upstream = await fetch(`${process.env.API_INTERNAL_URL}/api/auth/sessions`, {
      headers: { authorization }, cache: "no-store", signal: AbortSignal.timeout(10_000)
    });
    return nullBody(upstream) ?? new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    });
  } catch
  {
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  }
}
