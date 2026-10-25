"use client";

import { useEffect, useState } from "react";
import { useConfirmDialog } from "@/components/confirm-dialog";

const base = "/api/enterprise/access-control";

type Permission =
{
  id: string;
  domain: string;
  resource: string;
  action: string;
  description: string;
  granted_roles: string[];
};

type StaffUser =
{
  id: string;
  username: string;
  role: string;
  enabled: boolean;
  override_count: number;
  effective_count: number;
  created_at: string;
};

type UserOverride =
{
  id: string;
  permission_id: string;
  description?: string;
  grant_type: "ALLOW" | "DENY";
  granted_by: string;
  reason: string;
  created_at: string;
};

type AuditEvent =
{
  id: string;
  actor: string;
  action: string;
  permission_id: string | null;
  resource_type: string | null;
  resource_id: string | null;
  decision: "ALLOWED" | "DENIED";
  detail: string | null;
  created_at: string;
};

export function AccessControlDesk()
{
  const [confirmDialog, askConfirm] = useConfirmDialog();
  const [tab, setTab] = useState<"users" | "catalog" | "audit">("users");
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [selectedUser, setSelectedUser] = useState<StaffUser | null>(null);
  const [userOverrides, setUserOverrides] = useState<UserOverride[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);


  const [formPermissionId, setFormPermissionId] = useState("");
  const [formGrantType, setFormGrantType] = useState<"ALLOW" | "DENY">("ALLOW");
  const [formReason, setFormReason] = useState("");
  const [formSubmitting, setFormSubmitting] = useState(false);


  const [userFilter, setUserFilter] = useState("");
  const [catalogFilter, setCatalogFilter] = useState("");
  const [auditDecisionFilter, setAuditDecisionFilter] = useState("");

  useEffect(() =>
  {
    let alive = true;
    (async () =>
    {
      try
      {
        const [uRes, pRes] = await Promise.all([
          fetch(`${base}/users`, { cache: "no-store" }),
          fetch(`${base}/permissions`, { cache: "no-store" }),
        ]);
        if (!uRes.ok || !pRes.ok)
        {
          throw new Error("Failed to load access control configuration");
        }
        const uData: StaffUser[] = await uRes.json();
        const pData: Permission[] = await pRes.json();
        if (alive)
        {
          setUsers(uData);
          setPermissions(pData);
          if (uData.length > 0)
          {
            setSelectedUser((prev) => prev ? uData.find((u) => u.id === prev.id) || uData[0] : uData[0]);
          }
          setLoading(false);
        }
      } catch (err: unknown)
      {
        if (alive)
        {
          setError(err instanceof Error ? err.message : "Error loading data");
          setLoading(false);
        }
      }
    })();
    return () =>
    {
      alive = false;
    };
  }, [refreshKey]);

  useEffect(() =>
  {
    if (!selectedUser) return;
    let alive = true;
    (async () =>
    {
      try
      {
        const res = await fetch(`${base}/users/${selectedUser.id}/overrides`, { cache: "no-store" });
        if (res.ok && alive)
        {
          const data: UserOverride[] = await res.json();
          setUserOverrides(data);
        }
      } catch
      {

      }
    })();
    return () =>
    {
      alive = false;
    };
  }, [selectedUser, refreshKey]);

  useEffect(() =>
  {
    if (tab !== "audit") return;
    let alive = true;
    (async () =>
    {
      try
      {
        const q = auditDecisionFilter ? `?decision=${encodeURIComponent(auditDecisionFilter)}` : "";
        const res = await fetch(`${base}/audit${q}`, { cache: "no-store" });
        if (res.ok && alive)
        {
          const data: AuditEvent[] = await res.json();
          setAuditEvents(data);
        }
      } catch
      {

      }
    })();
    return () =>
    {
      alive = false;
    };
  }, [tab, auditDecisionFilter, refreshKey]);

  const handleCreateOverride = async (e: React.FormEvent) =>
  {
    e.preventDefault();
    if (!selectedUser || !formPermissionId || !formReason.trim())
    {
      setError("Please select a permission and provide an explicit operational justification.");
      return;
    }

    setFormSubmitting(true);
    setError(null);
    setSuccess(null);
    try
    {
      const res = await fetch(`${base}/users/${selectedUser.id}/overrides`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          permissionId: formPermissionId,
          grantType: formGrantType,
          reason: formReason.trim(),
        }),
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok)
      {
        throw new Error(body.message || body.error || "Failed to set permission override");
      }

      setSuccess(`Override ${formGrantType} successfully applied for ${selectedUser.username}.`);
      setFormReason("");
      setRefreshKey((k) => k + 1);
    } catch (err: unknown)
    {
      setError(err instanceof Error ? err.message : "Failed to create override");
    } finally
    {
      setFormSubmitting(false);
    }
  };

  const handleRevokeOverride = async (permissionId: string) =>
  {
    if (!selectedUser) return;
    if (!(await askConfirm({ title: "Revoke permission override?", message: `The override for ${permissionId} will be removed and this user falls back to their role defaults.`, confirmLabel: "Revoke override", tone: "danger" }))) return;

    setError(null);
    setSuccess(null);
    try
    {
      const res = await fetch(`${base}/users/${selectedUser.id}/overrides/${encodeURIComponent(permissionId)}`, {
        method: "DELETE",
      });
      if (!res.ok)
      {
        throw new Error("Failed to revoke override");
      }
      setSuccess(`Override for ${permissionId} revoked.`);
      setRefreshKey((k) => k + 1);
    } catch (err: unknown)
    {
      setError(err instanceof Error ? err.message : "Failed to revoke override");
    }
  };

  const filteredUsers = users.filter((u) =>
    u.username.toLowerCase().includes(userFilter.toLowerCase()) ||
    u.role.toLowerCase().includes(userFilter.toLowerCase())
  );

  const filteredPermissions = permissions.filter((p) =>
    p.id.toLowerCase().includes(catalogFilter.toLowerCase()) ||
    p.description.toLowerCase().includes(catalogFilter.toLowerCase()) ||
    p.domain.toLowerCase().includes(catalogFilter.toLowerCase())
  );

  return (
    <div className="access-gov-shell">{confirmDialog}
      <div className="access-gov-header">
        <h1>
          <span>🛡️</span> Security & IT Access Governance
        </h1>
        <p>
          Authoritative enterprise access control catalog, individual user permission overrides, and tamper-evident access audit log.
        </p>
      </div>

      {error && (
        <div className="access-gov-alert-error" style={{ padding: "0.75rem", borderRadius: "0.375rem" }}>
          {error}
        </div>
      )}

      {success && (
        <div className="access-gov-alert-ok" style={{ padding: "0.75rem", borderRadius: "0.375rem" }}>
          {success}
        </div>
      )}

      <div className="access-gov-tabs">
        <button
          className={`access-gov-tab-btn ${tab === "users" ? "active" : ""}`}
          onClick={() => setTab("users")}
        >
          Staff Access & Overrides
        </button>
        <button
          className={`access-gov-tab-btn ${tab === "catalog" ? "active" : ""}`}
          onClick={() => setTab("catalog")}
        >
          Permission Catalog ({permissions.length})
        </button>
        <button
          className={`access-gov-tab-btn ${tab === "audit" ? "active" : ""}`}
          onClick={() => setTab("audit")}
        >
          Access Audit Log
        </button>
      </div>

      {loading ? (
        <div style={{ padding: "2rem", textAlign: "center", color: "var(--nx-muted, #6b7280)" }}>Loading security catalog...</div>
      ) : tab === "users" ? (
        <div className="access-gov-grid">
          <div className="access-gov-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
              <h2 style={{ fontSize: "1.125rem", margin: 0 }}>Staff Directory</h2>
              <input
                type="text"
                placeholder="Search staff..."
                value={userFilter}
                onChange={(e) => setUserFilter(e.target.value)}
                style={{ padding: "0.375rem 0.5rem", fontSize: "0.875rem", border: "1px solid #d1d5db", borderRadius: "0.25rem" }}
              />
            </div>
            <table className="access-gov-table">
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Role</th>
                  <th>Effective</th>
                  <th>Overrides</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => (
                  <tr
                    key={u.id}
                    onClick={() => setSelectedUser(u)}
                    className={selectedUser?.id === u.id ? "is-selected" : undefined}
                    aria-selected={selectedUser?.id === u.id}
                    style={{ cursor: "pointer" }}
                  >
                    <td>
                      <strong>{u.username}</strong>
                      {!u.enabled && <span style={{ color: "var(--nx-danger, #dc2626)", fontSize: "0.75rem", marginLeft: "0.25rem" }}>(Disabled)</span>}
                    </td>
                    <td>
                      <span className="access-gov-badge badge-role">{u.role}</span>
                    </td>
                    <td>{u.effective_count}</td>
                    <td>{u.override_count > 0 ? <strong style={{ color: "var(--nx-primary, #2563eb)" }}>{u.override_count}</strong> : 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="access-gov-card">
            {selectedUser ? (
              <>
                <div style={{ borderBottom: "1px solid #e5e7eb", paddingBottom: "0.75rem", marginBottom: "1rem" }}>
                  <h2 style={{ fontSize: "1.125rem", margin: "0 0 0.25rem 0" }}>
                    Overrides for <code>{selectedUser.username}</code>
                  </h2>
                  <div style={{ fontSize: "0.875rem", color: "var(--nx-muted, #6b7280)" }}>
                    Role: <strong>{selectedUser.role}</strong> • Effective permissions: <strong>{selectedUser.effective_count}</strong>
                  </div>
                </div>

                <h3 style={{ fontSize: "0.875rem", textTransform: "uppercase", color: "var(--nx-muted, #6b7280)", margin: "0 0 0.5rem 0" }}>
                  Active User Overrides ({userOverrides.length})
                </h3>
                {userOverrides.length === 0 ? (
                  <div className="access-gov-empty">
                    No user-specific overrides. Effective permissions follow role baseline.
                  </div>
                ) : (
                  <table className="access-gov-table" style={{ marginBottom: "1.5rem" }}>
                    <thead>
                      <tr>
                        <th>Permission</th>
                        <th>Type</th>
                        <th>Granted By</th>
                        <th>Reason</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {userOverrides.map((o) => (
                        <tr key={o.permission_id}>
                          <td><code>{o.permission_id}</code></td>
                          <td>
                            <span className={`access-gov-badge ${o.grant_type === "ALLOW" ? "badge-allow" : "badge-deny"}`}>
                              {o.grant_type}
                            </span>
                          </td>
                          <td style={{ fontSize: "0.75rem" }}>{o.granted_by}</td>
                          <td style={{ fontSize: "0.75rem", maxWidth: "200px" }}>{o.reason}</td>
                          <td>
                            <button
                              onClick={() => handleRevokeOverride(o.permission_id)}
                              className="btn-sm btn-danger"
                            >
                              Revoke
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                <form onSubmit={handleCreateOverride} className="access-gov-form">
                  <h4 style={{ margin: 0, fontSize: "0.875rem" }}>Set Elevated or Denied Override</h4>
                  <div className="form-group">
                    <label>Permission Definition</label>
                    <select
                      value={formPermissionId}
                      onChange={(e) => setFormPermissionId(e.target.value)}
                      required
                    >
                      <option value="">-- Select Permission --</option>
                      {permissions.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.id} — {p.description}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Grant Type</label>
                    <select
                      value={formGrantType}
                      onChange={(e) => setFormGrantType(e.target.value as "ALLOW" | "DENY")}
                    >
                      <option value="ALLOW">ALLOW (Grant permission)</option>
                      <option value="DENY">DENY (Strictly revoke permission)</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Operational Justification / Reason (Required)</label>
                    <input
                      type="text"
                      placeholder="e.g., Temporary logistics escalation support"
                      value={formReason}
                      onChange={(e) => setFormReason(e.target.value)}
                      required
                      maxLength={255}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={formSubmitting}
                    className="btn-sm btn-primary"
                    style={{ alignSelf: "flex-start", padding: "0.5rem 1rem" }}
                  >
                    {formSubmitting ? "Applying..." : "Save Override"}
                  </button>
                </form>
              </>
            ) : (
              <div style={{ padding: "2rem", textAlign: "center", color: "var(--nx-muted, #6b7280)" }}>
                Select a user to review their permissions and manage overrides.
              </div>
            )}
          </div>
        </div>
      ) : tab === "catalog" ? (
        <div className="access-gov-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
            <h2 style={{ fontSize: "1.125rem", margin: 0 }}>Permission Catalog</h2>
            <input
              type="text"
              placeholder="Search by domain, resource, or action..."
              value={catalogFilter}
              onChange={(e) => setCatalogFilter(e.target.value)}
              style={{ padding: "0.375rem 0.5rem", fontSize: "0.875rem", border: "1px solid #d1d5db", borderRadius: "0.25rem", minWidth: "260px" }}
            />
          </div>
          <table className="access-gov-table">
            <thead>
              <tr>
                <th>Permission ID</th>
                <th>Domain</th>
                <th>Resource</th>
                <th>Action</th>
                <th>Description</th>
                <th>Default Role Grants</th>
              </tr>
            </thead>
            <tbody>
              {filteredPermissions.map((p) => (
                <tr key={p.id}>
                  <td><code>{p.id}</code></td>
                  <td><strong>{p.domain}</strong></td>
                  <td>{p.resource}</td>
                  <td><span className="access-gov-badge access-gov-action">{p.action}</span></td>
                  <td>{p.description}</td>
                  <td>
                    {p.granted_roles && p.granted_roles.length > 0 ? (
                      p.granted_roles.map((r) => (
                        <span key={r} className="access-gov-badge badge-role">
                          {r}
                        </span>
                      ))
                    ) : (
                      <span style={{ color: "var(--nx-muted, #9ca3af)", fontSize: "0.75rem" }}>None</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="access-gov-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
            <h2 style={{ fontSize: "1.125rem", margin: 0 }}>Tamper-Evident Access Audit Events</h2>
            <select
              value={auditDecisionFilter}
              onChange={(e) => setAuditDecisionFilter(e.target.value)}
              style={{ padding: "0.375rem 0.5rem", fontSize: "0.875rem", border: "1px solid #d1d5db", borderRadius: "0.25rem" }}
            >
              <option value="">All Decisions</option>
              <option value="ALLOWED">ALLOWED Only</option>
              <option value="DENIED">DENIED Only</option>
            </select>
          </div>
          <table className="access-gov-table">
            <thead>
              <tr>
                <th>Timestamp (UTC)</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Decision</th>
                <th>Permission</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {auditEvents.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: "1.5rem", color: "var(--nx-muted, #6b7280)" }}>
                    No audit records match the current filter.
                  </td>
                </tr>
              ) : (
                auditEvents.map((a) => (
                  <tr key={a.id}>
                    <td style={{ fontSize: "0.75rem", whiteSpace: "nowrap" }}>
                      {new Date(a.created_at).toLocaleString()}
                    </td>
                    <td><strong>{a.actor}</strong></td>
                    <td><span className="access-gov-badge access-gov-action">{a.action}</span></td>
                    <td>
                      <span className={`access-gov-badge ${a.decision === "ALLOWED" ? "badge-allowed" : "badge-denied"}`}>
                        {a.decision}
                      </span>
                    </td>
                    <td><code>{a.permission_id || "—"}</code></td>
                    <td style={{ fontSize: "0.75rem", color: "var(--nx-muted, #4b5563)" }}>{a.detail || "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
