/** سياسة رمز PIN وحدّ محاولات الدخول (نقيّة وقابلة للاختبار). */

export const PIN_PATTERN = /^\d{4,8}$/;

/** رمز ضعيف: أرقام متطابقة، أو تسلسل صاعد/هابط، أو نمط متكرر قصير (1212)، أو شائع جداً. */
export function weakPinReason(pin: string): string | null {
  if (!PIN_PATTERN.test(pin)) return null; // الصيغة تُفحص منفصلة
  if (/^(\d)\1+$/.test(pin)) return "رمز PIN لا يجوز أن يتكون من رقم واحد مكرر.";
  const d = [...pin].map(Number);
  const steps = d.slice(1).map((v, i) => v - d[i]);
  if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) return "رمز PIN لا يجوز أن يكون تسلسلاً (مثل 1234 أو 4321).";
  const half = pin.length / 2;
  if (Number.isInteger(half) && pin.slice(0, half) === pin.slice(half)) return "رمز PIN لا يجوز أن يكون نمطاً مكرراً (مثل 1212).";
  if (COMMON.has(pin)) return "رمز PIN شائع جداً؛ اختر رمزاً أصعب تخميناً.";
  return null;
}

const COMMON = new Set(["2580", "1357", "2468", "1478", "7410", "0852", "1590", "147258", "135790", "159753", "112233", "121212", "696969", "654321"]);

/** مدة القفل بالمللي ثانية بعد عدد من المحاولات الفاشلة المتتالية: 0 حتى 4، ثم 30ث، دقيقة، 5 دقائق، 15 دقيقة (سقف). */
export function lockMsForFailures(count: number): number {
  if (count < 5) return 0;
  if (count === 5) return 30_000;
  if (count === 6) return 60_000;
  if (count === 7) return 300_000;
  return 900_000;
}

export function lockMessage(waitMs: number): string {
  const s = Math.ceil(waitMs / 1000);
  return s >= 90 ? `محاولات كثيرة خاطئة. انتظر ${Math.ceil(s / 60)} دقيقة.` : `محاولات كثيرة خاطئة. انتظر ${s} ثانية.`;
}
