"use client";

import { useEffect, useState, useCallback, useTransition } from "react";
import { useConfirmDialog } from "@/components/confirm-dialog";
import { DocumentViewer, KIND_LABEL, viewerKind } from "./document-viewer";
import { cacheFile, cachedFile, forgetFile, sha256Hex } from "./vault-file-cache";

type Folder =
{
  id: string;
  name: string;
  parentId: string | null;
  departmentScope: string;
  createdBy: string;
  createdAt: string;
};

type DocumentRecord =
{
  id: string;
  folderId: string | null;
  department: string;
  entityType: string;
  entityId: string | null;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string;
  classification: "PUBLIC" | "INTERNAL" | "RESTRICTED" | "CONFIDENTIAL";
  versionCount: number;
  isQuarantined: boolean;
  quarantineReason: string | null;
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
  deletedAt: string | null;
};

type VersionRecord =
{
  id: string;
  documentId: string;
  versionNumber: number;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string;
  createdBy: string;
  createdAt: string;
  comment: string | null;
};

type AuditEntry =
{
  id: string;
  documentId: string;
  actor: string;
  action: string;
  detail: string;
  createdAt: string;
};

type VaultMetrics =
{
  totalDocuments: number;
  totalStorageBytes: number;
  byDepartment: Record<string, number>;
  byClassification: Record<string, number>;
  totalVersions: number;
  totalFolders: number;
  totalDownloads: number;
  accessDeniedCount: number;
};

/** Files up to this size are sent through the server; Vercel caps a request body at about 4.5 MB once encoded. */
const INLINE_UPLOAD_BYTES = 3 * 1024 * 1024;

const toBase64 = (file: Blob) => new Promise<string>((resolve, reject) =>
{
  const reader = new FileReader();
  reader.onload = () =>
  {
    const result = reader.result as string;
    resolve(result.slice(result.indexOf(",") + 1));
  };
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

/** Fetch a document's bytes: this browser's copy when there is one, otherwise a short-lived server link. */
async function loadDocumentBlob(doc:
{ id: string })
{
  const local = await cachedFile(doc.id);
  if (local) return local;
  const tokenRes = await fetch(`/api/enterprise/documents/${doc.id}/token`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expiryMinutes: 5, singleUse: false })
  });
  if (!tokenRes.ok) throw new Error((await tokenRes.json().catch(() => ({}))).error || "You are not allowed to open this document.");
  const { token } = await tokenRes.json();
  const fileRes = await fetch(`/api/enterprise/documents/download/${token}`);
  if (!fileRes.ok) throw new Error((await fileRes.json().catch(() => ({}))).error || "The file could not be loaded.");
  return fileRes.blob();
}

export function DocumentVaultDesk()
{
  const [confirmDialog, askConfirm] = useConfirmDialog();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [metrics, setMetrics] = useState<VaultMetrics | null>(null);


  const [searchTerm, setSearchTerm] = useState("");
  const [entityTypeFilter, setEntityTypeFilter] = useState("ALL");
  const [deptFilter, setDeptFilter] = useState("ALL");
  const [classFilter, setClassFilter] = useState("ALL");
  const [showTrash, setShowTrash] = useState(false);
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [isPending, startTransition] = useTransition();


  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);


  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showFolderModal, setShowFolderModal] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<DocumentRecord | null>(null);
  const [docVersions, setDocVersions] = useState<VersionRecord[]>([]);
  const [docAuditLogs, setDocAuditLogs] = useState<AuditEntry[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [viewerDoc, setViewerDoc] = useState<DocumentRecord | null>(null);


  const [showVersionModal, setShowVersionModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showMoveModal, setShowMoveModal] = useState(false);


  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadClassification, setUploadClassification] = useState("INTERNAL");
  const [uploadDept, setUploadDept] = useState("GLOBAL");
  const [uploadEntityType, setUploadEntityType] = useState("GENERAL");
  const [uploadFolderId, setUploadFolderId] = useState<string>("");
  const [uploading, setUploading] = useState(false);


  const [versionFile, setVersionFile] = useState<File | null>(null);
  const [versionComment, setVersionComment] = useState("");


  const [shareType, setShareType] = useState<"USER" | "DEPARTMENT">("DEPARTMENT");
  const [shareTarget, setShareTarget] = useState("");
  const [shareLevel, setShareLevel] = useState<"VIEW" | "DOWNLOAD" | "EDIT" | "ADMIN">("VIEW");
  const [shareDays, setShareDays] = useState(30);


  const [targetFolderId, setTargetFolderId] = useState("");


  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderScope, setNewFolderScope] = useState("GLOBAL");

  const loadFolders = useCallback(async () =>
  {
    try
    {
      const res = await fetch("/api/enterprise/documents/folders");
      if (res.ok)
      {
        const data = await res.json();
        setFolders(data);
      }
    } catch
    {
      setErrorMsg("Failed to load folder repository");
    }
  }, []);

  const loadMetrics = useCallback(async () =>
  {
    try
    {
      const res = await fetch("/api/enterprise/documents/metrics");
      if (res.ok)
      {
        const data = await res.json();
        setMetrics(data);
      }
    } catch
    {

    }
  }, []);

  const loadDocuments = useCallback(async (
    folderId: string | null,
    q: string,
    dept: string,
    entity: string,
    classification: string,
    deleted: boolean
  ) =>
  {
    try
    {
      const params = new URLSearchParams();
      if (folderId) params.set("folderId", folderId);
      if (q.trim()) params.set("q", q.trim());
      if (dept !== "ALL") params.set("department", dept);
      if (entity !== "ALL") params.set("entityType", entity);
      if (classification !== "ALL") params.set("classification", classification);
      if (deleted) params.set("includeDeleted", "true");

      const res = await fetch(`/api/enterprise/documents?${params.toString()}`);
      if (res.ok)
      {
        const data = await res.json();
        setDocuments(data.items || []);
        setTotalCount(data.total || 0);
      }
    } catch
    {
      setErrorMsg("Failed to query documents");
    }
  }, []);

  useEffect(() =>
  {
    let alive = true;
    (async () =>
    {
      try
      {
        const [fRes, dRes] = await Promise.all([
          fetch("/api/enterprise/documents/folders"),
          fetch("/api/enterprise/documents")
        ]);
        if (!alive) return;
        if (fRes.ok)
        {
          const fData = await fRes.json();
          setFolders(fData);
        }
        if (dRes.ok)
        {
          const dData = await dRes.json();
          setDocuments(dData.items || []);
          setTotalCount(dData.total || 0);
        }
        loadMetrics();
      } catch
      {
        if (alive) setErrorMsg("Could not load initial vault data");
      }
    })();
    return () =>
    { alive = false; };
  }, [loadMetrics]);

  const refreshList = useCallback(() =>
  {
    loadDocuments(selectedFolderId, searchTerm, deptFilter, entityTypeFilter, classFilter, showTrash);
  }, [loadDocuments, selectedFolderId, searchTerm, deptFilter, entityTypeFilter, classFilter, showTrash]);

  const handleFolderSelect = (folderId: string | null) =>
  {
    setSelectedFolderId(folderId);
    startTransition(() =>
    {
      loadDocuments(folderId, searchTerm, deptFilter, entityTypeFilter, classFilter, showTrash);
    });
  };

  const handleSearch = (e: React.FormEvent) =>
  {
    e.preventDefault();
    startTransition(() =>
    {
      refreshList();
    });
  };

  const handleDownload = async (doc: DocumentRecord, versionNumber?: number) =>
  {
    if (doc.isQuarantined)
    {
      setErrorMsg("Download denied: document has been quarantined for security investigation");
      return;
    }
    if (doc.deletedAt)
    {
      setErrorMsg("Download denied: document has been soft-deleted. Restore document to download.");
      return;
    }
    try
    {
      setErrorMsg(null);
      const local = versionNumber ? null : await cachedFile(doc.id);
      if (local)
      {
        const url = URL.createObjectURL(local);
        const link = Object.assign(document.createElement("a"), { href: url, download: doc.fileName });
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        setSuccessMsg("Download started");
        return;
      }
      const res = await fetch(`/api/enterprise/documents/${doc.id}/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expiryMinutes: 15, versionNumber, singleUse: true })
      });
      if (!res.ok)
      {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || err.message || "Failed to obtain download authorization");
      }
      const data = await res.json();
      const downloadPath = `/api/enterprise/documents/download/${data.token}`;
      window.open(downloadPath, "_blank");
      setSuccessMsg("One-time secure download initiated");
    } catch (err: unknown)
    {
      setErrorMsg(err instanceof Error ? err.message : "Download failed");
    }
  };

  const handleOpenDrawer = async (doc: DocumentRecord) =>
  {
    setSelectedDoc(doc);
    setPreviewUrl(null);
    try
    {
      const [vRes, aRes] = await Promise.all([
        fetch(`/api/enterprise/documents/${doc.id}/versions`),
        fetch(`/api/enterprise/documents/${doc.id}/audit`)
      ]);
      if (vRes.ok)
      {
        setDocVersions(await vRes.json());
      }
      if (aRes.ok)
      {
        setDocAuditLogs(await aRes.json());
      }
    } catch
    {
      setErrorMsg("Failed to load complete document history");
    }
  };

  const handlePreview = async (doc: DocumentRecord) =>
  {
    if (doc.isQuarantined)
    {
      setErrorMsg("Preview denied: document has been quarantined for security investigation");
      return;
    }
    if (doc.deletedAt)
    {
      setErrorMsg("Preview denied: document has been soft-deleted. Restore document to preview.");
      return;
    }
    try
    {
      setErrorMsg(null);
      const res = await fetch(`/api/enterprise/documents/${doc.id}/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expiryMinutes: 15, singleUse: false })
      });
      if (!res.ok)
      {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || err.message || "Unable to generate preview authorization");
      }
      const data = await res.json();
      setPreviewUrl(`/api/enterprise/documents/download/${data.token}`);
    } catch (err: unknown)
    {
      setErrorMsg(err instanceof Error ? err.message : "Unable to generate preview authorization");
    }
  };

  const handleView = (doc: DocumentRecord) => setViewerDoc(doc);
  const closeViewer = () => setViewerDoc(null);
  const loadViewerFile = useCallback(() => (viewerDoc ? loadDocumentBlob(viewerDoc) : Promise.reject(new Error("No document"))), [viewerDoc]);

  useEffect(() =>
  {
    if (!viewerDoc) return;
    const onKey = (e: KeyboardEvent) =>
    { if (e.key === "Escape") closeViewer(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewerDoc]);

  const handleDelete = async (docId: string) =>
  {
    if (!(await askConfirm({ title: "Move document to trash?", message: "You can restore it from the trash later.", confirmLabel: "Move to trash", tone: "danger" }))) return;
    try
    {
      setErrorMsg(null);
      const res = await fetch(`/api/enterprise/documents/${docId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete action failed or denied");
      setSuccessMsg("Document moved to trash");
      setSelectedDoc(null);
      refreshList();
    } catch (err: unknown)
    {
      setErrorMsg(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const handleRestore = async (docId: string) =>
  {
    try
    {
      setErrorMsg(null);
      const res = await fetch(`/api/enterprise/documents/${docId}/restore`, { method: "POST" });
      if (!res.ok) throw new Error("Restore action failed or denied");
      setSuccessMsg("Document restored successfully");
      setSelectedDoc(null);
      refreshList();
    } catch (err: unknown)
    {
      setErrorMsg(err instanceof Error ? err.message : "Restore failed");
    }
  };

  const handlePermanentPurge = async (docId: string) =>
  {
    if (!(await askConfirm({ title: "Permanently purge this document?", message: "This deletes the record and every stored version from disk. It cannot be undone.", confirmLabel: "Purge permanently", tone: "danger" }))) return;
    try
    {
      setErrorMsg(null);
      const res = await fetch(`/api/enterprise/documents/${docId}/permanent`, { method: "DELETE" });
      if (!res.ok)
      {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Permanent purge failed or denied");
      }
      await forgetFile(docId);
      setSuccessMsg("Document and binary assets purged permanently");
      setSelectedDoc(null);
      refreshList();
    } catch (err: unknown)
    {
      setErrorMsg(err instanceof Error ? err.message : "Purge failed");
    }
  };

  const handleUploadNewVersion = async (e: React.FormEvent) =>
  {
    e.preventDefault();
    if (!selectedDoc || !versionFile) return;
    setUploading(true);
    setErrorMsg(null);
    try
    {
      const reader = new FileReader();
      const base64Promise = new Promise<string>((resolve, reject) =>
      {
        reader.onload = () =>
        {
          const res = reader.result as string;
          const comma = res.indexOf(",");
          resolve(comma >= 0 ? res.substring(comma + 1) : res);
        };
        reader.onerror = reject;
      });
      reader.readAsDataURL(versionFile);
      const base64 = await base64Promise;

      const res = await fetch(`/api/enterprise/documents/${selectedDoc.id}/versions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: versionFile.name,
          contentType: versionFile.type || "application/octet-stream",
          contentBase64: base64,
          comment: versionComment.trim() || undefined
        })
      });
      if (!res.ok)
      {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || err.message || "Version upload failed");
      }
      const updatedDoc = await res.json();
      setSuccessMsg(`Version ${updatedDoc.versionCount} uploaded successfully`);
      setShowVersionModal(false);
      setVersionFile(null);
      setVersionComment("");
      handleOpenDrawer(updatedDoc);
      refreshList();
    } catch (err: unknown)
    {
      setErrorMsg(err instanceof Error ? err.message : "Version upload failed");
    } finally
    {
      setUploading(false);
    }
  };

  const handleShare = async (e: React.FormEvent) =>
  {
    e.preventDefault();
    if (!selectedDoc || !shareTarget.trim()) return;
    try
    {
      setErrorMsg(null);
      const res = await fetch(`/api/enterprise/documents/${selectedDoc.id}/share`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          granteeType: shareType,
          granteeId: shareTarget.trim(),
          permissionLevel: shareLevel,
          expiryDays: shareDays
        })
      });
      if (!res.ok)
      {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || err.message || "Failed to grant share authorization");
      }
      setSuccessMsg(`Access granted to ${shareType}:${shareTarget}`);
      setShowShareModal(false);
      setShareTarget("");
    } catch (err: unknown)
    {
      setErrorMsg(err instanceof Error ? err.message : "Share grant failed");
    }
  };

  const handleMove = async (e: React.FormEvent) =>
  {
    e.preventDefault();
    if (!selectedDoc) return;
    try
    {
      setErrorMsg(null);
      const res = await fetch(`/api/enterprise/documents/${selectedDoc.id}/move`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ newFolderId: targetFolderId || null })
      });
      if (!res.ok) throw new Error("Move document failed or denied");
      setSuccessMsg("Document moved successfully");
      setShowMoveModal(false);
      refreshList();
    } catch (err: unknown)
    {
      setErrorMsg(err instanceof Error ? err.message : "Move failed");
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) =>
  {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    try
    {
      setErrorMsg(null);
      const res = await fetch("/api/enterprise/documents/folders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: newFolderName.trim(),
          parentId: selectedFolderId,
          departmentScope: newFolderScope
        })
      });
      if (!res.ok) throw new Error("Folder creation failed or denied");
      setSuccessMsg("Folder created successfully");
      setShowFolderModal(false);
      setNewFolderName("");
      loadFolders();
    } catch (err: unknown)
    {
      setErrorMsg(err instanceof Error ? err.message : "Folder creation failed");
    }
  };

  const handleUpload = async (e: React.FormEvent) =>
  {
    e.preventDefault();
    if (!selectedFile) return;
    if (viewerKind(selectedFile.name, selectedFile.type) === "other")
    {
      setErrorMsg("Choose a PDF, Excel or Word file.");
      return;
    }

    setUploading(true);
    setErrorMsg(null);
    try
    {

      const inline = selectedFile.size <= INLINE_UPLOAD_BYTES;
      const payload = {
        fileName: selectedFile.name,
        contentType: selectedFile.type || "application/octet-stream",
        contentBase64: inline ? await toBase64(selectedFile) : "",
        storage: inline ? "server" : "browser",
        sizeBytes: selectedFile.size,
        checksumSha256: inline ? undefined : await sha256Hex(selectedFile),
        folderId: uploadFolderId || selectedFolderId || null,
        department: uploadDept,
        entityType: uploadEntityType,
        entityId: null,
        classification: uploadClassification
      };

      const res = await fetch("/api/enterprise/documents/upload", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (!res.ok)
      {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || err.message || (res.status === 413 ? "This file is too large to upload here." : "Upload rejected"));
      }
      const created = await res.json().catch(() => null) as DocumentRecord | null;
      if (created?.id) await cacheFile(created.id, selectedFile);

      setSuccessMsg(`File "${selectedFile.name}" verified and stored in vault`);
      setShowUploadModal(false);
      setSelectedFile(null);
      refreshList();
    } catch (err: unknown)
    {
      setErrorMsg(err instanceof Error ? err.message : "Upload rejected");
    } finally
    {
      setUploading(false);
    }
  };

  const formatBytes = (bytes: number) =>
  {
    if (!bytes || bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  };

  return (
    <div className="enterprise-container">{confirmDialog}
      <div className="enterprise-header">
        <div>
          <h1 className="enterprise-title">Document vault</h1>
          <p className="enterprise-subtitle">
            Store and share trade documents by department, with version history and controlled downloads.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
          <button
            className={`vault-action-btn ${showTrash ? "primary" : ""}`}
            onClick={() =>
            {
              setShowTrash(!showTrash);
              startTransition(() =>
              {
                loadDocuments(selectedFolderId, searchTerm, deptFilter, entityTypeFilter, classFilter, !showTrash);
              });
            }}
          >
            {showTrash ? "View Active Files" : "Trash / Archive"}
          </button>
          <button className="vault-action-btn" onClick={() => setShowFolderModal(true)}>
            + New Folder
          </button>
          <button className="vault-action-btn primary" onClick={() => setShowUploadModal(true)}>
            + Upload Document
          </button>
        </div>
      </div>

      {metrics && (
        <div className="vault-metrics-row">
          <div className="vault-metric-card">
            <span className="vault-metric-val">{metrics.totalDocuments}</span>
            <span className="vault-metric-label">Active Documents</span>
          </div>
          <div className="vault-metric-card">
            <span className="vault-metric-val">{formatBytes(metrics.totalStorageBytes)}</span>
            <span className="vault-metric-label">Vault Storage</span>
          </div>
          <div className="vault-metric-card">
            <span className="vault-metric-val">{metrics.totalVersions}</span>
            <span className="vault-metric-label">Total Versions</span>
          </div>
          <div className="vault-metric-card">
            <span className="vault-metric-val">{metrics.totalDownloads}</span>
            <span className="vault-metric-label">Verified Downloads</span>
          </div>
          <div className="vault-metric-card">
            <span className="vault-metric-val" style={{ color: metrics.accessDeniedCount > 0 ? "#dc2626" : "#166534" }}>
              {metrics.accessDeniedCount}
            </span>
            <span className="vault-metric-label">Enforced Denials</span>
          </div>
        </div>
      )}

      {errorMsg && (
        <div style={{ padding: "0.75rem 1rem", background: "#fee2e2", border: "1px solid #f87171", borderRadius: "6px", color: "#991b1b", marginTop: "1rem" }}>
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div style={{ padding: "0.75rem 1rem", background: "#dcfce7", border: "1px solid #86efac", borderRadius: "6px", color: "#166534", marginTop: "1rem" }}>
          {successMsg}
        </div>
      )}

      <div className="vault-grid">
        {                                          }
        <aside className="vault-sidebar">
          <div className="vault-sidebar-title">
            <span>Directories</span>
            <span style={{ fontSize: "0.75rem", fontWeight: "normal" }}>{folders.length} folders</span>
          </div>

          <ul className="folder-tree">
            <li
              className={`folder-item ${selectedFolderId === null ? "active" : ""}`}
              onClick={() => handleFolderSelect(null)}
            >
              <span className="folder-icon">📂</span>
              <span>All Directories</span>
            </li>
            {folders.map(f => (
              <li
                key={f.id}
                className={`folder-item ${selectedFolderId === f.id ? "active" : ""}`}
                onClick={() => handleFolderSelect(f.id)}
              >
                <span className="folder-icon">📁</span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {f.name}
                </span>
                <span className="folder-scope-pill">{f.departmentScope}</span>
              </li>
            ))}
          </ul>
        </aside>

        {                    }
        <main className="vault-main">
          <div className="vault-controls">
            <form onSubmit={handleSearch} className="vault-search-box">
              <input
                type="text"
                className="vault-input"
                placeholder="Search documents by filename..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
              />
              <button type="submit" className="vault-action-btn">
                Search
              </button>
            </form>

            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <select
                className="vault-select"
                value={deptFilter}
                onChange={e =>
                {
                  setDeptFilter(e.target.value);
                  startTransition(() =>
                  {
                    loadDocuments(selectedFolderId, searchTerm, e.target.value, entityTypeFilter, classFilter, showTrash);
                  });
                }}
              >
                <option value="ALL">All Departments</option>
                <option value="GLOBAL">Global</option>
                <option value="SOURCING">Sourcing</option>
                <option value="LOGISTICS">Logistics</option>
                <option value="FINANCE">Finance</option>
                <option value="BD">Business Dev</option>
              </select>

              <select
                className="vault-select"
                value={classFilter}
                onChange={e =>
                {
                  setClassFilter(e.target.value);
                  startTransition(() =>
                  {
                    loadDocuments(selectedFolderId, searchTerm, deptFilter, entityTypeFilter, e.target.value, showTrash);
                  });
                }}
              >
                <option value="ALL">All Classifications</option>
                <option value="PUBLIC">Public</option>
                <option value="INTERNAL">Internal</option>
                <option value="RESTRICTED">Restricted</option>
                <option value="CONFIDENTIAL">Confidential</option>
              </select>

              <select
                className="vault-select"
                value={entityTypeFilter}
                onChange={e =>
                {
                  setEntityTypeFilter(e.target.value);
                  startTransition(() =>
                  {
                    loadDocuments(selectedFolderId, searchTerm, deptFilter, e.target.value, classFilter, showTrash);
                  });
                }}
              >
                <option value="ALL">All Entities</option>
                <option value="GENERAL">General</option>
                <option value="CUSTOMER">Customer</option>
                <option value="SUPPLIER">Supplier</option>
                <option value="RFQ">RFQ</option>
                <option value="QUOTE">Quote</option>
                <option value="SHIPMENT">Shipment</option>
                <option value="COMPLIANCE">Compliance</option>
              </select>

              <div style={{ display: "flex", border: "1px solid #cbd5e1", borderRadius: "6px", overflow: "hidden" }}>
                <button
                  type="button"
                  style={{
                    padding: "0.375rem 0.5rem",
                    background: viewMode === "table" ? "#0284c7" : "#fff",
                    color: viewMode === "table" ? "#fff" : "#334155",
                    border: "none", cursor: "pointer"
                  }}
                  onClick={() => setViewMode("table")}
                  title="Table view"
                >
                  ☰
                </button>
                <button
                  type="button"
                  style={{
                    padding: "0.375rem 0.5rem",
                    background: viewMode === "grid" ? "#0284c7" : "#fff",
                    color: viewMode === "grid" ? "#fff" : "#334155",
                    border: "none", cursor: "pointer"
                  }}
                  onClick={() => setViewMode("grid")}
                  title="Grid view"
                >
                  ▦
                </button>
              </div>
            </div>
          </div>

          {                                       }
          {isPending ? (
            <div style={{ textAlign: "center", padding: "3rem", background: "#fff", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
              Scanning zero-trust policy boundaries...
            </div>
          ) : documents.length === 0 ? (
            <div style={{ textAlign: "center", padding: "3rem", background: "#fff", borderRadius: "8px", border: "1px solid #e2e8f0", color: "#64748b" }}>
              {showTrash ? "Trash is empty." : "No authorized documents matching current filters."}
            </div>
          ) : viewMode === "table" ? (
            <div className="vault-table-container">
              <table className="vault-table">
                <thead>
                  <tr>
                    <th>File Name</th>
                    <th>Classification</th>
                    <th>Dept</th>
                    <th>Entity</th>
                    <th>Version</th>
                    <th>Size</th>
                    <th>SHA-256</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map(d => (
                    <tr key={d.id}>
                      <td>
                        <button type="button" className="file-name-cell" onClick={() => handleOpenDrawer(d)} style={{ cursor: "pointer", background: "none", border: 0, padding: 0, font: "inherit", textAlign: "left" }} aria-label={"Open details for " + d.fileName}>
                          <span className="file-type-icon">
                            {d.contentType.includes("pdf") ? "📕" : d.contentType.includes("image") ? "🖼️" : d.contentType.includes("sheet") || d.fileName.endsWith(".csv") ? "📊" : "📄"}
                          </span>
                          <span style={{ color: "#0369a1", textDecoration: "underline" }}>{d.fileName}</span>
                          {d.isQuarantined && <span style={{ color: "#dc2626", fontWeight: "bold" }}>[QUARANTINED]</span>}
                        </button>
                      </td>
                      <td>
                        <span className={`classification-badge ${d.classification.toLowerCase()}`}>
                          {d.classification}
                        </span>
                      </td>
                      <td>
                        <span style={{ fontSize: "0.75rem", fontWeight: 600, color: "#475569" }}>
                          {d.department}
                        </span>
                      </td>
                      <td>
                        <span style={{ fontSize: "0.75rem", color: "#64748b" }}>
                          {d.entityType}
                        </span>
                      </td>
                      <td>
                        <span style={{ fontSize: "0.75rem", background: "#f1f5f9", padding: "0.125rem 0.375rem", borderRadius: "4px" }}>
                          v{d.versionCount}
                        </span>
                      </td>
                      <td>{formatBytes(d.sizeBytes)}</td>
                      <td>
                        <span className="checksum-pill" title={d.checksumSha256}>
                          {d.checksumSha256.substring(0, 8)}…
                        </span>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "0.375rem" }}>
                          {!showTrash ? (
                            <>
                              <button
                                className="vault-action-btn primary"
                                onClick={() => handleView(d)}
                                title="Open in the document viewer"
                              >
                                View
                              </button>
                              <button
                                className="vault-action-btn"
                                onClick={() => handleDownload(d)}
                                title="Single-use secure download"
                              >
                                Download
                              </button>
                              <button
                                className="vault-action-btn"
                                onClick={() => handleOpenDrawer(d)}
                              >
                                Details
                              </button>
                              <button
                                className="vault-action-btn danger"
                                onClick={() => handleDelete(d.id)}
                              >
                                Delete
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                className="vault-action-btn primary"
                                onClick={() => handleRestore(d.id)}
                              >
                                Restore
                              </button>
                              <button
                                className="vault-action-btn danger"
                                onClick={() => handlePermanentPurge(d.id)}
                              >
                                Purge
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="vault-cards-grid">
              {documents.map(d => (
                <div key={d.id} className="vault-file-card" role="button" tabIndex={0} aria-label={"Open details for " + d.fileName} onClick={() => handleOpenDrawer(d)} onKeyDown={(e) =>
                { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " "))
                { e.preventDefault(); handleOpenDrawer(d); } }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <span style={{ fontSize: "1.75rem" }}>
                      {d.contentType.includes("pdf") ? "📕" : d.contentType.includes("image") ? "🖼️" : d.contentType.includes("sheet") || d.fileName.endsWith(".csv") ? "📊" : "📄"}
                    </span>
                    <span className={`classification-badge ${d.classification.toLowerCase()}`}>
                      {d.classification}
                    </span>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: "0.9375rem", color: "#0f172a", wordBreak: "break-all" }}>
                    {d.fileName}
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", color: "#64748b" }}>
                    <span>{d.department} • v{d.versionCount}</span>
                    <span>{formatBytes(d.sizeBytes)}</span>
                  </div>
                  <div style={{ display: "flex", gap: "0.5rem", marginTop: "auto" }}>
                    <button
                      className="vault-action-btn primary"
                      style={{ flex: 1 }}
                      onClick={(e) =>
                      { e.stopPropagation(); handleView(d); }}
                    >
                      View
                    </button>
                    <button
                      className="vault-action-btn"
                      style={{ flex: 1 }}
                      onClick={(e) =>
                      { e.stopPropagation(); handleDownload(d); }}
                    >
                      Download
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div style={{ fontSize: "0.8125rem", color: "#64748b", padding: "0.5rem" }}>
            Total authorized records: {totalCount}
          </div>
        </main>
      </div>

      {                                      }
      {selectedDoc && (
        <div className="vault-drawer-backdrop" onClick={() => setSelectedDoc(null)}>
          <div className="vault-drawer" onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div>
                <h2 style={{ fontSize: "1.125rem", fontWeight: 700, margin: 0, wordBreak: "break-all" }}>
                  {selectedDoc.fileName}
                </h2>
                <div style={{ fontSize: "0.75rem", color: "#64748b", marginTop: "0.25rem" }}>
                  ID: {selectedDoc.id}
                </div>
              </div>
              <button className="vault-action-btn" onClick={() => setSelectedDoc(null)}>✕</button>
            </div>

            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <span className={`classification-badge ${selectedDoc.classification.toLowerCase()}`}>
                {selectedDoc.classification}
              </span>
              <span className="folder-scope-pill" style={{ marginLeft: 0 }}>
                {selectedDoc.department}
              </span>
              <span style={{ fontSize: "0.75rem", background: "#f1f5f9", padding: "0.125rem 0.5rem", borderRadius: "4px" }}>
                Version {selectedDoc.versionCount}
              </span>
            </div>

            {selectedDoc.isQuarantined && (
              <div style={{ padding: "0.75rem 1rem", background: "#fee2e2", border: "1px solid #f87171", borderRadius: "6px", color: "#991b1b", fontSize: "0.8125rem" }}>
                <strong>CRITICAL SECURITY ALERT:</strong> Document failed cryptographic integrity verification or was quarantined ({selectedDoc.quarantineReason || "Integrity mismatch"}). Binary downloads and preview are locked down.
              </div>
            )}

            {selectedDoc.deletedAt ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                <div style={{ padding: "0.75rem 1rem", background: "#fef3c7", border: "1px solid #fcd34d", borderRadius: "6px", color: "#92400e", fontSize: "0.8125rem" }}>
                  <strong>Trash / Archived:</strong> Soft-deleted on {new Date(selectedDoc.deletedAt).toLocaleString()}. Restore document to enable download, preview, versioning, or sharing.
                </div>
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <button className="vault-action-btn primary" onClick={() => handleRestore(selectedDoc.id)}>
                    Restore Document
                  </button>
                  <button className="vault-action-btn danger" onClick={() => handlePermanentPurge(selectedDoc.id)}>
                    Permanently Purge
                  </button>
                </div>
              </div>
            ) : (

              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <button
                  className="vault-action-btn primary"
                  disabled={selectedDoc.isQuarantined}
                  onClick={() => handleDownload(selectedDoc)}
                  style={selectedDoc.isQuarantined ? { opacity: 0.5, cursor: "not-allowed" } : {}}
                  title={selectedDoc.isQuarantined ? "Quarantined document cannot be downloaded" : "Single-use secure download"}
                >
                  Download (Token)
                </button>
                <button
                  className="vault-action-btn"
                  disabled={selectedDoc.isQuarantined}
                  onClick={() => handlePreview(selectedDoc)}
                  style={selectedDoc.isQuarantined ? { opacity: 0.5, cursor: "not-allowed" } : {}}
                  title={selectedDoc.isQuarantined ? "Quarantined document cannot be previewed" : "Safe browser preview"}
                >
                  Safe Preview
                </button>
                <button
                  className="vault-action-btn"
                  disabled={selectedDoc.isQuarantined}
                  onClick={() => setShowVersionModal(true)}
                  style={selectedDoc.isQuarantined ? { opacity: 0.5, cursor: "not-allowed" } : {}}
                >
                  + New Version
                </button>
                <button
                  className="vault-action-btn"
                  disabled={selectedDoc.isQuarantined}
                  onClick={() => setShowShareModal(true)}
                  style={selectedDoc.isQuarantined ? { opacity: 0.5, cursor: "not-allowed" } : {}}
                >
                  Share
                </button>
                <button
                  className="vault-action-btn"
                  disabled={selectedDoc.isQuarantined}
                  onClick={() => setShowMoveModal(true)}
                  style={selectedDoc.isQuarantined ? { opacity: 0.5, cursor: "not-allowed" } : {}}
                >
                  Move
                </button>
              </div>
            )}

            {                                }
            {previewUrl && (
              <div style={{ border: "1px solid #cbd5e1", borderRadius: "8px", overflow: "hidden", height: "260px" }}>
                <iframe src={previewUrl} style={{ width: "100%", height: "100%", border: "none" }} title="Document Preview" />
              </div>
            )}

            {                      }
            <div style={{ background: "#f8fafc", padding: "1rem", borderRadius: "8px", fontSize: "0.8125rem", display: "flex", flexDirection: "column", gap: "0.375rem" }}>
              <div><strong>Size:</strong> {formatBytes(selectedDoc.sizeBytes)}</div>
              <div><strong>SHA-256:</strong> <span className="checksum-pill">{selectedDoc.checksumSha256}</span></div>
              <div><strong>MIME Type:</strong> {selectedDoc.contentType}</div>
              <div><strong>Entity Attachment:</strong> {selectedDoc.entityType} {selectedDoc.entityId ? `(${selectedDoc.entityId})` : ""}</div>
              <div><strong>Uploaded By:</strong> {selectedDoc.uploadedBy} on {new Date(selectedDoc.createdAt).toLocaleString()}</div>
              {selectedDoc.updatedBy && (
                <div><strong>Last Modified:</strong> {selectedDoc.updatedBy} on {new Date(selectedDoc.updatedAt).toLocaleString()}</div>
              )}
            </div>

            {                     }
            <div>
              <h3 style={{ fontSize: "0.875rem", fontWeight: 700, textTransform: "uppercase", color: "#64748b", marginBottom: "0.5rem" }}>
                Version History ({docVersions.length})
              </h3>
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                {docVersions.map(v => (
                  <li key={v.id} style={{ padding: "0.75rem", background: "#f8fafc", borderRadius: "6px", fontSize: "0.8125rem", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <div><strong>Version {v.versionNumber}</strong> • {formatBytes(v.sizeBytes)}</div>
                      <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
                        {v.createdBy} on {new Date(v.createdAt).toLocaleDateString()} {v.comment ? `— "${v.comment}"` : ""}
                      </div>
                    </div>
                    <button
                      className="vault-action-btn"
                      onClick={() => handleDownload(selectedDoc, v.versionNumber)}
                    >
                      Download
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {                         }
            <div>
              <h3 style={{ fontSize: "0.875rem", fontWeight: 700, textTransform: "uppercase", color: "#64748b", marginBottom: "0.5rem" }}>
                Custody Chain
              </h3>
              <ul className="vault-audit-timeline" style={{ maxHeight: "200px" }}>
                {docAuditLogs.map(l => (
                  <li key={l.id} className="vault-audit-item">
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <strong>{l.action}</strong>
                      <span style={{ fontSize: "0.6875rem", color: "#64748b" }}>{new Date(l.createdAt).toLocaleTimeString()}</span>
                    </div>
                    <div style={{ color: "#334155" }}>Actor: {l.actor}</div>
                    {l.detail && <div style={{ color: "#64748b", fontSize: "0.75rem" }}>{l.detail}</div>}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {                     }
      {viewerDoc && (
        <div className="vault-modal-backdrop" onClick={closeViewer}>
          <div className="vault-modal vault-viewer" role="dialog" aria-label={`Viewing ${viewerDoc.fileName}`} onClick={(e) => e.stopPropagation()}>
            <div className="vault-modal-header">
              <div style={{ minWidth: 0 }}>
                <h2 className="vault-modal-title" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{viewerDoc.fileName}</h2>
                <div className="vault-viewer-meta">
                  {KIND_LABEL[viewerKind(viewerDoc.fileName, viewerDoc.contentType)]} · {viewerDoc.classification} · {viewerDoc.department} · v{viewerDoc.versionCount} · {formatBytes(viewerDoc.sizeBytes)} · uploaded by {viewerDoc.uploadedBy}
                </div>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", flexShrink: 0 }}>
                <button className="vault-action-btn" onClick={() => handleDownload(viewerDoc)}>Download</button>
                <button className="vault-action-btn" onClick={() =>
                { const doc = viewerDoc; closeViewer(); handleOpenDrawer(doc); }}>Details</button>
                <button className="vault-action-btn" onClick={closeViewer} aria-label="Close viewer">✕</button>
              </div>
            </div>
            <div className="vault-viewer-body">
              <DocumentViewer key={viewerDoc.id} fileName={viewerDoc.fileName} contentType={viewerDoc.contentType}
                load={loadViewerFile} onDownload={() => handleDownload(viewerDoc)} />
            </div>
          </div>
        </div>
      )}

      {                                  }
      {showUploadModal && (
        <div className="vault-modal-backdrop">
          <div className="vault-modal">
            <div className="vault-modal-header">
              <h2 className="vault-modal-title">Upload Enterprise Document</h2>
              <button className="vault-action-btn" onClick={() =>
              { setShowUploadModal(false); setSelectedFile(null); }}>✕</button>
            </div>

            <form onSubmit={handleUpload} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                  File (PDF, Excel or Word)
                </label>
                <input
                  type="file"
                  className="vault-input"
                  accept=".pdf,.xlsx,.xlsm,.xls,.docx,.doc,application/pdf"
                  onChange={e =>
                  {
                    if (e.target.files && e.target.files[0]) setSelectedFile(e.target.files[0]);
                  }}
                  required
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                    Department Ownership
                  </label>
                  <select className="vault-select" style={{ width: "100%" }} value={uploadDept} onChange={e => setUploadDept(e.target.value)}>
                    <option value="GLOBAL">Global</option>
                    <option value="SOURCING">Sourcing</option>
                    <option value="LOGISTICS">Logistics</option>
                    <option value="FINANCE">Finance</option>
                    <option value="BD">Business Dev</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                    Classification
                  </label>
                  <select className="vault-select" style={{ width: "100%" }} value={uploadClassification} onChange={e => setUploadClassification(e.target.value)}>
                    <option value="INTERNAL">Internal</option>
                    <option value="RESTRICTED">Restricted</option>
                    <option value="CONFIDENTIAL">Confidential</option>
                    <option value="PUBLIC">Public</option>
                  </select>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                    Destination Directory
                  </label>
                  <select className="vault-select" style={{ width: "100%" }} value={uploadFolderId} onChange={e => setUploadFolderId(e.target.value)}>
                    <option value="">(Root)</option>
                    {folders.map(f => (
                      <option key={f.id} value={f.id}>{f.name} ({f.departmentScope})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                    Entity Scope
                  </label>
                  <select className="vault-select" style={{ width: "100%" }} value={uploadEntityType} onChange={e => setUploadEntityType(e.target.value)}>
                    <option value="GENERAL">General</option>
                    <option value="CUSTOMER">Customer Contract</option>
                    <option value="SUPPLIER">Supplier Profile</option>
                    <option value="RFQ">RFQ Pricing</option>
                    <option value="QUOTE">Commercial Quote</option>
                    <option value="SHIPMENT">Shipment Freight</option>
                    <option value="COMPLIANCE">Compliance / COA</option>
                  </select>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "0.5rem" }}>
                <button type="button" className="vault-action-btn" onClick={() => setShowUploadModal(false)}>Cancel</button>
                <button type="submit" className="vault-action-btn primary" disabled={uploading || !selectedFile}>
                  {uploading ? "Verifying..." : "Validate & Upload"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {                              }
      {showVersionModal && selectedDoc && (
        <div className="vault-modal-backdrop">
          <div className="vault-modal">
            <div className="vault-modal-header">
              <h2 className="vault-modal-title">Upload Version {selectedDoc.versionCount + 1}</h2>
              <button className="vault-action-btn" onClick={() => setShowVersionModal(false)}>✕</button>
            </div>
            <form onSubmit={handleUploadNewVersion} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                  New Version File
                </label>
                <input
                  type="file"
                  className="vault-input"
                  onChange={e =>
                  { if (e.target.files && e.target.files[0]) setVersionFile(e.target.files[0]); }}
                  required
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                  Version Revision Comment
                </label>
                <input
                  type="text"
                  className="vault-input"
                  placeholder="e.g., Countersigned revision after legal review"
                  value={versionComment}
                  onChange={e => setVersionComment(e.target.value)}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
                <button type="button" className="vault-action-btn" onClick={() => setShowVersionModal(false)}>Cancel</button>
                <button type="submit" className="vault-action-btn primary" disabled={uploading || !versionFile}>
                  {uploading ? "Updating..." : "Commit Version"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {                          }
      {showShareModal && selectedDoc && (
        <div className="vault-modal-backdrop">
          <div className="vault-modal">
            <div className="vault-modal-header">
              <h2 className="vault-modal-title">Grant Zero-Trust Access</h2>
              <button className="vault-action-btn" onClick={() => setShowShareModal(false)}>✕</button>
            </div>
            <form onSubmit={handleShare} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                    Grantee Type
                  </label>
                  <select className="vault-select" style={{ width: "100%" }} value={shareType} onChange={e => setShareType(e.target.value as "USER" | "DEPARTMENT")}>
                    <option value="DEPARTMENT">Department</option>
                    <option value="USER">Specific User</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                    Target Identifier
                  </label>
                  <input
                    type="text"
                    className="vault-input"
                    placeholder={shareType === "DEPARTMENT" ? "LOGISTICS, FINANCE, SOURCING" : "username"}
                    value={shareTarget}
                    onChange={e => setShareTarget(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                    Permission Level
                  </label>
                  <select className="vault-select" style={{ width: "100%" }} value={shareLevel} onChange={e => setShareLevel(e.target.value as "VIEW" | "DOWNLOAD" | "EDIT" | "ADMIN")}>
                    <option value="VIEW">VIEW</option>
                    <option value="DOWNLOAD">DOWNLOAD</option>
                    <option value="EDIT">EDIT</option>
                    <option value="ADMIN">ADMIN</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                    Expiry (Days)
                  </label>
                  <input
                    type="number"
                    className="vault-input"
                    value={shareDays}
                    onChange={e => setShareDays(Number(e.target.value))}
                    min={1}
                    max={365}
                  />
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
                <button type="button" className="vault-action-btn" onClick={() => setShowShareModal(false)}>Cancel</button>
                <button type="submit" className="vault-action-btn primary">Grant Share</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {                         }
      {showMoveModal && selectedDoc && (
        <div className="vault-modal-backdrop">
          <div className="vault-modal">
            <div className="vault-modal-header">
              <h2 className="vault-modal-title">Move Document to Directory</h2>
              <button className="vault-action-btn" onClick={() => setShowMoveModal(false)}>✕</button>
            </div>
            <form onSubmit={handleMove} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                  Target Directory
                </label>
                <select className="vault-select" style={{ width: "100%" }} value={targetFolderId} onChange={e => setTargetFolderId(e.target.value)}>
                  <option value="">(Root)</option>
                  {folders.map(f => (
                    <option key={f.id} value={f.id}>{f.name} ({f.departmentScope})</option>
                  ))}
                </select>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
                <button type="button" className="vault-action-btn" onClick={() => setShowMoveModal(false)}>Cancel</button>
                <button type="submit" className="vault-action-btn primary">Move Document</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {                      }
      {showFolderModal && (
        <div className="vault-modal-backdrop">
          <div className="vault-modal">
            <div className="vault-modal-header">
              <h2 className="vault-modal-title">Create Directory Folder</h2>
              <button className="vault-action-btn" onClick={() => setShowFolderModal(false)}>✕</button>
            </div>
            <form onSubmit={handleCreateFolder} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                  Folder Name
                </label>
                <input
                  type="text"
                  className="vault-input"
                  placeholder="e.g., Q1 Customs Declarations"
                  value={newFolderName}
                  onChange={e => setNewFolderName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 600, marginBottom: "0.25rem" }}>
                  Department Scope
                </label>
                <select className="vault-select" style={{ width: "100%" }} value={newFolderScope} onChange={e => setNewFolderScope(e.target.value)}>
                  <option value="GLOBAL">Global (All Departments)</option>
                  <option value="SOURCING">Sourcing & Procurement</option>
                  <option value="LOGISTICS">Logistics & Customs</option>
                  <option value="FINANCE">Finance & Accounting</option>
                  <option value="BD">Business Development</option>
                </select>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
                <button type="button" className="vault-action-btn" onClick={() => setShowFolderModal(false)}>Cancel</button>
                <button type="submit" className="vault-action-btn primary">Create Folder</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
