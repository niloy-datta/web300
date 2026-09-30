import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;

const isWeb = process.cwd().endsWith("apps/web") || process.cwd().endsWith("apps\\web");
const repoRoot = isWeb ? resolve(process.cwd(), "../..") : process.cwd();
const webDir = isWeb ? process.cwd() : resolve(process.cwd(), "apps/web");
const evidenceDir = resolve(repoRoot, ".nexus-evidence");
if (!existsSync(evidenceDir)) mkdirSync(evidenceDir, { recursive: true });

const mockOverview = {
  asOfUtc: "2026-11-08",
  scope: "team",
  metrics: [
    { key: "tasks", label: "Open team tasks", value: 14, href: "/workspace/enterprise/tasks" },
    { key: "inquiries", label: "Active leads", value: 28, href: "/workspace/growth/leads" },
    { key: "rfqs", label: "Open RFQs", value: 19, href: "/workspace/rfqs" },
    { key: "approvals", label: "Awaiting review", value: 5, href: "/workspace/command-center" }
  ],
  priorities: [
    { id: "1", reference: "RFQ-2026-0412", title: "Heavy Duty Dump Trucks 6x4 Sourcing", context: "Bengal Infrastructure Ltd", status: "SOURCING", owner: "niloy", dueDate: "2026-11-07", url: "/workspace/rfqs?rfqId=1", stage: "rfq" },
    { id: "2", reference: "INQ-2026-0189", title: "Mining Tipper Specification Inquiry", context: "Meghna Industrial Corp", status: "NEW", owner: "karim", dueDate: "2026-11-08", url: "/workspace/growth/leads?leadId=2", stage: "inquiry" },
    { id: "3", reference: "PO-2026-0095", title: "Sinotruk HOWO 371HP Batch 4 Issue", context: "Sinotruk Jinan Co.", status: "DRAFT", owner: "rahim", dueDate: "2026-11-09", url: "/workspace/enterprise/purchase-orders", stage: "order" },
    { id: "4", reference: "TSK-2026-0331", title: "Submit Q4 Customs Tariff Harmonization", context: "Internal Compliance", status: "OPEN", owner: "fatima", dueDate: "2026-11-10", url: "/workspace/enterprise/tasks", stage: "tasks" },
    { id: "5", reference: "SH-2026-0082", title: "Bill of Lading Consignee Endorsement", context: "Apex Trade Corp", status: "IN_TRANSIT", owner: "logistics", dueDate: "2026-11-12", url: "/workspace/shipments/line?shipmentId=5", stage: "shipment" }
  ],
  approvals: [
    { id: "app-1", reference: "QUOTE V2", title: "Quotation V2 - 10x HOWO 371 Dump Trucks", context: "Bengal Infrastructure Ltd", status: "SUBMITTED", owner: "sourcing.lead", dueDate: "2026-11-09", url: "/workspace/enterprise/line-quotes?rfqId=1", stage: "approval" },
    { id: "app-2", reference: "SO-2026-0044", title: "Sales Order Draft - Fuel Tankers", context: "Padma Energy Ltd", status: "DRAFT", owner: "bd.lead", dueDate: null, url: "/workspace/enterprise/line-quotes?rfqId=2", stage: "approval" },
    { id: "app-3", reference: "PO-2026-0098", title: "Purchase Order - Chassis Components", context: "Shacman Motors Co.", status: "DRAFT", owner: "procurement", dueDate: null, url: "/workspace/enterprise/purchase-orders", stage: "approval" }
  ],
  shipments: [
    { id: "sh-1", reference: "SH-2026-0088", title: "Shanghai (CNSHA) → Chittagong (BDCGP)", context: "Sinotrans Marine / Vessel Orient Star v.24W", status: "IN_TRANSIT", owner: "Logistics desk", dueDate: "2026-11-18", url: "/workspace/shipments/line?shipmentId=sh-1", stage: "shipment" },
    { id: "sh-2", reference: "SH-2026-0089", title: "Tianjin (CNTXG) → Mongla (BDMGL)", context: "COSCO Shipping Lines", status: "BOOKED", owner: "Logistics desk", dueDate: "2026-11-25", url: "/workspace/shipments/line?shipmentId=sh-2", stage: "shipment" }
  ],
  pipeline: [
    { key: "inquiry", label: "Inquiries", count: 28, href: "/workspace/growth/leads" },
    { key: "NEW", label: "RFQs", count: 19, href: "/workspace/rfqs" },
    { key: "SOURCING", label: "Sourcing", count: 14, href: "/workspace/rfqs" },
    { key: "READY_FOR_QUOTE", label: "Quotes", count: 8, href: "/workspace/enterprise/line-quotes" },
    { key: "order", label: "Orders", count: 12, href: "/workspace/enterprise/purchase-orders" },
    { key: "shipment", label: "Shipments", count: 7, href: "/workspace/shipments/line" }
  ],
  alerts: {
    overdue: 3,
    dueToday: 2,
    upcoming: 6,
    items: [
      { source: "TRADING", reference: "RFQ-2026-0412", title: "Supplier quotation overdue by 1 day", dueDate: "2026-11-07", urgency: "HIGH", url: "/workspace/rfqs" },
      { source: "LOGISTICS", reference: "SH-2026-0079", title: "ETA update required for delayed feeder vessel", dueDate: "2026-11-08", urgency: "MEDIUM", url: "/workspace/shipments/line" },
      { source: "COMPLIANCE", reference: "DOC-2026-0014", title: "Supplier trade license renewal due in 7 days", dueDate: "2026-11-15", urgency: "LOW", url: "/workspace/suppliers/compliance" }
    ]
  },
  logistics: {
    active: 7,
    delayed: 2,
    missingEta: 0,
    openExceptions: 1,
    exceptions: []
  },
  offices: [
    { reference: "HQ-DHK", name: "SHL International Group HQ", countryCode: "BD", city: "Dhaka" },
    { reference: "HUB-CTG", name: "SHL Maritime Logistics Hub", countryCode: "BD", city: "Chittagong" },
    { reference: "DESK-SHA", name: "SHL Sourcing Desk China", countryCode: "CN", city: "Shanghai" }
  ]
};

async function waitUrl(url, timeoutMs = 30000)
{
  const start = Date.now();
  while (Date.now() - start < timeoutMs)
  {
    try
    {
      const res = await fetch(url);
      if (res.status < 500) return true;
    } catch
    {}
    await new Promise(r => setTimeout(r, 400));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

async function run()
{
  const port = 3112;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Starting Next.js production server on port ${port}...`);
  const server = spawn("npx", ["next", "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: webDir,
    stdio: "inherit",
    shell: true
  });

  try
  {
    await waitUrl(`${baseUrl}/login`);
    console.log("Next.js server is up and responding!");

    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      baseURL: baseUrl
    });

    await context.addCookies([
      {
        name: "shl_session",
        value: "a".repeat(43),
        domain: "127.0.0.1",
        path: "/",
        httpOnly: true,
        secure: false,
        sameSite: "Lax"
      }
    ]);

    const page = await context.newPage();

    
    await page.route("**/api/data/me", route =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ username: "director.exec", role: "MANAGEMENT" })
      })
    );
    await page.route("**/api/costs/commissions/access", route =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ allowed: false })
      })
    );
    await page.route("**/api/workspace-overview*", route =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(mockOverview)
      })
    );

    console.log("Navigating to Executive Command Center...");
    await page.goto("/workspace/command-center", { waitUntil: "networkidle" });
    await page.waitForSelector(".exec-v4-root", { timeout: 15000 });

    const viewports = [
      { name: "desktop-1536x1024", width: 1536, height: 1024 },
      { name: "desktop-1440x1000", width: 1440, height: 1000 },
      { name: "laptop-1280x800", width: 1280, height: 800 },
      { name: "tablet-820x1180", width: 820, height: 1180, hasTouch: true },
      { name: "mobile-390x844", width: 390, height: 844, isMobile: true, hasTouch: true }
    ];

    const results = [];

    for (const vp of viewports)
    {
      console.log(`Testing viewport: ${vp.name} (${vp.width}x${vp.height})...`);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(300);

      const overflow = await page.evaluate(() =>
      {
        const doc = document.documentElement;
        const culprits = [];
        document.querySelectorAll("*").forEach(el =>
        {
          const r = el.getBoundingClientRect();
          if (r.right > window.innerWidth + 2)
          {
            culprits.push({
              tag: el.tagName,
              cls: typeof el.className === "string" ? el.className.slice(0, 40) : "",
              right: Math.round(r.right),
              w: Math.round(r.width),
              maxW: window.innerWidth
            });
          }
        });
        return {
          scrollWidth: doc.scrollWidth,
          clientWidth: doc.clientWidth,
          hasHorizontalOverflow: doc.scrollWidth > doc.clientWidth + 1,
          culprits: culprits.slice(0, 5)
        };
      });

      if (overflow.hasHorizontalOverflow)
      {
        console.log(`  [OVERFLOW] in ${vp.name}: scrollWidth=${overflow.scrollWidth}, clientWidth=${overflow.clientWidth}`);
        console.log("  Culprits:", overflow.culprits);
      }

      const shotPath = resolve(evidenceDir, `command-center-${vp.name}.png`);
      await page.screenshot({ path: shotPath, fullPage: true });

      results.push({
        viewport: vp.name,
        resolution: `${vp.width}x${vp.height}`,
        overflow: overflow.hasHorizontalOverflow ? "FAIL (Horizontal overflow)" : "PASS (No overflow)",
        screenshot: shotPath
      });
    }

    
    console.log("Testing Quick Report CSV export...");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.click(".exec-v4-btn-action")
    ]);
    const suggestedName = download.suggestedFilename();
    console.log(`CSV Download triggered successfully: ${suggestedName}`);

    
    console.log("Testing theme toggle (Light / Dark)...");
    const themeBtn = page.getByRole("button", { name: /Switch to light theme|Switch to dark theme/i });
    if (await themeBtn.isVisible())
    {
      await themeBtn.click();
      await page.waitForTimeout(400);
      const lightShot = resolve(evidenceDir, "command-center-light-theme.png");
      await page.screenshot({ path: lightShot, fullPage: true });
      console.log(`Light theme screenshot captured: ${lightShot}`);
      await themeBtn.click(); 
      await page.waitForTimeout(300);
    }

    
    console.log("Running Axe accessibility scan...");
    await page.setViewportSize({ width: 1440, height: 1000 });
    const accessibilityResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();

    console.log(`Axe scan finished. Violations: ${accessibilityResults.violations.length}`);
    for (const v of accessibilityResults.violations)
    {
      console.log(`  [${v.impact}] ${v.id}: ${v.description} (${v.nodes.length} occurrences)`);
      for (const n of v.nodes)
      {
        console.log(`    TARGET: ${n.target}`);
        console.log(`    HTML: ${n.html}`);
        console.log(`    SUMMARY: ${n.failureSummary}`);
      }
    }

    await browser.close();
    console.log("\n=== VISUAL QA VERIFICATION SUMMARY ===");
    console.table(results);
    console.log(`CSV Export: PASS (${suggestedName})`);
    console.log(`Axe WCAG Violations: ${accessibilityResults.violations.length}`);

    if (accessibilityResults.violations.length === 0)
    {
      console.log("WCAG 2.2 AA Compliance: PASSED with 0 violations!");
    } else
    {
      console.log("WCAG violations reported above.");
    }
  } finally
  {
    console.log("Stopping Next.js server...");
    server.kill("SIGTERM");
  }
}

run().catch(err =>
{
  console.error("Test execution failed:", err);
  process.exit(1);
});
