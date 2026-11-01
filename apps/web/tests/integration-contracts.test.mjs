import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const token = "a".repeat(43);
const uuid = "00000000-0000-4000-8000-000000000001";



function load(relative, { cookie, fetch = () =>
{ throw new Error("Unexpected upstream request"); } } = {})
{
  const source = readFileSync(new URL("../src/" + relative, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  const loadedModule = { exports: {} };
  const context = {
    module: loadedModule, exports: loadedModule.exports, URL, URLSearchParams, AbortSignal, fetch,
    process: { env: { API_INTERNAL_URL: "http://backend.test", SHL_PUBLIC_ORIGIN: "http://localhost:3000" } },
    require(name)
    {
      if (name === "next/headers") return { cookies: async () => ({ get: () => ({ value: cookie }) }) };
      if (name === "@/lib/session") return load("lib/session.ts", { cookie, fetch });
      if (name === "@/lib/relay") return load("lib/relay.ts", { cookie, fetch });
      return require(name);
    },
  };
  vm.runInNewContext(compiled, context, { filename: relative });
  return loadedModule.exports;
}

const routes = [
  ["enterprise", "logistics/line-shipments/eligible-purchase-orders", "GET"],
  ["growth", `leads/${uuid}/consents`, "POST"],
  ["growth", `leads/${uuid}/conversion`, "POST"],
  ["enterprise", `logistics/line-shipments/${uuid}/exceptions`, "POST"],
  ["enterprise", `commerce/line-orders/purchase-orders/${uuid}/reconciliation`, "GET"],
  ["enterprise", `commerce/line-orders/purchase-orders/${uuid}/production`, "GET"],
  ["supplier-compliance", `suppliers/${uuid}/evidence`, "POST"],
  ["trading", `rfqs/${uuid}/landed-cost`, "POST"],
  ["enterprise", `commerce/line-quotes/${uuid}/documents/quotation.pdf`, "GET"],
  ["enterprise", `commerce/line-quotes/${uuid}/documents/preview.pdf`, "GET"],
  ["enterprise", "access-control/permissions", "GET"],
  ["enterprise", "access-control/users", "GET"],
  ["enterprise", `access-control/users/${uuid}/overrides`, "POST"],
  ["enterprise", "access-control/audit", "GET"],
  ["enterprise", "documents/folders", "GET"],
  ["enterprise", "documents", "GET"],
  ["enterprise", "documents/metrics", "GET"],
  ["enterprise", `documents/${uuid}/versions`, "GET"],
  ["enterprise", "documents/upload", "POST"],
  ["enterprise", `documents/${uuid}/token`, "POST"],
  ["enterprise", `documents/${uuid}/restore`, "POST"],
  ["enterprise", `documents/${uuid}`, "DELETE"],
  ["enterprise", `documents/${uuid}/permanent`, "DELETE"],
];

for (const [area, path, method] of routes)
{
  test(`${area}/${path}: authentication, origin and upstream status are preserved`, async () =>
  {
    const file = `app/api/${area}/[...path]/route.ts`;
    const context = { params: Promise.resolve({ path: path.split("/") }) };
    const request = origin => new Request(`http://localhost:3000/api/${area}/${path}?q=needle`, {
      method, headers: { origin, "content-type": "application/json" },
      ...(method === "GET" ? {} : { body: JSON.stringify({ evidence: "synthetic test reference" }) }),
    });
    const anonymous = await load(file)[method](request("http://localhost:3000"), context);
    assert.equal(anonymous.status, 401);
    if (method !== "GET")
    {
      const rejected = await load(file, { cookie: token })[method](request("https://cross-origin.invalid"), context);
      assert.equal(rejected.status, 403);
    }
    let calls = 0;
    const handler = load(file, { cookie: token, fetch: async (url, options) =>
    {
      calls++;
      assert.ok(String(url).startsWith("http://backend.test/api/"));
      assert.ok(String(url).includes(path));
      assert.equal(options.headers.authorization, "Bearer " + token);
      assert.equal(options.method, method);
      assert.equal(options.cache, "no-store");
      return new Response(JSON.stringify({ error: "Role denied" }), { status: 403 });
    } });
    const response = await handler[method](request("http://localhost:3000"), context);
    assert.equal(calls, 1);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { error: "Role denied" });
  });
}

test("document vault no-content responses (delete, purge, share) are relayed as 204, not 503", async () =>
{
  const file = "app/api/enterprise/[...path]/route.ts";
  for (const [path, method] of [[`documents/${uuid}`, "DELETE"], [`documents/${uuid}/permanent`, "DELETE"],
    [`documents/${uuid}/share`, "POST"], [`documents/${uuid}/shares/${uuid}`, "DELETE"]])
    {
    const handler = load(file, { cookie: token, fetch: async () => new Response(null, { status: 204 }) });
    const response = await handler[method](new Request(`http://localhost:3000/api/enterprise/${path}`, {
      method, headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      ...(method === "POST" ? { body: "{}" } : {}),
    }), { params: Promise.resolve({ path: path.split("/") }) });
    assert.equal(response.status, 204, `${method} ${path}`);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(await response.text(), "");
  }
});

test("every proxied route relays null-body, client-error, server-error and outage responses faithfully", async () =>
{
  const request = (area, path, method) => new Request(`http://localhost:3000/api/${area}/${path}`, {
    method, headers: { origin: "http://localhost:3000", "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: "{}" }),
  });
  for (const [area, path, method] of routes)
  {
    const file = `app/api/${area}/[...path]/route.ts`;
    const context = { params: Promise.resolve({ path: path.split("/") }) };
    const label = `${method} ${area}/${path}`;
    for (const status of [204, 205])
    {
      const response = await load(file, { cookie: token, fetch: async () => new Response(null, { status }) })[method](
        request(area, path, method), context);
      assert.equal(response.status, status, `${label}: ${status} must not become 503`);
      assert.equal(await response.text(), "");
    }
    for (const status of [400, 401, 403, 404, 409, 410, 413, 429, 500, 502, 504])
    {
      const response = await load(file, { cookie: token, fetch: async () =>
        new Response(JSON.stringify({ error: "upstream " + status }), { status, headers: { "content-type": "application/json" } }),
      })[method](request(area, path, method), context);
      assert.equal(response.status, status, `${label}: upstream ${status}`);
      assert.equal(response.headers.get("cache-control"), "no-store");
    }
    const outage = await load(file, { cookie: token, fetch: async () =>
    { throw new TypeError("fetch failed"); } })[method](
      request(area, path, method), context);
    assert.equal(outage.status, 503, `${label}: unreachable upstream`);
  }
});

test("single-resource BFF routes relay 204 without a body instead of 503", async () =>
{
  const empty = async () => new Response(null, { status: 204 });
  const plain = [["app/api/alerts/route.ts", () => undefined], ["app/api/command-center/route.ts", () => undefined],
    ["app/api/workspace-overview/route.ts", () => new Request("http://localhost:3000/api/workspace-overview")],
    ["app/api/products/route.ts", () => new Request("http://localhost:3000/api/products")]];
  for (const [file, request] of plain)
  {
    const response = await load(file, { cookie: token, fetch: empty }).GET(request());
    assert.equal(response.status, 204, file);
  }
});

test("session tokens and CSRF authority reject malformed values and forged hosts", async () =>
{
  for (const cookie of [undefined, "", "Basic abc", "a".repeat(42), token + "!", "../secret"])
  {
    assert.equal(await load("lib/session.ts", { cookie }).sessionAuthorization(), null);
  }
  const session = load("lib/session.ts", { cookie: token });
  assert.equal(await session.sessionAuthorization(), "Bearer " + token);
  assert.equal(session.sameOrigin(new Request("http://internal:3000", {
    headers: { origin: "http://localhost:3000" },
  })), true);
  assert.equal(session.sameOrigin(new Request("http://internal:3000", {
    headers: { origin: "https://attacker.test", host: "attacker.test", "x-forwarded-host": "attacker.test" },
  })), false);
});

test("login distinguishes unavailable service from rejected credentials and keeps tokens HTTP-only", async () =>
{
  const request = () => new Request("http://localhost:3000/api/auth/login", {
    method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" },
    body: JSON.stringify({ username: "synthetic_admin", password: "synthetic-test-password" }),
  });
  for (const [status, expected] of [[401, 401], [428, 428], [429, 429], [500, 503], [503, 503]])
  {
    const response = await load("app/api/auth/login/route.ts", { fetch: async () =>
      new Response("{}", { status }),
    }).POST(request());
    assert.equal(response.status, expected);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("set-cookie"), null);
  }
  const response = await load("app/api/auth/login/route.ts", { fetch: async () =>
    Response.json({ token, username: "synthetic_admin", role: "ADMIN" }),
  }).POST(request());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).token, undefined);
  assert.match(response.headers.get("set-cookie"), /HttpOnly/);
  assert.match(response.headers.get("set-cookie"), /SameSite=strict/i);
});

test("login forwards only a well-formed device proof and relays known device states without a session", async () =>
{
  let forwarded;
  const proof = { publicKey: "A".repeat(120), challengeId: "0b4f7a52-7a3e-4f43-9b7e-2f6a3c1d9e10",
    signature: "B".repeat(86), name: "Windows · Chrome", browser: "Chrome", os: "Windows", mobile: false,
    injected: "dropped" };
  const request = (device) => new Request("http://localhost:3000/api/auth/login", {
    method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" },
    body: JSON.stringify({ username: "synthetic_admin", password: "synthetic-test-password", device }),
  });
  const pending = await load("app/api/auth/login/route.ts", { fetch: async (_url, init) =>
  {
    forwarded = JSON.parse(init.body);
    return new Response(JSON.stringify({ deviceState: "PENDING_APPROVAL" }),
      { status: 403, headers: { "X-SHL-Device-State": "PENDING_APPROVAL" } });
  } }).POST(request(proof));
  assert.equal(pending.status, 403);
  assert.deepEqual(await pending.json(), { deviceState: "PENDING_APPROVAL" });
  assert.equal(pending.headers.get("set-cookie"), null);
  assert.equal(forwarded.device.injected, undefined);
  assert.equal(forwarded.device.challengeId, proof.challengeId);

  await load("app/api/auth/login/route.ts", { fetch: async (_url, init) =>
  {
    forwarded = JSON.parse(init.body); return new Response("{}", { status: 401 });
  } }).POST(request({ publicKey: "x".repeat(500), challengeId: "c", signature: "s" }));
  assert.equal(forwarded.device, undefined);

  const unknown = await load("app/api/auth/login/route.ts", { fetch: async () =>
    new Response("{}", { status: 403, headers: { "X-SHL-Device-State": "SOMETHING_ELSE" } }),
  }).POST(request(undefined));
  assert.equal(unknown.status, 503);
});

test("failed server-side revocation leaves the browser session available for retry", async () =>
{
  const response = await load("app/api/auth/logout/route.ts", { cookie: token, fetch: async () =>
    new Response("{}", { status: 503 }),
  }).POST(new Request("http://localhost:3000/api/auth/logout", {
    method: "POST", headers: { origin: "http://localhost:3000" },
  }));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("set-cookie"), null);
});

test("directory writes are bounded and upstream network failures become unavailable responses", async () =>
{
  const context = { params: Promise.resolve({ resource: "customers" }) };
  const request = () => new Request("http://localhost:3000/api/data/customers", {
    method: "POST", headers: { origin: "http://localhost:3000" }, body: "x".repeat(16_385),
  });
  const oversized = await load("app/api/data/[resource]/route.ts", { cookie: token }).POST(request(), context);
  assert.equal(oversized.status, 413);
  const unavailable = await load("app/api/data/[resource]/route.ts", { cookie: token, fetch: async (_url, options) =>
  {
    assert.ok(options.signal instanceof AbortSignal);
    throw new Error("Synthetic connection failure");
  } }).GET(new Request("http://localhost:3000/api/data/customers"), context);
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { error: "Service unavailable" });
});

test("navigation hides restricted modules before identity is known and never infers commission access", () =>
{
  const { visibleNavigation, navigationMatches } = load("lib/operations-navigation.ts");
  const links = (role, access) => visibleNavigation(role, access).flatMap(group => group.items).map(item => item.href);
  assert.equal(links(null).includes("/workspace/enterprise/staff"), false);
  for (const role of ["ADMIN", "MANAGEMENT", "BD", "SOURCING", "LOGISTICS", "FINANCE"])
  {
    assert.equal(links(role).includes("/workspace/costs/commissions"), false);
    assert.equal(links(role, true).includes("/workspace/costs/commissions"), true);
    assert.equal(links(role).includes("/workspace/products"), ["ADMIN","MANAGEMENT","BD","SOURCING"].includes(role));
  }
  assert.equal(links("BD").includes("/workspace/enterprise/invoices"), false);
  assert.equal(links("FINANCE").includes("/workspace/growth/leads"), false);
  assert.equal(links("MANAGEMENT").includes("/workspace/enterprise/staff"), false);
  assert.equal(links("ADMIN").includes("/workspace/enterprise/staff"), true);
  assert.equal(navigationMatches({ label: "RFQ sourcing", description: "Supplier pricing" }, "RFQ supplier"), true);
});

test("workspace overview authenticates and preserves role-denial responses", async () =>
{
 const req=new Request("http://localhost:3000/api/workspace-overview?scope=team");
 assert.equal((await load("app/api/workspace-overview/route.ts").GET(req)).status,401);
 const response=await load("app/api/workspace-overview/route.ts",{cookie:token,fetch:async(url,options)=>
 {
  assert.equal(url,"http://backend.test/api/workspace/overview?scope=team");assert.equal(options.headers.authorization,"Bearer "+token);
  return Response.json({error:"Management required"},{status:403});
 }}).GET(req);assert.equal(response.status,403);assert.equal(response.headers.get("cache-control"),"no-store");
});
test("CSV import handles quoted multiline data, malformed rows, bounded size and validation",()=>
{
 const {parseContactCsv,contactIssues}=load("lib/contact-import.ts");
 const rows=parseContactCsv('name,email,country\r\n"A, Trading",a@example.test,BD\r\n"B\nCompany",b@example.test,CN');
 assert.equal(rows[1][0],"A, Trading");assert.equal(rows[2][0],"B\nCompany");
 assert.throws(()=>parseContactCsv('name,email\n"unclosed,x'));
 assert.throws(()=>parseContactCsv('name,email\nOnly one column'));
 assert.throws(()=>parseContactCsv('name\n'+Array(101).fill('Company').join('\n')));
 assert.ok(contactIssues({name:"",email:"bad-email",phone:"",country:""}).length===2);
});

test("supplier deep links authenticate and preserve upstream status",async()=>
{
 const context={params:Promise.resolve({resource:"suppliers",id:uuid})},request=new Request("http://localhost:3000/api/data/suppliers/"+uuid);
 assert.equal((await load("app/api/data/[resource]/[id]/route.ts").GET(request,context)).status,401);
 const response=await load("app/api/data/[resource]/[id]/route.ts",{cookie:token,fetch:async(url)=>
 {assert.equal(url,"http://backend.test/api/suppliers/"+uuid);return Response.json({error:"Missing"},{status:404});}}).GET(request,context);
 assert.equal(response.status,404);assert.equal(response.headers.get("cache-control"),"no-store");
});

test("product proxy only forwards approved catalog routes and keeps CSRF, authentication and query boundaries",async()=>
{
 const file="app/api/products/[...path]/route.ts",context={params:Promise.resolve({path:["compare"]})};
 const req=new Request(`http://localhost:3000/api/products/compare?ids=${uuid},${uuid}`,{headers:{origin:"http://localhost:3000"}});
 assert.equal((await load(file).GET(req,context)).status,401);
 let target="";
 const response=await load(file,{cookie:token,fetch:async(url,options)=>
 {target=url;assert.equal(options.headers.authorization,"Bearer "+token);return Response.json({content:[]},{status:200});}}).GET(req,context);
 assert.equal(response.status,200);assert.equal(target,`http://backend.test/api/products/compare?ids=${uuid}%2C${uuid}`);
 const badWrite=await load(file,{cookie:token}).POST(new Request("http://localhost:3000/api/products",{method:"POST",headers:{origin:"https://attacker.test"},body:"{}"}),{params:Promise.resolve({path:["manufacturers"]})});
 assert.equal(badWrite.status,403);
 const badPath=await load(file,{cookie:token}).GET(new Request("http://localhost:3000/api/products/not-a-route"),{params:Promise.resolve({path:["not-a-route"]})});
 assert.equal(badPath.status,404);
});

test("enterprise proxy forwards commercial PDF binary buffer with appropriate headers", async () =>
{
 const file = "app/api/enterprise/[...path]/route.ts";
 const path = `commerce/line-quotes/${uuid}/documents/quotation.pdf`;
 const context = { params: Promise.resolve({ path: path.split("/") }) };
 const req = new Request(`http://localhost:3000/api/enterprise/${path}`, {
   headers: { origin: "http://localhost:3000" }
 });

 const dummyPdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
 const handler = load(file, {
   cookie: token,
   fetch: async (url, options) =>
   {
     assert.equal(url, `http://backend.test/api/${path}`);
     assert.equal(options.headers.authorization, "Bearer " + token);
     return new Response(dummyPdfBytes, {
       status: 200,
       headers: {
         "content-type": "application/pdf",
         "content-disposition": 'inline; filename="SHL-Quotation-RFQ-001-v1.pdf"'
       }
     });
   }
 });

 const response = await handler.GET(req, context);
 assert.equal(response.status, 200);
 assert.equal(response.headers.get("content-type"), "application/pdf");
 assert.equal(response.headers.get("content-disposition"), 'inline; filename="SHL-Quotation-RFQ-001-v1.pdf"');
 assert.equal(response.headers.get("cache-control"), "no-store");
 assert.equal(response.headers.get("x-content-type-options"), "nosniff");
 const bytes = new Uint8Array(await response.arrayBuffer());
 assert.deepEqual(bytes, dummyPdfBytes);
});


test("partner-intelligence proxy forwards directory queries, overview, and import operations", async () =>
{
  const file = "app/api/partner-intelligence/[...path]/route.ts";
  const path = "overview";
  const context = { params: Promise.resolve({ path: [path] }) };
  const req = new Request(`http://localhost:3000/api/partner-intelligence/${path}`, {
    headers: { origin: "http://localhost:3000" }
  });

  const handler = load(file, {
    cookie: token,
    fetch: async (url, options) =>
    {
      assert.equal(url, `http://backend.test/api/partner-intelligence/${path}`);
      assert.equal(options.headers.authorization, "Bearer " + token);
      return new Response(JSON.stringify({ totalSourceRows: 39916, countryCoverageCount: 42 }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
  });

  const response = await handler.GET(req, context);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.totalSourceRows, 39916);
  assert.equal(data.countryCoverageCount, 42);

  // Test unauthenticated rejection
  const unauthHandler = load(file, { cookie: null });
  const unauthResp = await unauthHandler.GET(req, context);
  assert.equal(unauthResp.status, 401);


  const badContext = { params: Promise.resolve({ path: ["invalid", "path"] }) };
  const badResp = await handler.GET(req, badContext);
  assert.equal(badResp.status, 404);
});
