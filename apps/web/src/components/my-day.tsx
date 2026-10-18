"use client";
import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  AlertTriangle, ArrowRight, ArrowUp, ArrowUpRight, CalendarDays, ChevronRight, CircleCheck, Clock, CloudUpload,
  FilePlus, FileText, Inbox, Info, Layers, ListChecks, RefreshCw, ShoppingCart, Store, Truck, Zap
} from "lucide-react";
import type { Overview } from "./nexus-overview";
import { useWorkspaceIdentity } from "./workspace-identity";
import { visibleNavigation } from "@/lib/operations-navigation";
import "./my-day.css";

type Item = Overview["priorities"][number];
type Tab = "tasks" | "rfqs" | "approvals" | "shipments";

const fullDate = (value: string | null) => value
  ? new Date(value.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })
  : "Not scheduled";

function isoWeek(value: string)
{
  const date = new Date(value.slice(0, 10) + "T12:00:00Z");
  const dayNumber = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dayNumber + 3);
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((date.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

/** Priority is derived from the due date only; the source records carry no priority field. */
function priorityOf(dueDate: string | null, today: string): "High" | "Medium" | "Low"
{
  if (!dueDate) return "Low";
  if (dueDate <= today) return "High";
  const days = (Date.parse(dueDate) - Date.parse(today)) / 86400000;
  return days <= 3 ? "Medium" : "Low";
}

const typeLabel = (stage: string) =>
  stage === "rfq" ? "RFQ" : stage === "inquiry" ? "Lead" : stage === "tasks" ? "Task" : stage.replaceAll("_", " ");

const noSubscription = () => () =>
{};
const localHour = () => new Date().getHours();
const serverHour = () => null;

const statusLabel = (status: string) => status.replaceAll("_", " ").toLowerCase().replace(/^\w/, c => c.toUpperCase());
const statusTone = (status: string) =>
{
  const s = status.toUpperCase();
  if (/(PROGRESS|TRANSIT|REVIEW)/.test(s)) return "blue";
  if (/(BOOKED|PENDING|DRAFT|AWAIT)/.test(s)) return "violet";
  if (/(CONFIRMED|DONE|COMPLETE|DELIVERED|APPROVED)/.test(s)) return "green";
  if (/(OVERDUE|BLOCKED|REJECT|DELAY|EXCEPTION)/.test(s)) return "red";
  return "green";
};

export function MyDay({ data, error, loading, onRefresh }:
{ data: Overview | null; error: string; loading: boolean; onRefresh: () => void })
{
  const { staff, commissionAccess } = useWorkspaceIdentity();
  const [tab, setTab] = useState<Tab>("tasks");
  const [expanded, setExpanded] = useState(false);
  const today = data?.asOfUtc ?? new Date().toISOString().slice(0, 10);
  const hour = useSyncExternalStore(noSubscription, localHour, serverHour);
  const greeting = hour === null ? "Welcome" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const name = staff?.username ? staff.username.charAt(0).toUpperCase() + staff.username.slice(1) : "there";

  const allowed = useMemo(() => new Set(visibleNavigation(staff?.role, commissionAccess).flatMap(g => g.items.map(i => i.href))), [staff?.role, commissionAccess]);

  const rows: Record<Tab, Item[]> = {
    tasks: data?.priorities ?? [],
    rfqs: data?.priorities.filter(i => i.stage === "rfq") ?? [],
    approvals: data?.approvals ?? [],
    shipments: data?.shipments ?? []
  };
  const tabs:
  { key: Tab; label: string; icon: typeof ListChecks; href: string }[] = [
    { key: "tasks", label: "My Tasks", icon: ListChecks, href: "/workspace/enterprise/tasks" },
    { key: "rfqs", label: "RFQs", icon: Layers, href: "/workspace/rfqs" },
    { key: "approvals", label: "Approvals", icon: CircleCheck, href: "/workspace/alerts" },
    { key: "shipments", label: "Shipments", icon: Truck, href: "/workspace/shipments/line" }
  ];
  const activeTab = tabs.find(t => t.key === tab)!;

  const metric = (key: string) => data?.metrics.find(m => m.key === key);
  const inTransit = data?.shipments.filter(s => /TRANSIT/i.test(s.status)).length ?? 0;
  const highApprovals = data?.approvals.filter(a => priorityOf(a.dueDate, today) === "High").length ?? 0;
  const cards = [
    { key: "tasks", label: "My Tasks", icon: FileText, tone: "blue", value: metric("tasks")?.value, href: metric("tasks")?.href ?? "/workspace/enterprise/tasks", hint: <><ArrowUp size={13} /> {data?.alerts.dueToday ?? 0} due today</>, hintTone: "green" },
    { key: "rfqs", label: "Open RFQs", icon: Layers, tone: "violet", value: metric("rfqs")?.value, href: metric("rfqs")?.href ?? "/workspace/rfqs", hint: <><ArrowUp size={13} /> {metric("inquiries")?.value ?? 0} active leads</>, hintTone: "green" },
    { key: "approvals", label: "Pending Approvals", icon: CircleCheck, tone: "orange", value: metric("approvals")?.value ?? data?.approvals.length, href: metric("approvals")?.href ?? "/workspace/alerts", hint: <>{highApprovals} high priority</>, hintTone: "red" },
    { key: "shipments", label: "Active Shipments", icon: Truck, tone: "green", value: data?.logistics?.active ?? data?.pipeline.find(p => p.key === "shipment")?.count ?? data?.shipments.length, href: "/workspace/shipments/line", hint: <><ArrowUp size={13} /> {inTransit} in transit</>, hintTone: "green" }
  ];

  const dueToday = (data?.alerts.items ?? []).filter(a => a.dueDate <= today);
  const quick = [
    { label: "New RFQ", href: "/workspace/rfqs?create=1", gate: "/workspace/rfqs", icon: FilePlus, tone: "blue" },
    { label: "New Order", href: "/workspace/enterprise/orders", gate: "/workspace/enterprise/orders", icon: ShoppingCart, tone: "violet" },
    { label: "Add Supplier", href: "/workspace?view=suppliers&create=1", gate: "/workspace?view=suppliers", icon: Store, tone: "green" },
    { label: "Upload Document", href: "/workspace/enterprise/documents", gate: "/workspace/enterprise/documents", icon: CloudUpload, tone: "sky" }
  ].filter(q => allowed.has(q.gate));

  const list = rows[tab];
  return <main className="md-page">
    <header className="md-heading">
      <span className="md-heading-icon"><CalendarDays size={30} /></span>
      <div><h1>My Day</h1><p>Your priority tasks, approvals and updates for today</p></div>
      <div className="md-heading-actions">
        <span className="md-utc" title="Dates follow the UTC business day"><Clock size={17} /> All times in UTC <Info size={15} /></span>
        <button className="md-icon-button" onClick={onRefresh} disabled={loading} aria-label="Refresh My Day"><RefreshCw size={18} className={loading ? "nx-spin" : ""} /></button>
      </div>
    </header>

    {error && <div className="nx-error" role="alert"><AlertTriangle size={18} /><span>{error}</span><button onClick={onRefresh}>Retry overview</button></div>}

    <div className="md-layout">
      <div className="md-main">
        <section className="md-hero" aria-label="Greeting">
          <div><h2>{greeting}, {name}</h2><p>Here&apos;s what needs your attention today.</p></div>
        </section>

        <section className="md-kpis" aria-label="Today at a glance">
          {cards.map(card =>
          {
            const Icon = card.icon;
            return <Link key={card.key} href={card.href} className={"nx-kpi md-kpi md-tone-" + card.tone}>
              <span className="md-kpi-icon"><Icon size={26} /></span>
              <span className="md-kpi-copy"><span>{card.label}</span><strong>{loading || card.value == null ? "—" : card.value.toLocaleString()}</strong>
                <small className={"md-hint-" + card.hintTone}>{data ? card.hint : loading ? "Loading…" : "Unavailable"}</small></span>
              <ChevronRight size={20} className="md-kpi-arrow" />
            </Link>;
          })}
        </section>

        <section className="md-card md-work nx-priority" aria-label="Your work">
          <div className="md-tabs" role="tablist" aria-label="Work lists">
            {tabs.map(t =>
            { const Icon = t.icon; return <button key={t.key} role="tab" id={"md-tab-" + t.key} aria-controls="md-tabpanel" aria-selected={tab === t.key} onClick={() =>
            { setTab(t.key); setExpanded(false); }}><Icon size={18} /> {t.label} ({data ? rows[t.key].length : "—"})</button>; })}
          </div>
          <div id="md-tabpanel" role="tabpanel" aria-labelledby={"md-tab-" + tab} className="md-table-wrap">
            {loading && !data ? <p className="md-empty" role="status">Loading your work…</p>
              : !data ? <p className="md-empty"><AlertTriangle size={22} /> Priority data unavailable. Retry the overview to see current work.</p>
              : list.length === 0 ? <p className="md-empty"><Inbox size={22} /> Nothing in {activeTab.label.toLowerCase()} right now.</p>
              : <table className="md-table md-work-table">
                <thead><tr><th>{tab === "shipments" ? "Shipment" : "Task"}</th><th>Type</th><th>Priority</th><th>{tab === "shipments" ? "ETA" : "Due Date"}</th><th>Status</th><th><span className="md-sr">Open</span></th></tr></thead>
                <tbody>{list.slice(0, expanded ? list.length : 5).map(item =>
                {
                  const priority = priorityOf(item.dueDate, today);
                  return <tr key={item.stage + item.id}>
                    <td><Link href={item.url} className="md-task"><strong>{item.title}</strong><small>{item.reference}</small></Link></td>
                    <td><span className={"md-pill md-type-" + (tab === "shipments" ? "shipment" : tab === "approvals" ? "approval" : item.stage)}>{tab === "shipments" ? "Shipment" : tab === "approvals" ? "Approval" : typeLabel(item.stage)}</span></td>
                    <td><span className={"md-pill md-prio-" + priority.toLowerCase()}>{priority}</span></td>
                    <td className="md-date">{fullDate(item.dueDate)}</td>
                    <td><span className={"md-pill md-status md-s-" + statusTone(item.status)}>{statusLabel(item.status)}</span></td>
                    <td><span className="md-row-open" aria-hidden="true"><ArrowUpRight size={17} /></span></td>
                  </tr>;
                })}</tbody>
              </table>}
          </div>
          {data && list.length > 5 && <button type="button" className="md-view-all md-pad md-expand" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
            {expanded ? "Show fewer" : `Show all ${list.length} snapshot records`}</button>}
          <Link className="md-view-all md-pad" href={activeTab.href}>View all {activeTab.label.toLowerCase()} <ArrowRight size={16} /></Link>
        </section>

        <div className="md-bottom">
          <section className="md-card">
            <div className="md-card-head"><h2><Truck size={24} /> Latest Shipments</h2><Link className="md-view-all" href="/workspace/shipments/line">View all <ArrowRight size={16} /></Link></div>
            {data?.shipments.length ? <div className="md-table-wrap"><table className="md-table md-ship-table">
              <thead><tr><th>Shipment</th><th>Route</th><th>ETA</th><th>Status</th></tr></thead>
              <tbody>{data.shipments.slice(0, 3).map(s => <tr key={s.id}>
                <td><Link href={s.url} className="md-link">{s.reference}</Link></td>
                <td>{s.context}</td><td className="md-date">{fullDate(s.dueDate)}</td>
                <td><span className={"md-pill md-status md-s-" + statusTone(s.status)}>{statusLabel(s.status)}</span></td>
              </tr>)}</tbody></table></div>
              : <p className="md-empty">{loading ? "Loading shipments…" : !data ? "Shipment data unavailable" : "No active shipments in your view."}</p>}
          </section>
          <section className="md-card">
            <div className="md-card-head"><h2><span className="md-pulse" aria-hidden="true">⌁</span> Recent Updates</h2><Link className="md-view-all" href="/workspace/enterprise/tasks">View all <ArrowRight size={16} /></Link></div>
            {data?.activity?.length ? <ul className="md-updates">{data.activity.slice(0, 4).map((a, i) => <li key={a.id}>
              <span className={"md-dot " + (i === 0 ? "md-dot-green" : "md-dot-blue")} />
              <Link href={a.url}>{a.title}{a.status ? <> moved to {statusLabel(a.status)}</> : null}</Link>
              <time>{fullDate(a.dueDate)}</time>
            </li>)}</ul> : <p className="md-empty">{loading ? "Loading updates…" : !data ? "Task data unavailable" : "No recent updates yet."}</p>}
          </section>
        </div>
      </div>

      <aside className="md-side">
        <section className="md-card md-date-card">
          <CalendarDays size={34} />
          <div><strong>{new Date(today + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</strong>
            <span>Week {isoWeek(today)} <i /> {data ? `${data.alerts.dueToday} ${data.alerts.dueToday === 1 ? "task" : "tasks"} due today` : "Loading…"}</span></div>
        </section>

        <section className="md-card md-quick">
          <h2><Zap size={24} /> Quick Actions</h2>
          <div className="md-quick-grid">{quick.map(q =>
          { const Icon = q.icon; return <Link key={q.label} href={q.href} className={"md-quick-" + q.tone}><Icon size={30} /><span>{q.label}</span></Link>; })}</div>
          {quick.length === 0 && <p className="md-empty">No quick actions for your role.</p>}
        </section>

        <section className="md-card md-due">
          <div className="md-card-head"><h2><Clock size={24} /> Due Today ({data ? dueToday.length : "—"})</h2><Link className="md-view-all" href="/workspace/alerts">View all <ArrowRight size={16} /></Link></div>
          {dueToday.length ? <ul>{dueToday.slice(0, 5).map((a, i) =>
          {
            const level = a.urgency === "OVERDUE" ? "High" : "Medium";
            return <li key={a.source + a.reference + i}><Link href={a.url}><span className="md-box" aria-hidden="true" /><span className="md-due-title">{a.title}</span><span className={"md-pill md-prio-" + level.toLowerCase()}>{a.urgency === "OVERDUE" ? "Overdue" : level}</span></Link></li>;
          })}</ul> : <p className="md-empty">{loading ? "Loading…" : !data ? "Alert data unavailable" : "Nothing due today. Nice work."}</p>}
        </section>
      </aside>
    </div>
  </main>;
}
