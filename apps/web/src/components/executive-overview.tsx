"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight, ArrowUpRight, CheckCircle2,
  ClipboardCheck, Clock3, FileStack, ListTodo, RefreshCw, ShieldCheck,
  Truck, UsersRound, AlertTriangle, Download
} from "lucide-react";
import type { Overview } from "./nexus-overview";

type Props =
{
  data: Overview | null;
  error: string;
  loading: boolean;
  period: string;
  setPeriod: (period: string) => void;
  onRefresh: () => void;
};

const dateLabel = (value: string | null) => value
  ? new Date(value.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" })
  : "Not scheduled";

export function ExecutiveOverview({ data, error, loading, period, setPeriod, onRefresh }: Props)
{
  const [department, setDepartment] = useState("ALL");

  const priorities = useMemo(() =>
  {
    return (data?.priorities ?? []).filter(item =>
    {

      if (period === "TODAY")
      {
        if (!item.dueDate || item.dueDate !== data?.asOfUtc) return false;
      } else if (period === "OVERDUE")
      {
        if (!item.dueDate || item.dueDate >= (data?.asOfUtc ?? "")) return false;
      } else if (period === "MONTH")
      {
        if (!item.dueDate || item.dueDate.slice(0, 7) !== data?.asOfUtc.slice(0, 7)) return false;
      }


      if (department === "TRADING" && !["rfq", "inquiry"].includes(item.stage)) return false;
      if (department === "LOGISTICS" && !["shipment", "exception"].includes(item.stage)) return false;
      if (department === "PROCUREMENT" && !["tasks", "order"].includes(item.stage)) return false;

      return true;
    });
  }, [data, period, department]);

  const metric = (key: string) => data?.metrics.find(item => item.key === key);
  const shipmentCount = data?.pipeline.find(item => item.key === "shipment")?.count ?? 0;


  const kpiCards = [
    {
      key: "tasks",
      label: "Open Team Tasks",
      value: metric("tasks")?.value ?? 0,
      href: "/workspace/enterprise/tasks",
      sub: "Assigned across operational units",
      iconClass: "exec-v4-kpi-icon-blue",
      Icon: ListTodo
    },
    {
      key: "inquiries",
      label: "Active Leads",
      value: metric("inquiries")?.value ?? 0,
      href: "/workspace/growth/leads",
      sub: "Qualified client inquiries",
      iconClass: "exec-v4-kpi-icon-green",
      Icon: UsersRound
    },
    {
      key: "rfqs",
      label: "Open RFQs",
      value: metric("rfqs")?.value ?? 0,
      href: "/workspace/rfqs",
      sub: "Sourced line requirements",
      iconClass: "exec-v4-kpi-icon-indigo",
      Icon: FileStack
    },
    {
      key: "approvals",
      label: "Awaiting Review",
      value: metric("approvals")?.value ?? 0,
      href: "/workspace/command-center",
      sub: "Four-eyes commercial approvals",
      iconClass: "exec-v4-kpi-icon-amber",
      Icon: ShieldCheck
    },
    {
      key: "shipments",
      label: "Active Line Shipments",
      value: shipmentCount,
      href: "/workspace/shipments/line",
      sub: "In-transit & booked freight",
      iconClass: "exec-v4-kpi-icon-cyan",
      Icon: Truck
    },
    {
      key: "overdue",
      label: "Overdue Alerts",
      value: data?.alerts.overdue ?? 0,
      href: "/workspace/alerts",
      sub: "From operational alert feed",
      iconClass: "exec-v4-kpi-icon-coral",
      Icon: AlertTriangle
    }
  ];

  interface PipelineStageItem
  {
    key: string;
    label: string;
    count: number;
    href: string;
    pct: number;
  }


  const pipelineStages: PipelineStageItem[] = useMemo(() =>
  {
    const defaultList: PipelineStageItem[] = [
      { key: "inquiry", label: "Inquiries", count: 0, href: "/workspace/growth/leads", pct: 10 },
      { key: "NEW", label: "RFQs", count: 0, href: "/workspace/rfqs", pct: 10 },
      { key: "SOURCING", label: "Sourcing", count: 0, href: "/workspace/rfqs", pct: 10 },
      { key: "READY_FOR_QUOTE", label: "Quotes", count: 0, href: "/workspace/enterprise/line-quotes", pct: 10 },
      { key: "order", label: "Orders", count: 0, href: "/workspace/enterprise/purchase-orders", pct: 10 },
      { key: "shipment", label: "Shipments", count: 0, href: "/workspace/shipments/line", pct: 10 }
    ];

    if (!data?.pipeline) return defaultList;

    const map = new Map(data.pipeline.map(s => [s.key, s.count]));
    const maxVal = Math.max(1, ...data.pipeline.map(s => s.count));

    return defaultList.map(st =>
    {
      const c = map.get(st.key) ?? 0;
      const pct = Math.max(8, Math.round((c / maxVal) * 100));
      return { ...st, count: c, pct };
    });
  }, [data]);


  const featuredShipment = useMemo(() =>
  {
    return data?.shipments?.[0] ?? null;
  }, [data]);

  const logisticsStats = data?.logistics;


  const exportCsv = () =>
  {
    if (!priorities.length) return;
    const rows = [
      ["Reference", "Business matter", "Type", "Company / context", "Owner", "Due date", "Status"],
      ...priorities.map(item => [
        item.reference, item.title, item.stage, item.context, item.owner, item.dueDate ?? "", item.status
      ])
    ];
    const body = rows.map(r => r.map(v => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + body], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `SHL-Executive-Priorities-${data?.asOfUtc ?? "snapshot"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="exec-v4-root">
      {                           }
      <header className="exec-v4-header">
        <div className="exec-v4-title-group">
          <p className="nx-eyebrow">
            <span /> EXECUTIVE COMMAND CENTER
          </p>
          <h1>Executive Command Center</h1>
          <p>Operations overview</p>
          <div className="exec-v4-freshness">
            <i />
            <span>
              {data
                ? `Live operations snapshot · As of ${new Date(data.asOfUtc + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })}`
                : "Awaiting live operations data"}
            </span>
          </div>
        </div>

        <div className="exec-v4-header-actions">
          <select
            className="exec-v4-select"
            aria-label="Department filter"
            value={department}
            onChange={e => setDepartment(e.target.value)}
          >
            <option value="ALL">All Departments</option>
            <option value="TRADING">Trading & Sourcing</option>
            <option value="LOGISTICS">Logistics</option>
            <option value="PROCUREMENT">Procurement</option>
          </select>

          <select
            className="exec-v4-select"
            aria-label="Reporting period"
            value={period}
            onChange={e => setPeriod(e.target.value)}
          >
            <option value="ALL">All current work</option>
            <option value="MONTH">This month</option>
            <option value="TODAY">Due today</option>
            <option value="OVERDUE">Overdue</option>
          </select>

          <button
            type="button"
            className="exec-v4-btn-action"
            onClick={exportCsv}
            disabled={!priorities.length}
            aria-label="Quick Report: Export priority records CSV"
          >
            <Download size={14} />
            <span>Quick Report</span>
          </button>

          <button
            type="button"
            className="exec-v4-btn-icon"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh executive overview"
          >
            <RefreshCw size={15} className={loading ? "nx-spin" : ""} />
          </button>
        </div>
      </header>

      {                  }
      {error && (
        <div className="nx-error" role="alert">
          <AlertTriangle size={18} />
          <span>{error}</span>
          <button type="button" onClick={onRefresh}>
            Retry overview
          </button>
        </div>
      )}

      {                                                       }
      <section className="exec-v4-kpis" aria-label="Executive KPI Metrics">
        {kpiCards.map(kpi => (
          <Link href={kpi.href} className="exec-v4-kpi-card" key={kpi.key} aria-busy={loading}>
            <div className="exec-v4-kpi-top">
              <span className={`exec-v4-kpi-icon-wrap ${kpi.iconClass}`}>
                <kpi.Icon size={18} />
              </span>
              <ArrowUpRight size={15} className="exec-v4-kpi-arrow" />
            </div>
            <div className="exec-v4-kpi-label">{kpi.label}</div>
            <div className="exec-v4-kpi-value">
              {loading ? "—" : kpi.value.toLocaleString()}
            </div>
            <div className="exec-v4-kpi-sub">{kpi.sub}</div>
          </Link>
        ))}
      </section>

      {                                                                      }
      <div className="exec-v4-middle-grid">
        {                               }
        <section className="exec-v4-panel" aria-labelledby="pipeline-heading">
          <div className="exec-v4-panel-head">
            <div className="exec-v4-panel-title">
              <h2 id="pipeline-heading">Operations Pipeline</h2>
              <p>Stage distribution from initial inquiry to delivery</p>
            </div>
            <Link href="/workspace/rfqs" className="exec-v4-link-action">
              <span>View Trading</span>
              <ArrowRight size={13} />
            </Link>
          </div>

          <div className="exec-v4-pipeline-body">
            <div className="exec-v4-pipeline-stages">
              {pipelineStages.map((stage, idx) => (
                <Link href={stage.href} className="exec-v4-stage-col" key={stage.key}>
                  <div className="exec-v4-stage-bar-wrap">
                    <div
                      className="exec-v4-stage-bar"
                      style={{ height: `${stage.pct}%` }}
                    />
                  </div>
                  <div className="exec-v4-stage-count">{loading ? "—" : stage.count}</div>
                  <div className="exec-v4-stage-name">{stage.label}</div>
                  <div className="exec-v4-stage-pct">Stage 0{idx + 1}</div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {                          }
        <section className="exec-v4-panel" aria-labelledby="shipment-watch-heading">
          <div className="exec-v4-panel-head">
            <div className="exec-v4-panel-title">
              <h2 id="shipment-watch-heading">Shipment Watch</h2>
              <p>Active international freight and recorded milestones</p>
            </div>
            <Link href="/workspace/shipments/line" className="exec-v4-link-action">
              <span>View All Shipments</span>
              <ArrowRight size={13} />
            </Link>
          </div>

          <div className="exec-v4-shipment-body">
            <div className="exec-v4-shipment-stats">
              <div className="exec-v4-ship-stat-item">
                <span>Active</span>
                <strong>{loading ? "—" : logisticsStats?.active ?? shipmentCount}</strong>
              </div>
              <div className="exec-v4-ship-stat-item">
                <span>Delayed</span>
                <strong style={{ color: "var(--nx-warning)" }}>
                  {loading ? "—" : logisticsStats?.delayed ?? 0}
                </strong>
              </div>
              <div className="exec-v4-ship-stat-item">
                <span>Exceptions</span>
                <strong style={{ color: "var(--nx-danger)" }}>
                  {loading ? "—" : logisticsStats?.openExceptions ?? 0}
                </strong>
              </div>
            </div>

            {featuredShipment ? (
              <div className="exec-v4-active-shipment-card">
                <div className="exec-v4-active-ship-header">
                  <div className="exec-v4-active-ship-ref">
                    <strong>{featuredShipment.title}</strong>
                    <small>{featuredShipment.reference} · {featuredShipment.context}</small>
                  </div>
                  <span className={`exec-v4-badge ${featuredShipment.status === "DELIVERED" ? "exec-v4-badge-green" : "exec-v4-badge-cyan"}`}>
                    {featuredShipment.status.replaceAll("_", " ")}
                  </span>
                </div>

                {                                  }
                <div className="exec-v4-timeline">
                  <div className="exec-v4-timeline-step">
                    <div className="exec-v4-timeline-dot exec-v4-dot-completed">✓</div>
                    <span className="exec-v4-timeline-label">Factory</span>
                  </div>
                  <div className="exec-v4-timeline-step">
                    <div className="exec-v4-timeline-line exec-v4-timeline-line-active" />
                    <div className="exec-v4-timeline-dot exec-v4-dot-completed">✓</div>
                    <span className="exec-v4-timeline-label">Port</span>
                  </div>
                  <div className="exec-v4-timeline-step">
                    <div className="exec-v4-timeline-line exec-v4-timeline-line-active" />
                    <div className="exec-v4-timeline-dot exec-v4-dot-current">●</div>
                    <span className="exec-v4-timeline-label">In Transit</span>
                  </div>
                  <div className="exec-v4-timeline-step">
                    <div className="exec-v4-timeline-line" />
                    <div className="exec-v4-timeline-dot">○</div>
                    <span className="exec-v4-timeline-label">Arrival</span>
                  </div>
                </div>

                <div className="exec-v4-shipment-note">
                  <Clock3 size={13} />
                  <span>ETA: {dateLabel(featuredShipment.dueDate)} · Staff-reported milestones</span>
                </div>
              </div>
            ) : (
              <p className="nx-quiet" style={{ margin: 0, padding: "16px 0" }}>
                {loading ? "Loading shipment watch…" : "No active line shipments recorded."}
              </p>
            )}
          </div>
        </section>
      </div>

      {                                 }
      <div className="exec-v4-bottom-grid">
        {                                         }
        <section className="exec-v4-panel" aria-labelledby="approvals-heading">
          <div className="exec-v4-panel-head">
            <div className="exec-v4-panel-title">
              <h2 id="approvals-heading">Approvals Requiring Action</h2>
              <p>Independent 4-eyes reviews</p>
            </div>
            <span className="nx-count">
              {loading ? "—" : data?.approvals.length ?? 0}
            </span>
          </div>

          <div className="exec-v4-approval-list">
            {loading ? (
              <p className="nx-quiet">Loading approvals…</p>
            ) : data?.approvals.length ? (
              data.approvals.slice(0, 4).map(appr => (
                <Link href={appr.url} className="exec-v4-approval-item" key={appr.id}>
                  <ClipboardCheck size={18} style={{ color: "var(--nx-warning)", flex: "none" }} />
                  <div className="exec-v4-approval-copy">
                    <strong>{appr.title}</strong>
                    <small>{appr.reference} · {appr.context}</small>
                  </div>
                  <span className="exec-v4-badge exec-v4-badge-amber">Review</span>
                </Link>
              ))
            ) : (
              <p className="nx-quiet">No independent reviews waiting for your account.</p>
            )}
          </div>

          <div className="exec-v4-notice-banner">
            <ShieldCheck size={14} style={{ color: "var(--nx-primary)", flex: "none" }} />
            <span>Four-eyes approval policy enforced. The creator cannot approve their own quote.</span>
          </div>
        </section>

        {                                  }
        <section className="exec-v4-panel" aria-labelledby="priority-heading">
          <div className="exec-v4-panel-head">
            <div className="exec-v4-panel-title">
              <h2 id="priority-heading">Priority Work Queue</h2>
              <p>High-priority business matters</p>
            </div>
            <Link href="/workspace/alerts" className="exec-v4-link-action">
              <span>View Queue</span>
              <ArrowRight size={13} />
            </Link>
          </div>

          <div className="exec-v4-table-wrap">
            <table className="exec-v4-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Matter</th>
                  <th>Owner</th>
                  <th>Due</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: "center", padding: "20px", color: "var(--nx-muted)" }}>
                      Loading priority records…
                    </td>
                  </tr>
                ) : priorities.length ? (
                  priorities.slice(0, 5).map(item => (
                    <tr key={`${item.stage}-${item.id}`}>
                      <td>
                        <span className="exec-v4-badge" style={{ fontSize: "11px", padding: "2px 6px" }}>
                          {item.stage.replaceAll("_", " ")}
                        </span>
                      </td>
                      <td>
                        <Link href={item.url} className="exec-v4-table-matter" style={{ textDecoration: "none", color: "inherit" }}>
                          <strong>{item.title}</strong>
                          <small>{item.reference}</small>
                        </Link>
                      </td>
                      <td>
                        <div className="exec-v4-owner-avatar">
                          <span className="exec-v4-avatar-circle">
                            {item.owner.slice(0, 2).toUpperCase()}
                          </span>
                          <span style={{ fontSize: "11px", color: "var(--nx-muted)" }}>
                            {item.owner}
                          </span>
                        </div>
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <span style={{ color: item.dueDate && item.dueDate < (data?.asOfUtc ?? "") ? "var(--nx-danger)" : "inherit" }}>
                          {dateLabel(item.dueDate)}
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} style={{ textAlign: "center", padding: "20px", color: "var(--nx-muted)" }}>
                      No matching records in this view.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {                                   }
        <section className="exec-v4-panel" aria-labelledby="activity-heading">
          <div className="exec-v4-panel-head">
            <div className="exec-v4-panel-title">
              <h2 id="activity-heading">Activity & Risk Feed</h2>
              <p>Operational alerts and exception notices</p>
            </div>
            <Link href="/workspace/alerts" className="exec-v4-link-action">
              <span>All Alerts</span>
              <ArrowRight size={13} />
            </Link>
          </div>

          <div className="exec-v4-activity-list">
            {loading ? (
              <p className="nx-quiet">Loading activity and alerts…</p>
            ) : data?.alerts.items.length ? (
              data.alerts.items.slice(0, 4).map((alert, i) => (
                <Link href={alert.url} className="exec-v4-activity-item" key={`${alert.reference}-${i}`}>
                  <span
                    className={`exec-v4-urgency-dot ${
                      alert.urgency === "OVERDUE"
                        ? "exec-v4-urgency-red"
                        : alert.urgency === "TODAY"
                        ? "exec-v4-urgency-amber"
                        : "exec-v4-urgency-blue"
                    }`}
                  />
                  <div className="exec-v4-activity-copy">
                    <strong>{alert.title}</strong>
                    <small>{alert.reference} · Due {dateLabel(alert.dueDate)}</small>
                  </div>
                  <ArrowRight size={13} style={{ color: "var(--nx-muted)", flex: "none" }} />
                </Link>
              ))
            ) : (
              <p className="nx-quiet">No active risk alerts recorded in feed.</p>
            )}
          </div>

          <div className="exec-v4-notice-banner">
            <CheckCircle2 size={14} style={{ color: "var(--nx-success)", flex: "none" }} />
            <span>Confidential financial margins and commissions remain restricted.</span>
          </div>
        </section>
      </div>
    </div>
  );
}
