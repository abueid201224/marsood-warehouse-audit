import { MAX_ITEM_CODE_LENGTH } from "./codes";

/* ------------------------------------------------------------------ */
/* واجهة قاعدة البيانات (expo-sqlite على Android، node:sqlite في الاختبارات) */
/* ------------------------------------------------------------------ */
export type SqlValue = string | number | null;
export interface Db {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlValue[]): Promise<{ lastId: number; changes: number }>;
  all<T = Record<string, unknown>>(sql: string, params?: SqlValue[]): Promise<T[]>;
}

export type InvoiceStatus = "new" | "open" | "posted" | "closed";
export type ScanKind = "ok" | "over" | "wrong" | "unknown";

export interface InvoiceRow {
  order_key: string;
  order_no: string;
  invoices: string | null;
  status: InvoiceStatus;
  opened_at: string | null;
  closed_at: string | null;
  posted_at: string | null;
  item_count: number;
  total_qty: number;
  done_qty: number;
  done_items: number;
  short_items: number;
  over_items: number;
  wrong_scans: number;
  over_scans: number;
}
export interface InvoiceView extends InvoiceRow {
  /** نسبة التقدم 0..100 بحسب الوحدات الممسوحة (بحد أقصى الكمية المسجلة) إلى إجمالي الوحدات. */
  progress: number;
}
export interface ItemRow {
  /** ترتيب البند كما ورد في شيت Excel. */
  seq: number;
  order_key: string;
  item_key: string;
  item_code: string;
  unit: string | null;
  /** بيان الصنف (ITEM DESQ) من ملف الاستيراد. */
  item_desc: string | null;
  qty: number;
  scanned: number;
}
export type ItemState = "pending" | "partial" | "done" | "over";
export function itemState(item: Pick<ItemRow, "qty" | "scanned">): ItemState {
  if (item.scanned > item.qty) return "over";
  if (item.scanned === item.qty) return "done";
  return item.scanned > 0 ? "partial" : "pending";
}

export interface Stats {
  total: number;
  closed: number;
  posted: number;
  open: number;
  fresh: number;
  /** الفواتير غير المنتهية = الإجمالي - المنتهية. */
  remaining: number;
  unknownScans: number;
  wrongScans: number;
  overScans: number;
  timeline: string[];
}

export type ScanResult =
  | { type: "empty" }
  | { type: "item"; kind: "ok" | "over" | "wrong"; code: string; orderKey: string; scanned?: number; qty?: number; desc?: string }
  | { type: "order-opened"; orderKey: string; orderNo: string; readonly: boolean; resumed: boolean; left?: LeftInvoice }
  | { type: "same-order"; orderKey: string }
  | { type: "order-not-found"; code: string }
  /** فاتورة غير مسجلة في جدول اليوم (استُوردت في يوم سابق ولم تبدأ مراجعتها): لا يُقبل مسحها. */
  | { type: "not-today"; code: string; orderKey: string; orderNo: string; day: string }
  | { type: "no-invoice"; code: string }
  | { type: "locked"; code: string; orderKey: string }
  /** رقم طلب/فاتورة جديد قبل اكتمال الفاتورة الحالية: لا يبدأ مسح جديد. */
  | { type: "blocked"; code: string; orderNo: string; shortItems: number }
  /** وضع الأمان: بدء فاتورة جديدة أثناء وجود فاتورة مفتوحة يتطلب مسح الكود مرة ثانية خلال ثانيتين. */
  | { type: "confirm-switch"; code: string; currentNo: string; targetNo: string; windowMs: number }
  /** الطلب الممسوح فاتورته منتهية ومراجعة سابقاً: يُسأل المستخدم عن إعادة الفتح أو التخطي. */
  | { type: "already-closed"; code: string; orderKey: string; orderNo: string };

/** أرقام الطلبات والفواتير تبدأ من اليسار بـ 200 أو 204. */
export const ORDER_PREFIXES = ["200", "204"] as const;
export function looksLikeOrderNumber(code: string): boolean {
  return code.length > MAX_ITEM_CODE_LENGTH && ORDER_PREFIXES.some((prefix) => code.startsWith(prefix));
}

export interface LeftInvoice {
  orderKey: string;
  orderNo: string;
  outcome: "closed" | "posted" | "released";
  shortItems: number;
}

export interface ImportSummary {
  inserted: number;
  orders: number;
  replaced: number;
  skippedOrders: string[];
}

export interface ErrorReportRow {
  kind: "wrong" | "over";
  orderNo: string;
  invoices: string;
  code: string;
  count: number;
  firstAt: string;
  expected: number | null;
  scanned: number | null;
  operator: string;
}
export interface ShortageRow {
  orderNo: string;
  invoices: string;
  code: string;
  unit: string;
  expected: number;
  scanned: number;
}
export interface UnknownScanRow {
  code: string;
  at: string;
}
export interface SessionStatus {
  status: "idle" | "active" | "ended";
  id: string;
  startedAt: string;
  endedAt: string | null;
}

export interface SessionInfo {
  id: string;
  startedAt: string;
  checkpointAt: string | null;
}

/** إجماليات الجلسة: كل صنف يُحسب على حدة، والزيادة لا تعوّض العجز. */
export interface SessionTotals {
  invoices: number;
  /** فواتير منتهية بلا أي عجز أو زيادة أو خطأ تجهيز. */
  matchedInvoices: number;
  /** باقي الفواتير: بفروقات أو لم تنتهِ. */
  varianceInvoices: number;
  requiredUnits: number;
  acceptedUnits: number;
  scannedUnits: number;
  shortUnits: number;
  overUnits: number;
  /** دقة المطابقة % = المطابق ÷ المطلوب. */
  accuracy: number;
  /** مخالفات الثوابت الحسابية (فارغة دائماً إن سلمت البيانات): المطابق ≤ المطلوب، والمطابق + النقص = المطلوب. */
  invariantProblems: string[];
}

export interface SessionApproval {
  name: string;
  at: string;
  sessionId: string;
}

export interface ErrorReport {
  generatedAt: string;
  sessionId?: string;
  totals?: SessionTotals;
  approval?: SessionApproval | null;
  stats: Stats;
  wrong: ErrorReportRow[];
  over: ErrorReportRow[];
  shortages: ShortageRow[];
  unknown: UnknownScanRow[];
  kpis: Kpis;
  printLog: PrintLogRow[];
}

export type PrintKind = "invoice" | "label";
export type PrintStatus = "pending" | "printing" | "done" | "failed" | "missing";
export const PRINT_SUFFIX: Record<PrintKind, string> = { invoice: "_b_Invoice.pdf", label: "_c_Label.pdf" };

export interface PrintConfig {
  enabled: boolean;
  folder: string | null;
  invoicePrinter: string | null;
  labelPrinter: string | null;
  operator: string | null;
}
export interface PrintFileEntry {
  refKey: string;
  kind: PrintKind;
  name: string;
  uri: string;
}
export interface PrintJob {
  orderKey: string;
  kind: PrintKind;
  attempts: number;
  /** الأرقام المرجعية بترتيب الأولوية: الرقم الممسوح، ثم رقم الطلب، ثم أرقام الفواتير. */
  refs: string[];
}
export interface PrintLogRow {
  orderNo: string;
  invoices: string;
  kind: PrintKind;
  status: PrintStatus;
  detail: string;
  fileName: string;
  updatedAt: string;
}
export interface OperatorStat {
  operator: string;
  ok: number;
  over: number;
  wrong: number;
  /** مدة النشاط الفعلية بالثواني (الفجوات حتى دقيقتين بين مسحتين متتاليتين). */
  activeSeconds: number;
  closed: number;
  posted: number;
  firstAt: string;
  lastAt: string;
}
/** أقصى عدد محاولات للطباعة التلقائية قبل التوقف وطلب تدخل المشرف. */
export const PRINT_MAX_ATTEMPTS = 6;

export type PrintSummary = Record<PrintStatus, number>;

/** مؤشرات الأداء اللوجستية. null = لا بيانات كافية بعد. */
export interface Kpis {
  acceptedUnits: number;
  /** نسبة المسحات الصحيحة من أول مرة = المقبول ÷ (المقبول + الزائد + الخطأ). */
  accuracy: number | null;
  /** First Pass Yield: الفواتير المنتهية بلا أي خطأ تجهيز أو زيادة ÷ المنتهية. */
  firstPassYield: number | null;
  avgCycleSeconds: number | null;
  /** ساعات العمل الفعلي (الفجوات الأطول من دقيقتين بين المسحات لا تُحتسب). */
  activeHours: number;
  unitsPerHour: number | null;
  invoicesPerHour: number | null;
  remainingUnits: number;
  etaMinutes: number | null;
  /** أكثر الأكواد تكراراً في الأخطاء (باريتو). */
  pareto: Array<{ code: string; kind: "wrong" | "over"; count: number }>;
  oldestPostedAt: string | null;
}

/* ------------------------------------------------------------------ */

export type Role = "supervisor" | "operator";
export interface Session { id: number; name: string; role: Role }
export interface OperatorRow { id: number; name: string; role: Role; active: number }
export interface DiagRow { id: number; at: string; source: string; message: string; stack: string | null }
export const DIAG_KEEP = 300;
export interface AuditRow { id: number; at: string; operator: string | null; event: string; ref: string | null; detail: string | null }
/** الجداول التي تُنسخ احتياطياً وتُستعاد (الإعدادات، البيانات، الطباعة). */
export const SNAPSHOT_TABLES = ["imports", "lines", "invoice_state", "scans", "app_state", "print_files", "print_jobs", "count_lines"] as const;
/** جداول قد تغيب عن نسخ احتياطية أقدم؛ استعادتها تُفرغ الجدول فقط. */
export const OPTIONAL_SNAPSHOT_TABLES: readonly string[] = ["count_lines"];

export type CountMode = "receive" | "count";
export interface CountLine {
  id: number;
  mode: CountMode;
  item_code: string;
  cartons: number;
  boxes: number;
  loose: number;
  pieces: number;
  main_unit: string;
  main_qty: number;
  rule_name: string | null;
  operator: string | null;
  created_at: string;
}
export interface CountTotal {
  item_code: string;
  pieces: number;
  main_unit: string;
  entries: number;
}
export interface Snapshot {
  app: "marsood";
  format: 1;
  createdAt: string;
  tables: Record<string, { columns: string[]; rows: SqlValue[][] }>;
}

