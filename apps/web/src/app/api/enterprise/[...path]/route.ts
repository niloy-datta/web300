import { NextResponse } from "next/server";
import { sameOrigin, sessionAuthorization } from "@/lib/session";

type Context =
{ params: Promise<
{ path: string[] }> };
const id = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const regex = (pattern: string) => new RegExp("^" + pattern + "$");
const paths: Record<string, RegExp[]> = {
  GET: [
    regex("commerce/(quotes|orders|purchase-orders)(/" + id + ")?"),
    regex("commerce/line-quotes(/" + id + ")?"),
    regex("commerce/line-quotes/" + id + "/documents/(quotation|preview|proforma-draft)\\.pdf"),
    regex("commerce/line-orders(/" + id + ")?"),
    regex("commerce/line-orders/purchase-orders/" + id),
    regex("commerce/line-orders/purchase-orders/" + id + "/reconciliation"),
    regex("commerce/line-orders/purchase-orders/" + id + "/production"),
    regex("commerce/line-orders/purchase-orders/" + id + "/production/" + id + "/events"),
    regex("logistics/shipments(/" + id + "(/milestones)?)?"),
    regex("logistics/line-shipments(/" + id + ")?"),
    regex("logistics/line-shipments/eligible-purchase-orders"),
    regex("logistics/line-shipments/" + id + "/documents"),
    regex("logistics/line-shipments/" + id + "/exceptions"),
    regex("logistics/line-shipments/" + id + "/exceptions/" + id + "/events"),
    regex("logistics/consignees(/" + id + ")?"),
    regex("entities(/" + id + "(/contacts)?)?"),
    regex("finance/(invoices(/" + id + "(/payments)?)?|summary)"),
    regex("finance/line-billing(/" + id + ")?"),
    regex("finance/line-billing/eligible-orders"),
    regex("dedup/candidates"),
    regex("tasks"), regex("staff"), regex("staff/options"), regex("audit"),
    regex("mail/overview"), regex("mail/mailboxes"), regex("mail/messages"),
    regex("mail/messages/" + id), regex("mail/messages/" + id + "/content"), regex("mail/audit"),
    regex("mail/access"), regex("mail/team"), regex("mail/my/mailboxes"), regex("mail/my/messages"),
    regex("access-control/(permissions|users|audit)"),
    regex("access-control/users/" + id + "/overrides"),
    regex("documents/folders"),
    regex("documents/folders/" + id + "/breadcrumbs"),
    regex("documents(/" + id + ")?"),
    regex("documents/" + id + "/versions"),
    regex("documents/" + id + "/shares"),
    regex("documents/" + id + "/audit"),
    regex("documents/audit"),
    regex("documents/metrics"),
    regex("documents/entities/[a-zA-Z0-9_-]+/" + id),
    regex("documents/download/[a-zA-Z0-9]+")
  ],
  POST: [
    regex("commerce/(quotes|orders|purchase-orders)"),
    regex("commerce/line-quotes"),
    regex("commerce/line-quotes/" + id + "/(submit|review)"),
    regex("commerce/line-orders"),
    regex("commerce/line-orders/" + id + "/purchase-orders"),
    regex("commerce/line-orders/purchase-orders/" + id + "/production"),
    regex("logistics/shipments"), regex("logistics/consignees"), regex("finance/invoices"),
    regex("finance/line-billing"),
    regex("logistics/line-shipments"),
    regex("logistics/line-shipments/" + id + "/exceptions"),
    regex("entities(/" + id + "/contacts)?"),
    regex("finance/invoices/" + id + "/payments"),
    regex("tasks"), regex("staff"), regex("staff/password"),
    regex("staff/" + id + "/password-reset"),
    regex("mail/messages/" + id + "/views"), regex("mail/mailboxes"),
    regex("mail/mailboxes/" + id + "/sync"), regex("mail/mailboxes/" + id + "/test-connection"),
    regex("mail/team"),
    regex("access-control/users/" + id + "/overrides"),
    regex("documents/folders"),
    regex("documents/upload"),
    regex("documents/" + id + "/versions"),
    regex("documents/" + id + "/token"),
    regex("documents/" + id + "/share"),
    regex("documents/" + id + "/restore")
  ],
  PUT: [
    regex("mail/mailboxes/" + id + "/owner"),
    regex("documents/folders/" + id),
    regex("documents/folders/" + id + "/move"),
    regex("documents/" + id + "/move")
  ],
  PATCH: [
    regex("commerce/(quotes|orders|purchase-orders)/" + id + "/status"),
    regex("commerce/line-orders/" + id + "/status"),
    regex("commerce/line-orders/purchase-orders/" + id + "/status"),
    regex("commerce/line-orders/purchase-orders/" + id + "/production/" + id + "/status"),
    regex("logistics/shipments/" + id + "/status"),
    regex("logistics/line-shipments/" + id + "/status"),
    regex("logistics/line-shipments/" + id + "/exceptions/" + id + "/resolve"),
    regex("logistics/line-shipments/" + id + "/documents/(COMMERCIAL_INVOICE|PACKING_LIST|TRANSPORT_DOCUMENT|CERTIFICATE_OF_ORIGIN|INSURANCE_CERTIFICATE)"),
    regex("logistics/shipments/" + id + "/consignee"),
    regex("logistics/consignees/" + id),
    regex("entities/" + id + "(/contacts/" + id + ")?"),
    regex("finance/invoices/" + id + "/status"),
    regex("finance/line-billing/" + id + "/review"),
    regex("tasks/" + id + "/status"),
    regex("staff/" + id + "/access"),
    regex("staff/" + id + "/profile")
  ],
  DELETE: [
    regex("mail/team/" + id),
    regex("access-control/users/" + id + "/overrides/[a-zA-Z0-9._-]+"),
    regex("documents/folders/" + id),
    regex("documents/" + id + "/shares/" + id),
    regex("documents/" + id),
    regex("documents/" + id + "/permanent")
  ]
};

async function relay(request: Request, context: Context)
{
  const { path } = await context.params;
  const target = path.join("/");
  const method = request.method;
  if (!paths[method]?.some(pattern => pattern.test(target)))
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (method !== "GET" && !sameOrigin(request))
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  const authorization = await sessionAuthorization();
  const isPublicTokenDownload = target.startsWith("documents/download/");
  if (!authorization && !isPublicTokenDownload)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const incoming = new URL(request.url);
  const query = new URLSearchParams();
  for (const key of ["page", "size", "q", "customerId", "rfqId", "entity", "salesOrderId",
    "mailboxId", "direction", "viewed", "from", "to", "limit", "decision", "actor",
    "folderId", "department", "entityType", "entityId", "classification", "includeDeleted", "departmentScope"])
    {
    const value = incoming.searchParams.get(key);
    if (value !== null) query.set(key, value.slice(0, 120));
  }
  try
  {
    const body = method === "GET" ? undefined : await request.text();
    const isFileUpload = target === "documents/upload" || target.endsWith("/versions");
    const maxBody = isFileUpload ? 35 * 1024 * 1024 : 16_384;
    if (body && body.length > maxBody)
      return NextResponse.json({ error: "Request too large" }, { status: 413 });
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (authorization)
    {
      headers["authorization"] = authorization;
    }
    const upstream = await fetch(
      process.env.API_INTERNAL_URL + "/api/" + target + (query.size ? "?" + query : ""),
      { method, headers,
        body, cache: "no-store", signal: AbortSignal.timeout(isFileUpload ? 60_000 : 15_000) }
    );


    if ([204, 205, 304].includes(upstream.status))
      return new NextResponse(null, { status: upstream.status, headers: { "cache-control": "no-store" } });
    const contentType = upstream.headers.get("content-type") || "";
    if (upstream.ok && (!contentType.includes("application/json") || target.endsWith(".pdf") || target.includes("/download/")))
    {
      const buffer = await upstream.arrayBuffer();
      const contentDisposition = upstream.headers.get("content-disposition") || 'inline; filename="document"';
      return new NextResponse(buffer, {
        status: upstream.status,
        headers: {
          "content-type": contentType || "application/octet-stream",
          "content-disposition": contentDisposition,
          "cache-control": "no-store",
          "x-content-type-options": "nosniff"
        }
      });
    }
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    });
  } catch
  {
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  }
}
export const GET = relay;
export const POST = relay;
export const PUT = relay;
export const PATCH = relay;
export const DELETE = relay;
