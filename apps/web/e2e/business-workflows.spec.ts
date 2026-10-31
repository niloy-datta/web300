import { test, expect } from "@playwright/test";
import { accounts, apiFor, json, seedQuote, unique, useRole } from "./support";

test("CRM registers a lead, records consent and independently converts the won opportunity", async ({ page }) =>
{
  const api = await apiFor();
  const company = unique("CRM buyer"), subject = unique("opportunity");
  const customer = await json<
  {id: string}>(api, "/api/data/customers", "POST", { name: company });
  const staff = await json<
  {id: string; username: string}[]>(api, "/api/enterprise/staff/options");
  const owner = staff.find(person => person.username === accounts().BD.username)!;
  await useRole(page);
  await page.goto("/workspace/growth/leads");
  await page.getByRole("button", { name: /Register lead/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox",{name:"Company *",exact:true}).fill(company);
  await dialog.getByRole("textbox",{name:"Contact *",exact:true}).fill("Synthetic buyer contact");
  await dialog.getByLabel("Opportunity subject").fill(subject);
  await dialog.getByLabel("Lead source").selectOption("MANUAL");
  await dialog.getByLabel("Existing customer (optional)").selectOption(customer.id);
  await dialog.getByLabel("Assign lead owner").selectOption(owner.id);
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(dialog).toHaveCount(0);
  async function open()
  {
    await page.getByRole("textbox", { name: "Search records" }).fill(subject);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.getByRole("row").filter({ hasText: subject }).getByRole("button", { name: "Open" }).click();
  }
  await open();
  const consent = page.getByRole("region", { name: "Contact preferences", exact: true });
  await consent.getByRole("combobox", { name: "Decision", exact: true }).selectOption("GRANTED");
  await consent.getByLabel("Evidence or reason (required)").fill("Synthetic buyer preference observed during test call");
  await consent.getByRole("button", { name: "Record contact preference" }).click();
  await expect(consent.getByRole("status")).toContainText("Preference event recorded");
  await dialog.getByRole("button", { name: "QUALIFIED" }).click();
  await open();
  await dialog.getByRole("button", { name: "WON" }).click();
  await useRole(page, "REVIEWER");
  await page.goto("/workspace/growth/leads");
  await open();
  const conversion = page.getByRole("region", { name: "Reviewed lead conversion", exact: true });
  await conversion.getByLabel("RFQ quantity").fill("10");
  await conversion.getByLabel("Unit", { exact: true }).fill("PCS");
  await conversion.getByLabel("Independent review decision/reason").fill("Synthetic independent reviewer checked customer and ownership");
  await conversion.getByRole("button", { name: "Approve and link records" }).click();
  await expect(conversion.getByText("Converted and linked", { exact: true })).toBeVisible();
  const leads = await json<
  {content:
  {id: string}[]}>(api, "/api/growth/leads?q=" + encodeURIComponent(subject));
  const result = await json<
  {rfqId: string; projectId: string}>(api, `/api/growth/leads/${leads.content[0].id}/conversion`);
  expect(result.rfqId).toMatch(/^[0-9a-f-]{36}$/);
  expect(result.projectId).toMatch(/^[0-9a-f-]{36}$/);
  await api.dispose();
});

test("supplier references require an independent review and persist the decision", async ({ page }) =>
{
  const api = await apiFor();
  const name = unique("compliance supplier");
  const supplier = await json<
  {id: string}>(api, "/api/data/suppliers", "POST", { name, country: "CN" });
  await useRole(page, "SOURCING");
  await page.goto("/workspace/suppliers/compliance");
  await page.getByRole("textbox", { name: "Search suppliers" }).fill(name);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(name) }).click();
  const reference = unique("reference");
  await page.getByLabel("Reference / register number").fill(reference);
  await page.getByRole("button", { name: "Submit for review", exact: true }).click();
  await expect(page.getByRole("status").filter({hasText:"Reference submitted"})).toBeVisible();
  await useRole(page, "REVIEWER");
  await page.goto("/workspace/suppliers/compliance?supplierId="+supplier.id);
  await expect(page.getByRole("heading",{name:name+" · Submitted references"})).toBeVisible();
  const card = page.locator(".sc-evidence article").filter({ hasText: reference });
  await card.getByLabel("Review outcome").selectOption("APPROVED");
  await card.getByLabel("Review evidence and reason").fill("Synthetic independent review of supplied reference");
  await card.getByRole("button", { name: "Submit independent review" }).click();
  await expect(card.getByText("APPROVED", { exact: true })).toBeVisible();
  const evidence = await json<
  {content:
  {reviewed_by: string}[]}>(api, `/api/supplier-compliance/suppliers/${supplier.id}/evidence`);
  expect(evidence.content[0].reviewed_by).toBe(accounts().REVIEWER.username);
  await api.dispose();
});

test("quote approval, PO matching, factory progress, logistics exceptions and finance are connected", async ({ page }) =>
{
  test.setTimeout(150_000);
  const api = await apiFor();
  const fixture = await seedQuote(api);
  const quoteURL = "/workspace/enterprise/line-quotes?rfqId=" + fixture.rfq.id;
  await useRole(page);
  await page.goto(quoteURL);
  await page.locator(".lq-version").getByRole("button", { name: "Open" }).click();
  await page.getByRole("button", { name: "Submit for independent approval" }).click();
  await page.getByLabel("Reviewer notes").fill("Creator cannot self approve");
  await expect(page.getByRole("button", { name: "Approve (separate manager)" })).toBeDisabled();
  expect((await api.post(`/api/enterprise/commerce/line-quotes/${fixture.quote.id}/review`, {
    data: { decision: "APPROVED", notes: "Synthetic self review attempt" },
  })).status()).toBe(409);
  await useRole(page, "REVIEWER");
  await page.goto(quoteURL);
  await page.locator(".lq-version").getByRole("button", { name: "Open" }).click();
  await page.getByLabel("Reviewer notes").fill("Independent reviewer checked synthetic source prices");
  await page.getByRole("button", { name: "Approve (separate manager)" }).click();
  await expect(page.locator(".lq-review h3")).toHaveText("APPROVED");
  await useRole(page);
  await page.goto(quoteURL);
  await page.getByRole("button", { name: "Create sales order from approved quote" }).click();
  await expect(page.getByRole("button", { name: "Confirm sales order (independent manager)" })).toBeDisabled();
  await useRole(page, "REVIEWER");
  await page.goto(quoteURL);
  await page.getByRole("button", { name: "Open workflow" }).click();
  await page.getByRole("button", { name: "Confirm sales order (independent manager)" }).click();
  await page.getByRole("button", { name: "Create supplier PO" }).click();
  await useRole(page);
  await page.goto(quoteURL);
  await page.getByRole("button", { name: "Open workflow" }).click();
  await page.getByRole("button", { name: "Verify PO line and currency match" }).click();
  await expect(page.getByText("Matched to source sales order", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Approve & issue PO" }).click();
  await page.getByRole("button", { name: "View factory milestones" }).click();
  const factory = page.getByRole("region", { name: "Supplier production milestones" });
  await factory.getByLabel("Milestone kind").selectOption("PRODUCTION_START");
  await factory.getByLabel("Planned target date").fill(new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10));
  await factory.getByLabel("Internal milestone evidence").fill("Synthetic factory production report");
  await factory.getByRole("button", { name: "Create milestone", exact: true }).click();
  await factory.getByLabel("Next status").selectOption("IN_PROGRESS");
  await factory.getByLabel("Observed evidence / progress note").fill("Synthetic production progress observed");
  await factory.getByRole("button", { name: "Save status" }).click();
  await expect(factory.getByText("PRODUCTION START · IN_PROGRESS", { exact: true })).toBeVisible();
  const orders = await json<
  {content:
  {id: string; reference: string}[]}>(api, `/api/enterprise/commerce/line-orders?rfqId=${fixture.rfq.id}`);
  const order = await json<
  {purchaseOrders:
  {id: string}[]}>(api, `/api/enterprise/commerce/line-orders/${orders.content[0].id}`);
  const poId = order.purchaseOrders[0].id;

  await useRole(page, "LOGISTICS");
  await page.goto("/workspace/shipments/line");
  await expect(page.getByRole("heading", { name: "Shipment workspace" })).toBeVisible();
  expect((await page.request.get(`/api/enterprise/commerce/line-quotes/${fixture.quote.id}`)).status()).toBe(403);
  const eligible = await page.request.get("/api/enterprise/logistics/line-shipments/eligible-purchase-orders?size=100");
  expect(eligible.status()).toBe(200);
  for (const row of (await eligible.json()).content) expect(Object.keys(row).sort()).toEqual(["id", "reference", "sales_reference", "status", "supplier_name"]);
  await page.getByRole("combobox", { name: "Issued purchase order", exact: true }).selectOption(poId);
  await page.getByLabel("Origin *", { exact: true }).fill("Synthetic Shanghai");
  await page.getByLabel("Destination *", { exact: true }).fill("Synthetic Dhaka");
  await page.getByLabel("ETD", { exact: true }).fill(new Date().toISOString().slice(0, 10));
  await page.getByRole("button", { name: "Book shipment", exact: true }).click();
  const cases = page.getByRole("region", { name: "Shipment exception cases", exact: true });
  await cases.getByLabel("Description and observed facts").fill("Synthetic customs inspection pending");
  await cases.getByLabel("Review due date (optional)").fill(new Date().toISOString().slice(0, 10));
  await cases.getByRole("button", { name: "Open exception case" }).click();
  await expect(cases.getByRole("status")).toContainText("Exception case opened");
  await page.getByRole("button", { name: "Record departure", exact: true }).click();
  const shipments = await json<
  {content:
  {id: string}[]}>(api, `/api/enterprise/logistics/line-shipments?salesOrderId=${orders.content[0].id}`);
  const shipmentId = shipments.content[0].id;
  await page.goto("/workspace/alerts");
  const alert = page.locator(".ax-item").filter({ hasText: "case requires operational review" });
  await expect(alert).toHaveAttribute("href", `/workspace/shipments/line?shipmentId=${shipmentId}`);
  await alert.click();
  await expect(cases.getByText("Synthetic customs inspection pending", { exact: true })).toBeVisible();
  await useRole(page, "REVIEWER");
  await page.goto(`/workspace/shipments/line?shipmentId=${shipmentId}`);
  await cases.getByLabel("Independent resolution review").fill("Synthetic independent reviewer verified clearance");
  await cases.getByRole("button", { name: "Resolve case", exact: true }).click();
  await expect(cases.getByRole("status")).toContainText("Case resolved");
  await page.getByRole("button", { name: "Record delivery", exact: true }).click();
  await useRole(page, "FINANCE");
  await page.goto("/workspace/finance/line-billing");
  await page.locator(".lb-row").filter({hasText:orders.content[0].reference}).getByRole("button", { name: "Prepare candidate" }).click();
  await expect(page.locator(".lb-status").first()).toContainText("DRAFT");
  await api.dispose();
});

test("RFQ form creates a real inquiry and sourced landed-cost assumptions persist", async ({ page },testInfo) =>
{
  const api = await apiFor();
  const customer = await json<
  {id: string}>(api, "/api/data/customers", "POST", { name: unique("RFQ customer") });
  const supplier = await json<
  {id: string}>(api, "/api/data/suppliers", "POST", { name: unique("RFQ source") });
  const subject = unique("browser inquiry");
  await useRole(page);
  await page.goto("/workspace/rfqs");
  await page.getByRole("button", { name: "New RFQ" }).click();
  const form = page.getByRole("dialog", { name: "Create a new RFQ" });
  await form.getByRole("combobox", { name: "Customer *", exact: true }).selectOption(customer.id);
  await form.getByLabel("Product / inquiry subject *").fill(subject);
  await form.getByLabel("Quantity *", { exact: true }).fill("10");
  await form.getByLabel("Unit *", { exact: true }).fill("PCS");
  const saved = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/api/trading/rfqs"));
  await form.getByRole("button", { name: "Create RFQ" }).click();
  const rfq = await (await saved).json() as
  {id: string};
  await expect(form).toHaveCount(0);
  const item = await json<
  {id: string}>(api, `/api/trading/rfqs/${rfq.id}/items`, "POST", {
    productName: "Synthetic RFQ plate", quantity: 10, unit: "PCS", hsCode: "7208",
  });
  await json(api, `/api/trading/rfqs/${rfq.id}/status`, "PATCH", { status: "SOURCING" });
  await json(api, `/api/trading/rfqs/${rfq.id}/line-offers`, "POST", {
    itemId: item.id, supplierId: supplier.id, unitPrice: 100, moq: 1, leadDays: 10, incoterm: "FOB",
  });
  const alternative=await json<
  {id:string}>(api,"/api/data/suppliers","POST",{name:unique("comparison supplier"),country:"CN"});
  await json(api,`/api/trading/rfqs/${rfq.id}/line-offers`,"POST",{itemId:item.id,supplierId:alternative.id,unitPrice:115,moq:1,leadDays:7,incoterm:"FOB"});
  await page.reload();
  await page.getByPlaceholder("Search RFQ, product, customer…").fill(subject);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("row").filter({hasText:subject}).getByRole("button", {name:"Review"}).click();
  const landed = page.getByRole("region", { name: "Landed-cost scenario analysis" });
  await landed.getByLabel("Freight (USD)", { exact: true }).fill("12");
  await landed.getByLabel("Insurance (USD)", { exact: true }).fill("3");
  await landed.getByLabel("Handling (USD)", { exact: true }).fill("2");
  await landed.getByLabel("Source and assumptions").fill("Synthetic sourced freight, insurance and handling quote");
  await landed.getByRole("button", { name: "Save immutable cost scenario" }).click();
  await expect(landed.getByRole("status")).toContainText("Cost assumption saved");
  await expect(page.locator(".nx-comparison tbody tr")).toHaveCount(2);
  await testInfo.attach("rfq-comparison.png",{body:await page.screenshot({fullPage:true}),contentType:"image/png"});
  const scenarios = await json<
  {estimated_total: number}[]>(api, `/api/trading/rfqs/${rfq.id}/landed-cost`);
  expect(Number(scenarios[0].estimated_total)).toBe(1017);
  await api.dispose();
});

test("administrator password recovery revokes an existing staff session", async ({ page }) =>
{
  const api = await apiFor();
  const username = "e2e_recovery_" + Date.now(), password = "Synthetic-old-password-" + Date.now();
  await json(api, "/api/enterprise/staff", "POST", { username, password, role: "BD" });
  const login = await api.post("/api/auth/login", { data: { username, password } });
  expect(login.status()).toBe(200);
  const oldCookie = login.headers()["set-cookie"].split(";", 1)[0];
  await useRole(page);
  await page.goto("/workspace/enterprise/staff");
  const row = page.getByRole("row").filter({ hasText: username });
  const reset = row.getByRole("button", { name: "Reset password", exact: true });
  await reset.scrollIntoViewIfNeeded();
  expect(await reset.evaluate(button =>
  {
    const cell = button.closest("td")!.getBoundingClientRect(), box = button.getBoundingClientRect();
    return box.left >= cell.left && box.right <= cell.right && box.top >= cell.top && box.bottom <= cell.bottom;
  }), "Staff actions must fit inside their cell without clipping").toBe(true);
  await reset.click();
  const dialog = page.getByRole("dialog", { name: "Reset staff password" });
  await dialog.getByLabel("Your administrator password").fill(accounts().ADMIN.password);
  const replacement = "Synthetic-replacement-password-" + Date.now();
  await dialog.getByLabel("New temporary password (16–128 characters)").fill(replacement);
  await dialog.getByLabel("Confirm temporary password").fill(replacement);
  await dialog.getByRole("button", { name: "Confirm password reset" }).click();
  await expect(dialog).toHaveCount(0);
  expect((await api.get("/api/auth/mfa/status", { headers: { cookie: oldCookie } })).status()).toBe(401);
  expect((await api.post("/api/auth/login", { data: { username, password } })).status()).toBe(401);
  expect((await api.post("/api/auth/login", { data: { username, password: replacement } })).status()).toBe(200);
  await api.dispose();
});
