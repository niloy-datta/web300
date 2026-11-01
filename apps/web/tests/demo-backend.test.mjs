import { test } from "node:test";
import assert from "node:assert/strict";

const { demoBackend } = await import("../src/lib/demo-backend.ts");
const { STAFF_DIRECTORY } = await import("../src/lib/staff-directory.ts");

const call = (path, { method = "GET", token, body } = {}) => demoBackend(new URL(path, "http://demo"), {
  method, body: body && JSON.stringify(body),
  headers: token ? { authorization: "Bearer " + token } : {}
});
async function signIn(username)
{
  const response = await call("/api/auth/sessions", { method: "POST", body: { username, password: "anything" } });
  return { status: response.status, body: await response.json() };
}

test("demo sign-in accepts role names only and issues a token the web login route accepts", async () =>
{
  const ok = await signIn("ceo");
  assert.equal(ok.status, 200);
  assert.match(ok.body.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await signIn("someone")).status, 401);
});

test("CEO, MD and IT get full access; scoped roles see only their areas", async () =>
{
  for (const role of ["ceo", "md", "it"])
  {
    const { token } = (await signIn(role)).body;
    const me = await (await call("/api/me", { token })).json();
    assert.equal(me.role, "ADMIN");
    assert.equal(me.designation, role.toUpperCase());
    for (const path of ["/api/staff", "/api/finance/invoices", "/api/security/devices", "/api/audit"])
      assert.equal((await call(path, { token })).status, 200, `${role} ${path}`);
  }
  const bd = (await signIn("bd")).body.token;
  assert.equal((await call("/api/rfqs", { token: bd })).status, 200);
  for (const path of ["/api/staff", "/api/finance/invoices", "/api/audit"])
    assert.equal((await call(path, { token: bd })).status, 403, `bd ${path}`);
  const finance = (await signIn("finance")).body.token;
  assert.equal((await call("/api/finance/invoices", { token: finance })).status, 200);
  assert.equal((await call("/api/rfqs", { token: finance })).status, 403);
});

test("list endpoints answer with arrays and pages with page objects, as the API does", async () =>
{
  const { token } = (await signIn("ceo")).body;
  for (const path of ["/api/products/categories", "/api/products/manufacturers", "/api/rfqs/r1/offers", "/api/mail/mailboxes"])
    assert.ok(Array.isArray(await (await call(path, { token })).json()), path);
  for (const path of ["/api/products", "/api/rfqs", "/api/customers", "/api/finance/invoices"])
    assert.ok(Array.isArray((await (await call(path, { token })).json()).content), path);
  const products = (await (await call("/api/products", { token })).json()).content;
  assert.ok(products.length > 0);
  assert.equal((await (await call("/api/products/" + products[0].id, { token })).json()).product.id, products[0].id);
});

test("the account page's security panels get the shapes they read", async () =>
{
  const { token } = (await signIn("ceo")).body;
  assert.ok(Array.isArray((await (await call("/api/auth/mfa/passkeys", { token })).json()).keys));
  assert.equal(typeof (await (await call("/api/auth/mfa/status", { token })).json()).enabled, "boolean");
  assert.ok(Array.isArray(await (await call("/api/auth/devices", { token })).json()));
  assert.ok((await (await call("/api/auth/sessions", { token })).json())[0].expires_at);
});

test("enterprise desks and RFQ offers show sample records", async () =>
{
  const { token } = (await signIn("ceo")).body;
  for (const path of ["/api/commerce/orders", "/api/finance/invoices", "/api/tasks", "/api/logistics/shipments", "/api/growth/leads",
    "/api/growth/projects", "/api/costs/expenses"])
    assert.ok((await (await call(path, { token })).json()).content.length > 0, path);
  const rfqs = (await (await call("/api/rfqs", { token })).json()).content;
  const quoted = rfqs.find(r => r.offerCount > 0);
  assert.equal((await (await call(`/api/rfqs/${quoted.id}/offers`, { token })).json()).length, quoted.offerCount);
  const overview = await (await call("/api/workspace/overview", { token })).json();
  for (const key of ["tasks", "inquiries", "rfqs", "approvals"]) assert.ok(overview.metrics.some(m => m.key === key), key);
});

test("registry, consignee, partner, profitability, vault and mail desks show sample records", async () =>
{
  const { token } = (await signIn("ceo")).body;
  const get = async path => (await call(path, { token })).json();
  for (const path of ["/api/entities", "/api/logistics/consignees", "/api/partner-intelligence/partners", "/api/costs/profitability"])
    assert.ok((await get(path)).content.length > 0, path);
  const entity = (await get("/api/entities")).content[0];
  assert.ok((await get(`/api/entities/${entity.id}/contacts`)).content.length > 0);
  const partner = (await get("/api/partner-intelligence/partners")).content[0];
  assert.equal((await get(`/api/partner-intelligence/partners/${partner.id}`)).companyName, partner.companyName);
  assert.ok((await get("/api/partner-intelligence/overview")).totalPartners > 0);
  assert.ok((await get("/api/documents")).items.length > 0);
  assert.ok((await get("/api/documents/metrics")).totalDocuments > 0);
  assert.ok((await get("/api/mail/messages")).items.length > 0);
  assert.equal((await get("/api/mail/access")).canMonitor, true);
  assert.ok((await get("/api/logistics/shipments")).content.some(s => s.consignee_id));
});

test("the document vault uploads, opens, trashes and restores files", async () =>
{
  const { token } = (await signIn("ceo")).body;
  const sample = (await (await call("/api/documents", { token })).json()).items[0];
  const link = (await (await call(`/api/documents/${sample.id}/token`, { method: "POST", token, body: {} })).json()).token;
  const opened = await call(`/api/documents/download/${link}`);
  assert.equal(opened.headers.get("content-type"), "application/pdf");
  assert.match(new TextDecoder().decode(await opened.arrayBuffer()), /^%PDF-1\.4[\s\S]*%%EOF\n$/);

  const text = "Packing list\nAxle,40\n";
  const upload = await call("/api/documents/upload", { method: "POST", token, body: { fileName: "packing.csv", contentType: "text/csv",
    contentBase64: btoa(text), department: "LOGISTICS", entityType: "SHIPMENT", classification: "INTERNAL" } });
  assert.equal(upload.status, 201);
  const doc = await upload.json();
  assert.equal(doc.sizeBytes, text.length);
  assert.match(doc.checksumSha256, /^[0-9a-f]{64}$/);
  assert.ok((await (await call("/api/documents?q=packing.csv", { token })).json()).items.some(d => d.id === doc.id));
  const docLink = (await (await call(`/api/documents/${doc.id}/token`, { method: "POST", token, body: {} })).json()).token;
  assert.equal(await (await call(`/api/documents/download/${docLink}`)).text(), text);

  assert.equal((await call(`/api/documents/${doc.id}`, { method: "DELETE", token })).status, 204);
  assert.equal((await call(`/api/documents/download/${docLink}`)).status, 404);
  assert.ok((await (await call("/api/documents?includeDeleted=true", { token })).json()).items.some(d => d.id === doc.id));
  await call(`/api/documents/${doc.id}/restore`, { method: "POST", token, body: {} });
  assert.equal((await call(`/api/documents/download/${docLink}`)).status, 200);
  assert.equal((await call(`/api/documents/${doc.id}/permanent`, { method: "DELETE", token })).status, 204);
});

test("sample Excel and Word files open with the viewer's libraries", async () =>
{
  const { default: ExcelJS } = await import("exceljs");
  const { default: mammoth } = await import("mammoth");
  const { token } = (await signIn("ceo")).body;
  const items = (await (await call("/api/documents", { token })).json()).items;
  const open = async name =>
  {
    const doc = items.find(d => d.fileName.endsWith(name));
    const link = (await (await call(`/api/documents/${doc.id}/token`, { method: "POST", token, body: {} })).json()).token;
    return Buffer.from(await (await call(`/api/documents/download/${link}`)).arrayBuffer());
  };
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await open(".xlsx"));
  assert.deepEqual(workbook.worksheets.map(ws => ws.name), ["Packing list", "Shipment"]);
  const sheet = workbook.worksheets[0];
  assert.equal(sheet.getCell("B2").value, "Front steer axle 7.5t (FA-750)");
  assert.equal(sheet.getCell("F7").value, 37340);
  assert.equal(sheet.getCell("A1").font.bold, true);
  const html = (await mammoth.convertToHtml({ buffer: await open(".docx") })).value;
  assert.match(html, /<h1>Supplier Quality Agreement<\/h1>/);
  assert.match(html, /<table>[\s\S]*Defect rate[\s\S]*<\/table>/);
});

test("large files can be recorded while their bytes stay in the uploader's browser", async () =>
{
  const { token } = (await signIn("ceo")).body;
  const upload = await call("/api/documents/upload", { method: "POST", token, body: { fileName: "big-drawings.pdf",
    contentType: "application/pdf", contentBase64: "", storage: "browser", sizeBytes: 48_000_000, checksumSha256: "a".repeat(64) } });
  assert.equal(upload.status, 201);
  const doc = await upload.json();
  assert.equal(doc.sizeBytes, 48_000_000);
  const link = (await (await call(`/api/documents/${doc.id}/token`, { method: "POST", token, body: {} })).json()).token;
  const missing = await call(`/api/documents/download/${link}`);
  assert.equal(missing.status, 404);
  assert.match((await missing.json()).error, /browser it was uploaded from/);
  await call(`/api/documents/${doc.id}/permanent`, { method: "DELETE", token });
});

test("requests without a demo session are rejected", async () =>
{
  assert.equal((await call("/api/me")).status, 401);
  assert.equal((await call("/api/me", { token: "a".repeat(43) })).status, 401);
});

test("staff sign in with their email and password and get the role set for them", async () =>
{
  const post = (body) => call("/api/auth/sessions", { method: "POST", body });
  assert.equal(STAFF_DIRECTORY.length, new Set(STAFF_DIRECTORY.map((m) => m.username)).size);
  for (const member of STAFF_DIRECTORY)
  {
    assert.equal(member.username, member.username.toLowerCase());
    assert.equal((await post({ username: member.username, password: "wrong-password" })).status, 401, member.username);
  }
  assert.equal((await post({ username: "nobody@shlshl.com", password: "x" })).status, 401);
  assert.deepEqual(STAFF_DIRECTORY.find((m) => m.username === "demo-ceo-1@example.invalid").role, "CEO");
  assert.deepEqual(STAFF_DIRECTORY.find((m) => m.username === "demo-it-13@example.invalid").role, "IT");
});

test("a staff token carries the person and the role's access", async () =>
{
  const { createHash } = await import("node:crypto");
  const index = STAFF_DIRECTORY.findIndex((m) => m.role === "BD");
  const member = STAFF_DIRECTORY[index];
  // Swap in a known password for this check only.
  const saved = member.passwordSha256;
  member.passwordSha256 = createHash("sha256").update(member.salt + ":known-test-password").digest("hex");
  try
  {
    const response = await call("/api/auth/sessions", { method: "POST",
      body: { username: member.username.toUpperCase(), password: "known-test-password" } });
    assert.equal(response.status, 200);
    const { token, role, username } = await response.json();
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(role, "BD");
    assert.equal(username, member.username);
    const me = await (await call("/api/me", { token })).json();
    assert.equal(me.username, member.username);
    assert.equal(me.name, member.name);
    assert.equal((await call("/api/rfqs", { token })).status, 200);
    assert.equal((await call("/api/finance/invoices", { token })).status, 403);
  } finally
  {
    member.passwordSha256 = saved;
  }
});
