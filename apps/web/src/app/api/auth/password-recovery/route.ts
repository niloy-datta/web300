import { NextResponse } from "next/server";
import { sameOrigin } from "@/lib/session";

/** Asks the API to email a recovery link. Always answers the same way, whether or not the account exists. */
export async function POST(request: Request)
{
  if (!sameOrigin(request))
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  let username = "";
  try
  {
    const body = await request.json() as
    { username?: unknown };
    username = typeof body.username === "string" ? body.username.trim().slice(0, 254) : "";
  } catch
  {                        }
  if (!username) return NextResponse.json({ error: "Enter your username" }, { status: 400 });
  try
  {
    const upstream = await fetch(`${process.env.API_INTERNAL_URL}/api/auth/password-recovery`, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(15_000),
      headers: { "content-type": "application/json" }, body: JSON.stringify({ username })
    });
    if (upstream.status === 503)
      return NextResponse.json({ error: "Password recovery is unavailable right now. Contact the IT team." }, { status: 503 });
    if (!upstream.ok) throw new Error("Recovery request failed");
    return NextResponse.json({ accepted: true }, { status: 202, headers: { "cache-control": "no-store" } });
  } catch
  {
    return NextResponse.json({ error: "Unable to reach the service." }, { status: 503 });
  }
}
