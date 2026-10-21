/** Builds small real .xlsx and .docx files for the demo document vault (no dependencies: a stored, uncompressed zip). */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) =>
{
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (data: Uint8Array) =>
{
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function zip(files: Record<string, string>): Uint8Array<ArrayBuffer>
{
  const encoder = new TextEncoder();
  const local: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files))
  {
    const nameBytes = encoder.encode(name), data = encoder.encode(text), crc = crc32(data);
    const header = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, nameBytes.length, 2]]
      .forEach(([at, value, size]) => size === 4 ? header.setUint32(at, value, true) : header.setUint16(at, value, true));
    const entry = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, nameBytes.length, 2], [42, offset, 4]]
      .forEach(([at, value, size]) => size === 4 ? entry.setUint32(at, value, true) : entry.setUint16(at, value, true));
    local.push(new Uint8Array(header.buffer), nameBytes, data);
    central.push(new Uint8Array(entry.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const centralSize = central.reduce((n, part) => n + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  const count = Object.keys(files).length;
  [[0, 0x06054b50, 4], [8, count, 2], [10, count, 2], [12, centralSize, 4], [16, offset, 4]]
    .forEach(([at, value, size]) => size === 4 ? end.setUint32(at, value, true) : end.setUint16(at, value, true));
  const parts = [...local, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts)
  { out.set(part, at); at += part.length; }
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

type SheetData =
{ name: string; widths: number[]; rows: (string | number | null)[][]; headerRows?: number; totalRow?: boolean; money?: number[] };

const colName = (n: number) =>
{ let s = ""; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

/** An .xlsx workbook: 1 bold grey header, 2 money (#,##0.00), 3 bold text, 4 bold money, 5 whole number (#,##0), 6 bold whole number. */
export function buildXlsx(sheets: SheetData[])
{
  const sheetXml = (sheet: SheetData) =>
  {
    const rows = sheet.rows.map((row, r) =>
    {
      const header = r < (sheet.headerRows ?? 1), total = sheet.totalRow && r === sheet.rows.length - 1;
      const cells = row.map((value, c) =>
      {
        if (value === null) return "";
        const ref = `${colName(c + 1)}${r + 1}`;
        if (typeof value === "number")
        {
          const money = sheet.money?.includes(c);
          return `<c r="${ref}" s="${money ? (total ? 4 : 2) : (total ? 6 : 5)}"><v>${value}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr" s="${header ? 1 : total ? 3 : 0}"><is><t>${esc(value)}</t></is></c>`;
      }).join("");
      return `<row r="${r + 1}">${cells}</row>`;
    }).join("");
    const cols = sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("");
    return `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${cols}</cols><sheetData>${rows}</sheetData></worksheet>`;
  };
  const files: Record<string, string> = {
    "[Content_Types].xml": `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7E6E6"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="7"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf fontId="1" applyFont="1"/><xf numFmtId="164" fontId="1" applyNumberFormat="1" applyFont="1"/><xf numFmtId="3" applyNumberFormat="1"/><xf numFmtId="3" fontId="1" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`,
  };
  sheets.forEach((s, i) =>
  { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s); });
  return zip(files);
}

type Block =
{ h1: string } |
{ h2: string } |
{ p: string; bold?: boolean } |
{ table: string[][] };

/** A .docx with Title/Heading styles, paragraphs and simple bordered tables. */
export function buildDocx(blocks: Block[])
{
  const run = (text: string, bold = false) => `<w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
  const para = (text: string, style?: string, bold = false) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}${run(text, bold)}</w:p>`;
  const body = blocks.map(b =>
  {
    if ("h1" in b) return para(b.h1, "Heading1");
    if ("h2" in b) return para(b.h2, "Heading2");
    if ("p" in b) return para(b.p, undefined, b.bold);
    const border = '<w:tblBorders>' + ["top", "left", "bottom", "right", "insideH", "insideV"].map(s => `<w:${s} w:val="single" w:sz="4" w:color="999999"/>`).join("") + "</w:tblBorders>";
    return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>${border}</w:tblPr>${b.table.map((row, r) => `<w:tr>${row.map(cell => `<w:tc>${para(cell, undefined, r === 0)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
  }).join("");
  return zip({
    "[Content_Types].xml": `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "word/styles.xml": `${XML}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style></w:styles>`,
    "word/document.xml": `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`,
  });
}

export const samplePackingList = () => buildXlsx([
  { name: "Packing list", widths: [8, 34, 10, 14, 14, 16], totalRow: true, money: [3, 5], rows: [
    ["Line", "Description", "Qty", "Unit price", "Net kg", "Amount (USD)"],
    ["1", "Front steer axle 7.5t (FA-750)", 12, 1180, 2280, 14160],
    ["2", "Heavy duty rear axle 13t (HD-1300)", 4, 2150, 1720, 8600],
    ["3", "Brake drum 420mm (BD-420)", 40, 92.5, 1840, 3700],
    ["4", "Air brake chamber type 24 (AB-22)", 60, 38, 252, 2280],
    ["5", "12-speed gearbox (GB-12S)", 2, 4300, 820, 8600],
    [null, "Total", 118, null, 6912, 37340],
  ] },
  { name: "Shipment", widths: [22, 40], rows: [
    ["Field", "Value"], ["Shipment", "SHP-1052"], ["Sales order", "SO-3312"], ["Port of loading", "Shanghai, CN"],
    ["Port of discharge", "San Antonio, CL"], ["Consignee", "Andes Logistics SA – San Antonio"], ["Containers", "1 x 40ft HC"],
  ] },
]);

export const sampleQualityAgreement = () => buildDocx([
  { h1: "Supplier Quality Agreement" },
  { p: "Between SHL International Group (the Buyer) and Pune Drivetrain Pvt (the Supplier)." },
  { h2: "1. Scope" },
  { p: "This agreement covers gearboxes, air brake chambers and related spare parts supplied for truck fleets in Bangladesh, the UAE, Nigeria and Chile." },
  { h2: "2. Quality requirements" },
  { p: "The Supplier keeps an ISO 9001:2015 certified quality system and supplies a test report and certificate of conformity with every shipment." },
  { table: [["Requirement", "Target", "Evidence"], ["Defect rate", "Below 0.5%", "Monthly quality report"], ["On-time delivery", "95% or better", "Shipment records"],
    ["Inspection", "Pre-shipment, every order", "Third-party inspection certificate"]] },
  { h2: "3. Non-conformance" },
  { p: "Non-conforming goods are replaced or credited within 30 days of notice. Repeated failures lead to a supplier review." },
  { p: "Signed for SHL International Group: Procurement Manager", bold: true },
  { p: "Signed for Pune Drivetrain Pvt: Head of Exports", bold: true },
]);
