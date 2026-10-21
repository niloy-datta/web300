import { cookies } from "next/headers";

export const cookieName = "shl_session";
export const sessionDuration = 8 * 60 * 60;

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export async function sessionToken(): Promise<string | null>
{
  const token = (await cookies()).get(cookieName)?.value ?? "";
  return tokenPattern.test(token) ? token : null;
}

export async function sessionAuthorization(): Promise<string | null>
{
  const token = await sessionToken();
  return token ? `Bearer ${token}` : null;
}

export function sameOrigin(request: Request): boolean
{
  try
  {
    const header = request.headers.get("origin");
    if (!header) return false;


    // spoofed Host or X-Forwarded-Host header as a CSRF authority.
    const expected = new URL(process.env.SHL_PUBLIC_ORIGIN || request.url);
    if (expected.protocol !== "https:" &&
        !(expected.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(expected.hostname))) return false;
    return new URL(header).origin === expected.origin;
  } catch
  {
    return false;
  }
}

/**
 * Whether the session cookie must carry the Secure attribute.
 * - HTTPS public origin: always.
 * - Loopback HTTP (localhost/127.0.0.1/[::1]): yes; browsers treat loopback as a secure context.
 * - Explicit plain-HTTP non-loopback origin (e.g. LAN development): no, or login would silently fail.
 * - No configured origin: Secure in production. Never infer from request.url, which is plain HTTP
 *   behind a TLS-terminating proxy and would drop the attribute in exactly the deployment that needs it.
 */
export function sessionCookieSecure(): boolean
{
  const configured = process.env.SHL_PUBLIC_ORIGIN;
  if (!configured) return process.env.NODE_ENV === "production";
  try
  {
    const origin = new URL(configured);
    return origin.protocol === "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  } catch
  {
    return true;
  }
}
