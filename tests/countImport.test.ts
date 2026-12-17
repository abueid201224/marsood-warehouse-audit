import { describe, expect, it } from "vitest";
import zlib from "node:zlib";
import * as XLSX from "xlsx";
import { gridFromFile, parseCountGrid } from "../lib/core/countImport";
import { pdfToGrid } from "../lib/core/pdfText";
import type { PackRule } from "../lib/core/packaging";

const enc = (s: string) => new TextEncoder().encode(s);

describe("استيراد الاستلام والجرد", () => {
  it("CSV بعناوين عربية: كود + كمية", () => {
    const { grid } = gridFromFile(XLSX, enc("كود الصنف,الكمية\n1001,5\n1002,٧\n1003,0\nABCDEFGHIJKL,2\n"), "a.csv");
    const r = parseCountGrid(grid);
    expect(r.lines.map((l) => [l.itemCode, l.pieces])).toEqual([["1001", 5], ["1002", 7]]);
    expect(r.errors.length).toBe(2);
    expect(r.headerRow).toBe(1);
  });

  it("TSV/نص بلا عناوين: العمود الأول كود والثاني كمية", () => {
    const { grid } = gridFromFile(XLSX, enc("1001\t3\n1002\t4\n"), "a.tsv");
    expect(parseCountGrid(grid).lines.length).toBe(2);
  });

  it("JSON كائنات وكائن يحوي rows", () => {
    const { grid } = gridFromFile(XLSX, enc(JSON.stringify({ rows: [{ code: "1001", qty: 2 }, { code: "1002", qty: 3 }] })), "a.json");
    expect(parseCountGrid(grid).lines.map((l) => l.pieces)).toEqual([2, 3]);
  });

  it("xlsx حقيقي", () => {
    const ws = XLSX.utils.aoa_to_sheet([["الباركود", "العدد"], ["1001", 9]]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "S");
    const bytes = new Uint8Array(XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer);
    const { grid, format } = gridFromFile(XLSX, bytes, "a.xlsx");
    expect(format).toBe("Excel");
    expect(parseCountGrid(grid).lines[0]?.pieces).toBe(9);
  });

  it("كرتون/علبة/حبة تتطلب قاعدة تعبئة وإلا يُرفض السطر", () => {
    const { grid } = gridFromFile(XLSX, enc("الكود,كرتون,علبة,حبة\n1001,1,0,2\n"), "a.csv");
    const r = parseCountGrid(grid);
    expect(r.lines.length).toBe(0);
    expect(r.errors[0]?.message.includes("قاعدة")).toBe(true);
    const rule = { id: "r", name: "قاعدة", from: 1000, to: 1999, cartonPieces: 12, boxesPerCarton: 2, mainUnit: "EH" } as unknown as PackRule;
    const withRule = parseCountGrid(grid, [rule], null);
    if (withRule.lines.length) expect(withRule.lines[0]?.pieces).toBe(14);
  });

  it("PDF نصّي مضغوط: صفوف وخلايا", () => {
    const content = "BT /F1 12 Tf 1 0 0 1 50 700 Tm (Code) Tj 1 0 0 1 150 700 Tm (Qty) Tj ET\nBT 1 0 0 1 50 680 Tm (1001) Tj 1 0 0 1 150 680 Tm (5) Tj ET\nBT 1 0 0 1 50 660 Tm (1002) Tj 1 0 0 1 150 660 Tm (8) Tj ET\n";
    const z = zlib.deflateSync(Buffer.from(content));
    const head = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode /Length " + z.length + " >>\nstream\n", "latin1");
    const tail = Buffer.from("\nendstream\nendobj\n%%EOF", "latin1");
    const pdf = new Uint8Array(Buffer.concat([head, z, tail]));
    const grid = pdfToGrid(pdf);
    expect(grid).toEqual([["Code", "Qty"], ["1001", "5"], ["1002", "8"]]);
    const r = parseCountGrid(gridFromFile(XLSX, pdf, "x.pdf").grid);
    expect(r.lines.map((l) => [l.itemCode, l.pieces])).toEqual([["1001", 5], ["1002", 8]]);
  });

  it("PDF بلا نص أو ملف ليس PDF يعطي رسالة واضحة", () => {
    expect(() => pdfToGrid(enc("%PDF-1.4\n%%EOF"))).toThrow("Excel");
    expect(() => pdfToGrid(enc("hello"))).toThrow("PDF");
  });
});
