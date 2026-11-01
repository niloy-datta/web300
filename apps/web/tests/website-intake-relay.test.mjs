import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const FILE = "app/api/integrations/website/leads/route.ts";


function load(fetch = () =>
{ throw new Error("Unexpected upstream request"); })
{
  const source = readFileSync(new URL("../src/" + FILE, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const loaded = { exports: {} };
  vm.runInNewContext(compiled, {
    module: loaded, exports: loaded.exports, AbortSignal, Uint8Array, fetch,
    process: { env: { API_INTERNAL_URL: "http://backend.test" } },
    require: name => name === "@/lib/relay" ? compileLib("lib/relay.ts") : require(name),
  }, { filename: FILE });
  return loaded.exports;
}

function compileLib(relative)
{
  const source = readFileSync(new URL("../src/" + relative, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const loaded = { exports: {} };
  vm.runInNewContext(compiled, { module: loaded, exports: loaded.exports, require }, { filename: relative });
  return loaded.exports;
}

const body = JSON.stringify({ source: "contact", externalSubmissionId: "web_synthetic_0001" });
const signed = (extra = {}, payload = body) => new Request("https://app.example.test/api/integrations/website/leads", {
  method: "POST",
  headers: {
    "content-type": "application/json", "x-shl-timestamp": "1700000000", "x-shl-signature": "sha256=" + "a".repeat(64),
    cookie: "shl_session=" + "s".repeat(43), authorization: "Bearer staff-token", "x-forwarded-for": "203.0.113.9", ...extra,
  },
  body: payload,
});

test("relays exact bytes and signature headers only, never cookies or staff credentials", async () =>
{
  let seen;
  const relay = load(async (url, init) =>
  { seen = { url, init }; return new Response('{"leadId":"x","duplicate":false}', { status: 201 }); });
  const response = await relay.POST(signed());
  assert.equal(response.status, 201);
  assert.equal(seen.url, "http://backend.test/api/integrations/website/leads");
  assert.equal(new TextDecoder().decode(seen.init.body), body);
  assert.deepEqual(Object.keys(seen.init.headers).sort(), ["content-type", "x-shl-signature", "x-shl-timestamp"]);
  assert.equal(seen.init.redirect, "manual");
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("preserves upstream rejection statuses (bad signature, duplicate, conflict, disabled)", async () =>
{
  for (const status of [200, 401, 409, 503])
  {
    const relay = load(async () => new Response('{"error":"x"}', { status }));
    assert.equal((await relay.POST(signed())).status, status);
  }
});

test("rejects unsigned, malformed and oversized requests before reaching the API", async () =>
{
  const relay = load();
  assert.equal((await relay.POST(signed({ "x-shl-signature": "" }))).status, 401);
  assert.equal((await relay.POST(signed({ "x-shl-timestamp": "yesterday" }))).status, 401);
  assert.equal((await relay.POST(signed({ "x-shl-signature": "sha1=abc" }))).status, 401);
  assert.equal((await relay.POST(signed({ "content-type": "text/plain" }))).status, 415);
  assert.equal((await relay.POST(signed({}, "x".repeat(8193)))).status, 413);
});

test("rate limits a single client", async () =>
{
  const relay = load(async () => new Response("{}", { status: 201 }));
  const statuses = [];
  for (let i = 0; i < 22; i++) statuses.push((await relay.POST(signed())).status);
  assert.equal(statuses.filter(s => s === 201).length, 20);
  assert.equal(statuses.at(-1), 429);
});

test("upstream outage becomes 503 so the Worker retries", async () =>
{
  const relay = load(async () =>
  { throw new TypeError("connect ECONNREFUSED"); });
  assert.equal((await relay.POST(signed())).status, 503);
});
