/**
 * Demo backend: answers the requests the Next.js routes send to API_INTERNAL_URL with
 * sample data, so the workspace can be shown (for example on Vercel) without the Java API
 * or a database. It is active only when SHL_DEMO_MODE=1, and nothing it stores survives a
 * restart.
 *
 * SHL staff sign in with their own email and password (staff-directory.ts); each carries the
 * role set for them there. A role name as the username (ceo, md, it, admin, management, bd,
 * sourcing, logistics, finance) with any password also works, for trying out a role. Access follows the API's role rules: CEO, MD, IT and
 * ADMIN see everything; the other roles see only their part of the workspace.
 */
import { samplePackingList, sampleQualityAgreement } from "./demo-office.ts";
import { STAFF_DIRECTORY, verifyStaffLogin } from "./staff-directory.ts";

export const DEMO_ROLES = ["CEO", "MD", "IT", "ADMIN", "MANAGEMENT", "BD", "SOURCING", "LOGISTICS", "FINANCE"] as const;
type Role = (typeof DEMO_ROLES)[number];

const FULL_ACCESS = new Set<Role>(["CEO", "MD", "IT", "ADMIN"]);
const EVERY_ROLE: Role[] = [...DEMO_ROLES];
const accessRole = (role: Role) => (FULL_ACCESS.has(role) ? "ADMIN" : role);

const TOKEN_PREFIX = "demo_";
const tokenFor = (role: Role, staffIndex?: number) =>
  (TOKEN_PREFIX + role + "_" + (staffIndex === undefined ? "" : "s" + staffIndex + "_")).padEnd(43, "x");

/** The staff member a token was issued to, when it was issued to one. */
function staffFromAuthorization(header: string | null)
{
  const match = /^Bearer demo_[A-Z]+_s(\d+)_/.exec(header ?? "");
  return match ? STAFF_DIRECTORY[Number(match[1])] ?? null : null;
}

function roleFromAuthorization(header: string | null): Role | null
{
  const token = header?.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const role = token.slice(TOKEN_PREFIX.length).split("_")[0] as Role;
  return DEMO_ROLES.includes(role) ? role : null;
}

/** Roles allowed per path prefix, mirroring the API's SecurityConfig. First match wins. */
type Rule =
{ prefix: string; methods?: string[]; roles: string[] | "any" };
const scoped = (...roles: string[]) => ["ADMIN", ...roles];
const RULES: Rule[] = [
  { prefix: "/api/me", roles: "any" },
  { prefix: "/api/auth/", roles: "any" },
  { prefix: "/api/staff/password", roles: "any" },
  { prefix: "/api/staff/options", roles: "any" },
  { prefix: "/api/staff", roles: scoped() },
  { prefix: "/api/security/", roles: scoped() },
  { prefix: "/api/mail/", roles: scoped() },
  { prefix: "/api/audit", roles: scoped("MANAGEMENT") },
  { prefix: "/api/dedup/", roles: scoped("MANAGEMENT") },
  { prefix: "/api/command-center", roles: scoped("MANAGEMENT") },
  { prefix: "/api/supplier-compliance", roles: scoped("MANAGEMENT", "SOURCING", "BD") },
  { prefix: "/api/entities", roles: scoped("MANAGEMENT", "BD", "SOURCING") },
  { prefix: "/api/growth/leads", roles: scoped("MANAGEMENT", "BD") },
  { prefix: "/api/costs/commissions", roles: "any" },
  { prefix: "/api/costs/", roles: scoped("MANAGEMENT", "FINANCE") },
  { prefix: "/api/finance/", roles: scoped("MANAGEMENT", "FINANCE") },
  { prefix: "/api/logistics/", roles: scoped("MANAGEMENT", "LOGISTICS", "SOURCING") },
  { prefix: "/api/rfqs", roles: scoped("MANAGEMENT", "BD", "SOURCING") },
  { prefix: "/api/products", roles: scoped("MANAGEMENT", "BD", "SOURCING") },
  { prefix: "/api/partner-intelligence/", roles: scoped("MANAGEMENT", "BD", "SOURCING", "LOGISTICS") },
  { prefix: "/api/customers", methods: ["POST", "PUT"], roles: scoped("MANAGEMENT", "BD", "SOURCING") },
  { prefix: "/api/suppliers", methods: ["POST", "PUT"], roles: scoped("MANAGEMENT", "BD", "SOURCING") },
];

function allowed(path: string, method: string, role: Role)
{
  const rule = RULES.find(r => path.startsWith(r.prefix) && (!r.methods || r.methods.includes(method)));
  if (!rule || rule.roles === "any") return true;
  return rule.roles.includes(accessRole(role));
}

const now = Date.now();
const daysAgo = (d: number) => new Date(now - d * 86_400_000).toISOString();
type Row = Record<string, unknown>;
const customers: Row[] = [
  ["Dhaka Motors Ltd", "procurement@dhakamotors.example", "+880 2 5500 1100", "Bangladesh"],
  ["Gulf Fleet Trading", "fleet@gulffleet.example", "+971 4 330 2200", "United Arab Emirates"],
  ["Lagos Haulage Co", "ops@lagoshaulage.example", "+234 1 270 3300", "Nigeria"],
  ["Andes Logistics SA", "compras@andeslog.example", "+56 2 2940 4400", "Chile"],
  ["Mekong Transport JSC", "buy@mekongtrans.example", "+84 28 3820 5500", "Vietnam"],
  ["Nile Construction Group", "supply@nilecg.example", "+20 2 2790 6600", "Egypt"],
].map(([name, email, phone, country], i) => ({ id: `c0000000-0000-4000-8000-00000000000${i}`, name, email, phone, country, createdAt: daysAgo(40 - i * 5) }));
const suppliers: Row[] = [
  ["Shandong Heavy Parts", "sales@sdheavy.example", "+86 531 8800 1000", "China"],
  ["Hubei Axle Works", "export@hubeiaxle.example", "+86 27 8700 2000", "China"],
  ["Pune Drivetrain Pvt", "intl@punedrive.example", "+91 20 6600 3000", "India"],
  ["Busan Marine Equipment", "trade@busanme.example", "+82 51 700 4000", "South Korea"],
].map(([name, email, phone, country], i) => ({ id: `50000000-0000-4000-8000-00000000000${i}`, name, email, phone, country, createdAt: daysAgo(60 - i * 7) }));

const day = (d: number) => new Date(now + d * 86_400_000).toISOString().slice(0, 10);
const item = (i: number, stage: string, title: string, context: string, status: string, owner: string, due: number, url: string) =>
  ({ id: `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`, reference: `${stage.toUpperCase()}-${1040 + i}`, title, context,
    status, owner, dueDate: day(due), url, stage });
const categories: Row[] = [["Axles", "axles"], ["Brakes", "brakes"], ["Transmission", "transmission"], ["Engine parts", "engine-parts"]]
  .map(([name, slug], i) => ({ id: `b0000000-0000-4000-8000-00000000000${i}`, parentId: null, name, slug }));
const products: Row[] = [
  [0, "Shandong Heavy Parts", "HD-1300", "Heavy duty rear axle 13t", "SHP"], [0, "Hubei Axle Works", "FA-750", "Front steer axle 7.5t", "HAW"],
  [1, "Shandong Heavy Parts", "BD-420", "Brake drum 420mm", "SHP"], [1, "Pune Drivetrain Pvt", "AB-22", "Air brake chamber type 24", "PDT"],
  [2, "Pune Drivetrain Pvt", "GB-12S", "12-speed gearbox", "PDT"], [3, "Busan Marine Equipment", "TC-9", "Turbocharger assembly", "BME"],
].map(([c, manufacturer, modelCode, modelName, brand], i) => ({ id: `e0000000-0000-4000-8000-00000000000${i}`,
  categoryId: categories[c as number].id, category: categories[c as number].name, manufacturerId: null, manufacturer, modelCode, modelName,
  brand, description: null, status: "ACTIVE", createdBy: "sourcing", approvedBy: "management", approvedAt: daysAgo(20),
  createdAt: daysAgo(30 - i), updatedAt: daysAgo(5) }));
const rfqs: Row[] = [
  [1, "Axle assemblies for 40 trucks", 40, "SOURCING", 2, 6], [2, "Brake drums", 600, "NEW", 0, 9],
  [0, "Gearbox spares", 25, "READY_FOR_QUOTE", 3, 4], [3, "Turbochargers", 12, "NEW", 0, 12],
  [4, "Front steer axles", 18, "SOURCING", 1, 15], [5, "Air brake chambers", 300, "NEW", 0, 20], [0, "Engine overhaul kits", 30, "CLOSED", 4, -2],
].map(([c, subject, quantity, status, offerCount, due], i) => ({ id: `f0000000-0000-4000-8000-00000000000${i}`, reference: `RFQ-${1041 + i}`,
  customerId: customers[c as number].id, customerName: customers[c as number].name, subject, details: null, quantity, unit: "pcs",
  currency: "USD", deadline: day(due as number), status, offerCount, createdAt: daysAgo(14 - i) }));

/** Sample commercial chain for the enterprise desks: quotes → sales orders → purchase orders → shipments → invoices. */
const cust = (i: number) => ({ customer_id: customers[i].id, customer_name: customers[i].name });
const supp = (i: number) => ({ supplier_id: suppliers[i].id, supplier_name: suppliers[i].name });
const uid = (prefix: string, i: number) => `${prefix}-0000-4000-8000-00000000000${i}`;
const quotes: Row[] = [
  [2, 1, 1180, "APPROVED", 2], [1, 0, 92.5, "SUBMITTED", 1], [0, 4, 640, "APPROVED", 1], [4, 3, 2150, "DRAFT", 1],
].map(([r, c, price, status, version], i) => ({ id: uid("70000000-0000", i), rfq_id: rfqs[r as number].id,
  rfq_reference: rfqs[r as number].reference, ...cust(c as number), unit_price: price, currency: "USD", version, status,
  created_at: daysAgo(9 - i) }));
const orders: Row[] = [
  ["SO-3310", 4, 41600, "CONFIRMED"], ["SO-3311", 1, 47200, "IN_PROGRESS"], ["SO-3312", 0, 55500, "CONFIRMED"], ["SO-3308", 3, 18900, "COMPLETED"],
].map(([reference, c, total, status], i) => ({ id: uid("71000000-0000", i), reference, ...cust(c as number), quote_id: quotes[i % quotes.length].id,
  total_amount: total, currency: "USD", status, created_at: daysAgo(8 - i) }));
const purchaseOrders: Row[] = [
  ["PO-5120", 0, 0, 30400, "ISSUED"], ["PO-5121", 1, 1, 35800, "RECEIVED"], ["PO-5122", 2, 2, 41200, "DRAFT"],
].map(([reference, s, o, total, status], i) => ({ id: uid("72000000-0000", i), reference, ...supp(s as number),
  sales_order_id: orders[o as number].id, sales_reference: orders[o as number].reference, total_amount: total, currency: "USD", status,
  created_at: daysAgo(7 - i) }));
const enterpriseShipments: Row[] = [
  ["SHP-1050", 0, "Chittagong, BD", "Jebel Ali, AE", 6, "IN_TRANSIT"], ["SHP-1051", 1, "Qingdao, CN", "Lagos, NG", 12, "IN_TRANSIT"],
  ["SHP-1052", 2, "Shanghai, CN", "Santiago, CL", 3, "BOOKED"], ["SHP-1046", 3, "Busan, KR", "Ho Chi Minh, VN", -4, "DELIVERED"],
].map(([reference, o, origin, destination, eta, status], i) => ({ id: uid("73000000-0000", i), reference,
  sales_order_id: orders[o as number].id, sales_reference: orders[o as number].reference, origin, destination, eta: day(eta as number), status,
  created_at: daysAgo(6 - i) }));
const invoices: Row[] = [
  ["INV-7701", "RECEIVABLE", 0, 41600, 20800, "PARTIALLY_PAID"], ["INV-7702", "RECEIVABLE", 3, 18900, 18900, "PAID"],
  ["INV-7703", "RECEIVABLE", 1, 47200, 0, "ISSUED"], ["BILL-2210", "PAYABLE", 1, 35800, 35800, "PAID"], ["BILL-2211", "PAYABLE", 0, 30400, 0, "ISSUED"],
].map(([reference, type, o, amount, paid, status], i) => ({ id: uid("74000000-0000", i), reference, invoice_type: type,
  sales_order_id: orders[o as number].id, sales_reference: orders[o as number].reference, amount, paid_amount: paid, currency: "USD", status,
  due_date: day(14 - i * 5), created_at: daysAgo(5 - i) }));
const tasks: Row[] = [
  ["Confirm supplier price list", "sourcing", "HIGH", 0, "OPEN"], ["Send quotation follow-up", "bd", "MEDIUM", 2, "OPEN"],
  ["Book container for SO-3312", "logistics", "HIGH", 1, "IN_PROGRESS"], ["Collect balance for INV-7701", "finance", "MEDIUM", 4, "OPEN"],
  ["Approve Q-2231 margin", "management", "HIGH", 0, "OPEN"], ["Upload packing list SHP-1051", "logistics", "LOW", 6, "DONE"],
].map(([title, assignee, priority, due, status], i) => ({ id: uid("75000000-0000", i), title, assignee_name: assignee, assignee, priority,
  due_date: day(due as number), status, created_at: daysAgo(3) }));
const auditEvents: Row[] = [
  ["bd", "QUOTE_SUBMITTED", "quote", "Quotation for RFQ-1043 submitted for review"], ["management", "QUOTE_APPROVED", "quote", "Q-2231 approved"],
  ["sourcing", "PO_ISSUED", "purchase_order", "PO-5120 issued to Shandong Heavy Parts"], ["logistics", "SHIPMENT_BOOKED", "shipment", "SHP-1052 booked"],
  ["finance", "PAYMENT_RECORDED", "invoice", "20,800 USD received on INV-7701"], ["it", "DEVICE_APPROVED", "device", "finance · macOS Safari approved"],
].map(([actor, action, entity_type, detail], i) => ({ id: uid("76000000-0000", i), actor, action, entity_type, detail, created_at: daysAgo(i) }));
const leads: Row[] = [
  ["LD-2101", 0, "Fleet axle replacement, 60 units", "bd", 2, "QUALIFIED"], ["LD-2102", 2, "Brake system spares contract", "bd", 1, "CONTACTED"],
  ["LD-2103", 5, "Construction truck gearboxes", "bd", 4, "NEW"], ["LD-2104", 3, "Mining fleet turbochargers", "bd", 0, "QUALIFIED"],
  ["LD-2105", 4, "Annual service parts supply", "bd", 6, "NEW"], ["LD-2099", 1, "Steer axle retrofit", "bd", -3, "WON"],
].map(([reference, c, subject, owner, follow, status], i) => ({ id: uid("78000000-0000", i), reference, customer_id: customers[c as number].id,
  company_name: customers[c as number].name, subject, owner_name: owner, owner, next_follow_up: day(follow as number), status,
  created_at: daysAgo(12 - i) }));
const projects: Row[] = [
  ["JOB-401", "Gulf Fleet axle programme", 1, "bd", 21, "ACTIVE"], ["JOB-402", "Lagos brake drum supply", 2, "sourcing", 35, "PLANNED"],
  ["JOB-403", "Mekong service parts", 4, "logistics", 14, "ACTIVE"], ["JOB-398", "Andes gearbox overhaul", 3, "bd", -5, "COMPLETED"],
].map(([reference, title, c, owner, due, status], i) => ({ id: uid("79000000-0000", i), reference, title, customer_id: customers[c as number].id,
  customer_name: customers[c as number].name, owner_name: owner, owner, due_date: day(due as number), status, created_at: daysAgo(20 - i) }));
const expenses: Row[] = [
  ["EXP-901", 0, "FREIGHT", 4200, "APPROVED"], ["EXP-902", 0, "INSPECTION", 650, "APPROVED"], ["EXP-903", 2, "CUSTOMS", 1830, "SUBMITTED"],
  ["EXP-904", 1, "FREIGHT", 3900, "DRAFT"],
].map(([reference, pj, category, amount, status], i) => ({ id: uid("7a000000-0000", i), reference, project_id: projects[pj as number].id,
  project_reference: projects[pj as number].reference, category, amount, currency: "USD", status, created_at: daysAgo(6 - i) }));
const commissions: Row[] = [
  ["COM-31", 0, "Regional agent, UAE", "AGENT", 1250, "APPROVED"], ["COM-32", 2, "Sales partner, Vietnam", "PARTNER", 640, "PENDING"],
].map(([reference, pj, beneficiary, type, amount, status], i) => ({ id: uid("7b000000-0000", i), reference, project_id: projects[pj as number].id,
  project_reference: projects[pj as number].reference, beneficiary, beneficiary_type: type, commission_amount: amount, currency: "USD", status,
  created_at: daysAgo(4 - i) }));
const outstanding = (type: string) =>
{
  const left = invoices.filter(v => v.invoice_type === type).reduce((sum, v) => sum + Number(v.amount) - Number(v.paid_amount), 0);
  return left ? [{ currency: "USD", remaining: left }] : [];
};
const offersFor = (rfq: Row) => Array.from({ length: Number(rfq.offerCount) }, (_, i) => ({ id: uid("77000000-0000", i),
  supplierId: suppliers[i % suppliers.length].id, supplierName: suppliers[i % suppliers.length].name,
  unitPrice: Math.round((900 + i * 85) * (Number(rfq.quantity) > 100 ? 0.08 : 1) * 100) / 100, moq: 10 + i * 5, leadDays: 21 + i * 7,
  notes: i === 0 ? "Best landed cost, CIF" : null, updatedAt: daysAgo(i + 1) }));

function overview(role: Role, scope: string)
{
  const priorities = [
    item(1, "rfq", "Axle assemblies for 40 trucks", "Gulf Fleet Trading", "QUOTING", "bd", 0, "/workspace/rfqs"),
    item(2, "rfq", "Brake drums, 600 units", "Lagos Haulage Co", "SOURCING", "sourcing", 1, "/workspace/rfqs"),
    item(3, "task", "Confirm supplier price list", "Shandong Heavy Parts", "OPEN", "sourcing", 0, "/workspace/enterprise/tasks"),
    item(4, "task", "Send quotation follow-up", "Dhaka Motors Ltd", "OPEN", "bd", 2, "/workspace/enterprise/tasks"),
    item(5, "rfq", "Gearbox spares", "Andes Logistics SA", "NEW", "bd", 3, "/workspace/rfqs"),
  ];
  const approvals = [
    item(6, "approval", "Quotation Q-2231 margin review", "Gulf Fleet Trading", "PENDING", "management", 0, "/workspace/enterprise/quotes"),
    item(7, "approval", "Supplier onboarding: Pune Drivetrain", "Pune Drivetrain Pvt", "PENDING", "management", 4, "/workspace/enterprise/quotes"),
  ];
  const shipments = [
    item(8, "shipment", "Container MSKU 784120", "Chittagong to Jebel Ali", "IN_TRANSIT", "logistics", 6, "/workspace/enterprise/shipments"),
    item(9, "shipment", "Container CMAU 552018", "Qingdao to Lagos", "IN_TRANSIT", "logistics", 12, "/workspace/enterprise/shipments"),
    item(10, "shipment", "Air freight AWB 176-2210", "Shanghai to Santiago", "BOOKED", "logistics", 3, "/workspace/enterprise/shipments"),
  ];
  const alerts = [
    { source: "rfq", reference: "RFQ-1041", title: "Quote due for Gulf Fleet Trading", dueDate: day(0), urgency: "HIGH", url: "/workspace/rfqs" },
    { source: "task", reference: "TASK-1043", title: "Supplier price list confirmation", dueDate: day(0), urgency: "MEDIUM", url: "/workspace/enterprise/tasks" },
    { source: "shipment", reference: "SHIPMENT-1050", title: "ETA update needed", dueDate: day(3), urgency: "LOW", url: "/workspace/enterprise/shipments" },
  ];
  return {
    asOfUtc: day(0), scope,
    metrics: [
      { key: "customers", label: "Customers", value: customers.length, href: "/workspace?view=customers" },
      { key: "suppliers", label: "Suppliers", value: suppliers.length, href: "/workspace?view=suppliers" },
      { key: "rfqs", label: "Open RFQs", value: 7, href: "/workspace/rfqs" },
      { key: "tasks", label: "Open tasks", value: tasks.filter(t => t.status !== "DONE").length, href: "/workspace/enterprise/tasks" },
      { key: "inquiries", label: "Active leads", value: 9, href: "/workspace/growth/leads" },
      { key: "approvals", label: "Awaiting review", value: approvals.length, href: "/workspace/enterprise/quotes" },
      { key: "shipments", label: "Active shipments", value: shipments.length, href: "/workspace/enterprise/shipments" },
    ],
    priorities, approvals: FULL_ACCESS.has(role) || role === "MANAGEMENT" ? approvals : [], shipments,
    pipeline: [
      { key: "inquiry", label: "Inquiries", count: 9, href: "/workspace/growth/leads" },
      { key: "NEW", label: "RFQs", count: 3, href: "/workspace/rfqs" },
      { key: "SOURCING", label: "Sourcing", count: 2, href: "/workspace/rfqs" },
      { key: "READY_FOR_QUOTE", label: "Quotes", count: quotes.length, href: "/workspace/enterprise/line-quotes" },
      { key: "order", label: "Orders", count: orders.length, href: "/workspace/enterprise/purchase-orders" },
      { key: "shipment", label: "Shipments", count: 3, href: "/workspace/shipments/line" },
    ],
    alerts: { items: alerts, overdue: 0, dueToday: 2, upcoming: 1 },
    orders: [item(11, "order", "Sales order SO-3310", "Mekong Transport JSC", "CONFIRMED", "bd", 9, "/workspace/enterprise/orders")],
    activity: [
      item(12, "activity", "Quotation sent to Gulf Fleet Trading", "bd", "DONE", "bd", 0, "/workspace/rfqs"),
      item(13, "activity", "New supplier added: Busan Marine Equipment", "sourcing", "DONE", "sourcing", -1, "/workspace/suppliers"),
    ],
    workload: [{ username: "bd", open_tasks: 4 }, { username: "sourcing", open_tasks: 3 }, { username: "logistics", open_tasks: 2 }],
    logistics: { active: 3, delayed: 0, missingEta: 1, openExceptions: 0, exceptions: [] },
    offices: [{ reference: "DHK", name: "Dhaka HQ", countryCode: "BD", city: "Dhaka" }],
  };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {})
{
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}
function page(rows: Row[], url: URL)
{
  const q = (url.searchParams.get("q") ?? "").toLowerCase();
  const filtered = q ? rows.filter(r => JSON.stringify(r).toLowerCase().includes(q)) : rows;
  const size = Math.max(1, Math.min(100, Number(url.searchParams.get("size")) || 20));
  const number = Math.max(0, Number(url.searchParams.get("page")) || 0);
  return json({ content: filtered.slice(number * size, number * size + size), totalElements: filtered.length,
    totalPages: Math.max(1, Math.ceil(filtered.length / size)) });
}

/** Sample registry, consignee, partner, vault and mailbox records for the remaining desks. */
const CC: Record<string, string> = { Bangladesh: "BD", "United Arab Emirates": "AE", Nigeria: "NG", Chile: "CL", Vietnam: "VN", Egypt: "EG",
  China: "CN", India: "IN", "South Korea": "KR" };
const CITY: Record<string, string> = { BD: "Dhaka", AE: "Dubai", NG: "Lagos", CL: "Santiago", VN: "Ho Chi Minh City", EG: "Cairo",
  CN: "Jinan", IN: "Pune", KR: "Busan" };
const entities: Row[] = [
  ...customers.map(c => ({ kind: "CUSTOMER", customer_id: c.id, supplier_id: null, legal_name: c.name, country: c.country,
    customer_name: c.name, supplier_name: null })),
  ...suppliers.map(s => ({ kind: "SUPPLIER", customer_id: null, supplier_id: s.id, legal_name: s.name, country: s.country,
    customer_name: null, supplier_name: s.name })),
  { kind: "OFFICE", customer_id: null, supplier_id: null, legal_name: "SHL International (Dhaka office)", country: "Bangladesh",
    customer_name: null, supplier_name: null },
].map((e, i) =>
{ const cc = CC[String(e.country)]; return { id: `e1000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  reference: `ENT-${2001 + i}`, kind: e.kind, customer_id: e.customer_id, supplier_id: e.supplier_id, legal_name: e.legal_name,
  branch_name: e.kind === "OFFICE" ? "Head office" : null, country_code: cc, city: e.legal_name === "Hubei Axle Works" ? "Wuhan" : CITY[cc], website: null,
  registration_number: `REG-${cc}-${4810 + i * 37}`, status: "ACTIVE", customer_name: e.customer_name, supplier_name: e.supplier_name,
  created_at: daysAgo(50 - i) }; });
const FIRST = ["Rahim Uddin", "Omar Haddad", "Chinedu Okafor", "Camila Rojas", "Nguyen Van An", "Mona Farouk", "Li Wei", "Zhang Min",
  "Arjun Mehta", "Kim Ji-ho", "Farhana Akter"];
const contactsFor = (entityId: string): Row[] =>
{ const i = entities.findIndex(e => e.id === entityId); if (i < 0) return [];
  return [[FIRST[i % FIRST.length], "Procurement manager", "PROCUREMENT", true], [FIRST[(i + 5) % FIRST.length], "Accounts", "FINANCE", false]]
    .map(([full_name, position_title, contact_role, is_primary], j) => ({ id: `e2000000-0000-4000-8000-0000000${String(i).padStart(3, "0")}${j}0`,
      full_name, position_title, contact_role, email: `${String(full_name).split(" ")[0].toLowerCase()}@contact.example`,
      phone: null, is_primary, active: true })); };
const consignees: Row[] = [
  [1, "Gulf Fleet Trading – Jebel Ali", "Omar Haddad", "AE", "Plot S30, Jebel Ali Free Zone, Dubai"],
  [2, "Lagos Haulage Co – Apapa yard", "Chinedu Okafor", "NG", "12 Wharf Road, Apapa, Lagos"],
  [3, "Andes Logistics SA – San Antonio", "Camila Rojas", "CL", "Av. Barros Luco 1600, San Antonio"],
  [4, "Mekong Transport JSC – Cat Lai", "Nguyen Van An", "VN", "Cat Lai Port, Thu Duc, Ho Chi Minh City"],
  [0, "Dhaka Motors Ltd – Tejgaon", "Rahim Uddin", "BD", "42 Tejgaon I/A, Dhaka 1208"],
].map(([c, company_name, contact_name, country_code, address], i) => ({ id: uid("c1000000-0000", i), code: `CNS-${301 + i}`,
  ...cust(c as number), company_name, contact_name, email: `${String(contact_name).split(" ")[0].toLowerCase()}@consignee.example`,
  phone: null, country_code, address, active: true, created_at: daysAgo(30 - i) }));
const shipmentConsignee: Row[] = enterpriseShipments.map((s, i) =>
{ const order = orders.find(o => o.id === s.sales_order_id)!;
  const cons = consignees.find(c => c.customer_id === order.customer_id);
  return { ...s, customer_id: order.customer_id, customer_name: order.customer_name,
    consignee_id: i < 3 && cons ? cons.id : null, consignee_name: i < 3 && cons ? cons.company_name : null }; });
const partners: Row[] = [
  ["Al Noor Freight LLC", "AE", "United Arab Emirates", "MIDDLE_EAST", "Dubai", "VERIFIED", 7, 0.94],
  ["West Coast Clearing Agents", "NG", "Nigeria", "AFRICA", "Lagos", "VERIFIED", 5, 0.9],
  ["Pacific Bridge Logistics", "CL", "Chile", "LATIN_AMERICA", "Valparaíso", "PENDING", 3, 0.78],
  ["Saigon Forwarding Co", "VN", "Vietnam", "ASIA", "Ho Chi Minh City", "VERIFIED", 6, 0.91],
  ["Delta Customs Brokers", "EG", "Egypt", "AFRICA", "Alexandria", "PENDING", 2, 0.71],
  ["Qingdao Ocean Agency", "CN", "China", "ASIA", "Qingdao", "VERIFIED", 9, 0.96],
  ["Chittagong Port Services", "BD", "Bangladesh", "ASIA", "Chattogram", "UNVERIFIED", 1, 0.62],
].map(([companyName, countryCode, countryName, sourceRegion, city, verificationStatus, totalSourceOccurrences, confidenceScore], i) => ({
  id: uid("ab000000", i), reference: `PTN-${5101 + i}`, companyName, countryCode, countryName, sourceRegion, city,
  primaryEmail: `info@${String(companyName).split(" ")[0].toLowerCase()}.example`, primaryPhone: null, verificationStatus,
  totalSourceOccurrences, confidenceScore, createdAt: daysAgo(40 - i * 3) }));
const count = (rows: Row[], key: string) => Object.entries(rows.reduce<Record<string, number>>((a, r) =>
  ({ ...a, [String(r[key])]: (a[String(r[key])] ?? 0) + 1 }), {})).map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n);
const partnerOverview = () => ({ totalSourceRows: partners.reduce((n, p) => n + Number(p.totalSourceOccurrences), 0),
  countryCoverageCount: new Set(partners.map(p => p.countryCode)).size, totalPartners: partners.length,
  verifiedPartners: partners.filter(p => p.verificationStatus === "VERIFIED").length, pendingDuplicateReviews: 0, activeImportBatches: 0,
  regionBreakdown: count(partners, "sourceRegion").map(({ k, n }) => ({ region: k, count: n })),
  topCountries: count(partners, "countryName").map(({ k, n }) => ({ country: k, count: n })) });
const partnerDetail = (p: Row) => ({ ...p, website: null, outreachStatus: p.verificationStatus === "VERIFIED" ? "CONTACTED" : "NOT_CONTACTED",
  internalNotes: null, businessEntityId: null, businessEntityReference: null,
  contacts: [{ id: `${p.id}-c`, fullName: "Operations desk", positionTitle: "Operations", email: p.primaryEmail, phone: "",
    communicationChannel: "EMAIL" }],
  capabilities: [{ id: `${p.id}-k`, capabilityType: "CUSTOMS_CLEARANCE", description: "Import clearance and port handling" }],
  routes: [{ id: `${p.id}-r`, origin: "Shanghai, CN", destination: String(p.city), transportMode: "SEA" }],
  directories: [{ id: `${p.id}-d`, directoryName: "Regional agent list 2026" }],
  sourceEvidence: [{ id: `${p.id}-e`, fileName: "agents-2026.xlsx", sheetName: String(p.sourceRegion), rowNumber: 12, templateType: "AGENT_LIST",
    validationStatus: "VALID" }] });
const profitability: Row[] = projects.map((p, i) =>
{ const value = [47200, 31800, 26400, 18900][i], buy = [35800, 22600, 19100, 12800][i],
  exp = expenses.filter(e => e.project_id === p.id && e.status === "APPROVED").reduce((n, e) => n + Number(e.amount), 0);
  return { id: p.id, reference: p.reference, title: p.title, customer_name: p.customer_name, order_value: value,
    committed_purchase_cost: buy, approved_expenses: exp, provisional_contribution: value - buy - exp, currency: "USD" }; });
const vaultFolders: Row[] = [["Sales contracts", "SALES"], ["Shipping documents", "LOGISTICS"], ["Supplier certificates", "SOURCING"],
  ["Finance", "FINANCE"]].map(([name, departmentScope], i) => ({ id: uid("d1000000", i), name, parentId: null, departmentScope,
  createdBy: "it", createdAt: daysAgo(60) }));
const seedDocs: Row[] = [
  ["SO-3311 signed contract.pdf", "application/pdf", 0, "BD", "CUSTOMER", 482_000, "CONFIDENTIAL", 2, "bd"],
  ["SHP-1051 bill of lading.pdf", "application/pdf", 1, "LOGISTICS", "SHIPMENT", 215_400, "INTERNAL", 1, "logistics"],
  ["SHP-1052 packing list.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", 1, "LOGISTICS", "SHIPMENT", 38_900,
    "INTERNAL", 1, "logistics"],
  ["Pune Drivetrain quality agreement.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", 2, "SOURCING", "SUPPLIER", 64_200,
    "CONFIDENTIAL", 2, "sourcing"],
  ["Shandong Heavy Parts ISO 9001.pdf", "application/pdf", 2, "SOURCING", "SUPPLIER", 1_204_000, "PUBLIC", 1, "sourcing"],
  ["Hubei Axle Works test report.pdf", "application/pdf", 2, "SOURCING", "SUPPLIER", 655_000, "INTERNAL", 3, "sourcing"],
  ["INV-7701 commercial invoice.pdf", "application/pdf", 3, "FINANCE", "GENERAL", 96_300, "RESTRICTED", 1, "finance"],
].map(([fileName, contentType, f, department, entityType, sizeBytes, classification, versionCount, uploadedBy], i) => ({
  id: uid("d2000000", i), folderId: vaultFolders[f as number].id, department, entityType, entityId: null, fileName, contentType,
  sizeBytes, checksumSha256: `9f3c${i}a71e2b`.repeat(7).slice(0, 64), classification, versionCount, isQuarantined: false, quarantineReason: null,
  uploadedBy, createdAt: daysAgo(20 - i * 2), updatedAt: daysAgo(10 - i), updatedBy: uploadedBy, deletedAt: null }));
/** In-memory vault store so uploads, previews and trash work during a demo session (resets when the server restarts). */
type StoredFile =
{ bytes: Uint8Array<ArrayBuffer>; contentType: string };
const vault = ((globalThis as
{ __shlDemoVault?:
{ docs: Row[]; files: Map<string, StoredFile> } }).__shlDemoVault ??=
  { docs: seedDocs.map(d => ({ ...d })), files: new Map() });
const vaultDocs = vault.docs;

/** A one-page PDF with plain text lines, so sample documents open in the browser viewer. */
function simplePdf(title: string, lines: string[]): Uint8Array<ArrayBuffer>
{
  const esc = (t: string) => t.replace(/[^\x20-\x7e]/g, "-").replace(/([\\()])/g, "\\$1");
  const text = [`BT /F1 18 Tf 56 780 Td (${esc(title)}) Tj ET`, "0.6 w 56 766 m 539 766 l S",
    ...lines.map((l, i) => `BT /F1 11 Tf 56 ${740 - i * 20} Td (${esc(l)}) Tj ET`)].join("\n");
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", `<< /Length ${text.length} >>\nstream\n${text}\nendstream`];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) =>
  { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`
    + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}
const SAMPLE_LINES: Record<string, string[]> = {
  BD: ["Sales contract SO-3311 between SHL International Group and Gulf Fleet Trading.", "Goods: heavy duty rear axle assemblies, 40 units.",
    "Contract value: USD 47,200.00. Incoterm: CIF Lagos.", "Payment: 50% advance, 50% against shipping documents.", "Signed by both parties."],
  LOGISTICS: ["Shipment SHP-1051. Port of loading: Qingdao, CN. Port of discharge: Lagos, NG.", "Carrier: Ocean Line Express. Vessel: OLE Horizon V.214.",
    "Containers: 2 x 40ft HC. Gross weight: 21,480 kg.", "Shipper: Hubei Axle Works. Consignee: Lagos Haulage Co - Apapa yard."],
  SOURCING: ["Supplier quality record.", "Standard: ISO 9001:2015 quality management system.", "Scope: design and manufacture of truck axles and brake parts.",
    "Certificate valid until 31 Dec 2027."],
  FINANCE: ["Commercial invoice INV-7701 for sales order SO-3310.", "Customer: Mekong Transport JSC.", "Amount: USD 41,600.00. Paid: USD 20,800.00.",
    "Due date: 30 days from bill of lading."],
};
const samplePdf = (doc: Row) => simplePdf(String(doc.fileName).replace(/\.\w+$/, ""), [
  "SHL International Group", ...(SAMPLE_LINES[String(doc.department)] ?? ["Document stored in the SHL NEXUS vault."]), "",
  `Department: ${doc.department}    Classification: ${doc.classification}    Version: ${doc.versionCount}`,
  `Uploaded by ${doc.uploadedBy}. Sample document for the SHL NEXUS demo.`]);
const tokenFor_ = (id: unknown) => String(id).replace(/-/g, "");
const idFromToken = (token: string) => token.toLowerCase().replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

const activeDocs = () => vaultDocs.filter(d => !d.deletedAt);
const tally = (key: string) => activeDocs().reduce<Record<string, number>>((a, d) => ({ ...a, [String(d[key])]: (a[String(d[key])] ?? 0) + 1 }), {});
const vaultMetrics = () => ({ totalDocuments: activeDocs().length, totalStorageBytes: activeDocs().reduce((n, d) => n + Number(d.sizeBytes), 0),
  byDepartment: tally("department"), byClassification: tally("classification"),
  totalVersions: activeDocs().reduce((n, d) => n + Number(d.versionCount), 0), totalFolders: vaultFolders.length, totalDownloads: 37,
  accessDeniedCount: 2 });
const mailboxes: Row[] = [["sales@shl.example", "Sales", "bd", 128, 54, 74, 6], ["ops@shl.example", "Operations", "logistics", 96, 41, 55, 3],
  ["accounts@shl.example", "Accounts", "finance", 61, 22, 39, 0]].map(([address, display_name, owner_username, message_count, sent_count,
  received_count, not_viewed_count], i) => ({ id: uid("d3000000-0000", i), address, display_name, enabled: true, owner_username,
  last_attempt_at: daysAgo(0), last_success_at: daysAgo(0), last_sync_status: "OK", last_sync_error: null, message_count, sent_count,
  received_count, not_viewed_count, not_viewed_by_me_count: not_viewed_count }));
const mailItems: Row[] = [
  [0, "INBOUND", "procurement@dhakamotors.example", "sales@shl.example", "RE: Quote for 12-speed gearboxes", 0, true],
  [0, "OUTBOUND", "sales@shl.example", "fleet@gulffleet.example", "Revised offer – axle assemblies (RFQ-1041)", 0, true],
  [1, "INBOUND", "export@hubeiaxle.example", "ops@shl.example", "Booking confirmation SHP-1051", 1, false],
  [1, "OUTBOUND", "ops@shl.example", "ops@lagoshaulage.example", "ETA update for SHP-1051", 1, true],
  [2, "INBOUND", "compras@andeslog.example", "accounts@shl.example", "Payment advice INV-7702", 2, true],
  [0, "INBOUND", "buy@mekongtrans.example", "sales@shl.example", "New enquiry: turbocharger assemblies", 3, false],
].map(([m, direction, sender, recipients, subject, ago, viewed], i) => ({ id: uid("d4000000-0000", i),
  mailbox_address: mailboxes[m as number].address, direction, folder: direction === "INBOUND" ? "INBOX" : "Sent", sender, recipients, cc: null,
  subject, sent_at: daysAgo(ago as number), synced_at: daysAgo(ago as number), viewed_by_it: viewed, viewer_count: viewed ? 1 : 0,
  delivery_notice: false }));

/** GET endpoints whose API response is a JSON array (from the API controllers); others return pages or objects. */
const ID = "[^/]+";
const LIST_ENDPOINTS = [
  "/api/auth/devices", "/api/commerce/line-quotes", `/api/commerce/line-orders/purchase-orders/${ID}/production(/${ID}/events)?`,
  `/api/costs/commissions/${ID}/history`, "/api/costs/expenses/summary", `/api/finance/invoices/${ID}/payments`,
  "/api/finance/line-billing/eligible-orders", "/api/growth/leads/workload", `/api/growth/leads/${ID}/(activity|assignments)`,
  `/api/growth/projects/${ID}/notes`, `/api/logistics/line-shipments/${ID}/(documents|exceptions)`,
  `/api/logistics/line-shipments/${ID}/exceptions/${ID}/events`, `/api/logistics/shipments/${ID}/milestones`,
  "/api/mail/(audit|mailboxes|team|my/mailboxes)", "/api/partner-intelligence/(import/batches|reviews)",
  "/api/products/(categories|compare|manufacturers|templates)", `/api/products/${ID}/(history|quotes)`,
  `/api/rfqs/${ID}/(history|offers|items|landed-cost|line-offers)`, `/api/rfqs/${ID}/line-offers/${ID}/history`,
  `/api/security/devices/${ID}/history`, `/api/security/staff/${ID}/sessions`,
  "/api/(enterprise/)?documents/(audit|folders)", `/api/(enterprise/)?documents/folders/${ID}/breadcrumbs`,
  `/api/(enterprise/)?documents/${ID}/(audit|shares|versions)`,
  "/api/(enterprise/)?access-control/(audit|permissions|users)", `/api/(enterprise/)?access-control/users/${ID}/overrides`,
].map(p => new RegExp(`^${p}$`));

export async function demoBackend(url: URL, init: RequestInit = {}): Promise<Response>
{
  const method = (init.method ?? "GET").toUpperCase();
  const path = url.pathname.replace(/\/+$/, "");
  const headers = new Headers(init.headers);

  const download = path.match(/^\/api\/(?:enterprise\/)?documents\/download\/([a-fA-F0-9]{32})$/);
  if (download && method === "GET")
  {
    const doc = vaultDocs.find(d => d.id === idFromToken(download[1]) && !d.deletedAt);
    if (!doc) return json({ error: "This link has expired or the document was removed." }, 404);
    const stored = vault.files.get(String(doc.id));
    if (!stored && doc.storage === "browser")
      return json({ error: "This file is kept in the browser it was uploaded from. Open it there, or upload it again here." }, 404);
    const name = String(doc.fileName).toLowerCase();
    const bytes = stored ? stored.bytes : name.endsWith(".xlsx") ? samplePackingList() : name.endsWith(".docx") ? sampleQualityAgreement() : samplePdf(doc);
    let type = stored ? stored.contentType : String(doc.contentType);
    if (/^text\/(csv|plain)/.test(type)) type = "text/plain; charset=utf-8";
    return new Response(bytes, { headers: { "content-type": type,
      "content-disposition": `inline; filename="${String(doc.fileName).replace(/[^\w.\- ]/g, "_")}"` } });
  }
  if (path === "/api/auth/device-challenge") return json({ id: crypto.randomUUID(), nonce: "demo", mode: "OFF" });

  if (path === "/api/auth/password-recovery" && method === "POST") return json({ accepted: true }, 202);
  if (path === "/api/auth/password-recovery/redeem")
    return json({ error: "This reset link is invalid, expired or already used" }, 410);
  if (path === "/api/auth/sessions" && method === "POST")
  {
    let username = "", password = "";
    try
    {
      const body = JSON.parse(String(init.body ?? "{}"));
      username = String(body.username ?? "").trim();
      password = String(body.password ?? "");
    } catch
    {                    }
    if (username.includes("@"))
    {
      const member = verifyStaffLogin(username, password);
      if (!member) return json({ error: "Invalid credentials" }, 401);
      return json({ token: tokenFor(member.role, STAFF_DIRECTORY.indexOf(member)), username: member.username,
        role: member.role, enrollmentRequired: false });
    }
    const role = username.toUpperCase() as Role;
    if (!DEMO_ROLES.includes(role)) return json({ error: "Invalid credentials" }, 401);
    return json({ token: tokenFor(role), username: username.toLowerCase(), role, enrollmentRequired: false });
  }

  const role = roleFromAuthorization(headers.get("authorization"));
  if (!role) return json({ error: "Unauthorized" }, 401);
  if (!allowed(path, method, role)) return json({ error: "Forbidden", detail: "Your role does not have access to this area." }, 403);

  if (path === "/api/me")
  {
    const member = staffFromAuthorization(headers.get("authorization"));
    return json({ username: member?.username ?? role.toLowerCase(), role: accessRole(role), designation: role,
      ...(member && { name: member.name, title: member.title }) });
  }
  if (path.startsWith("/api/auth/sessions") && method === "DELETE") return new Response(null, { status: 204 });
  if (path === "/api/auth/sessions") return json([{ id: "demo-session", current: true, created_at: daysAgo(0),
    expires_at: new Date(now + 8 * 3_600_000).toISOString() }]);
  if (path === "/api/auth/mfa/status") return json({ enabled: true, enrollmentPending: false, recoveryCodesRemaining: 8, required: false });
  if (path === "/api/auth/mfa/passkeys") return json({ enabled: true, keys: [] });
  if (path === "/api/auth/devices") return json([{ id: "d0000000-0000-4000-8000-0000000000aa", name: "Windows · Chrome",
    browser: "Chrome", os: "Windows", mobile: false, status: "APPROVED", enrolled_at: daysAgo(10), decided_at: daysAgo(9),
    activated_at: daysAgo(9), last_used_at: daysAgo(0), expires_at: new Date(now + 20 * 86_400_000).toISOString() }]);
  if (path === "/api/costs/commissions/access") return json({ allowed: FULL_ACCESS.has(role) });
  if (/^\/api\/(enterprise\/)?documents\/metrics$/.test(path))
    return json(vaultMetrics());
  if (/^\/api\/(enterprise\/)?documents\/folders$/.test(path) && method === "GET") return json(vaultFolders);
  if (/^\/api\/(enterprise\/)?documents$/.test(path))
  {
    const folder = url.searchParams.get("folderId"), q = (url.searchParams.get("q") ?? "").toLowerCase();
    const match = (key: string) =>
    { const v = url.searchParams.get(key); return !v || v === "ALL"; };
    const trash = url.searchParams.get("includeDeleted") === "true";
    const items = vaultDocs.filter(d => Boolean(d.deletedAt) === trash && (!folder || d.folderId === folder) && String(d.fileName).toLowerCase().includes(q)
      && ["department", "entityType", "classification"].every(k => match(k) || d[k] === url.searchParams.get(k)));
    return json({ items, total: items.length, page: 0, size: 20 });
  }
  const docPath = path.match(/^\/api\/(?:enterprise\/)?documents\/([0-9a-f-]{36})(?:\/(token|versions|audit|restore|permanent))?$/);
  const vaultDoc = docPath && vaultDocs.find(d => d.id === docPath[1]);
  if (/^\/api\/(enterprise\/)?documents\/upload$/.test(path) && method === "POST")
  {
    let input: Row = {};
    try
    { input = JSON.parse(String(init.body ?? "{}")); } catch
    {                    }
    const fileName = String(input.fileName ?? "").trim().slice(0, 200), base64 = String(input.contentBase64 ?? "");

    const inBrowser = input.storage === "browser";
    if (!fileName || (!base64 && !inBrowser)) return json({ error: "Choose a file to upload." }, 400);
    let bytes: Uint8Array<ArrayBuffer> | null = null;
    if (!inBrowser)
    {
      try
      { bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0)); } catch
      { return json({ error: "The file could not be read." }, 400); }
      if (bytes.length > 3 * 1024 * 1024) return json({ error: "Demo uploads are limited to 3 MB per file." }, 413);
    }
    const size = bytes ? bytes.length : Math.max(0, Math.floor(Number(input.sizeBytes) || 0));
    const checksum = bytes ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("")
      : /^[0-9a-f]{64}$/.test(String(input.checksumSha256)) ? String(input.checksumSha256) : "";
    const at = new Date().toISOString(), user = role.toLowerCase();
    const doc: Row = { id: crypto.randomUUID(), folderId: input.folderId || null, department: String(input.department || "GLOBAL"),
      entityType: String(input.entityType || "GENERAL"), entityId: null, fileName, contentType: String(input.contentType || "application/octet-stream"),
      sizeBytes: size, checksumSha256: checksum, storage: inBrowser ? "browser" : "server", classification: String(input.classification || "INTERNAL"), versionCount: 1,
      isQuarantined: false, quarantineReason: null, uploadedBy: user, createdAt: at, updatedAt: at, updatedBy: user, deletedAt: null };
    vaultDocs.unshift(doc);
    if (bytes) vault.files.set(String(doc.id), { bytes, contentType: String(doc.contentType) });
    return json(doc, 201);
  }
  if (docPath && !vaultDoc) return json({ error: "Document not found" }, 404);
  if (vaultDoc && docPath[2] === "token" && method === "POST")
    return json({ token: tokenFor_(vaultDoc.id), expiresAt: new Date(now + 15 * 60_000).toISOString() });
  if (vaultDoc && docPath[2] === "versions" && method === "GET")
    return json(Array.from({ length: Number(vaultDoc.versionCount) }, (_, i) => ({ id: `${vaultDoc.id}-v${i + 1}`, documentId: vaultDoc.id,
      versionNumber: Number(vaultDoc.versionCount) - i, fileName: vaultDoc.fileName, contentType: vaultDoc.contentType,
      sizeBytes: vaultDoc.sizeBytes, checksumSha256: vaultDoc.checksumSha256, createdBy: vaultDoc.uploadedBy,
      createdAt: i === 0 ? vaultDoc.updatedAt : vaultDoc.createdAt, comment: i === Number(vaultDoc.versionCount) - 1 ? "Initial upload" : "Revised copy" })));
  if (vaultDoc && docPath[2] === "audit" && method === "GET")
    return json([["UPLOAD", "Uploaded to the vault", vaultDoc.createdAt], ["VIEW", "Opened in the browser viewer", vaultDoc.updatedAt]]
      .map(([action, detail, createdAt], i) => ({ id: `${vaultDoc.id}-a${i}`, documentId: vaultDoc.id,
        actor: i ? role.toLowerCase() : vaultDoc.uploadedBy, action, detail, createdAt })).reverse());
  if (vaultDoc && !docPath[2] && method === "DELETE")
  { vaultDoc.deletedAt = new Date().toISOString(); return new Response(null, { status: 204 }); }
  if (vaultDoc && docPath[2] === "restore" && method === "POST")
  { vaultDoc.deletedAt = null; return json(vaultDoc); }
  if (vaultDoc && docPath[2] === "permanent" && method === "DELETE")
  {
    vaultDocs.splice(vaultDocs.indexOf(vaultDoc), 1);
    vault.files.delete(String(vaultDoc.id));
    return new Response(null, { status: 204 });
  }
  if (path === "/api/security/devices") return json({ mode: "ENFORCE", devices: [
    ["bd", "BD", "Windows · Chrome", "Chrome", "Windows", "PENDING_APPROVAL", 0],
    ["finance", "FINANCE", "macOS · Safari", "Safari", "macOS", "APPROVED", 1],
    ["logistics", "LOGISTICS", "Windows · Edge", "Edge", "Windows", "APPROVED", 1],
    ["sourcing", "SOURCING", "Android · Chrome", "Chrome", "Android", "SUSPENDED", 0],
  ].map(([username, r, name, browser, os, status, sessions], i) => ({
    id: `d0000000-0000-4000-8000-00000000000${i}`, staff_id: `a0000000-0000-4000-8000-00000000000${i}`, username, role: r, name,
    browser, os, mobile: os === "Android", status, enrolled_at: daysAgo(10 - i), decided_at: status === "PENDING_APPROVAL" ? null : daysAgo(9 - i),
    decided_by: status === "PENDING_APPROVAL" ? null : "it", decision_reason: null, activated_at: status === "APPROVED" ? daysAgo(9 - i) : null,
    last_used_at: status === "APPROVED" ? daysAgo(0) : null, expires_at: status === "APPROVED" ? new Date(now + 20 * 86_400_000).toISOString() : null,
    active_sessions: sessions })) });
  if (path === "/api/security/device-policy")
    return json({ max_devices: 3, trust_days: 30, idle_minutes: 30, allow_mobile: false, version: 1 });
  if (path === "/api/rfqs/stats") return json({ total: 7, NEW: 3, SOURCING: 2, READY_FOR_QUOTE: 1, CLOSED: 1 });
  if (path === "/api/partner-intelligence/overview")
    return json(partnerOverview());
  if (path === "/api/alerts") return json({ ...overview(role, "personal").alerts, timezone: "UTC" });
  if (path === "/api/workspace/overview") return json(overview(role, url.searchParams.get("scope") || "personal"));
  if (path === "/api/dashboard") return json({ customers: customers.length, suppliers: suppliers.length, rfqs: 7 });
  if (path === "/api/staff/options")
    return json(EVERY_ROLE.map((r, i) => ({ id: `a0000000-0000-4000-8000-00000000000${i}`, username: r.toLowerCase(), role: r })));
  if (path === "/api/staff" && method === "GET")
    return page(EVERY_ROLE.map((r, i) => ({ id: `a0000000-0000-4000-8000-00000000000${i}`, username: r.toLowerCase(), role: r,
      full_name: `${r.charAt(0)}${r.slice(1).toLowerCase()} Demo`, email: `${r.toLowerCase()}@shl.demo`,
      enabled: true, created_at: daysAgo(30), password_changed_at: daysAgo(30) })), url);
  if (/^\/api\/security\/staff\/[^/]+\/device-setup-code$/.test(path) && method === "POST")
  {
    if (!["ADMIN", "IT"].includes(role))
      return json({ error: "Only the IT team can issue setup codes" }, 403);
    const letters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    const pick = () => Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
    return json({ code: `SHL-${pick()}-${pick()}`, expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      username: "staff member" });
  }

  if (method !== "GET")
  {
    if (path === "/api/customers" || path === "/api/suppliers")
    {
      let input: Row = {};
      try
      { input = JSON.parse(String(init.body ?? "{}")); } catch
      {                    }
      const row = { id: crypto.randomUUID(), name: String(input.name ?? "New contact"), email: input.email ?? null,
        phone: input.phone ?? null, country: input.country ?? null, createdAt: new Date().toISOString() };
      (path === "/api/customers" ? customers : suppliers).unshift(row);
      return json(row, 201);
    }
    return json({ error: "Read-only demo", detail: "Changes are not saved in the demo." }, 409);
  }

  if (path === "/api/customers") return page(customers, url);
  if (path === "/api/products/categories") return json(categories);
  if (path === "/api/products") return page(products, url);
  if (path === "/api/rfqs") return page(rfqs, url);
  const offerMatch = path.match(/^\/api\/rfqs\/([^/]+)\/offers$/);
  if (offerMatch && method === "GET")
  { const rfq = rfqs.find(r => r.id === offerMatch[1]); return json(rfq ? offersFor(rfq) : []); }
  if (method === "GET")
  {
    const sample: Record<string, Row[]> = { "/api/commerce/quotes": quotes, "/api/commerce/orders": orders,
      "/api/commerce/purchase-orders": purchaseOrders, "/api/logistics/shipments": shipmentConsignee, "/api/entities": entities, "/api/logistics/consignees": consignees,
           "/api/partner-intelligence/partners": partners, "/api/costs/profitability": profitability, "/api/finance/invoices": invoices,
      "/api/tasks": tasks, "/api/audit": auditEvents, "/api/growth/leads": leads, "/api/growth/projects": projects,
      "/api/costs/expenses": expenses, "/api/costs/commissions": commissions };
    if (path === "/api/growth/leads/workload") return json([["bd", 4], ["management", 1]].map(([u, n], i) =>
      ({ id: uid("a0000000-0000", i + 4), username: u, role: String(u).toUpperCase(), active_leads: n })));
    if (/^\/api\/(enterprise\/)?access-control\/users$/.test(path))
      return json(EVERY_ROLE.map((r, i) => ({ id: uid("a0000000-0000", i), username: r.toLowerCase(), role: r, enabled: true,
        override_count: 0, effective_count: FULL_ACCESS.has(r) || r === "ADMIN" ? 48 : 14 + i, created_at: daysAgo(30) })));
    const partnerMatch = path.match(/^\/api\/partner-intelligence\/partners\/([^/]+)$/);
    const partner = partnerMatch && partners.find(p => p.id === partnerMatch[1]);
    if (partner) return json(partnerDetail(partner));
    const contactMatch = path.match(/^\/api\/entities\/([^/]+)\/contacts$/);
    if (contactMatch) return page(contactsFor(contactMatch[1]), url);
    if (path === "/api/mail/overview") return json({ mailboxes: mailboxes.length, sent: 117, received: 168,
      notViewed: mailboxes.reduce((n, m) => n + Number(m.not_viewed_count), 0), viewed: 276, syncFailures: 0, deliveryNotices: 0,
      lastSuccessfulSyncAt: daysAgo(0), deliveryStatusAvailable: false });
    if (path === "/api/mail/access") return json({ canMonitor: FULL_ACCESS.has(role), canConfigure: FULL_ACCESS.has(role),
      canManageTeam: FULL_ACCESS.has(role), ownedMailboxes: 0 });
    if (path === "/api/mail/mailboxes") return json(mailboxes);
    if (path === "/api/mail/messages") return json({ items: mailItems, page: 0, size: 25, total: mailItems.length });
    if (sample[path]) return page(sample[path], url);
    if (path === "/api/finance/summary") return json({ receivables: outstanding("RECEIVABLE"), payables: outstanding("PAYABLE") });
  }
  if (LIST_ENDPOINTS.some(r => r.test(path))) return json([]);
  const detail = path.match(/^\/api\/(customers|suppliers|rfqs|products)\/([^/]+)$/);
  if (detail)
  {
    const rows = { customers, suppliers, rfqs, products }[detail[1] as "customers"]!;
    const row = rows.find(r => r.id === detail[2]);
    if (!row) return json({ error: "Not found" }, 404);
    return json(detail[1] === "products" ? { product: row, specifications: [], applications: [], configurations: [], marketNotes: [],
      documents: [], suppliers: [] } : row);
  }
  if (path === "/api/suppliers") return page(suppliers, url);
  return page([], url);
}

/** Routes fetches aimed at API_INTERNAL_URL to the demo backend when SHL_DEMO_MODE=1. */
export function installDemoBackend()
{
  if (process.env.SHL_DEMO_MODE !== "1") return;
  const base = (process.env.API_INTERNAL_URL ||= "http://demo-backend.internal").replace(/\/+$/, "");
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) =>
  {
    const target = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!target.startsWith(base + "/")) return realFetch(input, init);
    const request = input instanceof Request ? input : null;
    return demoBackend(new URL(target.slice(base.length), "http://demo"), {
      method: init?.method ?? request?.method,
      headers: init?.headers ?? request?.headers,
      body: init?.body ?? undefined,
    });
  };
}
