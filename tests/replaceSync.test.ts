import { beforeEach, describe, expect, it } from "vitest";
import type { AuditEngine } from "../lib/core/engine";
import { buildStatusReport, statusReportHtml } from "../lib/core/statusReport";
import { makeEngine } from "./helpers/sqlite";

let n = 0;
const r = (order: string, inv: string, code: string, qty: number) => ({ orderNo: order, invoiceNo: inv, itemCode: code, unit: "قطعة", qty, desc: "x", sourceRow: ++n });
const O1 = "20010000000001";
const O2 = "20010000000002";
const O3 = "20010000000003";
const NEW = "20019999999999";

describe("مزامنة جديدة = دفعة جديدة (استبدال)", () => {
  let e: AuditEngine;
  beforeEach(async () => {
    e = await makeEngine();
    await e.createOperator("المشرف", "7391");
    await e.importRows([r(O1, "I1", "1001", 2), r(O2, "I2", "2001", 1), r(O3, "I3", "3001", 1)], "old.xlsx");
    await e.handleScan(O1);
    await e.handleScan("1001");
  });

  it("الاستيراد الافتراضي يدمج ويُبقي القديم", async () => {
    await e.importRows([r(NEW, "N1", "9001", 1)], "new.xlsx");
    expect((await e.listInvoices({ limit: 100 })).length).toBe(4);
  });

  it("الاستبدال يزيل كل القديم ولو لم يُمسح ويصفّر العدادات ويبدأ جلسة جديدة", async () => {
    const before = await e.sessionStatus();
    await e.importRows([r(NEW, "N1", "9001", 1)], "new.xlsx", { replace: true });
    const list = await e.listInvoices({ limit: 100 });
    expect(list.map((i) => i.order_no)).toEqual([NEW]);
    expect(list[0]?.done_qty).toBe(0);
    const after = await e.sessionStatus();
    expect(after.status).toBe("active");
    expect(after.id === before.id).toBe(false);
    const log = await e.auditLog(50);
    expect(log.some((x) => x.event === "import-replace")).toBe(true);
  });

  it("المشغّل العادي لا يستطيع الاستبدال", async () => {
    await e.createOperator("سالم", "4826", "operator");
    await e.logout();
    await e.login("سالم", "4826");
    await expect(e.importRows([r(NEW, "N1", "9001", 1)], "new.xlsx", { replace: true })).rejects.toThrow();
    expect((await e.listInvoices({ limit: 100 })).length).toBe(3);
  });
});

describe("إضافة المشغّلين بواسطة المشرف", () => {
  it("المشرف يضيف مشغّلاً ومشرفاً؛ المشغّل لا يضيف؛ PIN الضعيف والمكرر يُرفضان", async () => {
    const e = await makeEngine();
    await e.createOperator("المشرف", "7391");
    const op = await e.createOperator("سالم", "4826", "operator");
    expect(op.role).toBe("operator");
    const sup = await e.createOperator("نورة", "2058", "supervisor");
    expect(sup.role).toBe("supervisor");
    await expect(e.createOperator("ضعيف", "1234", "operator")).rejects.toThrow();
    await expect(e.createOperator("سالم", "6174", "operator")).rejects.toThrow("يوجد مشغّل");
    await e.logout();
    expect((await e.login("سالم", "4826")).ok).toBe(true);
    await expect(e.createOperator("ثالث", "3047", "operator")).rejects.toThrow();
    await e.logout();
    expect((await e.login("نورة", "2058")).ok).toBe(true);
    expect((await e.createOperator("ثالث", "3047", "operator")).role).toBe("operator");
  });
});

describe("تقرير حالة المسح", () => {
  it("يصنّف ويرتّب وينسّق النِّسب", async () => {
    const e = await makeEngine();
    await e.createOperator("المشرف", "7391");
    await e.importRows([r(O1, "I1", "1001", 2), r(O2, "I2", "2001", 1), r(O3, "I3", "3001", 1)], "f.xlsx");
    await e.handleScan(O3);
    await e.handleScan("3001");
    expect((await e.finishCurrent("close")).ok).toBe(true);
    await e.handleScan(O1);
    await e.handleScan("1001");
    expect((await e.finishCurrent("post")).ok).toBe(true);
    const rep = buildStatusReport(await e.listInvoices({ limit: 100 }), { generatedAt: "2026-12-16T10:00:00.000Z", sessionId: "S1", approved: false, fileName: "f.xlsx" });
    expect(rep.total).toBe(3);
    expect(rep.complete).toBe(1);
    expect(rep.incomplete).toBe(1);
    expect(rep.unscanned).toBe(1);
    expect(rep.requiredUnits).toBe(4);
    expect(rep.scannedUnits).toBe(2);
    expect(rep.overallPercent).toBe(50);
    expect(rep.rows[0]?.orderNo).toBe(O2);
    expect(rep.rows[0]?.state).toBe("unscanned");
    expect(rep.rows[2]?.state).toBe("complete");
    const html = statusReportHtml(rep);
    expect(html.includes(O2)).toBe(true);
    expect(html.includes("غير معتمد")).toBe(true);
  });
});
