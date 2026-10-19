"use client";

import { useEffect, useState, useCallback } from "react";
import {
  Globe, Building2, UploadCloud, CheckCircle2, AlertTriangle, ShieldCheck,
  Search, RefreshCw, ChevronRight, X, FileSpreadsheet, ShieldAlert
} from "lucide-react";
import "./partner-intelligence.css";
import { useConfirmDialog } from "@/components/confirm-dialog";

type Tab = "overview" | "directory" | "import" | "reviews";

type SheetPreview =
{
  sheetName: string;
  template: string;
  headers: string[];
  sampleRows: string[][];
  totalSampleRows: number;
};

type PreviewData =
{
  fileName: string;
  fileSizeBytes: number;
  totalSheets: number;
  sheets: SheetPreview[];
};

type OverviewData =
{
  totalSourceRows: number;
  countryCoverageCount: number;
  totalPartners: number;
  verifiedPartners: number;
  pendingDuplicateReviews: number;
  activeImportBatches: number;
  regionBreakdown:
  { region: string; count: number }[];
  topCountries:
  { country: string; count: number }[];
};

type Partner =
{
  id: string;
  reference: string;
  companyName: string;
  countryCode: string | null;
  countryName: string | null;
  sourceRegion: string | null;
  city: string | null;
  primaryEmail: string | null;
  primaryPhone: string | null;
  verificationStatus: string;
  totalSourceOccurrences: number;
  confidenceScore: number;
  createdAt: string;
};

type PartnerDetail = Partner &
{
  website: string | null;
  outreachStatus: string;
  internalNotes: string | null;
  businessEntityId?: string | null;
  businessEntityReference?: string | null;
  contacts:
  { id: string; fullName: string; positionTitle: string; email: string; phone: string; communicationChannel: string }[];
  capabilities:
  { id: string; capabilityType: string; description: string }[];
  routes:
  { id: string; origin: string; destination: string; transportMode: string }[];
  directories:
  { id: string; directoryName: string }[];
  sourceEvidence:
  { id: string; fileName: string; sheetName: string; rowNumber: number; templateType: string; validationStatus: string }[];
};

type DuplicateReview =
{
  id: string;
  targetPartnerId: string;
  targetCompanyName: string;
  targetCountry: string;
  candidatePartnerId: string;
  candidateCompanyName: string;
  candidateCountry: string;
  similarityScore: number;
  matchReasonsJson: string;
  status: string;
  createdAt: string;
};

type ImportBatch =
{
  id: string;
  fileName: string;
  fileChecksum: string;
  fileSizeBytes: number;
  totalSheets: number;
  totalRows: number;
  processedRows: number;
  validRows: number;
  flaggedRows: number;
  rejectedRows: number;
  status: string;
  uploadedBy: string;
  createdAt: string;
};

export function PartnerIntelligenceDesk()
{
  const [confirmDialog, askConfirm] = useConfirmDialog();
  const [tab, setTab] = useState<Tab>("overview");
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [totalPartners, setTotalPartners] = useState(0);
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  const [regionFilter, setRegionFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [reviews, setReviews] = useState<DuplicateReview[]>([]);
  const [selectedPartner, setSelectedPartner] = useState<PartnerDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewData, setPreviewData] = useState<PreviewData | null>(null);
  const [promoting, setPromoting] = useState(false);
  const [batches, setBatches] = useState<ImportBatch[]>([]);

  const loadBatches = useCallback(async () =>
  {
    try
    {
      const res = await fetch("/api/partner-intelligence/import/batches");
      if (res.ok)
      {
        setBatches(await res.json());
      }
    } catch
    {}
  }, []);

  const loadOverview = useCallback(async () =>
  {
    try
    {
      const res = await fetch("/api/partner-intelligence/overview");
      if (res.ok)
      {
        setOverview(await res.json());
      }
    } catch
    {}
  }, []);

  const loadPartners = useCallback(async () =>
  {
    setLoading(true);
    try
    {
      const params = new URLSearchParams({
        page: String(page),
        size: "20",
        ...(query ? { q: query } : {}),
        ...(regionFilter !== "ALL" ? { region: regionFilter } : {}),
        ...(statusFilter !== "ALL" ? { status: statusFilter } : {})
      });
      const res = await fetch(`/api/partner-intelligence/partners?${params}`);
      if (res.ok)
      {
        const data = await res.json();
        setPartners(data.content || []);
        setTotalPartners(data.totalElements || 0);
      }
    } finally
    {
      setLoading(false);
    }
  }, [page, query, regionFilter, statusFilter]);

  const loadReviews = useCallback(async () =>
  {
    try
    {
      const res = await fetch("/api/partner-intelligence/reviews");
      if (res.ok)
      {
        setReviews(await res.json());
      }
    } catch
    {}
  }, []);

  useEffect(() =>
  {
    let active = true;
    (async () =>
    {
      try
      {
        const [oRes, pRes, rRes, bRes] = await Promise.all([
          fetch("/api/partner-intelligence/overview").catch(() => null),
          fetch(`/api/partner-intelligence/partners?page=${page}&size=20${query ? `&q=${encodeURIComponent(query)}` : ""}${regionFilter !== "ALL" ? `&region=${regionFilter}` : ""}${statusFilter !== "ALL" ? `&status=${statusFilter}` : ""}`).catch(() => null),
          fetch("/api/partner-intelligence/reviews").catch(() => null),
          fetch("/api/partner-intelligence/import/batches").catch(() => null)
        ]);
        if (!active) return;
        if (oRes?.ok) setOverview(await oRes.json());
        if (pRes?.ok)
        {
          const data = await pRes.json();
          setPartners(data.content || []);
          setTotalPartners(data.totalElements || 0);
        }
        if (rRes?.ok) setReviews(await rRes.json());
        if (bRes?.ok) setBatches(await bRes.json());
      } catch
      {}
    })();
    return () =>
    { active = false; };
  }, [page, query, regionFilter, statusFilter]);

  const openPartnerDetail = async (id: string) =>
  {
    try
    {
      const res = await fetch(`/api/partner-intelligence/partners/${id}`);
      if (res.ok)
      {
        setSelectedPartner(await res.json());
      }
    } catch
    {}
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) =>
  {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setUploadStatus("Inspecting template & headers...");

    const formData = new FormData();
    formData.append("file", file);

    try
    {
      const res = await fetch("/api/partner-intelligence/import/preview", {
        method: "POST",
        body: formData
      });
      if (res.ok)
      {
        const preview = await res.json();
        setPreviewData(preview);
        setUploadStatus(`Detected ${preview.totalSheets} worksheets. Ready for staging.`);
      } else
      {
        setUploadStatus("Failed to inspect file.");
      }
    } catch
    {
      setUploadStatus("Error during inspection.");
    }
  };

  const handleExecuteImport = async () =>
  {
    if (!selectedFile) return;
    setUploading(true);
    setUploadStatus("Executing streaming import, staging & deduplication...");

    const formData = new FormData();
    formData.append("file", selectedFile);

    try
    {
      const res = await fetch("/api/partner-intelligence/import/upload", {
        method: "POST",
        body: formData
      });
      if (res.ok)
      {
        const result = await res.json();
        setUploadStatus(`Successfully processed ${result.totalRows} source rows (${result.validRows} valid, ${result.flaggedRows} flagged).`);
        loadOverview();
        loadPartners();
        loadReviews();
        loadBatches();
      } else
      {
        setUploadStatus("Import failed: Upstream rejection.");
      }
    } catch
    {
      setUploadStatus("Import failed due to network error.");
    } finally
    {
      setUploading(false);
    }
  };

  const handleReviewDecision = async (id: string, decision: "MERGE" | "SEPARATE_CONFIRMED") =>
  {
    try
    {
      const res = await fetch(`/api/partner-intelligence/reviews/${id}/decide`, {
        method: "POST",
        headers: { "Content-type": "application/json" },
        body: JSON.stringify({ decision, notes: `Decision: ${decision} by reviewer.` })
      });
      if (res.ok)
      {
        loadReviews();
        loadPartners();
        loadOverview();
      }
    } catch
    {}
  };

  const handlePromoteToEntity = async (partnerId: string) =>
  {
    setPromoting(true);
    try
    {
      const res = await fetch(`/api/partner-intelligence/partners/${partnerId}/link-entity`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entityKind: "PARTNER" })
      });
      if (res.ok)
      {
        const data = await res.json();
        void askConfirm({ title: "Partner linked to the entity registry", message: `Reference: ${data.entityReference}`, tone: "success", notice: true });
        openPartnerDetail(partnerId);
        loadPartners();
        loadOverview();
      } else
      {
        void askConfirm({ title: "Could not link partner", message: "Promoting this partner to the entity registry failed. Please try again.", tone: "danger", notice: true });
      }
    } finally
    {
      setPromoting(false);
    }
  };

  return (
    <div className="pi-root">{confirmDialog}
      {            }
      <header className="pi-header">
        <div className="pi-title-group">
          <p className="nx-eyebrow">
            <span /> GLOBAL LOGISTICS PARTNER INTELLIGENCE
          </p>
          <h1>Global Partner Intelligence & Import Engine</h1>
          <p>Multi-source logistics directory, verified trade lanes, and intelligent Excel consolidation</p>
        </div>

        <div className="pi-tabs" role="tablist" aria-label="Partner Intelligence views">
          <button
            type="button"
            className={`pi-tab ${tab === "overview" ? "active" : ""}`}
            onClick={() => setTab("overview")}
            role="tab"
            aria-selected={tab === "overview"}
          >
            <Globe size={15} />
            <span>Overview</span>
          </button>
          <button
            type="button"
            className={`pi-tab ${tab === "directory" ? "active" : ""}`}
            onClick={() => setTab("directory")}
            role="tab"
            aria-selected={tab === "directory"}
          >
            <Building2 size={15} />
            <span>Directory</span>
            <span className="pi-badge">{totalPartners}</span>
          </button>
          <button
            type="button"
            className={`pi-tab ${tab === "import" ? "active" : ""}`}
            onClick={() => setTab("import")}
            role="tab"
            aria-selected={tab === "import"}
          >
            <UploadCloud size={15} />
            <span>Excel Import Center</span>
          </button>
          <button
            type="button"
            className={`pi-tab ${tab === "reviews" ? "active" : ""}`}
            onClick={() => setTab("reviews")}
            role="tab"
            aria-selected={tab === "reviews"}
          >
            <ShieldAlert size={15} />
            <span>Duplicate Review</span>
            {reviews.length > 0 && <span className="pi-badge">{reviews.length}</span>}
          </button>
        </div>
      </header>

      {                     }
      {tab === "overview" && (
        <>
          <section className="pi-metrics-grid" aria-label="Global Intelligence Metrics">
            <div className="pi-metric-card">
              <div className="pi-metric-head">
                <span className="pi-metric-label">Source Rows Staged</span>
                <div className="pi-metric-icon"><FileSpreadsheet size={16} /></div>
              </div>
              <div className="pi-metric-val">{overview ? overview.totalSourceRows.toLocaleString() : "—"}</div>
              <div className="pi-metric-sub">From imported partner lists</div>
            </div>

            <div className="pi-metric-card">
              <div className="pi-metric-head">
                <span className="pi-metric-label">Country Coverage</span>
                <div className="pi-metric-icon"><Globe size={16} /></div>
              </div>
              <div className="pi-metric-val">{overview ? overview.countryCoverageCount : "—"}</div>
              <div className="pi-metric-sub">Verified ISO-2 territories</div>
            </div>

            <div className="pi-metric-card">
              <div className="pi-metric-head">
                <span className="pi-metric-label">Consolidated Partners</span>
                <div className="pi-metric-icon"><Building2 size={16} /></div>
              </div>
              <div className="pi-metric-val">{overview ? overview.totalPartners.toLocaleString() : "—"}</div>
              <div className="pi-metric-sub">Deduplicated companies</div>
            </div>

            <div className="pi-metric-card">
              <div className="pi-metric-head">
                <span className="pi-metric-label">Vetted / Reputable</span>
                <div className="pi-metric-icon"><ShieldCheck size={16} /></div>
              </div>
              <div className="pi-metric-val">{overview ? overview.verifiedPartners.toLocaleString() : "—"}</div>
              <div className="pi-metric-sub">Commercial partners</div>
            </div>

            <div className="pi-metric-card">
              <div className="pi-metric-head">
                <span className="pi-metric-label">Duplicate Reviews</span>
                <div className="pi-metric-icon"><AlertTriangle size={16} /></div>
              </div>
              <div className="pi-metric-val">{overview ? overview.pendingDuplicateReviews : "—"}</div>
              <div className="pi-metric-sub">Human review queue</div>
            </div>
          </section>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
            <div className="pi-panel">
              <div className="pi-panel-head">
                <div>
                  <h2>Regional Distribution</h2>
                  <p>Logistics partner density across global zones</p>
                </div>
              </div>
              <div style={{ padding: "16px 20px", display: "grid", gap: "10px" }}>
                {overview?.regionBreakdown.map(r => (
                  <div
                    key={r.region}
                    onClick={() =>
                    {
                      setRegionFilter(r.region);
                      setTab("directory");
                      setPage(0);
                    }}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "13px",
                      padding: "8px 12px",
                      borderRadius: "6px",
                      background: "var(--nx-subtle, #0c1523)",
                      color: "var(--nx-ink, #e6edf6)",
                      border: "1px solid var(--nx-line, #1c2b3e)",
                      cursor: "pointer",
                      transition: "all 0.15s ease"
                    }}
                  >
                    <span>{r.region.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, ch => ch.toUpperCase())}</span>
                    <strong style={{ color: "var(--nx-ink, #75adff)" }}>{r.count.toLocaleString()} {r.count === 1 ? "partner" : "partners"} →</strong>
                  </div>
                ))}
              </div>
            </div>

            <div className="pi-panel">
              <div className="pi-panel-head">
                <div>
                  <h2>Top Freight Sourcing Territories</h2>
                  <p>Highest partner density by country (Click to explore)</p>
                </div>
              </div>
              <div style={{ padding: "16px 20px", display: "grid", gap: "10px" }}>
                {overview?.topCountries.map(c => (
                  <div
                    key={c.country}
                    onClick={() =>
                    {
                      setQuery(c.country);
                      setTab("directory");
                      setPage(0);
                    }}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "13px",
                      padding: "8px 12px",
                      borderRadius: "6px",
                      background: "var(--nx-subtle, #0c1523)",
                      color: "var(--nx-ink, #e6edf6)",
                      border: "1px solid var(--nx-line, #1c2b3e)",
                      cursor: "pointer",
                      transition: "all 0.15s ease"
                    }}
                  >
                    <span>{c.country}</span>
                    <strong style={{ color: "var(--nx-ink, #41c9a5)" }}>{c.count.toLocaleString()} {c.count === 1 ? "partner" : "partners"} →</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {                      }
      {tab === "directory" && (
        <section className="pi-panel">
          <div className="pi-panel-head">
            <div>
              <h2>Global Logistics Partner Directory</h2>
              <p>Faceted search across companies, countries, contacts and service capabilities</p>
            </div>
            <button type="button" className="pi-btn-secondary" onClick={() => loadPartners()}>
              <RefreshCw size={13} className={loading ? "nx-spin" : ""} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="pi-toolbar">
            <div className="pi-search-box">
              <Search size={15} color="#64748b" />
              <input
                type="text"
                placeholder="Search company name, city, or email..."
                value={query}
                onChange={e =>
                {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                onKeyDown={e => e.key === "Enter" && loadPartners()}
              />
            </div>

            <select
              className="pi-select"
              value={regionFilter}
              onChange={e =>
              {
                setRegionFilter(e.target.value);
                setPage(0);
              }}
              aria-label="Filter by geographic region"
            >
              <option value="ALL">All Regions</option>
              <option value="Asia">Asia</option>
              <option value="Europe">Europe</option>
              <option value="North America">North America</option>
              <option value="Latin America">Latin America</option>
              <option value="Middle East">Middle East</option>
              <option value="Oceania">Oceania</option>
            </select>

            <select
              className="pi-select"
              value={statusFilter}
              onChange={e =>
              {
                setStatusFilter(e.target.value);
                setPage(0);
              }}
              aria-label="Filter by verification status"
            >
              <option value="ALL">All Verification Statuses</option>
              <option value="UNVERIFIED">Unverified</option>
              <option value="VETTED">Vetted</option>
              <option value="REPUTABLE_PARTNER">Reputable Partner</option>
            </select>

            <button type="button" className="pi-btn-primary" onClick={() => loadPartners()}>
              Apply Filter
            </button>
          </div>

          <div className="pi-table-wrap">
            <table className="pi-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Company Name</th>
                  <th>Territory</th>
                  <th>Region</th>
                  <th>Primary Email</th>
                  <th>Direct Phone</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {partners.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: "center", padding: "32px", color: "#8ea4c1" }}>
                      No partner companies match your criteria.
                    </td>
                  </tr>
                ) : (
                  partners.map(p => (
                    <tr key={p.id}>
                      <td style={{ fontFamily: "monospace", color: "#75adff" }}>{p.reference}</td>
                      <td>
                        <strong>{p.companyName}</strong>
                        {p.city && <div style={{ fontSize: "11px", color: "#8ea4c1" }}>{p.city}</div>}
                      </td>
                      <td>{p.countryName || p.countryCode || "—"}</td>
                      <td>{p.sourceRegion || "Global"}</td>
                      <td>{p.primaryEmail || "—"}</td>
                      <td>{p.primaryPhone || "—"}</td>
                      <td>
                        <span className={`pi-status-tag ${p.verificationStatus === "VETTED" ? "pi-status-vetted" : p.verificationStatus === "REPUTABLE_PARTNER" ? "pi-status-reputable" : "pi-status-unverified"}`}>
                          {p.verificationStatus}
                        </span>
                      </td>
                      <td>
                        <button type="button" className="pi-btn-secondary" onClick={() => openPartnerDetail(p.id)}>
                          <span>Profile</span>
                          <ChevronRight size={13} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {totalPartners > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "1rem", flexWrap: "wrap", gap: "10px" }}>
              <span style={{ fontSize: "12px", color: "#8ea4c1" }}>
                Showing {Math.min(page * 20 + 1, totalPartners)}–{Math.min((page + 1) * 20, totalPartners)} of {totalPartners} partners
              </span>
              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                <button
                  type="button"
                  className="pi-btn-secondary"
                  disabled={page === 0}
                  onClick={() => setPage(p => Math.max(0, p - 1))}
                >
                  Previous
                </button>
                <span style={{ fontSize: "12px", color: "#8ea4c1", padding: "0 6px" }}>
                  Page {page + 1} of {Math.max(1, Math.ceil(totalPartners / 20))}
                </span>
                <button
                  type="button"
                  className="pi-btn-secondary"
                  disabled={(page + 1) * 20 >= totalPartners}
                  onClick={() => setPage(p => p + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {                                }
      {tab === "import" && (
        <section className="pi-panel">
          <div className="pi-panel-head">
            <div>
              <h2>Partner Workbook Import</h2>
              <p>Preview and stage Excel workbooks or complete cell-value Markdown exports</p>
            </div>
          </div>

          <label className="pi-dropzone">
            <input
              type="file"
              accept=".xlsx,.xls,.csv,.md,.markdown,.txt"
              style={{ display: "none" }}
              onChange={handleFileSelect}
            />
            <div className="pi-dropzone-icon">
              <UploadCloud size={24} />
            </div>
            <div>
              <strong style={{ fontSize: "14px", display: "block" }}>
                {selectedFile ? selectedFile.name : "Select or drop partner workbook (.xlsx, .xls, .csv, .md, .txt)"}
              </strong>
              <span style={{ fontSize: "12px", color: "#8ea4c1" }}>
                Markdown exports keep original worksheet names and Excel row positions for source review.
              </span>
            </div>
            {selectedFile && (
              <span style={{ fontSize: "11px", color: "#75adff" }}>
                {(selectedFile.size / 1024 / 1024).toFixed(2)} MB
              </span>
            )}
          </label>

          {uploadStatus && (
            <div style={{ margin: "0 20px 16px", padding: "12px 16px", background: "#0d1726", border: "1px solid #29394f", borderRadius: "8px", fontSize: "12.5px" }}>
              {uploadStatus}
            </div>
          )}

          {previewData && (
            <div style={{ margin: "0 20px 20px", display: "flex", flexDirection: "column", gap: "12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3 style={{ fontSize: "14px", margin: 0 }}>Detected Sheets ({previewData.totalSheets})</h3>
                <button
                  type="button"
                  className="pi-btn-primary"
                  onClick={handleExecuteImport}
                  disabled={uploading}
                >
                  <FileSpreadsheet size={15} />
                  <span>{uploading ? "Ingesting & Deduplicating..." : "Stage & Process Workbook"}</span>
                </button>
              </div>

              <div className="pi-table-wrap" style={{ border: "1px solid #29394f", borderRadius: "8px" }}>
                <table className="pi-table">
                  <thead>
                    <tr>
                      <th>Sheet Name</th>
                      <th>Detected Template</th>
                      <th>Detected Columns</th>
                      <th>Sample Header Match</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewData.sheets.map((s: SheetPreview) => (
                      <tr key={s.sheetName}>
                        <td><strong>{s.sheetName}</strong></td>
                        <td style={{ color: "#75adff" }}>{s.template}</td>
                        <td>{s.headers.length} columns</td>
                        <td style={{ fontSize: "11px", color: "#8ea4c1" }}>{s.headers.slice(0, 5).join(", ")}...</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {                                                        }
          <div style={{ margin: "24px 20px 20px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <h3 style={{ fontSize: "14px", margin: 0, color: "#75adff" }}>Historical Import Batches & Provenance Audit Trail</h3>
              <button type="button" className="pi-btn-secondary" onClick={loadBatches}>
                <RefreshCw size={13} />
                <span>Refresh Batches</span>
              </button>
            </div>

            <div className="pi-table-wrap" style={{ border: "1px solid #29394f", borderRadius: "8px" }}>
              <table className="pi-table">
                <thead>
                  <tr>
                    <th>Batch File</th>
                    <th>SHA-256 Checksum</th>
                    <th>Total Rows</th>
                    <th>Valid / Flagged</th>
                    <th>Uploaded By</th>
                    <th>Status</th>
                    <th>Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: "center", padding: "24px", color: "#8ea4c1" }}>
                        No historical batches recorded yet. Upload a regional partner workbook above.
                      </td>
                    </tr>
                  ) : (
                    batches.map(b => (
                      <tr key={b.id}>
                        <td><strong>{b.fileName}</strong></td>
                        <td style={{ fontFamily: "monospace", fontSize: "11px", color: "#8ea4c1" }}>{b.fileChecksum ? b.fileChecksum.substring(0, 16) + "..." : "—"}</td>
                        <td>{b.totalRows.toLocaleString()}</td>
                        <td>
                          <span style={{ color: "#41c9a5" }}>{b.validRows}</span> / <span style={{ color: "#f2be65" }}>{b.flaggedRows}</span>
                        </td>
                        <td>{b.uploadedBy}</td>
                        <td>
                          <span className={`pi-status-tag ${b.status === "COMPLETED" ? "pi-status-vetted" : b.status === "FAILED" ? "pi-status-unverified" : "pi-status-reputable"}`}>
                            {b.status}
                          </span>
                        </td>
                        <td style={{ fontSize: "11px", color: "#8ea4c1" }}>{new Date(b.createdAt).toLocaleString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {                             }
      {tab === "reviews" && (
        <section className="pi-panel">
          <div className="pi-panel-head">
            <div>
              <h2>Human-in-the-Loop Duplicate Review Queue</h2>
              <p>Authorized review decisions preventing silent company merges</p>
            </div>
            <button type="button" className="pi-btn-secondary" onClick={() => loadReviews()}>
              <RefreshCw size={13} />
              <span>Refresh Queue</span>
            </button>
          </div>

          {reviews.length === 0 ? (
            <div style={{ padding: "40px", textAlign: "center", color: "#8ea4c1" }}>
              <CheckCircle2 size={32} color="#41c9a5" style={{ margin: "0 auto 8px" }} />
              <p style={{ margin: 0, fontWeight: 600 }}>Zero pending duplicate conflicts.</p>
              <small>All candidate partner records are cleanly isolated or resolved.</small>
            </div>
          ) : (
            reviews.map(r => (
              <div key={r.id} className="pi-review-card">
                <div className="pi-review-header">
                  <span style={{ fontSize: "12px", color: "#8ea4c1" }}>
                    Candidate Match · Similarity: <strong style={{ color: "#f2be65" }}>{r.similarityScore}%</strong>
                  </span>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button
                      type="button"
                      className="pi-btn-primary"
                      style={{ background: "#1f883d" }}
                      onClick={() => handleReviewDecision(r.id, "MERGE")}
                    >
                      Merge Contacts Under Target
                    </button>
                    <button
                      type="button"
                      className="pi-btn-secondary"
                      onClick={() => handleReviewDecision(r.id, "SEPARATE_CONFIRMED")}
                    >
                      Confirm Separate Entities
                    </button>
                  </div>
                </div>

                <div className="pi-review-match-grid">
                  <div className="pi-review-box">
                    <span style={{ fontSize: "11px", color: "#75adff", fontWeight: 700 }}>EXISTING TARGET PARTNER</span>
                    <strong style={{ fontSize: "14px" }}>{r.targetCompanyName}</strong>
                    <span style={{ fontSize: "12px", color: "#8ea4c1" }}>Country: {r.targetCountry || "Unknown"}</span>
                  </div>

                  <div className="pi-review-vs">VS</div>

                  <div className="pi-review-box">
                    <span style={{ fontSize: "11px", color: "#f2be65", fontWeight: 700 }}>NEW CANDIDATE MATCH</span>
                    <strong style={{ fontSize: "14px" }}>{r.candidateCompanyName}</strong>
                    <span style={{ fontSize: "12px", color: "#8ea4c1" }}>Country: {r.candidateCountry || "Unknown"}</span>
                  </div>
                </div>

                <div style={{ fontSize: "11.5px", color: "#8ea4c1" }}>
                  <strong>Match Criteria:</strong> {r.matchReasonsJson}
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {                          }
      {selectedPartner && (
        <div className="pi-modal-backdrop" onClick={() => setSelectedPartner(null)}>
          <div className="pi-modal" onClick={e => e.stopPropagation()}>
            <div className="pi-modal-head">
              <div>
                <span style={{ fontSize: "11px", fontFamily: "monospace", color: "#75adff" }}>{selectedPartner.reference}</span>
                <h2 style={{ margin: "2px 0 0", fontSize: "18px" }}>{selectedPartner.companyName}</h2>
                <span style={{ fontSize: "12px", color: "#8ea4c1" }}>
                  {selectedPartner.city ? `${selectedPartner.city}, ` : ""}{selectedPartner.countryName} ({selectedPartner.sourceRegion})
                </span>
              </div>
              <button
                type="button"
                className="nx-icon"
                onClick={() => setSelectedPartner(null)}
                aria-label="Close dialog"
              >
                <X size={18} />
              </button>
            </div>

            <div className="pi-modal-body">
              {                                               }
              <div style={{ background: "#0a1320", border: "1px solid #1e3a5f", borderRadius: "8px", padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                <div>
                  <span style={{ fontSize: "11px", color: "#8ea4c1", textTransform: "uppercase", letterSpacing: "0.5px" }}>Corporate Registry Status</span>
                  <div style={{ marginTop: "3px" }}>
                    {selectedPartner.businessEntityReference ? (
                      <span style={{ color: "#41c9a5", fontWeight: 600, fontSize: "13px" }}>
                        Linked Corporate Entity: <code style={{ background: "#112233", padding: "2px 6px", borderRadius: "4px" }}>{selectedPartner.businessEntityReference}</code>
                      </span>
                    ) : (
                      <span style={{ color: "#f2be65", fontSize: "13px" }}>
                        Unlinked Catalog Partner (Not promoted to Legal Business Entity)
                      </span>
                    )}
                  </div>
                </div>
                {!selectedPartner.businessEntityReference && (
                  <button
                    type="button"
                    className="pi-btn-primary"
                    disabled={promoting}
                    onClick={() => handlePromoteToEntity(selectedPartner.id)}
                  >
                    <ShieldCheck size={14} />
                    <span>{promoting ? "Promoting..." : "Promote to Corporate Business Entity"}</span>
                  </button>
                )}
              </div>

              {              }
              <div>
                <h3 style={{ fontSize: "13px", fontWeight: 700, margin: "0 0 10px", color: "#75adff" }}>
                  Named Commercial Contacts ({selectedPartner.contacts.length})
                </h3>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  {selectedPartner.contacts.map(c => (
                    <div key={c.id} style={{ background: "#0d1726", padding: "10px 14px", borderRadius: "8px", border: "1px solid #29394f", fontSize: "12px" }}>
                      <strong>{c.fullName}</strong>
                      <div style={{ color: "#8ea4c1", fontSize: "11px" }}>{c.positionTitle || "Contact"}</div>
                      {c.email && <div style={{ color: "#75adff", marginTop: "4px" }}>✉ {c.email}</div>}
                      {c.phone && <div style={{ color: "#afc1d9" }}>☎ {c.phone}</div>}
                    </div>
                  ))}
                </div>
              </div>

              {                  }
              <div>
                <h3 style={{ fontSize: "13px", fontWeight: 700, margin: "0 0 10px", color: "#75adff" }}>
                  Verified Freight Lanes ({selectedPartner.routes.length})
                </h3>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  {selectedPartner.routes.map(r => (
                    <span key={r.id} style={{ background: "#0d1726", padding: "6px 12px", borderRadius: "6px", border: "1px solid #29394f", fontSize: "12px" }}>
                      {r.origin} ➔ {r.destination} ({r.transportMode})
                    </span>
                  ))}
                </div>
              </div>

              {                       }
              <div>
                <h3 style={{ fontSize: "13px", fontWeight: 700, margin: "0 0 10px", color: "#75adff" }}>
                  Source Staging Evidence ({selectedPartner.sourceEvidence.length} records)
                </h3>
                <div style={{ fontSize: "11.5px", color: "#8ea4c1", background: "#0d1726", padding: "12px", borderRadius: "8px", border: "1px solid #29394f" }}>
                  {selectedPartner.sourceEvidence.map(e => (
                    <div key={e.id} style={{ padding: "4px 0", borderBottom: "1px solid #1c2b3e" }}>
                      File: <strong>{e.fileName}</strong> · Sheet: <strong>{e.sheetName}</strong> · Row #{e.rowNumber} · Status: <span style={{ color: "#41c9a5" }}>{e.validationStatus}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
