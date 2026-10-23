"use client";

import { useState } from "react";
import { useApi } from "@/lib/api-client";

type Device =
{
  id: string; name: string; browser: string | null; os: string | null; mobile: boolean; status: string;
  enrolled_at: string; decided_at: string | null; activated_at: string | null; last_used_at: string | null;
  expires_at: string | null;
};

const LABELS: Record<string, string> = {
  PENDING_APPROVAL: "Waiting for IT", APPROVED: "Approved", REJECTED: "Not approved", SUSPENDED: "Suspended",
  REVOKED: "Revoked", EXPIRED: "Expired", COMPROMISED: "Blocked"
};

/** My Devices: every browser registered to this account, with a one-click "report lost". */
export function DeviceManager()
{
  const list = useApi<Device[]>("/api/auth/devices", { fallback: "Could not load your devices." });
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  async function reportLost(device: Device)
  {
    if (!window.confirm(`Revoke "${device.name}"? Any session on it ends immediately.`)) return;
    setBusy(device.id); setMessage("");
    try
    {
      const response = await fetch(`/api/auth/devices/${device.id}/revoke`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Reported lost by owner" })
      });
      if (!response.ok) throw new Error();
      setMessage(`"${device.name}" was revoked. IT can see this in the security log.`);
      list.reload();
    } catch
    { setMessage("Could not revoke the device. Please retry or contact IT."); }
    finally
    { setBusy(null); }
  }
  const devices = list.data ?? [];
  return <section className="en-panel" style={{ marginTop: 20 }}>
    <div className="en-panel-header"><div><p className="en-eyebrow">TRUSTED DEVICES</p>
      <h2>My devices</h2><small>Browsers approved by IT for your account. New devices need IT approval.</small></div>
      <button className="en-secondary" disabled={list.loading} onClick={list.reload}>Refresh</button></div>
    <div style={{ padding: "0 25px 23px" }}>
      {list.loading && <p className="en-help">Loading devices…</p>}
      {(list.error || message) && <p className="en-alert" role="status">{message || list.error}</p>}
      {!list.loading && devices.length === 0 &&
        <p className="en-help">No registered devices. Device registration is off or has not happened yet.</p>}
      {devices.map(device =>
      {
        const live = ["PENDING_APPROVAL", "APPROVED", "SUSPENDED"].includes(device.status);
        return <div key={device.id} style={{ display: "flex", justifyContent: "space-between", gap: 16,
          alignItems: "center", borderTop: "1px solid #e5ecf3", padding: "15px 0", flexWrap: "wrap" }}>
          <div><strong style={{ fontSize: 13 }}>{device.name}</strong>
            <span style={{ marginLeft: 10, fontSize: 11, color: "var(--nx-muted, #4a6176)" }}>{LABELS[device.status] ?? device.status}</span>
            <p style={{ fontSize: 11, color: "var(--nx-muted, #4a6176)", margin: "6px 0" }}>
              Registered {new Date(device.enrolled_at).toLocaleString()}
              {device.last_used_at && ` · Last used ${new Date(device.last_used_at).toLocaleString()}`}
              {device.expires_at && ` · Approval ends ${new Date(device.expires_at).toLocaleDateString()}`}
            </p></div>
          {live && <button className="en-secondary" disabled={busy !== null} onClick={() => void reportLost(device)}>
            {busy === device.id ? "Revoking…" : "Report lost / remove"}
          </button>}
        </div>;
      })}
    </div>
  </section>;
}
