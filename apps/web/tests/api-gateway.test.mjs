import { test } from "node:test";
import assert from "node:assert/strict";

test("the gateway key goes only to API_INTERNAL_URL requests", async () =>
{
  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) =>
  { seen.push([String(input), new Headers(init?.headers).get("x-shl-gateway-key")]); return new Response("{}"); };
  process.env.SHL_API_GATEWAY_KEY = "k-123";
  process.env.API_INTERNAL_URL = "https://ops.example.com/__api";
  try
  {
    const { installApiGatewayKey } = await import("../src/lib/api-gateway.ts");
    installApiGatewayKey();
    await fetch("https://ops.example.com/__api/api/me", { headers: { authorization: "Bearer t" } });
    await fetch("https://elsewhere.example.com/x");
    await fetch("https://ops.example.com/__apix/y");
    assert.deepEqual(seen, [["https://ops.example.com/__api/api/me", "k-123"], ["https://elsewhere.example.com/x", null], ["https://ops.example.com/__apix/y", null]]);
  } finally
  { globalThis.fetch = original; }
});
