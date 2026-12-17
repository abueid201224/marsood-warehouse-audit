import type { Role } from "./types";

/**
 * مصفوفة الصلاحيات المعيارية (فصل المهام): المشرف يملك كل الإجراءات دائماً،
 * والمشغّل مقيّد بما لا يغيّر بيانات الدفعة. تُستعمل في الواجهة وفي المحرك معاً.
 */
export type Action =
  | "scan" // مسح وفتح فاتورة وإنهاؤها/ترحيلها
  | "count-entry" // تسجيل الاستلام والجرد يدوياً
  | "count-import" // استيراد ملف للاستلام/الجرد
  | "export" // تصدير التقارير
  | "import-invoices" // استيراد ملف فواتير
  | "replace-batch" // استبدال الدفعة الحالية
  | "approve-session" // اعتماد/إنهاء الجلسة وبدء جلسة جديدة
  | "admin"; // المشغّلون والنسخ الاحتياطي والإعدادات

const OPERATOR_ALLOWED: ReadonlySet<Action> = new Set<Action>(["scan", "count-entry", "count-import", "export"]);

export const ACTION_LABELS: Record<Action, string> = {
  scan: "المسح وإنهاء الفواتير",
  "count-entry": "تسجيل الاستلام والجرد",
  "count-import": "استيراد ملف الاستلام/الجرد",
  export: "تصدير التقارير",
  "import-invoices": "استيراد ملف الفواتير",
  "replace-batch": "استبدال الدفعة",
  "approve-session": "اعتماد الجلسة وإنهاؤها",
  admin: "إدارة المشغّلين والنسخ الاحتياطي",
};

/** role = null يعني الوضع القديم بلا مشغّلين (لا قيود). */
export function can(role: Role | null | undefined, action: Action): boolean {
  if (!role) return true;
  if (role === "supervisor") return true;
  return OPERATOR_ALLOWED.has(action);
}

export function deniedMessage(action: Action): string {
  return `«${ACTION_LABELS[action]}» من صلاحيات المشرف فقط.`;
}
