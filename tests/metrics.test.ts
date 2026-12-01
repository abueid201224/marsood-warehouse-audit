import { describe, expect, it } from "vitest";
import { checkTotalsInvariants, percent, ratioPercent } from "../lib/core/metrics";
import { computeVariances, itemPercent } from "../lib/core/auditSession";

describe("percent", () => {
  it("يقرّب ويقيّد بين 0 و100", () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(2, 3)).toBe(67);
    expect(percent(5, 3)).toBe(100);
    expect(percent(-1, 3)).toBe(0);
  });
  it("المقام الصفري أو غير الصالح = 0", () => {
    expect(percent(5, 0)).toBe(0);
    expect(percent(5, -2)).toBe(0);
    expect(percent(Number.NaN, 4)).toBe(0);
  });
  it("خانة عشرية واحدة", () => {
    expect(percent(1, 3, 1)).toBe(33.3);
    expect(percent(999, 1000, 1)).toBe(99.9);
  });
  it("ratioPercent بلا سقف", () => {
    expect(ratioPercent(3, 2)).toBe(150);
    expect(ratioPercent(1, 0)).toBe(0);
  });
  it("itemPercent يستخدم الدالة الموحدة", () => {
    expect(itemPercent(1, 3)).toBe(percent(1, 3));
    expect(itemPercent(4, 3)).toBe(100);
    expect(itemPercent(2, 0)).toBe(100);
  });
});

describe("ثوابت الإجماليات", () => {
  it("بيانات سليمة بلا مخالفات", () => {
    expect(checkTotalsInvariants({ requiredUnits: 5, acceptedUnits: 3, shortUnits: 2 })).toEqual([]);
  });
  it("يكتشف المطابق الأكبر من المطلوب وعدم اتزان النقص", () => {
    expect(checkTotalsInvariants({ requiredUnits: 5, acceptedUnits: 6, shortUnits: 0 })).toContain("المطابق أكبر من المطلوب");
    expect(checkTotalsInvariants({ requiredUnits: 5, acceptedUnits: 3, shortUnits: 1 })).toContain("المطابق + النقص لا يساوي المطلوب");
  });
  it("computeVariances يحقق الثوابت دائماً (عشوائي مُثبَّت)", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let n = 0; n < 200; n++) {
      const items = Array.from({ length: 1 + Math.floor(rnd() * 8) }, (_, i) => ({ item_key: `k${i}`, code: `c${i}`, qty: Math.floor(rnd() * 10), scanned: Math.floor(rnd() * 14) }));
      const v = computeVariances(items as never);
      expect(checkTotalsInvariants({ requiredUnits: v.requiredUnits, acceptedUnits: v.acceptedUnits, shortUnits: v.shortUnits, matchedLines: v.matchedLines, shortLines: v.shortLines, overLines: v.overLines, lines: v.lines })).toEqual([]);
      expect(v.percent >= 0).toBe(true);
      expect(v.percent <= 100).toBe(true);
    }
  });
});
