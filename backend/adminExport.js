import zlib from "node:zlib";

// Precompute IEEE 802.3 CRC-32 lookup table for PKZIP OOXML (.xlsx) archive generation
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const INVALID_XML_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

function escapeXml(value) {
  return String(value ?? "")
    .replace(INVALID_XML_CHARS_RE, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Masks email addresses cleanly while preserving domain context for audit review.
 */
export function maskEmailValue(email) {
  if (!email || typeof email !== "string") return "";
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf("@");
  if (atIdx <= 1) return atIdx > 0 ? `***${trimmed.slice(atIdx)}` : "***";
  return `${trimmed.slice(0, 2)}***${trimmed.slice(atIdx)}`;
}

/**
 * Masks IPv4 / IPv6 addresses cleanly when PII redaction is enabled.
 */
export function maskIpValue(ip) {
  if (!ip || typeof ip !== "string") return "";
  const trimmed = ip.trim();
  if (!trimmed || trimmed.toLowerCase() === "unknown") return trimmed;
  if (trimmed.includes(".")) {
    const parts = trimmed.split(".");
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.*.*`;
  }
  if (trimmed.includes(":")) {
    const parts = trimmed.split(":");
    return `${parts.slice(0, 3).join(":")}:*`;
  }
  return "***";
}

/**
 * Normalizes a cell value into a primitive display string or number for tabular export.
 */
export function normalizeCellValue(val) {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? "" : val.toISOString();
  }
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "number") return Number.isFinite(val) ? val : "";
  if (typeof val === "object") {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

/**
 * Neutralizes spreadsheet formula injection (OWASP) and applies RFC 4180 quoting.
 */
export function sanitizeDelimitedCell(raw, delimiter = ",") {
  let str = normalizeCellValue(raw);
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return String(raw);
  }
  str = String(str);
  if (str.length > 0) {
    const first = str[0];
    const isNegativeNumber = first === "-" && /^-\d+(\.\d+)?$/.test(str);
    if (!isNegativeNumber && (first === "=" || first === "+" || first === "-" || first === "@" || first === "\t" || first === "\r")) {
      str = `'${str}`;
    }
  }
  const mustQuote = str.includes('"') || str.includes("\n") || str.includes("\r") || str.includes(delimiter);
  if (!mustQuote) return str;
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Generates RFC 4180 CSV or TSV payload prefixed with UTF-8 BOM for clean Excel Unicode display.
 */
export function buildDelimitedExport(columns, rows, delimiter = ",") {
  const headerLine = columns.map((col) => sanitizeDelimitedCell(col.label || col.key, delimiter)).join(delimiter);
  const bodyLines = rows.map((row) =>
    columns.map((col) => sanitizeDelimitedCell(row?.[col.key], delimiter)).join(delimiter)
  );
  return `\uFEFF${[headerLine, ...bodyLines].join("\r\n")}\r\n`;
}

/**
 * Generates line-delimited JSON (NDJSON) stream payload with metadata header option or pure records.
 */
export function buildNdjsonExport(columns, rows) {
  const keys = columns.map((c) => c.key);
  return rows
    .map((row) => {
      const picked = {};
      for (const k of keys) {
        picked[k] = row?.[k] ?? null;
      }
      return JSON.stringify(picked);
    })
    .join("\n") + (rows.length > 0 ? "\n" : "");
}

function columnIndexToLetter(colIdx) {
  let index = colIdx + 1;
  let letters = "";
  while (index > 0) {
    const rem = (index - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    index = Math.floor((index - 1) / 26);
  }
  return letters;
}

function sanitizeSheetName(raw, usedNames) {
  let clean = String(raw || "Sheet")
    .replace(/[:\\/?*\[\]]/g, " ")
    .replace(INVALID_XML_CHARS_RE, "")
    .trim();
  if (!clean) clean = "Sheet";
  clean = clean.slice(0, 31);

  let candidate = clean;
  let suffix = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const tag = `_${suffix++}`;
    candidate = `${clean.slice(0, 31 - tag.length)}${tag}`;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function buildWorksheetXml({ columns, rows }) {
  const colWidths = columns.map((col, idx) => {
    let maxLen = String(col.label || col.key || "").length;
    const sampleCount = Math.min(rows.length, 200);
    for (let i = 0; i < sampleCount; i++) {
      const text = String(normalizeCellValue(rows[i]?.[col.key]));
      const lineLen = text.split(/\r?\n/)[0].length;
      if (lineLen > maxLen) maxLen = lineLen;
    }
    const width = Math.min(52, Math.max(11, maxLen + 4));
    return `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`;
  });

  const parts = [
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`,
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`,
    `<sheetFormatPr defaultRowHeight="18"/>`,
    `<cols>${colWidths.join("")}</cols>`,
    `<sheetData>`
  ];

  // Header Row (Style index 1 = bold slate header)
  const headerCells = columns
    .map((col, cIdx) => {
      const ref = `${columnIndexToLetter(cIdx)}1`;
      return `<c r="${ref}" t="inlineStr" s="1"><is><t>${escapeXml(col.label || col.key)}</t></is></c>`;
    })
    .join("");
  parts.push(`<row r="1" ht="22" customHeight="1">${headerCells}</row>`);

  // Data Rows
  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const excelRow = rIdx + 2;
    const rowObj = rows[rIdx] || {};
    const cells = columns
      .map((col, cIdx) => {
        const ref = `${columnIndexToLetter(cIdx)}${excelRow}`;
        const raw = rowObj[col.key];
        if (raw === null || raw === undefined || raw === "") {
          return `<c r="${ref}" t="inlineStr"><is><t></t></is></c>`;
        }
        if (typeof raw === "number" && Number.isFinite(raw)) {
          return `<c r="${ref}" t="n"><v>${raw}</v></c>`;
        }
        let text = normalizeCellValue(raw);
        if (text.length > 0 && (text[0] === "=" || text[0] === "+" || text[0] === "@")) {
          text = `'${text}`;
        }
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text.slice(0, 32767))}</t></is></c>`;
      })
      .join("");
    parts.push(`<row r="${excelRow}">${cells}</row>`);
  }

  const lastCol = columnIndexToLetter(Math.max(0, columns.length - 1));
  const lastRow = Math.max(1, rows.length + 1);
  parts.push(`</sheetData>`);
  if (columns.length > 0) {
    parts.push(`<autoFilter ref="A1:${lastCol}${lastRow}"/>`);
  }
  parts.push(`</worksheet>`);
  return Buffer.from(parts.join(""), "utf8");
}

function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  const now = new Date();
  const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
  const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), "utf8");
    const compressedBuf = zlib.deflateRawSync(rawBuf, { level: 6 });
    const crc = crc32(rawBuf);

    // Local File Header (30 bytes + filename)
    const localHdr = Buffer.alloc(30);
    localHdr.writeUInt32LE(0x04034b50, 0);
    localHdr.writeUInt16LE(20, 4); // version needed 2.0
    localHdr.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHdr.writeUInt16LE(8, 8); // deflate compression
    localHdr.writeUInt16LE(dosTime, 10);
    localHdr.writeUInt16LE(dosDate, 12);
    localHdr.writeUInt32LE(crc, 14);
    localHdr.writeUInt32LE(compressedBuf.length, 18);
    localHdr.writeUInt32LE(rawBuf.length, 22);
    localHdr.writeUInt16LE(nameBuf.length, 26);
    localHdr.writeUInt16LE(0, 28);

    localParts.push(localHdr, nameBuf, compressedBuf);

    // Central Directory Header (46 bytes + filename)
    const centralHdr = Buffer.alloc(46);
    centralHdr.writeUInt32LE(0x02014b50, 0);
    centralHdr.writeUInt16LE(20, 4);
    centralHdr.writeUInt16LE(20, 6);
    centralHdr.writeUInt16LE(0x0800, 8);
    centralHdr.writeUInt16LE(8, 10);
    centralHdr.writeUInt16LE(dosTime, 12);
    centralHdr.writeUInt16LE(dosDate, 14);
    centralHdr.writeUInt32LE(crc, 16);
    centralHdr.writeUInt32LE(compressedBuf.length, 20);
    centralHdr.writeUInt32LE(rawBuf.length, 24);
    centralHdr.writeUInt16LE(nameBuf.length, 28);
    centralHdr.writeUInt16LE(0, 30);
    centralHdr.writeUInt16LE(0, 32);
    centralHdr.writeUInt16LE(0, 34);
    centralHdr.writeUInt16LE(0, 36);
    centralHdr.writeUInt32LE(0, 38);
    centralHdr.writeUInt32LE(offset, 42);

    centralParts.push(centralHdr, nameBuf);
    offset += localHdr.length + nameBuf.length + compressedBuf.length;
  }

  const centralSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

/**
 * Generates a valid multi-sheet OOXML (.xlsx) workbook Buffer using Node built-in zlib.
 */
export function buildXlsxWorkbookBuffer(sheets) {
  const usedNames = new Set();
  const normalizedSheets = (sheets || []).map((s, idx) => ({
    name: sanitizeSheetName(s.name || `Sheet ${idx + 1}`, usedNames),
    columns: s.columns || [],
    rows: s.rows || []
  }));

  if (normalizedSheets.length === 0) {
    normalizedSheets.push({ name: "Export", columns: [{ key: "status", label: "Status" }], rows: [{ status: "No rows" }] });
  }

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${normalizedSheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${normalizedSheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}
  <Relationship Id="rId${normalizedSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${normalizedSheets.map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}
  </sheets>
</workbook>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><color rgb="FF111827"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF17191D"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><bottom style="thin"><color rgb="FFD1D5DB"/></bottom></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

  const zipEntries = [
    { name: "[Content_Types].xml", data: contentTypesXml },
    { name: "_rels/.rels", data: rootRelsXml },
    { name: "xl/workbook.xml", data: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", data: workbookRelsXml },
    { name: "xl/styles.xml", data: stylesXml },
    ...normalizedSheets.map((sheet, idx) => ({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: buildWorksheetXml(sheet)
    }))
  ];

  return buildZipBuffer(zipEntries);
}

/**
 * Generates a standalone print-ready Executive HTML Report suitable for archiving or Save-as-PDF.
 */
export function buildHtmlReport({ title, subtitle, generatedBy, generatedAt, metadata = {}, sheets = [] }) {
  const escHtml = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const metaItems = Object.entries(metadata || {})
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `<div class="meta-chip"><span>${escHtml(k)}:</span> <strong>${escHtml(v)}</strong></div>`)
    .join("");

  const sheetBlocks = sheets
    .map((s) => {
      const cols = s.columns || [];
      const rows = s.rows || [];
      const ths = cols.map((c) => `<th>${escHtml(c.label || c.key)}</th>`).join("");
      const trs = rows.length === 0
        ? `<tr><td colspan="${Math.max(1, cols.length)}" class="empty">No matching records</td></tr>`
        : rows
            .map(
              (r) =>
                `<tr>${cols
                  .map((c) => `<td>${escHtml(normalizeCellValue(r?.[c.key]))}</td>`)
                  .join("")}</tr>`
            )
            .join("");

      return `
        <section class="sheet">
          <div class="sheet-head">
            <h2>${escHtml(s.name)}</h2>
            <span class="row-count">${rows.length.toLocaleString()} rows</span>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr>${ths}</tr></thead>
              <tbody>${trs}</tbody>
            </table>
          </div>
        </section>`;
    })
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escHtml(title)} — NaijaHomemade Enterprise Export</title>
<style>
  :root { color-scheme: light; }
  body { font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; margin: 0; padding: 28px; color: #111827; background: #ffffff; line-height: 1.45; }
  .report-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #111827; padding-bottom: 16px; margin-bottom: 20px; flex-wrap: wrap; }
  .brand { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #f6821f; margin-bottom: 4px; }
  h1 { margin: 0; font-size: 20px; font-weight: 700; color: #0a0b0d; }
  .subtitle { margin: 4px 0 0 0; font-size: 13px; color: #4b5563; }
  .audit-info { text-align: right; font-size: 11.5px; color: #4b5563; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .meta-bar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; }
  .meta-chip { background: #f3f4f6; border: 1px solid #e5e7eb; border-radius: 5px; padding: 4px 10px; font-size: 11.5px; color: #374151; }
  .print-btn { background: #111827; color: #ffffff; border: none; border-radius: 6px; padding: 7px 14px; font-size: 12px; font-weight: 600; cursor: pointer; margin-top: 8px; }
  .sheet { margin-bottom: 28px; page-break-inside: avoid; }
  .sheet-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8px; }
  .sheet-head h2 { margin: 0; font-size: 15px; font-weight: 700; color: #111827; }
  .row-count { font-size: 11.5px; color: #6b7280; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .table-wrap { overflow-x: auto; border: 1px solid #d1d5db; border-radius: 6px; }
  table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
  th { background: #17191d; color: #ffffff; text-align: left; padding: 8px 10px; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.04em; white-space: nowrap; }
  td { padding: 7px 10px; border-top: 1px solid #e5e7eb; vertical-align: top; max-width: 320px; word-break: break-word; }
  tr:nth-child(even) td { background: #f9fafb; }
  .empty { text-align: center; padding: 24px; color: #6b7280; }
  @media print {
    body { padding: 12px; }
    .print-btn { display: none; }
    .sheet { page-break-inside: auto; }
    tr { page-break-inside: avoid; }
  }
</style>
</head>
<body>
  <header class="report-header">
    <div>
      <div class="brand">NaijaHomemade Command Center • Enterprise Audit Export</div>
      <h1>${escHtml(title)}</h1>
      ${subtitle ? `<p class="subtitle">${escHtml(subtitle)}</p>` : ""}
    </div>
    <div class="audit-info">
      <div>Generated: ${escHtml(generatedAt)}</div>
      <div>Exported By: @${escHtml(generatedBy || "admin")}</div>
      <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
    </div>
  </header>
  ${metaItems ? `<div class="meta-bar">${metaItems}</div>` : ""}
  ${sheetBlocks}
</body>
</html>`;
}
