import { NextResponse } from "next/server";
import { cookieName, sameOrigin, sessionDuration, sessionCookieSecure } from "@/lib/session";

export async function POST(request: Request)
{
  if (!sameOrigin(request))
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  let username: string, password: string, code: string | undefined, emailCode: string | undefined;
  let passkeyId: string | undefined, passkeyResponse: string | undefined;
  let device: Record<string, unknown> | undefined;
  try
  {
    const input = await request.json();
    username = input.username;
    password = input.password;
    code = typeof input.code === "string" ? input.code : undefined;
    emailCode = typeof input.emailCode === "string" ? input.emailCode : undefined;
    passkeyId = typeof input.passkeyId === "string" ? input.passkeyId : undefined;
    passkeyResponse = typeof input.passkeyResponse === "string" ? input.passkeyResponse : undefined;
    if (passkeyResponse && passkeyResponse.length > 24000) throw new Error("Response too large");
    device = readDevice(input.device);
    if (typeof username !== "string" || typeof password !== "string"
      || !username.trim() || username.length > 254 || !password || password.length > 256)
      throw new Error("Invalid input");
  } catch
  {
    return NextResponse.json({ error: "Username and password required" }, { status: 400 });
  }
  try
  {
    const upstream = await fetch(`${process.env.API_INTERNAL_URL}/api/auth/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password, code, emailCode, passkeyId, passkeyResponse, device }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000)
    });
    if (upstream.status === 428)
    {
      const header = upstream.headers.get("X-SHL-Login-Challenge");
      if (header === "passkey")
      {
        const { id, optionsJson } = await upstream.json();
        return NextResponse.json({ challenge: "passkey", id, optionsJson },
          { status: 428, headers: { "cache-control": "no-store" } });
      }
      const challenge = header === "email" || header === "email-and-authenticator" || header === "setup-code"
        ? header : "authenticator";
      return NextResponse.json({ challenge, mfaRequired: true },
        { status: 428, headers: { "cache-control": "no-store" } });
    }
    const deviceState = upstream.headers.get("X-SHL-Device-State");
    if (upstream.status === 403 && deviceState && DEVICE_STATES.has(deviceState))
      return NextResponse.json({ deviceState },
        { status: 403, headers: { "cache-control": "no-store" } });
    if (upstream.status === 429)
      return NextResponse.json({ error: "Too many attempts. Try again in 15 minutes." },
        { status: 429, headers: { "cache-control": "no-store" } });
    if (upstream.status === 401)
      return NextResponse.json({ error: "Invalid credentials" },
        { status: 401, headers: { "cache-control": "no-store" } });
    if (!upstream.ok)
      return NextResponse.json({ error: "Service unavailable" },
        { status: 503, headers: { "cache-control": "no-store" } });
    const data: unknown = await upstream.json();
    if (!data || typeof data !== "object") throw new Error("Invalid authentication response");
    const auth = data as Record<string, unknown>;
    if (typeof auth.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(auth.token)
        || typeof auth.username !== "string" || typeof auth.role !== "string")
      throw new Error("Invalid authentication payload");

    // The opaque token is never returned to browser JavaScript.
    const response = NextResponse.json({ username: auth.username, role: auth.role,
      enrollmentRequired: auth.enrollmentRequired === true },
      { headers: { "cache-control": "no-store" } });
    response.cookies.set(cookieName, auth.token, {
      httpOnly: true, secure: sessionCookieSecure(),
      sameSite: "strict", path: "/", maxAge: sessionDuration
    });
    return response;
  } catch
  {
    return NextResponse.json({ error: "Service unavailable" },
      { status: 503, headers: { "cache-control": "no-store" } });
  }
}

const DEVICE_STATES = new Set(["PENDING_APPROVAL", "REJECTED", "SUSPENDED", "REVOKED", "EXPIRED",
  "COMPROMISED", "LIMIT_REACHED", "MOBILE_BLOCKED", "PROOF_REQUIRED"]);

/** Accepts only the expected SENTINEL proof shape; anything else is dropped, never forwarded raw. */
function readDevice(value: unknown): Record<string, unknown> | undefined
{
  if (!value || typeof value !== "object") return undefined;
  const d = value as Record<string, unknown>;
  const text = (v: unknown, max: number) => typeof v === "string" && v.length <= max ? v : undefined;
  const publicKey = text(d.publicKey, 400), signature = text(d.signature, 100), challengeId = text(d.challengeId, 36);
  if (!publicKey || !signature || !challengeId) return undefined;
  return { publicKey, signature, challengeId, name: text(d.name, 80), browser: text(d.browser, 40),
    os: text(d.os, 40), mobile: d.mobile === true };
}
