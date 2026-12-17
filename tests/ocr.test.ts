import { describe, expect, it } from "vitest";
import { buildVisionRequest, detectOcrMime, ocrTextToGrid, ocrViaVision, parseVisionResponse } from "../lib/core/ocr";
import { parseCountGrid } from "../lib/core/countImport";

describe("OCR عربي (سحابي اختياري)", () => {
  it("نص OCR بأرقام عربية وصفوف RTL يتحول إلى كود/كمية", () => {
    const text = "قائمة الجرد\n٥ ٣٦٢٨٤١٧٥٢٩ صنف أ\n1002  عبوة  4\nسطر بلا أرقام\n7  ٣";
    const grid = ocrTextToGrid(text);
    const r = parseCountGrid(grid);
    expect(r.lines.map((l) => [l.itemCode, l.pieces])).toEqual([["3628417529", 5], ["1002", 4], ["7", 3]]);
  });
  it("لا أسطر صالحة = رسالة واضحة", () => {
    expect(() => ocrTextToGrid("لا شيء هنا")).toThrow("Excel");
  });
  it("طلب Vision: تلميح عربي وPDF عبر files:annotate", () => {
    const img = buildVisionRequest("QQ==", "image/png");
    expect(img.path).toBe("images:annotate");
    expect(JSON.stringify(img.body).includes('"ar"')).toBe(true);
    expect(buildVisionRequest("QQ==", "application/pdf").path).toBe("files:annotate");
  });
  it("تحليل الاستجابة والأخطاء", () => {
    expect(parseVisionResponse({ responses: [{ fullTextAnnotation: { text: "مرحبا 12" } }] })).toBe("مرحبا 12");
    expect(parseVisionResponse({ responses: [{ responses: [{ fullTextAnnotation: { text: "pdf" } }] }] })).toBe("pdf");
    expect(() => parseVisionResponse({ responses: [{}] })).toThrow("نص");
    expect(() => parseVisionResponse({ error: { message: "bad" } })).toThrow("bad");
  });
  it("الشبكة: مفتاح فارغ وانقطاع اتصال ورمز خطأ", async () => {
    await expect(ocrViaVision(fetch, " ", "QQ==", "image/png")).rejects.toThrow("مفتاح");
    const down = (async () => { throw new Error("net"); }) as unknown as typeof fetch;
    await expect(ocrViaVision(down, "k", "QQ==", "image/png")).rejects.toThrow("إنترنت");
    const bad = (async () => ({ ok: false, status: 403, json: async () => ({ error: { message: "denied" } }) })) as unknown as typeof fetch;
    await expect(ocrViaVision(bad, "k", "QQ==", "image/png")).rejects.toThrow("denied");
    const good = (async () => ({ ok: true, status: 200, json: async () => ({ responses: [{ fullTextAnnotation: { text: "1001 5" } }] }) })) as unknown as typeof fetch;
    expect(await ocrViaVision(good, "k", "QQ==", "image/png")).toBe("1001 5");
  });
  it("كشف النوع", () => {
    expect(detectOcrMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0]), "a")).toBe("image/png");
    expect(detectOcrMime(new Uint8Array([1, 2, 3]), "a.JPG")).toBe("image/jpeg");
    expect(detectOcrMime(new Uint8Array([1, 2, 3]), "a.xlsx")).toBe(null);
  });
});

import { makeEngine } from "./helpers/sqlite";
describe("سرّية مفتاح OCR", () => {
  it("لا يظهر في سجل التدقيق ولا في اللقطة الاحتياطية، ويبقى بعد الاستعادة", async () => {
    const e = await makeEngine();
    await e.createOperator("المشرف", "7391");
    await e.setSetting("ocr:key", "SECRET-KEY-123456");
    expect((await e.auditLog(100)).some((r) => JSON.stringify(r).includes("SECRET"))).toBe(false);
    const snap = await e.exportSnapshot();
    expect(JSON.stringify(snap).includes("SECRET")).toBe(false);
    await e.restoreSnapshot(snap);
    expect(await e.getSetting("ocr:key")).toBe("SECRET-KEY-123456");
  });
});
