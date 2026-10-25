"use client";

import { useEffect, useMemo, useState } from "react";

export type ViewerKind = "pdf" | "excel" | "word" | "image" | "legacy" | "other";

/** Decide how a file is shown, from its name first and its content type second. */
export function viewerKind(fileName: string, contentType: string): ViewerKind
{
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf" || contentType === "application/pdf") return "pdf";
  if (ext === "xlsx" || ext === "xlsm" || contentType.includes("spreadsheetml")) return "excel";
  if (ext === "docx" || contentType.includes("wordprocessingml")) return "word";
  if (ext === "xls" || ext === "doc") return "legacy";
  if (contentType.startsWith("image/")) return "image";
  return "other";
}

export const KIND_LABEL: Record<ViewerKind, string> = {
  pdf: "PDF", excel: "Excel", word: "Word", image: "Image", legacy: "Older Office file", other: "File"
};

type Props =
{
  fileName: string;
  contentType: string;
  load: () => Promise<Blob>;
  onDownload: () => void;
};

type State =
  |
  { status: "loading" }
  |
  { status: "error"; message: string }
  |
  { status: "pdf" | "image"; url: string }
  |
  { status: "excel"; sheets: Sheet[] }
  |
  { status: "word"; html: string };

export function DocumentViewer({ fileName, contentType, load, onDownload }: Props)
{
  const kind = viewerKind(fileName, contentType);
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() =>
  {
    let cancelled = false;
    let objectUrl: string | null = null;
    (async () =>
    {
      if (kind === "legacy" || kind === "other") return;
      try
      {
        const blob = await load();
        if (kind === "pdf" || kind === "image")
        {
          objectUrl = URL.createObjectURL(kind === "pdf" ? new Blob([blob], { type: "application/pdf" }) : blob);
          if (!cancelled) setState({ status: kind, url: objectUrl });
        } else if (kind === "excel")
        {
          const sheets = await readWorkbook(await blob.arrayBuffer());
          if (!cancelled) setState({ status: "excel", sheets });
        } else
        {
          const html = await readWordDocument(await blob.arrayBuffer());
          if (!cancelled) setState({ status: "word", html });
        }
      } catch (error)
      {
        if (!cancelled) setState({ status: "error", message: error instanceof Error ? error.message : "This file could not be opened." });
      }
    })();
    return () =>
    {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [kind, load]);

  if (kind === "legacy" || kind === "other")
    return (
      <Notice
        text={kind === "legacy"
          ? "This is an older Office format (.xls or .doc). Save it as .xlsx or .docx to view it here, or download it."
          : "This file type can't be shown in the browser."}
        onDownload={onDownload}
      />
    );
  if (state.status === "loading") return <div className="dv-notice"><span className="dv-spinner" aria-hidden />Opening {KIND_LABEL[kind]} document…</div>;
  if (state.status === "error") return <Notice text={state.message} onDownload={onDownload} />;
  if (state.status === "pdf") return <iframe src={state.url} title={`Preview of ${fileName}`} className="dv-frame" />;
  // eslint-disable-next-line @next/next/no-img-element -- a local object URL, not an optimisable asset
  if (state.status === "image") return <div className="dv-image-wrap"><img src={state.url} alt={fileName} className="dv-image" /></div>;
  if (state.status === "excel") return <ExcelView sheets={state.sheets} />;
  return "html" in state ? <WordView html={state.html} /> : null;
}

function Notice({ text, onDownload }:
{ text: string; onDownload: () => void })
{
  return (
    <div className="dv-notice">
      <p>{text}</p>
      <button className="vault-action-btn primary" onClick={onDownload}>Download</button>
    </div>
  );
}



type CellView =
{ text: string; style: React.CSSProperties; colSpan?: number; rowSpan?: number; hidden?: boolean };
type Sheet =
{ name: string; widths: number[]; rows: CellView[][]; totalRows: number; totalCols: number };

const MAX_ROWS = 2000;
const MAX_COLS = 60;

const colName = (n: number) =>
{ let s = ""; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const argb = (c?:
{ argb?: string }) => (c?.argb && c.argb.length === 8 ? `#${c.argb.slice(2)}` : undefined);

function cellText(cell:
{ value: unknown; text: string; numFmt?: string })
{
  const v = cell.value;
  if (typeof v === "number")
  {
    const fmt = cell.numFmt ?? "";
    const decimals = /0\.(0+)/.exec(fmt)?.[1].length ?? (Number.isInteger(v) ? 0 : 2);
    const text = v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: fmt.includes(",") || Math.abs(v) >= 10000 });
    return fmt.includes("%") ? `${(v * 100).toFixed(decimals)}%` : text;
  }
  if (v instanceof Date) return v.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  if (v && typeof v === "object" && "result" in v) return String((v as
  { result: unknown }).result ?? "");
  return cell.text ?? "";
}

async function readWorkbook(data: ArrayBuffer): Promise<Sheet[]>
{
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(data);
  return workbook.worksheets.filter(ws => ws.state !== "hidden" && ws.state !== "veryHidden").map(ws =>
  {
    const totalRows = ws.actualRowCount ? ws.rowCount : 0, totalCols = ws.columnCount;
    const rowsN = Math.min(totalRows, MAX_ROWS), colsN = Math.min(Math.max(totalCols, 1), MAX_COLS);
    const widths = Array.from({ length: colsN }, (_, i) => Math.round(((ws.getColumn(i + 1).width ?? 10) * 7.2) + 10));
    const rows: CellView[][] = [];
    for (let r = 1; r <= rowsN; r++)
    {
      const row = ws.getRow(r), cells: CellView[] = [];
      for (let c = 1; c <= colsN; c++)
      {
        const cell = row.getCell(c);
        const font = cell.font ?? {}, fill = cell.fill as
        { type?: string; fgColor?:
        { argb?: string } } | undefined;
        const align = cell.alignment ?? {};
        cells.push({ text: cellText(cell as unknown as
        { value: unknown; text: string; numFmt?: string }), style: {
          fontWeight: font.bold ? 700 : undefined, fontStyle: font.italic ? "italic" : undefined,
          textDecoration: font.underline ? "underline" : undefined, color: argb(font.color),
          fontSize: font.size ? `${Math.min(font.size, 20) * 1.1}px` : undefined,
          background: fill?.type === "pattern" ? argb(fill.fgColor) : undefined,
          textAlign: (align.horizontal as React.CSSProperties["textAlign"]) ?? (typeof cell.value === "number" ? "right" : undefined),
          whiteSpace: align.wrapText ? "normal" : undefined } });
      }
      rows.push(cells);
    }
    const merges = ((ws.model as
    { merges?: string[] }).merges ?? []);
    for (const range of merges)
    {
      const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(range);
      if (!m) continue;
      const col = (s: string) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
      const r1 = +m[2], r2 = +m[4], c1 = col(m[1]), c2 = col(m[3]);
      if (r1 > rowsN || c1 > colsN) continue;
      for (let r = r1; r <= Math.min(r2, rowsN); r++)
        for (let c = c1; c <= Math.min(c2, colsN); c++) if (r !== r1 || c !== c1) rows[r - 1][c - 1].hidden = true;
      Object.assign(rows[r1 - 1][c1 - 1], { colSpan: Math.min(c2, colsN) - c1 + 1, rowSpan: Math.min(r2, rowsN) - r1 + 1 });
    }
    return { name: ws.name, widths, rows, totalRows, totalCols };
  });
}

function ExcelView({ sheets }:
{ sheets: Sheet[] })
{
  const [active, setActive] = useState(0);
  const [zoom, setZoom] = useState(100);
  const sheet = sheets[active];
  if (!sheet) return <div className="dv-notice">This workbook has no visible sheets.</div>;
  return (
    <div className="dv-excel">
      <div className="dv-toolbar">
        <span>{sheet.totalRows.toLocaleString()} rows × {sheet.totalCols} columns</span>
        <Zoom value={zoom} onChange={setZoom} />
      </div>
      <div className="dv-grid-scroll">
        <table className="dv-grid" style={{ zoom: zoom / 100 }}>
          <colgroup><col style={{ width: 46 }} />{sheet.widths.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
          <thead><tr><th className="dv-corner" />{sheet.widths.map((_, i) => <th key={i}>{colName(i + 1)}</th>)}</tr></thead>
          <tbody>
            {sheet.rows.map((row, r) => (
              <tr key={r}>
                <th>{r + 1}</th>
                {row.map((cell, c) => cell.hidden ? null : (
                  <td key={c} style={cell.style} colSpan={cell.colSpan} rowSpan={cell.rowSpan}>{cell.text}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {(sheet.totalRows > MAX_ROWS || sheet.totalCols > MAX_COLS) && (
          <div className="dv-more">Showing the first {Math.min(sheet.totalRows, MAX_ROWS).toLocaleString()} rows and {Math.min(sheet.totalCols, MAX_COLS)} columns. Download the file to see everything.</div>
        )}
      </div>
      <div className="dv-tabs" role="tablist">
        {sheets.map((s, i) => (
          <button key={s.name} role="tab" aria-selected={i === active} className={i === active ? "active" : ""} onClick={() => setActive(i)}>{s.name}</button>
        ))}
      </div>
    </div>
  );
}



async function readWordDocument(data: ArrayBuffer)
{
  const mammoth = (await import("mammoth")).default;
  const result = await mammoth.convertToHtml({ arrayBuffer: data });
  // Keep only safe links: the document comes from an upload.
  const doc = new DOMParser().parseFromString(`<div>${result.value}</div>`, "text/html");
  doc.querySelectorAll("a[href]").forEach(a =>
  {
    const href = a.getAttribute("href") ?? "";
    if (!/^(https?:|mailto:|#)/i.test(href)) a.removeAttribute("href");
    else if (!href.startsWith("#"))
    { a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener noreferrer"); }
  });
  doc.querySelectorAll("img").forEach(img =>
  { if (!/^data:image\//.test(img.getAttribute("src") ?? "")) img.remove(); });
  const html = doc.body.firstElementChild?.innerHTML ?? "";
  return html.trim() ? html : "<p><em>This document has no text.</em></p>";
}

function WordView({ html }:
{ html: string })
{
  const [zoom, setZoom] = useState(100);
  const content = useMemo(() => ({ __html: html }), [html]);
  return (
    <div className="dv-word">
      <div className="dv-toolbar"><span>Word document</span><Zoom value={zoom} onChange={setZoom} /></div>
      <div className="dv-word-scroll">
        <article className="dv-page" style={{ zoom: zoom / 100 }} dangerouslySetInnerHTML={content} />
      </div>
    </div>
  );
}

function Zoom({ value, onChange }:
{ value: number; onChange: (v: number) => void })
{
  return (
    <div className="dv-zoom">
      <button onClick={() => onChange(Math.max(50, value - 10))} aria-label="Zoom out">−</button>
      <span>{value}%</span>
      <button onClick={() => onChange(Math.min(200, value + 10))} aria-label="Zoom in">+</button>
    </div>
  );
}
