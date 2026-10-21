import { NextResponse } from "next/server";
import { sameOrigin } from "@/lib/session";

/** Relays the anonymous, single-use SENTINEL device challenge. It reveals nothing about any account. */
export async function POST(request: Request)
{
  if (!sameOrigin(request))
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  try
  {
    const upstream = await fetch(`${process.env.API_INTERNAL_URL}/api/auth/device-challenge`, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(5_000)
    });
    if (!upstream.ok)
      return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
    const data = await upstream.json() as Record<string, unknown>;
    if (typeof data.id !== "string" || typeof data.nonce !== "string" || typeof data.mode !== "string")
      throw new Error("Invalid challenge");
    return NextResponse.json({ id: data.id, nonce: data.nonce, mode: data.mode },
      { headers: { "cache-control": "no-store" } });
  } catch
  {
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  }
}
