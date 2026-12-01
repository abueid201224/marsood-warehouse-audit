import { describe, expect, it } from "vitest";
import { lockMessage, lockMsForFailures, weakPinReason } from "../lib/core/pinPolicy";
import { makeEngine } from "./helpers/sqlite";

describe("PIN ضعيف", () => {
  it("يرفض المتطابق والتسلسل والمكرر والشائع", () => {
    for (const pin of ["0000", "1111", "88888888", "1234", "4321", "123456", "98765", "1212", "123123", "2580"]) {
      expect(weakPinReason(pin)).not.toBe(null);
    }
  });
  it("يقبل رمزاً معقولاً", () => {
    for (const pin of ["7391", "4826", "20581", "639174"]) expect(weakPinReason(pin)).toBe(null);
  });
});

describe("مدة القفل التصاعدية", () => {
  it("لا قفل حتى 4 ثم تصاعد بسقف", () => {
    expect([1, 2, 3, 4].map(lockMsForFailures)).toEqual([0, 0, 0, 0]);
    expect([5, 6, 7, 8, 20].map(lockMsForFailures)).toEqual([30_000, 60_000, 300_000, 900_000, 900_000]);
  });
  it("رسالة بالثواني أو الدقائق", () => {
    expect(lockMessage(30_000)).toContain("30 ثانية");
    expect(lockMessage(300_000)).toContain("5 دقيقة");
  });
});

describe("المحرك: رفض PIN ضعيف وقفل الدخول", () => {
  it("إنشاء مشغّل برمز ضعيف يُرفض", async () => {
    const e = await makeEngine();
    await expect(e.createOperator("مشرف", "1234")).rejects.toThrow("تسلسل");
    await expect(e.createOperator("مشرف", "0000")).rejects.toThrow("مكرر");
    expect((await e.createOperator("مشرف", "7391")).role).toBe("supervisor");
  });

  it("القفل يتصاعد ويُرفع بمرور الزمن ويُصفَّر بعد النجاح", async () => {
    let t = Date.UTC(2026, 10, 5, 8, 0, 0);
    const e = await makeEngine(() => new Date(t).toISOString());
    await e.createOperator("سالم", "7391");
    await e.logout();
    for (let i = 0; i < 4; i++) expect((await e.login("سالم", "3047")).ok).toBe(false);
    const fifth = await e.login("سالم", "3047");
    expect(fifth.ok).toBe(false);
    // أثناء القفل حتى الرمز الصحيح مرفوض
    t += 10_000;
    const locked = await e.login("سالم", "7391");
    expect(locked.ok).toBe(false);
    // بعد 30 ثانية يُرفع القفل
    t += 25_000;
    expect((await e.login("سالم", "3047")).ok).toBe(false); // السادسة: قفل دقيقة
    t += 30_000;
    expect((await e.login("سالم", "7391")).ok).toBe(false); // ما زال مقفلاً
    t += 40_000;
    expect((await e.login("سالم", "7391")).ok).toBe(true);
  });
});
