import { describe, expect, it } from "vitest";
import { can } from "../lib/core/permissions";
import { makeEngine } from "./helpers/sqlite";

const O = "20010000000001";
const rows = [{ orderNo: O, invoiceNo: "I1", itemCode: "1001", unit: "قطعة", qty: 1, desc: "x", sourceRow: 1 }];

describe("مصفوفة الصلاحيات", () => {
  it("المشرف يملك كل شيء والمشغّل مقيّد؛ بلا دور = وضع قديم", () => {
    for (const a of ["scan", "count-entry", "count-import", "export", "import-invoices", "replace-batch", "approve-session", "admin"] as const) {
      expect(can("supervisor", a)).toBe(true);
      expect(can(null, a)).toBe(true);
    }
    expect(can("operator", "scan")).toBe(true);
    expect(can("operator", "count-import")).toBe(true);
    expect(can("operator", "import-invoices")).toBe(false);
    expect(can("operator", "replace-batch")).toBe(false);
    expect(can("operator", "approve-session")).toBe(false);
    expect(can("operator", "admin")).toBe(false);
  });

  it("المحرك يفرض الفصل: المشغّل لا يستورد ولا يعتمد ولا ينهي الجلسة لكنه يمسح ويسجّل الاستلام", async () => {
    const e = await makeEngine();
    await e.createOperator("المشرف", "7391");
    await e.importRows(rows, "f.xlsx");
    await e.createOperator("سالم", "4826", "operator");
    await e.logout();
    await e.login("سالم", "4826");
    await expect(e.importRows(rows, "g.xlsx")).rejects.toThrow("للمشرف");
    await expect(e.approveSession("سالم")).rejects.toThrow("للمشرف");
    await expect(e.endSession()).rejects.toThrow("للمشرف");
    expect((await e.handleScan(O)).type).toBe("order-opened");
    const n = await e.addCountLines("receive", [{ itemCode: "1001", cartons: 0, boxes: 0, loose: 5, pieces: 5, mainUnit: "EH", mainQty: 5, ruleName: null }], "r.csv");
    expect(n).toBe(1);
    expect((await e.countTotals("receive"))[0]?.pieces).toBe(5);
  });

  it("إدراج الاستلام دفعة واحدة: خطأ في سطر يلغي الكل", async () => {
    const e = await makeEngine();
    const ok = { itemCode: "1001", cartons: 0, boxes: 0, loose: 2, pieces: 2, mainUnit: "EH", mainQty: 2, ruleName: null };
    await expect(e.addCountLines("count", [ok, { ...ok, itemCode: "1002", pieces: 0 }], "x")).rejects.toThrow();
    expect((await e.countTotals("count")).length).toBe(0);
  });
});
