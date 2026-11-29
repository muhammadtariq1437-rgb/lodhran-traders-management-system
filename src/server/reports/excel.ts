import ExcelJS from "exceljs";
import type { ReportResult } from "./registry";

/** Neutralise spreadsheet formula injection: text starting with = + - @ tab or CR is prefixed with an apostrophe. */
export function safeCell(v: unknown): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  const s = String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export async function toXlsx(title: string, subtitle: string | undefined, r: ReportResult, businessName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = businessName;
  wb.created = new Date();
  const ws = wb.addWorksheet(title.slice(0, 31).replace(/[\\/*?:[\]]/g, " "), { views: [{ state: "frozen", ySplit: 4 }] });
  ws.addRow([safeCell(businessName)]).font = { bold: true, size: 14, color: { argb: "FF111C36" } };
  ws.addRow([safeCell(title)]).font = { bold: true, size: 12 };
  ws.addRow([safeCell(subtitle ?? "")]).font = { color: { argb: "FF64748B" } };
  const header = ws.addRow(r.columns.map((c) => c.label));
  header.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF243B80" } }; });
  for (const row of r.rows) {
    ws.addRow(r.columns.map((c) => {
      const v = row[c.key];
      if ((c.type === "money" || c.type === "qty" || c.type === "pct") && v !== null && v !== undefined && v !== "" && !isNaN(Number(v))) return Number(v);
      return safeCell(v);
    }));
  }
  if (r.totals) {
    const t = ws.addRow(r.columns.map((c, i) => (r.totals![c.key] !== undefined ? Number(r.totals![c.key]) : i === 0 ? "Total" : null)));
    t.font = { bold: true };
  }
  r.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = Math.min(40, Math.max(12, c.label.length + 4));
    if (c.type === "money") col.numFmt = "#,##0.00";
    if (c.type === "qty") col.numFmt = "#,##0.###";
  });
  for (const n of r.notes ?? []) ws.addRow([safeCell(n)]).font = { italic: true, color: { argb: "FF64748B" } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
