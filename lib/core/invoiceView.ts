import { percent } from "./metrics";
import type { InvoiceRow, InvoiceView } from "./types";

/** فاتورة مفتوحة بدأ مسحها ولم تكتمل: لا يجوز بدء مسح جديد قبلها. */
export function isBlocking(invoice: InvoiceView): boolean {
  const touched = invoice.done_qty > 0 || invoice.wrong_scans > 0 || invoice.over_scans > 0;
  return invoice.status === "open" && invoice.short_items > 0 && touched;
}

/** تاريخ اليوم المحلي (YYYY-MM-DD) لقيمة ISO. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function toView(row: InvoiceRow): InvoiceView {
  const progress = percent(row.done_qty, row.total_qty);
  return { ...row, progress };
}

