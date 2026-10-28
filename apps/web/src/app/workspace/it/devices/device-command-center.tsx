"use client";

import { useState, type FormEvent } from "react";
import { useApi } from "@/lib/api-client";

type Device =
{
  id: string; staff_id: string; username: string; role: string; name: string; browser: string | null;
  os: string | null; mobile: boolean; status: string; enrolled_at: string; decided_at: string | null;
  decided_by: string | null; decision_reason: string | null; activated_at: string | null;
  last_used_at: string | null; expires_at: string | null; active_sessions: number;
};
type Listing =
{ mode: "OFF" | "MONITOR" | "ENFORCE"; devices: Device[] };
type Policy =
{ max_devices: number; trust_days: number; idle_minutes: number; allow_mobile: boolean; version: number };
type History =
{ created_at: string; actor: string; action: string; detail: string | null };
type Action = "approve" | "reject" | "suspend" | "resume" | "revoke" | "compromised" | "end-sessions";

const FILTERS = ["ALL", "PENDING_APPROVAL", "APPROVED", "SUSPENDED", "REVOKED", "REJECTED", "COMPROMISED", "EXPIRED"];
const ACTIONS: Record<string, Action[]> = {
  PENDING_APPROVAL: ["approve", "reject", "revoke"],
  APPROVED: ["suspend", "revoke", "compromised", "end-sessions"],
  SUSPENDED: ["resume", "revoke", "compromised"],
};
const ACTION_LABEL: Record<Action, string> = {
  approve: "Approve", reject: "Reject", suspend: "Suspend", resume: "Resume", revoke: "Revoke",
  compromised: "Mark compromised", "end-sessions": "End all sessions"
};
/** Actions that grant access need a fresh authenticator code (step-up); removals never do. */
const STEP_UP: ReadonlySet<Action> = new Set(["approve", "resume"]);
const MODE_TEXT = {
  OFF: "Device binding is OFF. Devices are not checked at sign-in.",
  MONITOR: "MONITOR mode: devices are registered and logged, but nothing is blocked yet. Approve IT staff devices before enforcing.",
  ENFORCE: "ENFORCE mode: only IT-approved devices can reach business data."
};

export function DeviceCommandCenter()
{
  const [filter, setFilter] = useState("ALL");
  const listing = useApi<Listing>(`/api/security/devices${filter === "ALL" ? "" : `?status=${filter}`}`,
    { fallback: "Could not load devices.", 403: "You do not have permission to view devices." });
  const all = useApi<Listing>("/api/security/devices", { fallback: "" });
  const policy = useApi<Policy>("/api/security/device-policy", { fallback: "" });
  const [pending, setPending] = useState<
  { device: Device; action: Action } | null>(null);
  const [history, setHistory] = useState<
  { device: Device; rows: History[] } | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const counts = (all.data?.devices ?? []).reduce<Record<string, number>>((acc, d) =>
  {
    const key = ["REVOKED", "REJECTED", "COMPROMISED", "SUSPENDED", "EXPIRED"].includes(d.status) ? "BLOCKED" : d.status;
    acc[key] = (acc[key] ?? 0) + 1; return acc;
  }, {});

  function refresh()
  { listing.reload(); all.reload(); }

  async function send(url: string, method: string, body: object): Promise<string | null>
  {
    const response = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (response.ok) return null;
    try
    { const data = await response.json(); return data.error || data.message || data.detail || `Request failed (${response.status})`; }
    catch
    { return `Request failed (${response.status})`; }
  }

  async function act(event: FormEvent<HTMLFormElement>)
  {
    event.preventDefault();
    if (!pending) return;
    const form = new FormData(event.currentTarget);
    const reason = String(form.get("reason") ?? "").trim();
    const code = String(form.get("code") ?? "").trim();
    const days = String(form.get("validDays") ?? "").trim();
    setBusy(true); setMessage("");
    const { device, action } = pending;
    const error = action === "end-sessions"
      ? await send(`/api/security/staff/${device.staff_id}/sessions/revoke-all`, "POST", { reason })
      : await send(`/api/security/devices/${device.id}/${action}`, "POST",
        { reason, ...(STEP_UP.has(action) ? { code } : {}), ...(action === "approve" && days ? { validDays: Number(days) } : {}) });
    setBusy(false);
    if (error)
    { setMessage(error); return; }
    setMessage(`${ACTION_LABEL[action]}: ${device.name} (${device.username}) done.`);
    setPending(null); refresh();
  }

  async function savePolicy(event: FormEvent<HTMLFormElement>)
  {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setMessage("");
    const error = await send("/api/security/device-policy", "PUT", {
      maxDevices: Number(form.get("maxDevices")), trustDays: Number(form.get("trustDays")),
      idleMinutes: Number(form.get("idleMinutes")), allowMobile: form.get("allowMobile") === "on",
      reason: String(form.get("reason") ?? ""), code: String(form.get("code") ?? "")
    });
    setBusy(false);
    setMessage(error ?? "Device policy updated.");
    if (!error) policy.reload();
  }

  async function showHistory(device: Device)
  {
    const response = await fetch(`/api/security/devices/${device.id}/history`);
    setHistory({ device, rows: response.ok ? await response.json() : [] });
  }

  const devices = listing.data?.devices ?? [];
  const mode = listing.data?.mode;
  return <>
    {mode && <p className="en-help" role="status" style={{ marginBottom: 16 }}>{MODE_TEXT[mode]}</p>}
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 16, marginBottom: 20 }}>
      {[["Approved", counts.APPROVED ?? 0], ["Pending", counts.PENDING_APPROVAL ?? 0], ["Blocked", counts.BLOCKED ?? 0]]
        .map(([label, value]) => <div key={label} className="en-panel" style={{ padding: "18px 22px" }}>
          <p className="en-eyebrow">{label}</p><strong style={{ fontSize: 28 }}>{value}</strong></div>)}
    </div>

    {message && <p className="en-alert" role="status">{message}</p>}

    {pending && <section className="en-panel" style={{ marginBottom: 20 }}>
      <form onSubmit={act} style={{ padding: "18px 25px", display: "grid", gap: 12 }}>
        <strong>{ACTION_LABEL[pending.action]} · {pending.device.name} · {pending.device.username}</strong>
        <label className="en-help">Reason (recorded in the security audit log)
          <input name="reason" required maxLength={200} style={{ display: "block", width: "100%" }} /></label>
        {pending.action === "approve" && <label className="en-help">Temporary approval, days (blank = until revoked)
          <input name="validDays" type="number" min={1} max={365} style={{ display: "block" }} /></label>}
        {STEP_UP.has(pending.action) && <label className="en-help">Your authenticator code (step-up)
          <input name="code" required maxLength={40} autoComplete="one-time-code" style={{ display: "block" }} /></label>}
        <div style={{ display: "flex", gap: 10 }}>
          <button className="en-primary" disabled={busy}>{busy ? "Working…" : `Confirm ${ACTION_LABEL[pending.action].toLowerCase()}`}</button>
          <button type="button" className="en-secondary" onClick={() => setPending(null)}>Cancel</button>
        </div>
      </form>
    </section>}

    <section className="en-panel">
      <div className="en-panel-header"><div><p className="en-eyebrow">REGISTERED DEVICES</p><h2>Devices</h2>
        <small>Pending requests are listed first. You cannot approve your own device.</small></div>
        <button className="en-secondary" onClick={refresh} disabled={listing.loading}>Refresh</button></div>
      <div style={{ padding: "0 25px 10px", display: "flex", gap: 8, flexWrap: "wrap" }}>
        {FILTERS.map(f => <button key={f} className={f === filter ? "en-primary" : "en-secondary"}
          aria-pressed={f === filter} onClick={() => setFilter(f)}>{f.replace("_", " ").toLowerCase()}</button>)}
      </div>
      <div style={{ padding: "0 25px 23px", overflowX: "auto" }}>
        {listing.loading && <p className="en-help">Loading…</p>}
        {listing.error && <p className="en-alert" role="alert">{listing.error}</p>}
        {!listing.loading && !listing.error && devices.length === 0 && <p className="en-help">No devices match.</p>}
        {devices.length > 0 && <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
          <thead><tr style={{ textAlign: "left" }}><th>Employee</th><th>Device</th><th>Status</th>
            <th>Registered</th><th>Last used</th><th>Sessions</th><th>Actions</th></tr></thead>
          <tbody>{devices.map(d => <tr key={d.id} style={{ borderTop: "1px solid #e5ecf3", verticalAlign: "top" }}>
            <td style={{ padding: "10px 6px" }}><strong>{d.username}</strong><br /><small>{d.role}</small></td>
            <td style={{ padding: "10px 6px" }}>{d.name}{d.mobile && " · mobile"}</td>
            <td style={{ padding: "10px 6px" }}>{d.status.replace("_", " ")}
              {d.decided_by && <><br /><small>by {d.decided_by}</small></>}
              {d.expires_at && <><br /><small>until {new Date(d.expires_at).toLocaleDateString()}</small></>}</td>
            <td style={{ padding: "10px 6px" }}>{new Date(d.enrolled_at).toLocaleString()}</td>
            <td style={{ padding: "10px 6px" }}>{d.last_used_at ? new Date(d.last_used_at).toLocaleString() : "—"}</td>
            <td style={{ padding: "10px 6px" }}>{d.active_sessions}</td>
            <td style={{ padding: "10px 6px", display: "flex", gap: 6, flexWrap: "wrap" }}>
              {(ACTIONS[d.status] ?? []).map(action => <button key={action} className="en-secondary"
                onClick={() =>
                { setPending({ device: d, action }); setMessage(""); }}>{ACTION_LABEL[action]}</button>)}
              <button className="en-secondary" onClick={() => void showHistory(d)}>History</button>
            </td>
          </tr>)}</tbody>
        </table>}
      </div>
    </section>

    {history && <section className="en-panel" style={{ marginTop: 20 }}>
      <div className="en-panel-header"><div><p className="en-eyebrow">DEVICE HISTORY</p>
        <h2>{history.device.name} · {history.device.username}</h2></div>
        <button className="en-secondary" onClick={() => setHistory(null)}>Close</button></div>
      <div style={{ padding: "0 25px 23px" }}>
        {history.rows.length === 0 && <p className="en-help">No history, or you lack security.device.audit.read.</p>}
        {history.rows.map((row, i) => <p key={i} style={{ fontSize: 12, margin: "6px 0" }}>
          {new Date(row.created_at).toLocaleString()} · <strong>{row.action}</strong> · {row.actor}
          {row.detail && ` · ${row.detail}`}</p>)}
      </div>
    </section>}

    {policy.data && <section className="en-panel" style={{ marginTop: 20 }}>
      <div className="en-panel-header"><div><p className="en-eyebrow">SECURITY POLICY · v{policy.data.version}</p>
        <h2>Device policy</h2><small>Trusted devices stay trusted until IT revokes them. Changes need a reason and your authenticator code.</small></div></div>
      <form onSubmit={savePolicy} key={policy.data.version}
        style={{ padding: "0 25px 23px", display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12 }}>
        <label className="en-help">Max devices per employee (1-10)
          <input name="maxDevices" type="number" min={1} max={10} defaultValue={policy.data.max_devices} required /></label>
        {                                                                                                          }
        <input name="trustDays" type="hidden" defaultValue={policy.data.trust_days} />
        <label className="en-help">Idle timeout, minutes (5-240)
          <input name="idleMinutes" type="number" min={5} max={240} defaultValue={policy.data.idle_minutes} required /></label>
        <label className="en-help"><input name="allowMobile" type="checkbox" defaultChecked={policy.data.allow_mobile} /> Allow mobile devices</label>
        <label className="en-help">Reason<input name="reason" required maxLength={200} /></label>
        <label className="en-help">Authenticator code<input name="code" required maxLength={40} autoComplete="one-time-code" /></label>
        <div><button className="en-primary" disabled={busy}>Save policy</button></div>
      </form>
    </section>}
  </>;
}
