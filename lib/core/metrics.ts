/**
 * مصدر واحد للنِّسَب والثوابت الحسابية: كل نسبة في التطبيق (فاتورة/جلسة/دقة/خطأ) تمر من هنا
 * حتى لا تختلف طريقة التقريب بين شاشة وأخرى.
 */

/** نسبة مئوية مقيَّدة بين 0 و100، بعدد خانات عشرية (0 افتراضياً). المقام غير الموجب = 0. */
export function percent(part: number, whole: number, digits = 0): number {
  if (!(whole > 0) || !Number.isFinite(part) || !Number.isFinite(whole)) return 0;
  const f = 10 ** digits;
  const v = Math.round((Math.max(0, part) / whole) * 100 * f) / f;
  return Math.max(0, Math.min(100, v));
}

/** نسبة بلا سقف 100 (للمقارنات التي قد تتجاوز المطلوب)؛ المقام غير الموجب = 0. */
export function ratioPercent(part: number, whole: number, digits = 0): number {
  if (!(whole > 0) || !Number.isFinite(part)) return 0;
  const f = 10 ** digits;
  return Math.round((part / whole) * 100 * f) / f;
}

export interface TotalsLike {
  requiredUnits: number;
  acceptedUnits: number;
  shortUnits: number;
  overUnits?: number;
  matchedLines?: number;
  shortLines?: number;
  overLines?: number;
  lines?: number;
}

/** ثوابت يجب أن تصح دائماً: المطابق ≤ المطلوب، والمطابق + النقص = المطلوب، وأسطر الفئات = مجموع الأسطر. */
export function checkTotalsInvariants(t: TotalsLike): string[] {
  const problems: string[] = [];
  if (t.acceptedUnits > t.requiredUnits) problems.push("المطابق أكبر من المطلوب");
  if (t.acceptedUnits + t.shortUnits !== t.requiredUnits) problems.push("المطابق + النقص لا يساوي المطلوب");
  if ([t.requiredUnits, t.acceptedUnits, t.shortUnits, t.overUnits ?? 0].some((n) => n < 0 || !Number.isInteger(n))) problems.push("قيمة سالبة أو غير صحيحة");
  if (t.lines !== undefined && t.matchedLines !== undefined && t.shortLines !== undefined && t.overLines !== undefined && t.matchedLines + t.shortLines + t.overLines !== t.lines) {
    problems.push("مجموع فئات الأسطر لا يساوي عدد الأسطر");
  }
  return problems;
}
