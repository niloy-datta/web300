import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);

function secureFor(env)
{
  const source = readFileSync(new URL("../src/lib/session.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const loaded = { exports: {} };
  vm.runInNewContext(compiled, {
    module: loaded, exports: loaded.exports, URL, process: { env },
    require(name)
    { return name === "next/headers" ? { cookies: async () => ({ get: () => undefined }) } : require(name); },
  }, { filename: "session.ts" });
  return loaded.exports.sessionCookieSecure();
}

test("session cookie is Secure for HTTPS public origins", () =>
{
  assert.equal(secureFor({ SHL_PUBLIC_ORIGIN: "https://ops.example.test" }), true);
});

test("session cookie stays Secure on loopback HTTP, which browsers treat as a secure context", () =>
{
  for (const origin of ["http://127.0.0.1:3107", "http://localhost:3000", "http://[::1]:3000"])
    assert.equal(secureFor({ SHL_PUBLIC_ORIGIN: origin }), true, origin);
});

test("an explicit plain-HTTP LAN origin drops Secure so development sign-in still works", () =>
{
  assert.equal(secureFor({ SHL_PUBLIC_ORIGIN: "http://192.168.1.20:3000" }), false);
});

test("without a configured origin, production stays Secure (never inferred from an internal request URL)", () =>
{
  assert.equal(secureFor({ NODE_ENV: "production" }), true);
  assert.equal(secureFor({ NODE_ENV: "development" }), false);
});

test("a malformed configured origin fails safe to Secure", () =>
{
  assert.equal(secureFor({ SHL_PUBLIC_ORIGIN: "not a url" }), true);
});
