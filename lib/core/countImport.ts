import { MAX_ITEM_CODE_LENGTH, normalizeCode, parseQuantity } from "./codes";
import { decodeText, jsonToGrid } from "./importer";
import { compose, findRule, type PackRule, type PackScope } from "./packaging";
import { pdfToGrid } from "./pdfText";

/** استيراد أسطر الاستلام/الجرد من ملف: Excel (xlsx/xls) وCSV وTSV ونص وJSON وPDF نصّي. */
export interface CountImportLine { sourceRow: number; itemCode: string; cartons: number; boxes: number; loose: number; pieces: number; ruleName: string | null }
export interface CountImportError { sourceRow: number; message: string }
export interface CountImportResult { lines: CountImportLine[]; errors: CountImportError[]; totalRows: number; headerRow: number | null; format: string }

export const COUNT_IMPORT_FORMATS = "xlsx, xls, csv, tsv, txt, json, pdf (نصّي)";

const H_CODE = /كود|باركود|رقم الصنف|code|item|barcode|sku/i;
const H_CARTON = /كرتون|كراتين|carton/i;
const H_BOX = /علبة|علب|box/i;
const H_LOOSE = /^(حبة|حبات|الحبات|مفرد|pieces?|loose|pcs)$/i;
const H_QTY = /الكمية|كمية|العدد|عدد|qty|quantity|count|حبة|حبات|pieces?/i;

export function detectFormat(bytes: Uint8Array, fileName: string): "pdf" | "json" | "text" | "sheet" {
  if (bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return "pdf";
  if (/\.pdf$/i.test(fileName)) return "pdf";
  if (/\.json$/i.test(fileName)) return "json";
  if (/\.(csv|txt|tsv)$/i.test(fileName)) return "text";
  return "sheet";
}

export function gridFromFile(XLSX: typeof import("xlsx"), bytes: Uint8Array, fileName: string): { grid: unknown[][]; format: string } {
  const kind = detectFormat(bytes, fileName);
  if (kind === "pdf") return { grid: pdfToGrid(bytes), format: "PDF" };
  if (kind === "json") return { grid: jsonToGrid(decodeText(bytes)), format: "JSON" };
  const workbook = kind === "text" ? XLSX.read(decodeText(bytes), { type: "string", raw: true }) : XLSX.read(bytes, { type: "array", cellDates: false, raw: true });
  const first = workbook.SheetNames[0];
  if (!first) throw new Error("لا يحتوي الملف على أوراق عمل.");
  const grid = XLSX.utils.sheet_to_json(workbook.Sheets[first], { header: 1, raw: true, defval: "", blankrows: false }) as unknown[][];
  return { grid, format: kind === "text" ? "نص/CSV" : "Excel" };
}

const text = (v: unknown) => String(v ?? "").trim();

export function parseCountGrid(grid: unknown[][], rules: PackRule[] = [], scope: PackScope | null = null, format = ""): CountImportResult {
  const rows = grid.filter((r) => r.some((c) => text(c) !== ""));
  let headerIdx = -1;
  let col = { code: -1, qty: -1, cartons: -1, boxes: -1, loose: -1 };
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const cells = rows[i].map(text);
    const next = { code: -1, qty: -1, cartons: -1, boxes: -1, loose: -1 };
    cells.forEach((c, idx) => {
      if (!c) return;
      if (H_CARTON.test(c) && next.cartons < 0) next.cartons = idx;
      else if (H_BOX.test(c) && next.boxes < 0) next.boxes = idx;
      else if (H_LOOSE.test(c) && next.loose < 0) next.loose = idx;
      else if (H_CODE.test(c) && next.code < 0) next.code = idx;
      else if (H_QTY.test(c) && next.qty < 0) next.qty = idx;
    });
    if (next.code >= 0 && (next.qty >= 0 || next.cartons >= 0 || next.boxes >= 0 || next.loose >= 0)) { headerIdx = i; col = next; break; }
  }
  const composite = col.cartons >= 0 || col.boxes >= 0;
  if (headerIdx < 0) col = { code: 0, qty: 1, cartons: -1, boxes: -1, loose: -1 }; // بلا عناوين: عمود الكود ثم الكمية
  const body = rows.slice(headerIdx + 1);
  const lines: CountImportLine[] = [];
  const errors: CountImportError[] = [];
  const num = (row: unknown[], idx: number): number | undefined => (idx < 0 ? 0 : text(row[idx]) === "" ? 0 : parseQuantity(row[idx]));
  body.forEach((row, k) => {
    const sourceRow = headerIdx + k + 2;
    const itemCode = normalizeCode(row[col.code]);
    if (!itemCode) return errors.push({ sourceRow, message: "كود الصنف فارغ" });
    if (itemCode.length > MAX_ITEM_CODE_LENGTH) return errors.push({ sourceRow, message: `الكود أطول من ${MAX_ITEM_CODE_LENGTH} خانات` });
    const cartons = composite ? num(row, col.cartons) : 0;
    const boxes = composite ? num(row, col.boxes) : 0;
    const loose = composite ? num(row, col.loose) : num(row, col.qty >= 0 ? col.qty : col.loose);
    if ([cartons, boxes, loose].some((n) => n === undefined || !Number.isInteger(n))) return errors.push({ sourceRow, message: "الكمية غير صحيحة (أعداد صحيحة غير سالبة)" });
    const [c, b, l] = [cartons as number, boxes as number, loose as number];
    let pieces = l;
    let ruleName: string | null = null;
    if (c > 0 || b > 0) {
      const rule = findRule(itemCode, rules, scope);
      if (!rule) return errors.push({ sourceRow, message: "لا توجد قاعدة تعبئة لهذا الباركود لتحويل الكراتين/العلب" });
      pieces = compose({ cartons: c, boxes: b, pieces: l }, rule);
      ruleName = rule.name;
    }
    if (pieces <= 0) return errors.push({ sourceRow, message: "الكمية صفر" });
    lines.push({ sourceRow, itemCode, cartons: c, boxes: b, loose: l, pieces, ruleName });
  });
  return { lines, errors, totalRows: body.length, headerRow: headerIdx < 0 ? null : headerIdx + 1, format };
}
