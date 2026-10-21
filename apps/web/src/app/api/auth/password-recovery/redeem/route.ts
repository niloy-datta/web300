import { NextResponse } from "next/server";
import { sameOrigin } from "@/lib/session";

/** Consumes a one-time recovery link; the API returns a newly generated password to show once. */
export async function POST(request: Request)
{
  if (!sameOrigin(request))
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  let token = "";
  try
  {
    const body = await request.json() as
    { token?: unknown };
    token = typeof body.token === "string" ? body.token : "";
  } catch
  {                        }
  if (!/^[A-Za-z0-9_-]{43}$/.test(token))
    return NextResponse.json({ error: "This reset link is invalid, expired or already used." }, { status: 410 });
  try
  {
    const upstream = await fetch(`${process.env.API_INTERNAL_URL}/api/auth/password-recovery/redeem`, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(15_000),
      headers: { "content-type": "application/json" }, body: JSON.stringify({ token })
    });
    if (upstream.status === 410 || upstream.status === 400)
      return NextResponse.json({ error: "This reset link is invalid, expired or already used." }, { status: 410 });
    if (!upstream.ok) throw new Error("Redeem failed");
    const data = await upstream.json() as Record<string, unknown>;
    if (typeof data.username !== "string" || typeof data.password !== "string") throw new Error("Invalid response");
    return NextResponse.json({ username: data.username, password: data.password },
      { headers: { "cache-control": "no-store" } });
  } catch
  {
    return NextResponse.json({ error: "Unable to reach the service." }, { status: 503 });
  }
}
