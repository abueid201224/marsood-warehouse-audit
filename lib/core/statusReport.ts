import { STATUS_LABELS, escapeHtml, formatDateTime } from "./format";
import { percent } from "./metrics";
import type { InvoiceView } from "./types";

/** تقرير حالة المسح: نسبة الاكتمال والفواتير/الطلبات غير الممسوحة وغير المكتملة (قابل للتصدير Excel/PDF). */
export type ScanState = "complete" | "incomplete" | "unscanned";

export interface StatusRow {
  orderNo: string;
  invoices: string;
  statusLabel: string;
  state: ScanState;
  stateLabel: string;
  progress: number;
  required: number;
  scanned: number;
  remaining: number;
}

export interface StatusReport {
  generatedAt: string;
  sessionId: string;
  approved: boolean;
  fileName: string;
  total: number;
  complete: number;
  incomplete: number;
  unscanned: number;
  requiredUnits: number;
  scannedUnits: number;
  /** نسبة اكتمال الوحدات الكلية. */
  overallPercent: number;
  /** نسبة الفواتير المكتملة من إجمالي الفواتير. */
  invoicePercent: number;
  rows: StatusRow[];
}

export const STATE_LABELS: Record<ScanState, string> = { complete: "مكتملة", incomplete: "غير مكتملة", unscanned: "لم تُمسح" };

export function buildStatusReport(
  invoices: InvoiceView[],
  meta: { generatedAt: string; sessionId?: string; approved?: boolean; fileName?: string },
): StatusReport {
  const rows: StatusRow[] = invoices.map((i) => {
    const state: ScanState = i.done_qty <= 0 ? "unscanned" : i.done_qty >= i.total_qty ? "complete" : "incomplete";
    return {
      orderNo: i.order_no,
      invoices: i.invoices ?? "",
      statusLabel: STATUS_LABELS[i.status],
      state,
      stateLabel: STATE_LABELS[state],
      progress: percent(i.done_qty, i.total_qty),
      required: i.total_qty,
      scanned: i.done_qty,
      remaining: Math.max(0, i.total_qty - i.done_qty),
    };
  });
  // غير الممسوحة أولاً ثم الأقل اكتمالاً، لتظهر الأولويات في أعلى التقرير
  const order: Record<ScanState, number> = { unscanned: 0, incomplete: 1, complete: 2 };
  rows.sort((a, b) => order[a.state] - order[b.state] || a.progress - b.progress || a.orderNo.localeCompare(b.orderNo));
  const requiredUnits = rows.reduce((n, r) => n + r.required, 0);
  const scannedUnits = rows.reduce((n, r) => n + r.scanned, 0);
  const complete = rows.filter((r) => r.state === "complete").length;
  return {
    generatedAt: meta.generatedAt,
    sessionId: meta.sessionId ?? "",
    approved: !!meta.approved,
    fileName: meta.fileName ?? "",
    total: rows.length,
    complete,
    incomplete: rows.filter((r) => r.state === "incomplete").length,
    unscanned: rows.filter((r) => r.state === "unscanned").length,
    requiredUnits,
    scannedUnits,
    overallPercent: percent(scannedUnits, requiredUnits, 1),
    invoicePercent: percent(complete, rows.length, 1),
    rows,
  };
}

export function statusReportHtml(report: StatusReport, title = "تقرير حالة المسح"): string {
  const cell = (v: unknown) => `<td>${escapeHtml(v)}</td>`;
  const body = report.rows.length
    ? report.rows
        .map(
          (r, i) =>
            `<tr class="${r.state}">${cell(i + 1)}${cell(r.orderNo)}${cell(r.invoices || "—")}${cell(r.stateLabel)}${cell(`${r.progress}%`)}${cell(r.required)}${cell(r.scanned)}${cell(r.remaining)}${cell(r.statusLabel)}</tr>`,
        )
        .join("")
    : `<tr><td colspan="9">لا توجد فواتير.</td></tr>`;
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: sans-serif; color: #11233E; font-size: 12px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .meta { color: #4B5A6E; margin-bottom: 10px; }
  .badge { display: inline-block; padding: 2px 10px; border-radius: 999px; background: ${report.approved ? "#E5F3EF" : "#FFF2DA"}; color: ${report.approved ? "#0D635C" : "#8A4B00"}; font-weight: bold; }
  .stats { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0 12px; }
  .stat { border: 1px solid #DFE6E1; border-radius: 8px; padding: 6px 12px; min-width: 110px; }
  .stat b { display: block; font-size: 18px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #C9D3CD; padding: 4px 6px; text-align: right; }
  th { background: #E5F3EF; }
  tr { page-break-inside: avoid; }
  tr.unscanned td { background: #FCEBE8; }
  tr.incomplete td { background: #FFF8E8; }
</style></head><body>
<h1>${escapeHtml(title)}</h1>
<div class="meta">${escapeHtml(formatDateTime(report.generatedAt))}${report.sessionId ? ` · الجلسة ${escapeHtml(report.sessionId)}` : ""}${report.fileName ? ` · الملف ${escapeHtml(report.fileName)}` : ""} · <span class="badge">${report.approved ? "معتمد" : "غير معتمد"}</span></div>
<div class="stats">
  <div class="stat"><b>${report.overallPercent}%</b>اكتمال الوحدات</div>
  <div class="stat"><b>${report.invoicePercent}%</b>فواتير مكتملة</div>
  <div class="stat"><b>${report.total}</b>إجمالي الفواتير</div>
  <div class="stat"><b>${report.complete}</b>مكتملة</div>
  <div class="stat"><b>${report.incomplete}</b>غير مكتملة</div>
  <div class="stat"><b>${report.unscanned}</b>لم تُمسح</div>
  <div class="stat"><b>${report.scannedUnits} / ${report.requiredUnits}</b>الوحدات الممسوحة / المطلوبة</div>
</div>
<table><thead><tr><th>#</th><th>رقم الطلب</th><th>رقم الفاتورة</th><th>الحالة</th><th>الاكتمال</th><th>المطلوب</th><th>الممسوح</th><th>المتبقي</th><th>وضع الفاتورة</th></tr></thead><tbody>${body}</tbody></table>
</body></html>`;
}

type XLSXModule = typeof import("xlsx");
type Cell = string | number | null;

export function statusReportWorkbook(XLSX: XLSXModule, report: StatusReport): Uint8Array {
  const wb = XLSX.utils.book_new();
  const summary: Cell[][] = [
    ["البند", "القيمة"],
    ["تاريخ التقرير", formatDateTime(report.generatedAt)],
    ["الجلسة", report.sessionId || "—"],
    ["الملف", report.fileName || "—"],
    ["الاعتماد", report.approved ? "معتمد" : "غير معتمد"],
    ["إجمالي الفواتير", report.total],
    ["مكتملة", report.complete],
    ["غير مكتملة", report.incomplete],
    ["لم تُمسح", report.unscanned],
    ["الوحدات المطلوبة", report.requiredUnits],
    ["الوحدات الممسوحة", report.scannedUnits],
    ["نسبة اكتمال الوحدات %", report.overallPercent],
    ["نسبة الفواتير المكتملة %", report.invoicePercent],
  ];
  const s1 = XLSX.utils.aoa_to_sheet(summary);
  s1["!cols"] = [{ wch: 28 }, { wch: 26 }];
  XLSX.utils.book_append_sheet(wb, s1, "الملخص");

  const detail: Cell[][] = [["رقم الطلب", "رقم الفاتورة", "الحالة", "الاكتمال %", "المطلوب", "الممسوح", "المتبقي", "وضع الفاتورة"]];
  for (const r of report.rows) detail.push([r.orderNo, r.invoices, r.stateLabel, r.progress, r.required, r.scanned, r.remaining, r.statusLabel]);
  const ws = XLSX.utils.aoa_to_sheet(detail);
  ws["!cols"] = [18, 22, 14, 12, 12, 12, 12, 16].map((wch) => ({ wch }));
  ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, detail.length - 1), c: 7 } }) };
  XLSX.utils.book_append_sheet(wb, ws, "حالة المسح");

  const open = report.rows.filter((r) => r.state !== "complete");
  const left: Cell[][] = [["رقم الطلب", "رقم الفاتورة", "الحالة", "الاكتمال %", "المتبقي"]];
  for (const r of open) left.push([r.orderNo, r.invoices, r.stateLabel, r.progress, r.remaining]);
  const wl = XLSX.utils.aoa_to_sheet(left);
  wl["!cols"] = [18, 22, 14, 12, 12].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, wl, "غير المكتملة وغير الممسوحة");

  wb.Workbook = { Views: wb.SheetNames.map(() => ({ RTL: true })) };
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
}
