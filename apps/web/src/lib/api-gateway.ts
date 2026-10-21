/**
 * When the web runs away from the API's private network (for example on Vercel), the API is
 * reached through a public gateway that admits only requests carrying SHL_API_GATEWAY_KEY.
 * This adds that key to every server-side fetch aimed at API_INTERNAL_URL, and to nothing else.
 */
export const GATEWAY_HEADER = "x-shl-gateway-key";

export function installApiGatewayKey()
{
  const key = process.env.SHL_API_GATEWAY_KEY;
  const base = (process.env.API_INTERNAL_URL ?? "").replace(/\/+$/, "");
  if (!key || !base) return;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) =>
  {
    const target = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!target.startsWith(base + "/")) return realFetch(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set(GATEWAY_HEADER, key);
    return realFetch(input, { ...init, headers });
  };
}
